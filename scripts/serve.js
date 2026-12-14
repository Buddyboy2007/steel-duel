#!/usr/bin/env node
// Static server for the viewer. No build step: the browser loads src/ and three straight from disk.
//   node scripts/serve.js [--port 8780] [--host 127.0.0.1]
//   http://localhost:8780/            the coliseum
//   POST /api/replay                  the viewer saves each finished fight into replays/
//   GET  /api/replays                 list of saved replays (newest first)
//   POST /api/live                    the viewer publishes the live HUD feed here (~10 per second, local only).
//                                     One game window owns the feed: the newest one opened (x-steel-duel-page
//                                     header); an older window gets 409 until the owner has been quiet 5 s.
//   GET  /api/live                    latest feed document (JSON), plus `servedAt` and `ageMs`
//   GET  /api/live/stream             the same documents as Server-Sent Events (event: feed), with a heartbeat
//   GET  /api/picks                   each AI's colour/flag/stance/style submissions (data/picks.json) + the merged view
//   POST /api/picks/<ai-id>           an AI submits its own picks: { color:'#rrggbb', flag:'JP', stance:null|id, style:null|id, note? }
//                                     (local only; stored with by:'submitted' — see src/sim/roster.js)
//   http://localhost:8780/web/overlay.html   standalone HUD for an OBS Browser Source (transparent)
import http from 'node:http';
import { readFile, writeFile, readdir, stat, mkdir } from 'node:fs/promises';
import { ROSTER_BY_ID, validatePicks, mergePicks } from '../src/sim/roster.js';
import { growFromSeries } from '../src/sim/skills.js';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const PORT = +opt('port', process.env.PORT ?? 8780);
const HOST = opt('host', '127.0.0.1'); // local only unless you ask otherwise
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8' };
// Only these top-level folders are served; nothing else in the project directory is reachable.
const OPEN = ['web', 'docs', 'src', 'replays', 'assets', 'node_modules/three'];

// Live HUD feed: the newest document the game posted. The server never edits it, only relays it.
let live = null, liveAt = 0;
let owner = null;   // { id, opened } of the game window that owns the feed
const OWNER_QUIET_MS = 5000;
const streams = new Set();
const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
setInterval(() => { for (const r of streams) r.write(`: hb ${Date.now()}\n\n`); }, 1000).unref();

// Each AI's own picks. A missing or broken file means "no submissions yet": everyone uses the defaults.
const PICKS_FILE = join(ROOT, 'data', 'picks.json');
const SKILLS_FILE = join(ROOT, 'data', 'skills.json');   // what each AI has grown, match after match (local, git-ignored)
const CHARACTERS_FILE = join(ROOT, 'data', 'characters.json');
async function readSkills() { try { const j = JSON.parse(await readFile(SKILLS_FILE, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
async function readPicks() { try { const j = JSON.parse(await readFile(PICKS_FILE, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
async function readCharacters() { try { const j = JSON.parse(await readFile(CHARACTERS_FILE, 'utf8')); return Array.isArray(j) ? j : []; } catch { return []; } }

const send = (res, code, body, type = 'text/plain; charset=utf-8') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let path = decodeURIComponent(url.pathname);
    if (path === '/api/characters' && req.method === 'GET') return send(res, 200, JSON.stringify(await readCharacters()), 'application/json');
    if (path === '/api/characters' && req.method === 'POST') {
      if (!isLocal(req)) return send(res, 403, 'character creation is local only');
      let body = ''; for await (const c of req) { body += c; if (body.length > 1e5) return send(res, 413, 'too big'); }
      let character; try { character = JSON.parse(body); } catch { return send(res, 400, 'body must be JSON'); }
      if (!character || typeof character !== 'object' || typeof character.id !== 'string' || typeof character.name !== 'string' ||
          character.name.length > 32 || !/^[a-z0-9-]{1,48}$/i.test(character.id)) return send(res, 400, 'invalid character');
      const characters = await readCharacters(), index = characters.findIndex(c => c.id === character.id);
      if (index < 0) characters.push(character); else characters[index] = character;
      await mkdir(join(ROOT, 'data'), { recursive: true });
      await writeFile(CHARACTERS_FILE, JSON.stringify(characters, null, 2) + '\n');
      return send(res, 200, JSON.stringify({ saved: character.id }), 'application/json');
    }
    const cm = path.match(/^\/api\/characters\/([a-z0-9-]+)$/i);
    if (cm && req.method === 'DELETE') {
      if (!isLocal(req)) return send(res, 403, 'character editing is local only');
      const characters = (await readCharacters()).filter(c => c.id !== cm[1]);
      await writeFile(CHARACTERS_FILE, JSON.stringify(characters, null, 2) + '\n');
      return send(res, 200, JSON.stringify({ deleted: cm[1] }), 'application/json');
    }
    if (path === '/api/replays' && req.method === 'GET') {
      const files = (await readdir(join(ROOT, 'replays'))).filter((f) => f.endsWith('.json'));
      const rows = await Promise.all(files.map(async (f) => ({ file: f, mtime: (await stat(join(ROOT, 'replays', f))).mtimeMs })));
      return send(res, 200, JSON.stringify(rows.sort((a, b) => b.mtime - a.mtime).map((r) => r.file)), 'application/json');
    }
    if (path === '/api/skills' && req.method === 'GET') return send(res, 200, JSON.stringify(await readSkills()), 'application/json');
    if (path === '/api/picks' && req.method === 'GET') {
      const stored = await readPicks();
      return send(res, 200, JSON.stringify({ picks: stored, merged: mergePicks(stored) }), 'application/json');
    }
    const pm = path.match(/^\/api\/picks\/([a-z0-9-]+)$/);
    if (pm && req.method === 'POST') {
      if (!isLocal(req)) return send(res, 403, 'picks are local only');
      if (!ROSTER_BY_ID[pm[1]]) return send(res, 404, `unknown AI ${pm[1]}; one of ${Object.keys(ROSTER_BY_ID).join(', ')}`);
      let body = ''; for await (const c of req) { body += c; if (body.length > 4e3) return send(res, 413, 'too big'); }
      let p; try { p = JSON.parse(body); } catch { return send(res, 400, 'body must be JSON'); }
      const v = validatePicks(p);
      if (!v.ok) return send(res, 400, JSON.stringify({ errors: v.errors }), 'application/json');
      const stored = await readPicks();
      stored[pm[1]] = { color: p.color.toLowerCase(), flag: p.flag, stance: p.stance ?? null, style: p.style ?? null, note: p.note ?? null, by: 'submitted', at: new Date().toISOString() };
      await mkdir(join(ROOT, 'data'), { recursive: true });
      await writeFile(PICKS_FILE, JSON.stringify(stored, null, 2) + '\n');
      return send(res, 200, JSON.stringify({ saved: pm[1], picks: mergePicks(stored)[pm[1]] }), 'application/json');
    }
    if (path === '/api/live' && req.method === 'POST') {
      if (!isLocal(req)) return send(res, 403, 'live feed is local only');
      let body = ''; for await (const c of req) { body += c; if (body.length > 2e5) return send(res, 413, 'too big'); }
      const doc = JSON.parse(body);
      if (doc.source !== 'steel-duel' || typeof doc.v !== 'number') return send(res, 400, 'not a steel-duel feed');
      const page = String(req.headers['x-steel-duel-page'] ?? ''), opened = parseFloat(page) || 0;
      if (owner && page !== owner.id && opened <= owner.opened && Date.now() - liveAt < OWNER_QUIET_MS) return send(res, 409, 'another game window owns the live feed');
      if (!owner || page !== owner.id) owner = { id: page, opened };
      live = doc; liveAt = Date.now();
      const msg = `event: feed\ndata: ${JSON.stringify(doc)}\n\n`;
      for (const r of streams) r.write(msg);
      return send(res, 204, '');
    }
    if (path === '/api/live' && req.method === 'GET') {
      res.writeHead(live ? 200 : 204, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      return res.end(live ? JSON.stringify({ ...live, servedAt: Date.now(), ageMs: Date.now() - liveAt }) : '');
    }
    if (path === '/api/live/stream' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'access-control-allow-origin': '*' });
      res.write('retry: 1000\n\n');
      if (live) res.write(`event: feed\ndata: ${JSON.stringify(live)}\n\n`);
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }
    if (path === '/api/replay' && req.method === 'POST') {
      let body = ''; for await (const c of req) { body += c; if (body.length > 8e6) return send(res, 413, 'too big'); }
      const rep = JSON.parse(body);
      if (rep.format !== 'steel-duel-replay' && rep.format !== 'steel-duel-series') return send(res, 400, 'not a steel-duel replay');
      const tag = rep.format === 'steel-duel-series' ? `series_bo${rep.bestOf}_${rep.rounds?.map((r) => r.result?.hash).join('-') ?? 'x'}` : (rep.result?.hash ?? 'x');
      const name = `${String(rep.scenario).replace(/[^a-z0-9_]/gi, '')}_seed${rep.seed >>> 0}_${tag}.json`.slice(0, 180);
      const fresh = !(await stat(join(ROOT, 'replays', name)).catch(() => null));
      await writeFile(join(ROOT, 'replays', name), JSON.stringify(rep));
      // a finished series the first time it is saved: each AI grows one skill (src/sim/skills.js)
      let grown = [];
      if (fresh && !rep.scenarioDef?.customCharacters && isLocal(req) && rep.format === 'steel-duel-series' && rep.champion !== undefined && rep.rounds?.length) {
        const g = growFromSeries(await readSkills(), rep, name);
        grown = g.grown;
        await mkdir(join(ROOT, 'data'), { recursive: true });
        await writeFile(SKILLS_FILE, JSON.stringify(g.table, null, 2) + '\n');
      }
      return send(res, 200, JSON.stringify({ saved: `replays/${name}`, grown }), 'application/json');
    }
    // bare root → the main menu; root with match options (old links, ?auto=1) → straight into the game
    if (path === '/' || path === '/web' || path === '/web/') {
      const qs = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      res.writeHead(302, { location: qs.length > 1 ? '/web/index.html' + qs : '/web/menu.html' }); return res.end();
    }
    if (path === '/site' || path === '/site/') { res.writeHead(302, { location: '/docs/index.html' }); return res.end(); }
    const rel = normalize(path).replace(/^[/\\]+/, '');
    if (!OPEN.some((d) => rel === d || rel.startsWith(d + sep) || rel.startsWith(d + '/'))) return send(res, 404, 'not found');
    const file = join(ROOT, rel);
    if (!file.startsWith(ROOT + sep)) return send(res, 403, 'no');
    const data = await readFile(file);
    send(res, 200, data, TYPES[extname(file)] ?? 'application/octet-stream');
  } catch (e) {
    send(res, e.code === 'ENOENT' || e.code === 'EISDIR' ? 404 : 500, e.code === 'ENOENT' ? 'not found' : String(e.message));
  }
}).listen(PORT, HOST, () => console.log(`steel-duel viewer on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/  (replays save to ./replays)`));
