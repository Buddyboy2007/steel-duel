// Render the synthesized effects to WAV files, offline, in headless Chrome (no GPU, muted: the 24/7 stream is
// untouched). Needs the server on :8780. node tools/audio/render-sfx.mjs <outdir>
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
const out = process.argv[2] ?? 'sfx-render'; mkdirSync(out, { recursive: true });
const PORT = 9335, prof = `${out}/.prof`;
const chrome = spawn('google-chrome-stable', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`,
  '--disable-gpu', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map();
for (let i = 0; i < 50 && !ws; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r) => ws.onopen = r); } } catch {} if (!ws) await sleep(200); }
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500)); return r.result?.result?.value; };
const wav = (rate, d) => { const b = Buffer.alloc(44 + d.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + d.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(d.length * 2, 40); d.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2)); return b; };
const FX = [['hit', [6]], ['hit', [14]], ['hit', [24]], ['kick', []], ['shieldBlock', []], ['weaponClash', []], ['parry', []], ['swing', [1]], ['swing', [4]], ['knockdown', []], ['shatter', []], ['ko', [], 3], ['shot', ['fireball']], ['shotHit', ['fireball'], 2.5], ['shot', ['lightning']], ['shotHit', ['lightning'], 2.5], ['shot', ['iceball']], ['shotHit', ['iceball'], 2]];
try {
  await send('Page.navigate', { url: 'http://localhost:8780/web/favicon.ico' }); await sleep(800);
  for (const [name, args, secs = 1.6] of FX) {
    const r = await ev(`import('/web/sound.js').then(m=>m.renderSfx(${JSON.stringify(name)},${JSON.stringify(args)},${secs}))`);
    const f = `${out}/${name}${args.length ? '-' + args.join('_') : ''}.wav`; writeFileSync(f, wav(r.rate, r.data));
    const pk = r.data.reduce((a, v) => Math.max(a, Math.abs(v)), 0); console.log(f, 'peak', pk.toFixed(2));
  }
} finally { ws?.close(); chrome.kill(); await sleep(300); rmSync(prof, { recursive: true, force: true }); }
