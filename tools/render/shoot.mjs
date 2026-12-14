// Headless before/after shots of the live viewer. Launches swiftshader Chrome on :9334 (never the real GPU, so the
// 24/7 stream is untouched), opens the viewer with publish=0, waits for the fight, and saves screenshots.
// node tools/render/shoot.mjs <outdir> <tag> "<extra query>" [map ...]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [out = 'shots', tag = 'x', extra = '', ...maps] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const W = 1280, H = 720, PORT = 9334;
const chrome = spawn('google-chrome-stable', ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${out}/.prof`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-gl=angle', '--ignore-gpu-blocklist', `--window-size=${W},${H}`,
  '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const pend = new Map(), logs = [];
async function connect() {
  for (let i = 0; i < 50; i++) { try { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) { ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise((r) => ws.onopen = r); break; } } catch {} await sleep(200); }
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(d.params.type)) logs.push(d.params.args.map((a) => a.value ?? a.description).join(' ')); else if (d.method === 'Runtime.exceptionThrown') logs.push('EXC ' + JSON.stringify(d.params.exceptionDetails).slice(0, 400)); };
}
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}/${name}.png`, Buffer.from(r.result.data, 'base64')); console.log('saved', `${out}/${name}.png`); };
async function waitFor(expr, ms = 120000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr)) return true; await sleep(250); } return false; }
try {
  await connect(); await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  for (const map of maps.length ? maps : ['coliseum']) {
    const url = `http://localhost:8780/web/index.html?seed=11&publish=0&fast=1&practice=0&cam=wide&riders=0&map=${map}${extra ? '&' + extra : ''}`;
    await send('Page.navigate', { url });
    if (!await waitFor(`window.__sd && __sd.S.phase==='fight' && __sd.cur().world.t>1.5`, 240000)) { console.log('no fight', map, await ev('window.__sd?.S.phase')); continue; }
    // CLOSE=red|blue frames that fighter from the front-quarter; BARE=1 hides armour, helm and cloak (looks only)
    if (process.env.BARE) await ev(`for(const v of Object.values(__sd.views)){for(const sl of Object.values(v.armor))for(const o of sl)o.traverse(x=>x.layers.set(31));for(const c of v.cloak??[])c.m.layers.set(31)}`);
    if (process.env.CLOSE) await ev(`(()=>{const r=__sd.renderer,cam=__sd.camera,raw=r.render.bind(r),who='${process.env.CLOSE}',az=${+(process.env.AZ ?? 0.6)},d=${+(process.env.DIST ?? 2.6)};
      r.render=(sc,c)=>{const P=__sd.lastPose[who];if(P&&c===cam){const p=P.joints.pelvis,hl=P.joints.hipR.map((v,k)=>v-P.joints.hipL[k]),y=Math.atan2(-hl[2],hl[0]),a=y+az;
        cam.position.set(p[0]+Math.sin(a)*d,${+(process.env.CAMY ?? 1.35)},p[2]+Math.cos(a)*d);cam.fov=34;cam.updateProjectionMatrix();cam.lookAt(p[0],${+(process.env.LOOKY ?? 0.95)},p[2]);cam.updateMatrixWorld();}return raw(sc,c)}})()`);
    // SEQ=n: n frames back to back while the fight runs (use with speed=0.5 or so), for judging motion
    if (process.env.SEQ) {
      await waitFor(`(()=>{const c=__sd.cur();return c&&Object.values(c.world.fighters??{}).some(f=>f.action?.kind==='attack'&&f.action.phase==='windup')})()`, 120000);
      for (let i = 0; i < +process.env.SEQ; i++) await shot(`${tag}-${map}-seq${String(i).padStart(3, '0')}`);
      continue;
    }
    await ev(`__sd.S.paused=true`); await sleep(1500); await shot(`${tag}-${map}-stand`);
    // an attack in its windup, then in its active arc
    for (const ph of ['windup', 'active', 'recovery']) {
      await ev(`__sd.S.paused=false`);
      const ok = await waitFor(`(()=>{const c=__sd.cur();if(!c)return false;for(const f of Object.values(c.world.fighters??{})){const a=f.action;if(a&&a.kind==='attack'&&a.phase==='${ph}'&&a.t/a.dur>${ph === 'windup' ? 0.6 : 0.4}){__sd.S.paused=true;return true;}}return false})()`, 60000);
      if (!ok) { console.log('no', ph); continue; }
      await sleep(1500); await shot(`${tag}-${map}-${ph}`);
    }
    const fps = await ev(`new Promise(r=>{let n=0;const t0=performance.now();__sd.S.paused=false;(function f(){n++;if(performance.now()-t0<3000)requestAnimationFrame(f);else r(n/3)})()})`);
    console.log(map, 'swiftshader fps', fps?.toFixed?.(1));
  }
  if (logs.length) console.log('console:', [...new Set(logs)].slice(0, 15).join('\n'));
} finally { try { ws?.close(); } catch {} chrome.kill('SIGTERM'); }
