// Steel Duel episode viewer.
// Runs one best-of-N series locally (the sim never waits on the screen or on a slow agent) and plays it as a show:
//   episode title → what the fighters see and control → gear picks → versus → unscored practice → countdown →
//   scored rounds (corners swap between rounds) → round result → key-moment replay with a freeze/slow breakdown →
//   next round … → winner card. The series replay is saved to replays/ when it ends.
// The arena is drawn in the centre; the side columns are web/hud.js, the same renderer the OBS overlay uses.
// Every ~100 ms the HUD document (src/sim/feed.js) is POSTed to /api/live for web/overlay.html.
//
// URL options: ?seed=7 &scenario=hatchet_vs_polearm &bestOf=3 &practice=10 (seconds, 0 = none) &speed=1
//              &title=… &clean=1 (no HUD on this page, for OBS with overlay.html on top) &full=1 (canvas edge to edge)
//              &publish=0 (do not feed the overlay) &fast=1 (short cards, for testing)
//              &map=coliseum|volcanic|arctic|plains|mountains|desert|marsh|random (default: picked from the seed)
// Keys: Space pause · N skip a card · D colliders · L event log · H hide HUD · M mute
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import rules from '../src/rules/index.js';
import { Series } from '../src/sim/series.js';
import { Match, SCENARIOS, DEFAULT_SCENARIO, registerScenario } from '../src/sim/match.js';
import { scenarioFrom, randomMatchup, cornersFromParams } from '../src/sim/custom.js';
import { setActivePicks, cornerColors } from '../src/sim/roster.js';
import { DT, ARENA } from '../src/sim/world.js';
import { computePose } from '../src/sim/pose.js';
import { WEAPONS, ELEMENTS } from '../src/sim/catalog.js';
import { POTIONS } from '../src/sim/potions.js';
import { buildFeed } from '../src/sim/feed.js';
import { skinFor } from '../src/sim/vanity.js';
import { buildArena } from './arena.js';
import { mapFor, MAPS } from './maps.js';
import { makePost } from './post.js';
import { FighterView, lerpPose, MATERIAL_LOOK } from './fighter.js';
import { CombatFX, GLOW, STAR } from './fx.js';
import { ShotView, SHOT_IMPACT } from './shots.js';
import { BloodFX } from './blood.js';
import { ArmorDebris } from './debris.js';
import { RANGED } from '../src/sim/catalog.js';
import { Ragdoll, mixPose } from './ragdoll.js';
import { Hud } from './hud.js';
import { sfx, isMuted, music } from './sound.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : d);
// Auto mode (?auto=1): a fresh random matchup every episode, both AIs pick their own gear, and the next
// episode starts by itself a few seconds after the winner card. No input needed; Esc returns to the menu.
const auto = q.get('auto') === '1';
const seed = (q.has('seed') && Number.isFinite(+q.get('seed')) ? +q.get('seed') : auto ? (Math.random() * 2 ** 31) | 0 : 7) >>> 0;
// Menu picks (?red={json}&blue={json}) or an Auto roll become a run-time scenario; replays carry its definition.
// Each AI's colour/flag/stance picks: the server's data/picks.json merged over the defaults (roster.js).
try { const r = await fetch('/api/picks', { cache: 'no-store' }); if (r.ok) setActivePicks((await r.json()).picks ?? {}); } catch { /* defaults */ }
const corners = auto ? randomMatchup(seed) : cornersFromParams(q);
const scenario = corners ? registerScenario('custom-menu', scenarioFrom(corners))
  : SCENARIOS[q.get('scenario')] ? q.get('scenario') : DEFAULT_SCENARIO;
const bestOf = Math.max(1, Math.round(num('bestOf', num('rounds', 3))));
const practiceSec = Math.max(0, num('practice', 10));
const simSpeed = Math.max(0.1, num('speed', 1));
const clean = q.get('clean') === '1', publish = q.get('publish') !== '0', fast = q.get('fast') === '1';
document.body.classList.toggle('clean', clean);
document.body.classList.toggle('full', q.get('full') === '1');
if (q.get('auto') === '1') { const b = document.getElementById('autobadge'); b.textContent = `AUTO · EP ${+q.get('ep') || 1}`; b.classList.remove('hidden'); }

// Card and pause lengths, in seconds. Short on purpose: the fight is the show.
const D = fast
  ? { intro: 0.6, explain: 0.6, gear: 0.6, versus: 0.4, count: 0.4, roundend: 0.5, freeze: 0.4, winner: 1e9 }
  : { intro: 5, explain: 9, gear: 9, versus: 2.6, count: 2.4, roundend: 2.2, freeze: 2.8, winner: 1e9 };
if (auto) D.winner = num('next', fast ? 2 : 12);   // seconds on the winner card before the next Auto episode

// ---------------------------------------------------------------- series
// Shields wear and break by default (blocks cost the shield, not stamina); ?shieldBreak=0 turns it off and says so
const shieldBreak = q.get('shieldBreak') !== '0';
const series = new Series({ seed, scenario, rules, bestOf, ...(shieldBreak ? {} : { options: { shieldBreak: false } }) });
const COLORS = ['red', 'blue'];
const LO = { red: series.loadouts.red, blue: series.loadouts.blue };          // round 1 is unswapped: sim side = colour
const vanity = {
  red: skinFor(LO.red, { seed, side: 'red', picked: series.picks.red?.skin }),
  blue: skinFor(LO.blue, { seed, side: 'blue', picked: series.picks.blue?.skin }),
};
const nameOf = (simId) => series.names[series.colorOf(simId)] ?? simId;
const named = (text) => String(text ?? '').replace(/\b(red|blue)\b/g, (m) => nameOf(m));
const episode = {
  kicker: 'Steel Duel', title: q.get('title') || `${series.names.red} vs ${series.names.blue}`,
  subtitle: `${series.match.sc.title} · seed ${seed}${shieldBreak ? '' : ' · shield break OFF'}${auto ? ` · Auto episode ${+q.get('ep') || 1}` : ''}`,
};

// ---------------------------------------------------------------- scene
const stage = document.getElementById('stage');
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
// image-based light: a soft studio room baked once into a prefiltered env map, so metal armour and blades reflect
// something instead of flat black, and skin picks up gentle fill. One-off cost at load; nothing per frame.
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32; pm.dispose(); }
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 3.4, ARENA.radius + 0.1); camera.lookAt(0, 0.9, 0);   // where the card orbit starts, inside the wall
const mapId = mapFor(q.get('map'), seed);           // cosmetic only: the sim never sees the map
const arena = buildArena(scene, { radius: ARENA.radius, map: mapId });
const MAPDEF = MAPS[mapId] ?? MAPS.coliseum;
const post = makePost(renderer, scene, camera, { enabled: q.get('fx') !== '0', grim: !!MAPDEF.grim });
// weight on impact (view only): a heavy blow freezes the picture for a few frames (hitstop), a finishing blow
// drops the fight into slow motion for a beat, and both kick the lens
const impact = { stop: 0, slow: 0 };
function resize() {
  const r = stage.getBoundingClientRect();
  renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
  post?.setSize(Math.max(1, r.width), Math.max(1, r.height));
  camera.aspect = Math.max(1, r.width) / Math.max(1, r.height); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const views = {};
const IDS = series.identity ?? {};
const SHADES = IDS.red && IDS.blue ? cornerColors(IDS.red.color, IDS.blue.color) : {};
for (const c of COLORS) {
  views[c] = new FighterView({ side: c, name: series.names[c], kind: series.kinds[c], fallbackFor: series.fallbackFor[c], loadout: LO[c], identity: IDS[c] ?? null, shades: SHADES[c] ?? null });
  scene.add(views[c].g); scene.add(views[c].world);
}
function setBanners() { arena.setHeroBanners(LO[series.colorOf('red')].inspiration, LO[series.colorOf('blue')].inspiration); }
setBanners();

// sparks: red for flesh, gold for steel and wood, pale dust for falls
const SPARK_N = 400;
const sparkGeo = new THREE.BufferGeometry();
sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_N * 3), 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARK_N * 3), 3));
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.05, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
sparks.frustumCulled = false; scene.add(sparks);
const sp = Array.from({ length: SPARK_N }, () => ({ life: 0, p: [0, -9, 0], v: [0, 0, 0], c: [1, 1, 1], g: 9 }));
let spNext = 0;
const vfxRng = (() => { let s = seed ^ 0x9e3779b9; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; })();
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function burst(at, color, n, speed = 2.5, gravity = 9) {
  const col = new THREE.Color(color);
  for (let i = 0; i < n; i++) {
    const s = sp[spNext]; spNext = (spNext + 1) % SPARK_N;
    const th = vfxRng() * Math.PI * 2, ph = Math.acos(2 * vfxRng() - 1), k = speed * (0.4 + vfxRng());
    s.p = [...at]; s.v = [Math.sin(ph) * Math.cos(th) * k, Math.abs(Math.cos(ph)) * k * 0.8 + 0.5, Math.sin(ph) * Math.sin(th) * k];
    s.c = [col.r, col.g, col.b]; s.life = 0.35 + vfxRng() * 0.35; s.g = gravity;
  }
}
function updateSparks(dt) {
  const P = sparkGeo.attributes.position.array, C = sparkGeo.attributes.color.array;
  for (let i = 0; i < SPARK_N; i++) {
    const s = sp[i];
    if (s.life > 0) { s.life -= dt; s.v[1] -= s.g * dt; for (let k = 0; k < 3; k++) s.p[k] += s.v[k] * dt; }
    const a = Math.max(0, Math.min(1, s.life * 3));
    P[i * 3] = s.p[0]; P[i * 3 + 1] = s.life > 0 ? s.p[1] : -50; P[i * 3 + 2] = s.p[2];
    C[i * 3] = s.c[0] * a; C[i * 3 + 1] = s.c[1] * a; C[i * 3 + 2] = s.c[2] * a;
  }
  sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true;
}

// sand and dust: soft, heavy-ish clouds in the floor's own colour, kicked out low and settling slowly
const DUST_N = 320, dustGeo = new THREE.BufferGeometry();
dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST_N * 3).fill(-50), 3));
const dustTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
const dustCloud = new THREE.Points(dustGeo, new THREE.PointsMaterial({ size: 0.55, map: dustTex, color: new THREE.Color(MAPDEF.floor.base).lerp(new THREE.Color('#e8d8c0'), 0.35), transparent: true, opacity: 0.55, depthWrite: false }));
dustCloud.frustumCulled = false; scene.add(dustCloud);
const dp = Array.from({ length: DUST_N }, () => ({ life: 0, p: [0, -50, 0], v: [0, 0, 0] })); let dpNext = 0;
function dustBurst(at, n, speed) {
  for (let i = 0; i < n; i++) {
    const d = dp[dpNext]; dpNext = (dpNext + 1) % DUST_N; const a = vfxRng() * Math.PI * 2, k = speed * (0.3 + vfxRng());
    d.p = [at[0] + Math.cos(a) * 0.2, at[1] + vfxRng() * 0.2, at[2] + Math.sin(a) * 0.2]; d.v = [Math.cos(a) * k, 0.4 + vfxRng() * speed * 0.5, Math.sin(a) * k]; d.life = 1.2 + vfxRng() * 1.2;
  }
}
function updateDust(dt) {
  const P = dustGeo.attributes.position.array;
  for (let i = 0; i < DUST_N; i++) {
    const d = dp[i];
    if (d.life > 0) { d.life -= dt; const drag = Math.exp(-dt * 2.6); d.v[0] *= drag; d.v[2] *= drag; d.v[1] = d.v[1] * drag - 0.6 * dt; for (let k = 0; k < 3; k++) d.p[k] += d.v[k] * dt; if (d.p[1] < 0.03) { d.p[1] = 0.03; d.v[1] = 0; } }
    P[i * 3] = d.p[0]; P[i * 3 + 1] = d.life > 0 ? d.p[1] : -50; P[i * 3 + 2] = d.p[2];
  }
  dustGeo.attributes.position.needsUpdate = true;
}

// slash trails, hit flashes, block rings, parry stars and weapon clashes (fx.js)
const fx = new CombatFX(scene);
const debris = new ArmorDebris(scene);
// arrows, bolts, bullets and spells in flight (shots.js)
const shots = new ShotView(scene, burst);
// blood: sprays from wounds, drips while bleeding, splats on the sand (blood.js)
const blood = new BloodFX(scene, vfxRng);
// a swing's trail takes the enchantment's glow, else a pale tint of the blade's metal
const trailCache = new Map();
function trailColor(lo) {
  const k = `${lo?.weapon}|${lo?.blade}|${lo?.element}`;
  if (!trailCache.has(k)) trailCache.set(k, lo?.weapon === 'unarmed' ? '#000000' : trailColorOf(lo));
  return trailCache.get(k);
}
function trailColorOf(lo) {
  const e = ELEMENTS[lo?.element]; if (e?.glow) return e.glow;
  const m = lo?.blade && lo.blade !== 'steel' ? MATERIAL_LOOK[lo.blade]?.color : null;
  return m ? new THREE.Color(m).lerp(new THREE.Color('#ffffff'), 0.55) : '#e8eef8';
}

// collider debug (D): body capsules, weapon segment, shield disc, straight from computePose
const colGrp = new THREE.Group(); colGrp.visible = false; scene.add(colGrp);
const colLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.85 }));
colLines.frustumCulled = false; colLines.renderOrder = 10; colGrp.add(colLines);
function drawColliders(poses) {
  const pos = [], col = [];
  const seg = (a, b, c) => { pos.push(...a, ...b); col.push(...c, ...c); };
  const circle = (o, n, r, c) => {
    const N = new THREE.Vector3(...n).normalize(), U = Math.abs(N.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const A = new THREE.Vector3().crossVectors(N, U).normalize(), B = new THREE.Vector3().crossVectors(N, A);
    let prev = null;
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * Math.PI * 2, p = [o[0] + r * (A.x * Math.cos(t) + B.x * Math.sin(t)), o[1] + r * (A.y * Math.cos(t) + B.y * Math.sin(t)), o[2] + r * (A.z * Math.cos(t) + B.z * Math.sin(t))];
      if (prev) seg(prev, p, c); prev = p;
    }
  };
  const ZC = { head: [1, 0.4, 0.3], torso: [1, 0.75, 0.3], arms: [0.5, 0.9, 0.5], legs: [0.4, 0.7, 1] };
  for (const p of poses) {
    if (!p?.caps) continue;
    for (const c of p.caps) {
      const k = ZC[c.zone] ?? [1, 1, 1];
      const ax = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
      const L = Math.hypot(...ax);
      if (L < 1e-4) { circle(c.a, [0, 1, 0], c.r, k); circle(c.a, [1, 0, 0], c.r, k); circle(c.a, [0, 0, 1], c.r, k); continue; }
      circle(c.a, ax, c.r, k); circle(c.b, ax, c.r, k); seg(c.a, c.b, k);
    }
    // weapon: dim from the butt to where the strike zone starts (a haft/forte hit: slow and blunt),
    // bright over the strike zone itself (WEAPONS[].strike, measured from the grip to the tip)
    const w = p.weapon, z = p.strike ?? [0, 1];
    const at = (t) => [w.grip[0] + (w.b[0] - w.grip[0]) * t, w.grip[1] + (w.b[1] - w.grip[1]) * t, w.grip[2] + (w.b[2] - w.grip[2]) * t];
    seg(w.a, at(z[0]), [0.55, 0.5, 0.2]);
    seg(at(z[0]), w.b, [1, 1, 0.2]);
    circle(at(z[0]), w.dir, 0.035, [1, 1, 0.2]);
    if (p.shield) circle(p.shield.center, p.shield.normal, p.shield.radius, p.shield.active ? [0.3, 1, 1] : [0.3, 0.5, 0.5]);
  }
  // the boundary every fighter's centre is held inside
  const rr = ARENA.radius - ARENA.wallMargin;
  for (let i = 0; i < 64; i++) { const a0 = (i / 64) * Math.PI * 2, a1 = ((i + 1) / 64) * Math.PI * 2; seg([Math.cos(a0) * rr, 0.03, Math.sin(a0) * rr], [Math.cos(a1) * rr, 0.03, Math.sin(a1) * rr], [1, 0.3, 0.9]); }
  const g = colLines.geometry;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
}

// ---------------------------------------------------------------- what is on screen
let replayM = null, replayPlan = null;                 // the key-moment replay, while one plays
const cur = () => replayM ?? series.match;
let prev = null, prev2 = null, now_ = null, acc = 0, evIdx = 0, lastMatch = null;
function capture(m) {
  const sn = m.world.snapshot(), out = {};
  for (const c of COLORS) { const s = sn[series.simSide(c) === 'red' ? 0 : 1]; out[c] = { snap: s, pose: computePose(s) }; }
  return out;
}
function resetView() { shots?.clear(); blood?.clear(); debris?.clear(); for (const c of COLORS) if (views[c]) views[c].stain = 0; flow.red = flow.blue = null; prev = prev2 = now_ = capture(cur()); acc = 0; evIdx = cur().world.events.length; lastMatch = cur(); rags = ragsOf(cur()); spawnRagdolls(); }

// Ragdolls for fighters who go down, knocked down or defeated (view only: the sim and its hash never see them).
// The fall starts from the last standing pose, shoved along the blow that dropped them, and steps at a fixed rate
// on sim time, so the key-moment replay falls the same way. A knocked-down fighter keeps hold of the weapon and,
// when the sim stands them back up, eases from where they lay into the sim's own pose. A defeat lets it go.
// Kept per match, so a body that fell in the live round is still lying where it fell after the replay.
const GETUP = 0.5;                                     // sim seconds to ease from the ragdoll back to the fighter
const ragStore = new WeakMap();
const ragsOf = (m) => { if (!ragStore.has(m)) ragStore.set(m, { red: null, blue: null, up: { red: null, blue: null }, seen: { red: 0, blue: 0 } }); return ragStore.get(m); };
let rags = ragsOf(cur());
let ragRate = 1;                                       // sim seconds per real second for the ragdolls this frame
const isDown = (st) => st === 'down' || st === 'dead';
const ease = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
function blowOn(c, from, opp, sinceIdx) {
  const id = now_[c].snap.id, ev = cur().world.events, tick = cur().world.tick;
  for (let i = ev.length - 1; i >= sinceIdx; i--) {
    const e = ev[i];
    if (tick - (e.tick ?? tick) > 6) break;
    const struck = e.target === id && (e.type === 'hit' || e.type === 'kick' || e.type === 'punch' || e.type === 'bash' || e.type === 'shove' || e.type === 'throw');
    if (struck) { const me = from.snap.pos, op = opp.snap.pos; return { dir: [me[0] - op[0], me[2] - op[2]], damage: e.damage ?? 14, zone: e.zone ?? 'torso' }; }
  }
  return null;
}
function spawnRagdolls() {
  const evLen = cur().world.events.length;
  for (const c of COLORS) {
    const st = now_[c].snap.state, o = COLORS.find((x) => x !== c);
    if (!isDown(st)) {
      // back on their feet: ease out of the ragdoll into the sim's pose
      if (rags[c]) { rags.up[c] = { from: rags[c].pose(), t: 0 }; rags[c] = null; }
      rags.seen[c] = evLen;
      continue;
    }
    const r = rags[c];
    if (r) {
      // already on the ground: later hits shove the body; a defeat lets go of the weapon
      const blow = blowOn(c, now_[c], now_[o], rags.seen[c]);
      if (blow) r.shove(blow);
      if (st === 'dead' && r.kind !== 'dead') { r.kind = 'dead'; r.release(); if (blow) r.launch(blow, true); }
      rags.seen[c] = evLen;
      continue;
    }
    const standing = prev?.[c] && !isDown(prev[c].snap.state);
    const from = standing ? prev[c] : now_[c], before = standing ? prev2?.[c] : null;
    const blow = blowOn(c, from, standing ? prev[o] : now_[o], 0);
    // dropped again while still getting up: fall from the half-risen pose on screen, not the sim's standing one
    const u = rags.up[c], rising = u && mixPose(u.from, from.pose, ease(u.t / GETUP), from.snap.yaw);
    rags[c] = new Ragdoll({ from: rising || from.pose, prev: !rising && before && !isDown(before.snap.state) ? before.pose : null, dtPose: DT, blow, keepWeapon: st === 'down' });
    rags[c].kind = st;
    if (st === 'dead') rags[c].launch(blow);          // a defeat flies back from the impact; a knockdown just falls
    rags.up[c] = null; rags.seen[c] = evLen;
  }
}
function stepRagdolls(dt) {
  if (replayPlan?.frozen === 1) return;               // the replay holds still on the blow
  for (const c of COLORS) {
    const u = rags.up[c];
    if (u && (u.t += dt * ragRate) >= GETUP) rags.up[c] = null;
    const r = rags[c]; if (!r) continue;
    const me = now_[c].snap, o = now_[COLORS.find((x) => x !== c)].snap;
    const obstacles = isDown(o.state) ? [] : [{ x: o.pos[0], z: o.pos[2], r: 0.26, top: 1.75 }];
    r.advance(dt * ragRate, obstacles, me.state === 'down' ? { x: me.pos[0], z: me.pos[2] } : null);
  }
}
function poseFor(c, alpha) {
  if (rags[c]) return rags[c].pose();
  const p = lerpPose(prev?.[c]?.pose, now_[c].pose, alpha), u = rags.up[c];
  if (!u) return p;
  return mixPose(u.from, p, ease(u.t / GETUP), now_[c].snap.yaw);
}
// Flow: the drawn body follows the sim's pose through a short critically-damped ease (sim time, ~45 ms), so a
// change of state (guard to swing, stagger to stance, a new action) blends instead of snapping between ticks.
// The weapon and flask ride the smoothed hand, so nothing separates from the grip. View only; the sim never sees it.
const FLOW_TAU = 0.045, FLOW_SNAP = 0.9;              // seconds; a jump bigger than this (metres) is a cut, not motion
const flow = { red: null, blue: null };
function flowPose(c, p, dt) {
  const s = flow[c];
  if (!s || rags[c] || rags.up[c] || !(dt >= 0)) { flow[c] = p && !rags[c] ? clonePose(p) : null; return p; }
  if (Math.hypot(...[0, 1, 2].map((i) => p.joints.pelvis[i] - s.joints.pelvis[i])) > FLOW_SNAP) { flow[c] = clonePose(p); return p; }
  const k = dt > 0 ? 1 - Math.exp(-dt / FLOW_TAU) : 0;
  const E = (a, b) => { a[0] += (b[0] - a[0]) * k; a[1] += (b[1] - a[1]) * k; a[2] += (b[2] - a[2]) * k; return a; };
  for (const j in p.joints) s.joints[j] = s.joints[j] ? E(s.joints[j], p.joints[j]) : [...p.joints[j]];
  const off = (w, hand) => [w[0] - hand[0], w[1] - hand[1], w[2] - hand[2]];
  const at = (hand, o) => [hand[0] + o[0], hand[1] + o[1], hand[2] + o[2]];
  const hR = s.joints.handR, oa = off(p.weapon.a, p.joints.handR), ob = off(p.weapon.b, p.joints.handR);
  const out = { ...p, joints: { ...s.joints }, weapon: { ...p.weapon, a: at(hR, oa), b: at(hR, ob) } };
  if (p.shield) { s.shield = s.shield ? { ...p.shield, center: E(s.shield.center, p.shield.center), normal: E(s.shield.normal, p.shield.normal) } : clonePose({ joints: {}, shield: p.shield }).shield; out.shield = { ...p.shield, center: [...s.shield.center], normal: [...s.shield.normal] }; }
  else s.shield = null;
  if (p.flask) out.flask = { ...p.flask, at: [...s.joints.handL] };
  return out;
}
function clonePose(p) {
  const joints = {}; for (const j in p.joints) joints[j] = [...p.joints[j]];
  return { joints, shield: p.shield ? { ...p.shield, center: [...p.shield.center], normal: [...p.shield.normal] } : null };
}
resetView();

let status = '';
const STATUS_TYPES = new Set(['hit', 'block', 'parry', 'glance', 'knockdown', 'armor_break', 'shield_break', 'counter', 'feint', 'throw', 'clinch', 'stagger', 'ko', 'dead', 'wall', 'bash', 'potion', 'potion_end', 'cramped', 'shot', 'shot_hit', 'shot_block', 'shot_parry', 'shot_dodge', 'reflect', 'burn', 'chill', 'bleed', 'choke', 'choke_escape', 'choke_hold', 'hobble']);
function onEvent(e) {
  directorEvent(e);
  const m = cur();
  const col = (id) => (id === 'red' || id === 'blue' ? series.colorOf(id) : null);
  const poseOf = (id) => now_?.[col(id)]?.pose;
  if (STATUS_TYPES.has(e.type) && e.text) status = named(e.text);
  logLine(e);
  if (e.type === 'hit') {
    const p = poseOf(e.target); const c = col(e.target);
    const J = p?.joints; const at = J ? (e.zone === 'head' ? J.head : e.zone === 'legs' ? J.kneeL : e.zone === 'arms' ? J.elbowR : J.chest) : [0, 1, 0];
    const pt = e.at ?? at, heavy = Math.min(1.6, 0.8 + (e.damage ?? 8) / 25);
    if (e.held) burst(pt, '#ffd27a', 14, 3);                    // armour took it: sparks off the plate
    else {
      burst(pt, '#ff3a1c', 6 + Math.min(16, (e.damage ?? 10) * 0.4), 2.2);
      // flesh: blood thrown along the blow, more for a harder hit; the struck body carries the mark
      const ap = poseOf(e.who)?.joints?.chest, dir = ap ? norm3([pt[0] - ap[0], 0, pt[2] - ap[2]]) : null;
      if ((e.damage ?? 0) > 0) blood.spray(pt, 6 + Math.min(40, (e.damage ?? 0) * 1.2), dir, 1.6 + Math.min(1.6, (e.damage ?? 0) * 0.04));
      if (c && (e.damage ?? 0) > 0) views[c].stain = Math.min(1, (views[c].stain ?? 0) + (e.damage ?? 0) / 90);
    }
    if (e.element === 'fire') burst(pt, '#ff8a2a', 14, 1.6, -1.5);       // embers drift up
    if (e.element === 'frost') burst(pt, '#d8f6ff', 14, 2.4, 6);
    fx.hit(pt, { held: !!e.held, element: e.element, heavy });
    if (c) views[c].flash(e.held ? '#ffe2a0' : '#ff2a12', 0.24);
  } else if (e.type === 'block' || e.type === 'parry' || e.type === 'glance') {
    const p = poseOf(e.who); const c = col(e.who);
    const at = e.by === 'shield' && p?.shield ? p.shield.center : p ? p.weapon.b : [0, 1, 0];
    const pt = e.at ?? at, weapon = e.by === 'weapon';
    burst(pt, e.type === 'parry' ? '#fff3c4' : '#ffc040', e.type === 'glance' ? 6 : weapon ? 28 : 16, weapon ? 3.8 : 3);
    if (e.type !== 'glance') fx.block(pt, { shieldNormal: e.by === 'shield' ? p?.shield?.normal : null, parry: e.type === 'parry', weapon });
    else fx.glint(pt);
    if (c) { views[c].pulseShield(); views[c].flash(e.type === 'parry' ? '#ffffff' : '#c7a35a', 0.12); }
  } else if (e.type === 'armor_break' || e.type === 'shield_break') {
    const p = poseOf(e.who), c = col(e.who);
    burst(p?.joints?.chest ?? [0, 1, 0], '#ffffff', 40, 3.5);
    if (c) views[c].flash('#ffffff', 0.4);
    // the broken armour tears off and flies apart
    if (e.type === 'armor_break' && c && e.slot) debris.shatter(views[c].armor?.[e.slot] ?? [], p?.joints?.chest ?? [0, 1, 0]);
    // a splintering shield bursts apart the same way, into more pieces
    if (e.type === 'shield_break' && c && views[c].shieldGrp) debris.shatter([views[c].shieldGrp], p?.joints?.chest ?? [0, 1, 0], { shards: 18, min: 12, whole: false });
  } else if (e.type === 'knockdown' || e.type === 'throw') {
    const p = poseOf(e.who ?? e.target);
    if (p) burst([p.joints.pelvis[0], 0.1, p.joints.pelvis[2]], '#8a7350', 30, 1.4, 3);
  } else if (e.type === 'shot') {
    // the release: a flash off the hand in the shot's colour; the revolver adds smoke
    const R = RANGED[e.ranged], at = e.from ?? poseOf(e.who)?.joints?.handL;
    if (at) {
      fx.sprite(at, GLOW, R?.color ?? '#ffffff', { size: e.ranged === 'revolver' ? 0.35 : e.ranged === 'arrow' || e.ranged === 'crossbow' ? 0.08 : 0.4, grow: 1.8, dur: 0.16, alpha: 0.9 });
      if (e.ranged === 'revolver') burst(at, '#9a948a', 12, 0.7, -0.6);
      if (e.ranged === 'lightning') fx.ring(at, '#c8b8ff', { size: 0.06, grow: 5, dur: 0.22 });
    }
  } else if (e.type === 'shot_hit' || e.type === 'shot_block' || e.type === 'shot_parry' || e.type === 'reflect' || e.type === 'shot_spent') {
    const I = SHOT_IMPACT[e.ranged] ?? SHOT_IMPACT.arrow;
    const at = e.at ?? shots.where(e.shot) ?? (e.type === 'shot_hit' ? poseOf(e.who)?.joints?.chest : null);
    if (at) {
      if (e.type === 'shot_spent') { burst(at, I[0], Math.ceil(I[1] / 3), I[2] * 0.5, I[3]); return void m; }
      burst(at, I[0], I[1], I[2], I[3]);
      fx.sprite(at, GLOW, I[4], { size: e.type === 'shot_hit' ? 0.45 : 0.32, grow: 2, dur: 0.22, alpha: 0.9 });
      if (e.type === 'shot_hit') {
        const c = col(e.who), flesh = !/held|armou?r/.test(e.note ?? '');
        if (flesh && (e.ranged === 'arrow' || e.ranged === 'crossbow' || e.ranged === 'revolver') && (e.damage ?? 0) > 0) {
          const ap = poseOf(e.attacker)?.joints?.chest, dir = ap ? norm3([at[0] - ap[0], 0, at[2] - ap[2]]) : null;   // out the far side
          blood.spray(at, 8 + Math.min(30, e.damage * 1.2), dir, 1.8);
          if (c) views[c].stain = Math.min(1, (views[c].stain ?? 0) + e.damage / 90);
        }
        if (c) views[c].flash(RANGED[e.ranged]?.color ?? '#ff2a12', 0.26);
      } else {
        const p = poseOf(e.who), c = col(e.who), shield = e.by === 'shield';
        fx.block(at, { shieldNormal: shield ? p?.shield?.normal : null, parry: e.type !== 'shot_block', weapon: !shield });
        if (e.type === 'reflect') { fx.sprite(at, STAR, RANGED[e.ranged]?.color ?? '#ffffff', { size: 0.8, grow: 1.4, dur: 0.3 }); fx.ring(at, '#ffffff', { size: 0.1, grow: 7, dur: 0.32 }); }
        if (c) { if (shield) views[c].pulseShield(); views[c].flash(e.type === 'reflect' ? '#ffffff' : '#c7a35a', 0.14); }
      }
    }
  } else if (e.type === 'bleed') {
    // a fresh wound opens: a gush from it, and the drips come from that part from now on
    const J = poseOf(e.who)?.joints, c = col(e.who);
    blood.wound(c, e.zone);
    if (J) blood.spray(e.zone === 'head' ? J.neck : e.zone === 'legs' ? J.kneeL : e.zone === 'arms' ? J.elbowR : J.chest, e.fresh ? 14 : 8, null, 1.2);
  } else if (e.type === 'potion') {
    const p = poseOf(e.who), c = col(e.who), pc = POTIONS[e.potion]?.color ?? '#b8483a';
    if (p) burst(p.joints.head, pc, 18, 1.2);
    if (c) views[c].flash(pc, 0.3);
  }
  void m;
}

// event log (L)
const logPanel = document.getElementById('logpanel'), logBody = document.getElementById('lp-body');
function logLine(e) {
  if (!e.text || e.type === 'decision') return;
  const d = document.createElement('div');
  d.className = `lp-row t-${e.who === 'red' || e.who === 'blue' ? series.colorOf(e.who) : 'none'}`;
  d.textContent = `${e.t.toFixed(1).padStart(5)}  ${named(e.text)}`;
  logBody.appendChild(d);
  while (logBody.childElementCount > 120) logBody.firstChild.remove();
  logBody.scrollTop = logBody.scrollHeight;
}

// ---------------------------------------------------------------- show sequence
const S = { phase: 'intro', t: 0, banner: null, breakdown: null, practiced: practiceSec <= 0, roundStart: 0, paused: false, saved: null };
function go(phase) { S.phase = phase; S.t = 0; S.banner = null; S.breakdown = null; enter(phase); }
function enter(phase) {
  music.mode({ intro: 'calm', explain: 'calm', gear: 'calm', versus: 'build', countdown: 'build', fight: 'fight', practice: 'fight', roundend: 'calm', replay: 'calm', winner: 'finale' }[phase] ?? 'calm');
  if (phase === 'versus') status = series.mode === 'practice' ? 'Practice next: unscored, same gear' : series.n > 1 ? `Round ${series.n}: armor restored to full${series.swapped ? ', corners swapped' : ''}` : 'The scored duel';
  if (phase === 'intro') status = 'Episode opening';
  if (phase === 'explain') status = 'What the fighters can see and do';
  if (phase === 'gear') status = 'Each fighter picked its own gear from the same catalog and budget';
  if (phase === 'practice' || phase === 'fight') { S.roundStart = performance.now(); status = phase === 'practice' ? 'Practice: unscored, the score does not move' : `Round ${series.n} under way`; }
  if (phase === 'winner') { status = `${series.champion ? series.names[series.champion] + ' wins the match' : 'Drawn match'} · ${series.wins.red}–${series.wins.blue}`; saveSeries(); }
}
function afterRound() {
  if (series.over) return go('winner');
  series.nextRound(); setBanners(); resetView(); go('versus');
}

// Pick the round's key moment: the finishing blow if there was one, else the biggest swing in the fight.
function keyMoment(row) {
  const ev = row.replay.events ?? [];
  let best = null, bs = 0;
  const ko = ev.find((e) => e.type === 'ko' || e.type === 'dead');
  if (ko) { const h = [...ev].reverse().find((e) => e.type === 'hit' && e.tick <= ko.tick); if (h) return { e: h, label: 'Finishing blow' }; }
  for (const e of ev) {
    const s = e.type === 'hit' ? (e.damage ?? 0) / 8 + (e.counter ? 2 : 0) : e.type === 'knockdown' ? 6 : e.type === 'armor_break' ? 5 : e.type === 'shield_break' ? 5 : e.type === 'throw' ? 4 : e.type === 'parry' ? 2.5 : 0;
    if (s > bs) { bs = s; best = e; }
  }
  return best ? { e: best, label: best.type === 'armor_break' ? 'Armor gives way' : best.type === 'knockdown' ? 'Knockdown' : best.type === 'parry' ? 'The parry' : 'Biggest hit' } : null;
}
function breakdownText(row, km) {
  const e = km.e, dec = row.replay.decisions ?? [];
  const actor = e.type === 'hit' ? e.who : e.attacker ?? (e.who === 'red' ? 'blue' : 'red');
  const target = actor === 'red' ? 'blue' : 'red';
  const last = (who) => [...dec].reverse().find((d) => d.who === who && d.tick <= e.tick);
  const da = last(actor), dt_ = last(target);
  const why = (d, who) => (d ? `${nameOf(who)} ${((e.tick - d.tick) * DT).toFixed(1)} s earlier: “${d.intent}”${d.reason ? ` (${d.reason})` : ''}.` : '');
  return `${named(e.text)}. ${why(da, actor)} ${why(dt_, target)}`.replace(/\s+/g, ' ').trim();
}
function startReplay(row) {
  const km = keyMoment(row);
  if (!km) return false;
  // Rewinding re-simulates the round up to the key moment. Done in one go it blocked the page for seconds at
  // every round end (the stream froze "after a strike"), so it runs a few milliseconds per frame (seekReplay)
  // while the finished round stays on screen, and the replay only takes over once it has caught up.
  const sm = new Match({ replay: row.replay, rules });
  sm.replies = series.match.replies;
  replayPlan = { km, tick: km.e.tick, end: km.e.tick + 60, text: breakdownText(row, km), frozen: 0, label: `${km.label} · round ${row.n}`, row,
    seek: sm, seekTo: Math.max(0, km.e.tick - 150) };
  return true;
}
// returns true while still rewinding
function seekReplay(P, budgetMs = 7) {
  if (!P.seek) return false;
  const end = performance.now() + budgetMs, m = P.seek;
  while (m.world.tick < P.seekTo && performance.now() < end) if (!m.step()) { P.seekTo = m.world.tick; break; }
  if (m.world.tick < P.seekTo) return true;
  replayM = m; P.seek = null; resetView();
  return false;
}
function stopReplay() { replayM = null; replayPlan = null; resetView(); }

// one sim tick of whatever is live; returns false once that match is over
function stepOnce() {
  const m = cur();
  if (replayM) {
    // replays play recorded decisions so the side panels can explain them
    const tk = m.world.tick;
    m.decisions = replayPlan.row.replay.decisions.filter((d) => d.tick <= tk);
    for (const s of ['red', 'blue']) { const d = [...m.decisions].reverse().find((x) => x.who === s); m.agentNow[s] = d ? { intent: d.intent, reason: d.reason } : null; }
    if (tk >= replayPlan.end) return false;
  }
  const ok = m.step();
  const ev = m.world.events;
  while (evIdx < ev.length) onEvent(ev[evIdx++]);
  return ok;
}
function advanceSim(dt, speed) {
  acc += dt * speed;
  let alive = true, n = 0;
  while (acc >= DT && n < 40) {
    acc -= DT; n++;
    prev2 = prev; prev = now_;
    alive = stepOnce();
    now_ = capture(cur());
    spawnRagdolls();
    if (!alive) { acc = 0; break; }
    if (replayM && replayPlan && !replayPlan.frozen && cur().world.tick >= replayPlan.tick) { replayPlan.frozen = 1; acc = 0; break; }
  }
  return alive;
}

function tickShow(dt) {
  ragRate = S.paused ? 0 : simSpeed;
  if (S.paused) return;
  S.t += dt;
  const m = series.match, w = m.world;
  switch (S.phase) {
    case 'intro': if (S.t > D.intro) go('explain'); break;
    case 'explain': if (S.t > D.explain) go('gear'); break;
    case 'gear': if (S.t > D.gear) {
      if (!S.practiced) { series.beginPractice(practiceSec); resetView(); }
      go('versus');
    } break;
    case 'versus': if (S.t > D.versus) go('countdown'); break;
    case 'countdown': {
      const left = D.count - S.t;
      S.banner = left > D.count * 0.75 ? '3' : left > D.count * 0.5 ? '2' : left > D.count * 0.25 ? '1' : series.mode === 'practice' ? 'PRACTICE' : 'FIGHT';
      if (left <= 0) go(series.mode === 'practice' ? 'practice' : 'fight');
      break;
    }
    case 'practice': {
      advanceSim(dt, simSpeed);
      if (m.done) { series.endPractice(); S.practiced = true; resetView(); status = 'Practice over: nothing it did counts'; go('versus'); }
      else if (w.over) S.banner = 'PRACTICE OVER';
      break;
    }
    case 'fight': {
      if (impact.stop > 0) { impact.stop -= dt; ragRate = 0; }
      else if (impact.slow > 0) { impact.slow -= dt; ragRate = 0.3 * simSpeed; advanceSim(dt, 0.3 * simSpeed); }
      else advanceSim(dt, simSpeed);
      if (w.over) S.banner = w.winner ? `${nameOf(w.winner)}${w.endReason ? ' · ' + w.endReason : ''}` : 'DRAW';
      if (m.done) { series.recordRound(); go('roundend'); }
      break;
    }
    case 'roundend': {
      const row = series.rounds[series.rounds.length - 1];
      S.banner = `Round ${row.n} · ${row.winner ? series.names[row.winner] : 'draw'}`;
      status = `Between rounds: ${row.winner ? series.names[row.winner] + ' takes round ' + row.n : 'round ' + row.n + ' drawn'} (${row.reason ?? ''}) · ${series.wins.red}–${series.wins.blue}`;
      if (S.t > D.roundend) { if (startReplay(row)) go('replay'); else afterRound(); }
      break;
    }
    case 'replay': {
      const P = replayPlan;
      if (seekReplay(P)) { S.breakdown = { title: P.label, text: 'Rewinding to the key moment…', speed: 0 }; status = 'Rewinding to the key moment'; break; }
      const tk = cur().world.tick;
      let speed, title = P.label;
      if (P.frozen === 1) { speed = 0; P.frozenT = (P.frozenT ?? 0) + dt; if (P.frozenT > D.freeze) P.frozen = 2; }
      else speed = tk < P.tick - 40 ? 0.7 : tk < P.tick ? 0.25 : 0.4;
      S.breakdown = { title, text: P.text, speed };
      status = 'Replay of the key moment, with what each fighter had decided';
      ragRate = speed * simSpeed;
      const alive = speed > 0 ? advanceSim(dt, speed * simSpeed) : true;
      if (!alive || tk >= P.end) { stopReplay(); afterRound(); }
      break;
    }
    case 'winner':
      if (auto && S.t >= D.winner) nextEpisode();
      break;
  }
}

// Auto mode: on to the next episode (a fresh seed and matchup)
function nextEpisode() {
  if (S.leaving) return;
  S.leaving = true;
  const n = new URLSearchParams(location.search); n.delete('seed'); n.set('auto', '1');
  n.set('ep', String((+n.get('ep') || 1) + 1));
  location.replace(`${location.pathname}?${n}`);
}

function saveSeries() {
  if (S.saved) return;
  S.saved = 'saving';
  fetch('/api/replay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(series.toReplay()) })
    .then((r) => r.json()).then((j) => { S.saved = j.saved ?? 'saved'; toast(`Series replay saved: ${S.saved}`); })
    .catch(() => { S.saved = 'failed'; toast('Could not save the series replay (is npm run serve running?)'); });
}
const toastEl = document.getElementById('toast');
let toastT = 0;
function toast(t) { toastEl.textContent = t; toastEl.classList.add('show'); toastT = 4; }

// ---------------------------------------------------------------- feed + HUD
const hudEl = document.getElementById('hud');
const hud = clean ? null : new Hud(hudEl, { live: false });
let seq = 0, feedAcc = 0, postBusy = false, postN = 0;
function feedPhase() { return S.phase; }
function makeDoc() {
  const real = S.phase === 'fight' || S.phase === 'practice' ? (performance.now() - S.roundStart) / 1000 : null;
  const replay = replayPlan ? { label: replayPlan.label, round: replayPlan.row.n, tick: cur().world.tick } : null;
  return buildFeed({ series, match: cur(), phase: feedPhase(), seq: ++seq, wallTime: Date.now(), replay, vanity, episode, banner: S.banner, status, breakdown: S.breakdown, realTime: real, map: { id: arena.map, name: arena.mapName } });
}
// Which game window this is, for the overlay: the newest window opened owns the live feed, so a second
// window (or a test page) never makes the overlay flicker between two fights. "<opened ms>.<random>"
const PAGE_ID = `${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
function feedTick(dt) {
  feedAcc += dt;
  if (feedAcc < 0.05) return;
  feedAcc = 0;
  const doc = makeDoc();
  if (hud) hud.update(doc);
  window.__lastDoc = doc;
  if (!publish || postBusy || (postN++ & 1)) return;          // ~10 Hz to the server
  postBusy = true;
  fetch('/api/live', { method: 'POST', headers: { 'content-type': 'application/json', 'x-steel-duel-page': PAGE_ID }, body: JSON.stringify(doc) })
    .catch(() => {}).finally(() => { postBusy = false; });
}

// ---------------------------------------------------------------- camera: both fighters side-on, red on the left
const cam = { target: new THREE.Vector3(0, 1, 0), pos: camera.position.clone(), ang: Math.PI / 2, axis: 0 };
// the stone wall stands at radius + 0.65 with the crowd behind it: the camera stays inside, over the sand
const CAM_R = ARENA.radius + (MAPDEF.grim ? 3.4 : 0.1);   // the open wastes have no wall: the camera may stand back on the sand
// ---- the director: deliberate, held shots. The broadcast wide shot is the anchor; every other shot is a cut away
// from it and back (wide → over-the-shoulder → wide → low → wide → first person …), each held for seconds, never
// mid-shot jumps. Rider shots (shoulder, first person, chest, weapon) ride one fighter and are only cut to while
// that fighter is on its feet and the two are close; a knockdown or a finishing blow cuts straight back to wide so
// the fall (and the flying-back death) is seen whole. Cuts come from a small seeded stream of the view, never the
// sim's random numbers. ?cam=wide|shoulder|pov|chest|weapon|low|crane locks one shot; C cycles.
const SHOTS = {
  wide: { fov: 40, hold: [5, 8] },
  shoulder: { fov: 50, hold: [3.5, 5.5], w: 3, rider: true, label: 'Over the shoulder' },
  pov: { fov: 68, hold: [2.4, 3.4], w: 1.3, rider: true, label: 'First person' },
  chest: { fov: 64, hold: [2.4, 3.4], w: 1, rider: true, label: 'Chest cam' },
  weapon: { fov: 62, hold: [2.2, 3.0], w: 1, rider: true, label: 'Weapon cam' },
  low: { fov: 34, hold: [3, 4.5], w: 1.6, label: 'Low angle' },
  crane: { fov: 44, hold: [4, 6], w: 1.4, label: 'Crane' },
};
const CAM_MODES = ['director', ...Object.keys(SHOTS)];
const dirc = { mode: CAM_MODES.includes(q.get('cam')) ? q.get('cam') : 'director', shot: 'wide', who: 'red', t: 0, hold: 6, cut: false, rng: (seed ^ 0x2545f491) >>> 0, fov: 40 };
const drand = () => { dirc.rng = (Math.imul(dirc.rng, 1664525) + 1013904223) >>> 0; return dirc.rng / 4294967296; };
const lastPose = {};
function cutTo(shot, who = dirc.who) {
  if (dirc.shot === shot && dirc.who === who) return;
  dirc.shot = shot; dirc.who = who; dirc.t = 0; dirc.cut = true;
  const H = SHOTS[shot].hold; dirc.hold = H[0] + drand() * (H[1] - H[0]);
}
const upright = (c) => now_?.[c] && !isDown(now_[c].snap.state) && !rags[c];
function direct(dt, live) {
  dirc.t += dt;
  if (dirc.mode !== 'director') { if (dirc.shot !== dirc.mode || !SHOTS[dirc.mode].rider || upright(dirc.who)) cutTo(dirc.mode, upright(dirc.who) ? dirc.who : COLORS.find(upright) ?? dirc.who); if (SHOTS[dirc.shot].rider && !upright(dirc.who)) cutTo('wide'); return; }
  if (!live) { cutTo('wide'); return; }
  const both = COLORS.every(upright);
  if (SHOTS[dirc.shot].rider && !upright(dirc.who)) return cutTo('wide');
  if (dirc.t < dirc.hold) return;
  if (dirc.shot !== 'wide') return cutTo('wide');
  const R = now_.red.snap.pos, B = now_.blue.snap.pos, sep = Math.hypot(B[0] - R[0], B[2] - R[2]);
  const pool = Object.entries(SHOTS).filter(([k, d]) => k !== 'wide' && d.w && (!d.rider || (both && sep < 4.5)));
  let tot = pool.reduce((a, [, d]) => a + d.w, 0), x = drand() * tot, pick = pool[0][0];
  for (const [k, d] of pool) { x -= d.w; if (x <= 0) { pick = k; break; } }
  cutTo(pick, drand() < 0.5 ? 'red' : 'blue');
}
// big moments hand the director a cut back to the wide shot, held a little longer
function directorEvent(e) {
  // sound: one place for every match event (the viewer replays them in order, so sound stays in step with the blows)
  const mma = (id) => { const lo = cur().world?.fighters?.find((f) => f.id === id)?.loadout; return lo?.weapon === 'unarmed' && (lo.shield ?? 'none') === 'none'; };
  if (mma(e.who) && (e.type === 'hit' || e.type === 'punch')) sfx.mmaPunch();
  else if (mma(e.who) && ['kick', 'clinch', 'throw', 'choke'].includes(e.type)) sfx.mmaHeavy();
  else if (e.type === 'hit') { if (e.counter) sfx.parry(); else sfx.hit(e.damage); }
  else if (e.type === 'parry') sfx.parry();
  else if (e.type === 'block' || e.type === 'glance') { if (e.by === 'weapon') sfx.weaponClash(); else sfx.shieldBlock(); }
  else if (e.type === 'kick' || e.type === 'punch' || e.type === 'bash') sfx.kick();
  else if (['shove', 'throw'].includes(e.type)) sfx.whoosh(e.type === 'shove' ? 0.8 : 1);
  else if (e.type === 'knockdown') sfx.knockdown();
  else if (e.type === 'shield_break' || e.type === 'armor_break') sfx.shatter();
  else if (e.type === 'ko' || e.type === 'dead') sfx.ko();
  else if (e.type === 'shot') sfx.shot(e.ranged);
  else if (e.type === 'shot_hit') sfx.shotHit(e.ranged);
  else if (e.type === 'reflect') sfx.reflect();
  else if (e.type === 'shot_parry') sfx.parry();
  else if (e.type === 'shot_block') { if (e.by === 'weapon') sfx.weaponClash(); else sfx.shieldBlock(); }
  else if (e.type === 'shot_dodge') sfx.whoosh(1.3);
  // the score heats up with every blow that lands, most of all the heavy ones
  if (e.type === 'hit' || e.type === 'shot_hit') music.heat(Math.min(0.25, 0.06 + (e.damage ?? 8) * 0.008));
  else if (['knockdown', 'armor_break', 'shield_break'].includes(e.type)) music.heat(0.3);
  if (e.type === 'knockdown') sfx.dust();
  // impacts shake the camera: a solid hit a little, a knockdown more, the blow that ends it most of all
  if (e.type === 'hit') kick(Math.min(0.22, 0.05 + (e.damage ?? 10) * 0.005));
  else if (['kick', 'punch', 'bash', 'shove', 'throw'].includes(e.type)) kick(0.08);
  else if (e.type === 'knockdown') kick(0.25);
  else if (e.type === 'armor_break' || e.type === 'shield_break') kick(1, 1);   // armour giving way shakes the whole screen hard
  else if (e.type === 'ko' || e.type === 'dead') kick(0.5);
  if (S.phase === 'fight') {
    if (e.type === 'hit' && (e.damage ?? 0) >= 14) { impact.stop = Math.max(impact.stop, Math.min(0.11, 0.04 + e.damage * 0.002)); post.punch(Math.min(1, e.damage / 30)); }
    else if (e.type === 'hit') post.punch(0.15);
    else if (e.type === 'armor_break' || e.type === 'shield_break') { impact.stop = 0.12; post.punch(1); }
    else if (e.type === 'knockdown') post.punch(0.5);
    else if (e.type === 'ko' || e.type === 'dead') { impact.stop = 0.16; impact.slow = 1.4; post.punch(1.2); post.flash(e.type === 'dead' ? 1 : 0.5); }
  }
  // sand and dust kicked up where a body hits the ground or a heavy blow lands
  if (['knockdown', 'ko', 'dead', 'throw'].includes(e.type) || (e.type === 'hit' && (e.damage ?? 0) >= 14)) {
    const c = series.colorOf(e.target ?? e.who), P = c && now_?.[c]?.snap?.pos;
    if (P) dustBurst([P[0], 0.05, P[2]], e.type === 'hit' ? 18 : 46, e.type === 'hit' ? 1.6 : 2.8);
  }
  if (dirc.mode !== 'director') return;
  if (['knockdown', 'ko', 'dead'].includes(e.type)) { cutTo('wide'); dirc.hold = 7; }
}

const _v = (a) => new THREE.Vector3(a[0], a[1], a[2]);
function shotGoal(shot, who, time) {
  const me = now_[who], op = now_[who === 'red' ? 'blue' : 'red'];
  const P = me.snap.pos, O = op.snap.pos;
  let fx = O[0] - P[0], fz = O[2] - P[2]; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const rx = -fz, rz = fx;                                     // screen-right when looking along f
  const J = (lastPose[who] ?? me.pose)?.joints, JO = (lastPose[who === 'red' ? 'blue' : 'red'] ?? op.pose)?.joints;
  const oc = JO ? _v(JO.chest) : new THREE.Vector3(O[0], 1.25, O[2]), oh = JO ? _v(JO.head) : new THREE.Vector3(O[0], 1.6, O[2]);
  if (shot === 'shoulder') return [new THREE.Vector3(P[0] - fx * 1.35 + rx * 0.55, 1.78, P[2] - fz * 1.35 + rz * 0.55), oc.clone().add(new THREE.Vector3(0, 0.1, 0))];
  if (shot === 'pov' && J) return [_v(J.head).add(new THREE.Vector3(fx * 0.2 + rx * 0.05, 0.03, fz * 0.2 + rz * 0.05)), oh.clone().add(new THREE.Vector3(0, -0.2, 0))];
  if (shot === 'chest' && J) return [_v(J.chest).add(new THREE.Vector3(fx * 0.3 + rx * 0.06, -0.04, fz * 0.3 + rz * 0.06)), oc.clone().add(new THREE.Vector3(0, 0.22, 0))];
  if (shot === 'weapon') {
    const ws = (lastPose[who] ?? me.pose)?.weapon;
    if (ws?.a && ws?.b) {
      const g = _v(ws.grip ?? ws.a), d = _v(ws.b).sub(_v(ws.a)).normalize();
      const pos = g.clone().addScaledVector(d, 0.18).add(new THREE.Vector3(-fx * 0.25 + rx * 0.18, 0.16, -fz * 0.25 + rz * 0.18));
      return [pos, _v(ws.b).lerp(oc, 0.6)];
    }
  }
  const mid = new THREE.Vector3((P[0] + O[0]) / 2, 0, (P[2] + O[2]) / 2);
  const sx = Math.cos(cam.ang), sz = Math.sin(cam.ang);       // the wide shot's side of the line: keeps red on the left
  if (shot === 'low') {
    // from the wide shot's side if there is room before the wall, else from the open side; no room either way → no low shot
    for (const sgn of [1, -1]) {
      const p = new THREE.Vector3(mid.x + sgn * (sx * 3.1 - sz * 0.9), 0.32, mid.z + sgn * (sz * 3.1 + sx * 0.9));
      if (Math.hypot(p.x, p.z) < CAM_R - 0.6) return [p, mid.clone().setY(1.3)];
    }
    return null;
  }
  if (shot === 'crane') {
    const a = cam.ang + 0.5 * Math.sin(time * 0.05) + dirc.t * 0.06;
    return [new THREE.Vector3(Math.cos(a) * (CAM_R - 0.4), 6.8, Math.sin(a) * (CAM_R - 0.4)), mid.clone().setY(0.6)];
  }
  return null;
}

// ---- camera clearance and shake (view only)
const CLEAR_R = 0.36, _cp = new THREE.Vector3(), _ca = new THREE.Vector3(), _cb = new THREE.Vector3();
function pushFrom(pos, c, r) {                       // move pos out of a sphere (c, r) along the line from its centre
  const d = pos.distanceTo(c); if (d >= r) return false;
  if (d < 1e-4) pos.y += r; else pos.sub(c).multiplyScalar(r / d).add(c);
  return true;
}
function keepClear(pos, skip) {
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const c of COLORS) {
      if (c === skip) continue;
      const P = lastPose[c] ?? now_?.[c]?.pose; if (!P?.joints) continue;
      const Js = Object.values(P.joints).filter((j) => Array.isArray(j) && j.length === 3);
      for (const j of Js) moved = pushFrom(pos, _cp.fromArray(j), CLEAR_R) || moved;
      // bones between neighbouring joints, so the camera cannot slip between a knee and an ankle
      for (const [a, b] of [['head', 'chest'], ['chest', 'pelvis']]) if (P.joints[a] && P.joints[b]) moved = pushFrom(pos, _cp.fromArray(P.joints[a]).lerp(_ca.fromArray(P.joints[b]), 0.5), CLEAR_R + 0.05) || moved;
      const w = P.weapon; if (w?.a && w?.b) {
        _ca.fromArray(w.a); _cb.fromArray(w.b);
        const ab = _cb.clone().sub(_ca), t = Math.max(0, Math.min(1, pos.clone().sub(_ca).dot(ab) / Math.max(1e-6, ab.lengthSq())));
        moved = pushFrom(pos, _ca.clone().addScaledVector(ab, t), 0.2) || moved;
      }
      const sh = P.shield; if (sh?.center) moved = pushFrom(pos, _cp.fromArray(sh.center), (sh.radius ?? 0.3) + 0.15) || moved;
    }
    if (!moved) break;
  }
}
// shake: kick(amount) on an impact; it rings down over about half a second of real time
function kick(a, cap = 0.5) { cam.shake = Math.min(cap, Math.max(cam.shake ?? 0, a)); }
function shakeCamera(dt) {
  const a = cam.shake ?? 0; if (a < 0.002) { cam.shake = 0; cam.roll = 0; return; }
  const t = performance.now() / 1000;
  camera.position.x += Math.sin(t * 61) * a * 0.12; camera.position.y += Math.sin(t * 47 + 1) * a * 0.1; camera.position.z += Math.cos(t * 53) * a * 0.12;
  cam.roll = Math.sin(t * 39) * a * 0.06;
  cam.shake = a * Math.exp(-dt * (replayM ? 2.2 : 6));   // rings longer in a slowed replay, in step with the slow motion
}

function updateCamera(dt, time) {
  const carded = ['intro', 'explain', 'gear', 'winner'].includes(S.phase);
  const live = !carded && !!now_ && ['fight', 'practice'].includes(S.phase) && !replayM;
  if (!carded && now_) direct(dt, live || dirc.mode !== 'director');
  let goalPos, goalTarget, fov = 40, tight = false;
  if (carded || !now_) {
    cam.ang += dt * 0.08;
    goalTarget = new THREE.Vector3(0, 0.9, 0);
    goalPos = new THREE.Vector3(Math.cos(cam.ang) * CAM_R, MAPDEF.grim ? 1.9 : 3.4, Math.sin(cam.ang) * CAM_R);
  } else {
    // now_ is keyed by competitor colour: red competitor and blue competitor
    const R = now_.red.snap.pos, B = now_.blue.snap.pos;
    const mid = [(R[0] + B[0]) / 2, (R[2] + B[2]) / 2], dx = B[0] - R[0], dz = B[2] - R[2], sep = Math.hypot(dx, dz);
    if (sep > 0.5) cam.axis = Math.atan2(dz, dx);
    // camera looks along v = -(cos ang, sin ang); screen-right is v × up = (sin ang, -cos ang) in (x, z).
    // ang = axis + π/2 makes screen-right point along red→blue, so red stands on screen-left.
    let want = cam.axis + Math.PI / 2 + 0.22 * Math.sin(time * 0.07);
    let d = want - cam.ang; d = Math.atan2(Math.sin(d), Math.cos(d));
    cam.ang += Math.sign(d) * Math.min(Math.abs(d), dt * 0.7);
    const dist = Math.min(8.2, Math.max(4.8, sep * 1.25 + 3.6)), h = MAPDEF.grim ? 1.3 + sep * 0.07 : 2.1 + sep * 0.14;   // the wastes shoot low, so the sky and the far dunes sit behind the fight
    goalTarget = new THREE.Vector3(mid[0], MAPDEF.grim ? 1.2 : 1.0, mid[1]);
    goalPos = new THREE.Vector3(mid[0] + Math.cos(cam.ang) * dist, h, mid[1] + Math.sin(cam.ang) * dist);
    const rh = Math.hypot(goalPos.x, goalPos.z);
    if (rh > CAM_R) {
      // the wall is in the way: slide around it to the nearest spot that still stands back from the fight, rather
      // than squashing in on top of the fighters (which looked straight down on them)
      let best = null, bs = Infinity;
      for (let i = 0; i < 180; i++) {
        const a = (i / 180) * Math.PI * 2, x = Math.cos(a) * CAM_R, z = Math.sin(a) * CAM_R, dm = Math.hypot(x - mid[0], z - mid[1]);
        const sc = Math.hypot(x - goalPos.x, z - goalPos.z) + (dm < dist * 0.8 ? (dist * 0.8 - dm) * 5 : 0);
        if (sc < bs) { bs = sc; best = [x, z]; }
      }
      goalPos.x = best[0]; goalPos.z = best[1]; goalPos.y += 0.4;
    }
    const g = dirc.shot !== 'wide' && shotGoal(dirc.shot, dirc.who, time);
    if (g) { [goalPos, goalTarget] = g; fov = SHOTS[dirc.shot].fov; tight = !!SHOTS[dirc.shot].rider; }
    else if (dirc.shot !== 'wide') dirc.shot = 'wide';
  }
  if (dirc.cut) { cam.pos.copy(goalPos); cam.target.copy(goalTarget); dirc.fov = fov; dirc.cut = false; }   // a cut is a clean cut
  const k = 1 - Math.exp(-dt * (tight ? 9 : 2.2));
  if (tight) cam.pos.lerp(goalPos, k);
  else {
    // travel round the arena, not across it: ease angle, radius and height about the centre, so a camera sliding
    // along the wall swings round the outside instead of cutting a chord through the fighters
    const a0 = Math.atan2(cam.pos.z, cam.pos.x), a1 = Math.atan2(goalPos.z, goalPos.x);
    let da = a1 - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
    const r0 = Math.hypot(cam.pos.x, cam.pos.z), r1 = Math.hypot(goalPos.x, goalPos.z), a = a0 + da * k, r = r0 + (r1 - r0) * k;
    cam.pos.set(Math.cos(a) * r, cam.pos.y + (goalPos.y - cam.pos.y) * k, Math.sin(a) * r);
  } cam.target.lerp(goalTarget, tight ? 1 - Math.exp(-dt * 7) : k);
  if (Math.abs(dirc.fov - fov) > 0.01) { dirc.fov += (fov - dirc.fov) * Math.min(1, dt * 6); }
  if (camera.fov !== dirc.fov) { camera.fov = dirc.fov; camera.updateProjectionMatrix(); }
  if (!carded && now_) {
    // never inside the wall, never inside a fighter: push the camera around whatever body, shield or blade it would
    // clip (a rider shot ignores its own fighter, whose eyes or chest or blade it is riding)
    const rh2 = Math.hypot(cam.pos.x, cam.pos.z); if (rh2 > CAM_R && cam.pos.y < 2.6) { cam.pos.x *= CAM_R / rh2; cam.pos.z *= CAM_R / rh2; }
    keepClear(cam.pos, SHOTS[dirc.shot].rider && dirc.shot !== 'shoulder' ? dirc.who : null);
  }
  camera.position.copy(cam.pos);
  shakeCamera(dt);
  camera.lookAt(cam.target);
  if (cam.roll) camera.rotateZ(cam.roll);
  // a rider shot hides its own fighter's name tag, and first person hides its own head and helmet
  for (const c of COLORS) {
    const v = views[c]; if (!v) continue;
    const mine = SHOTS[dirc.shot].rider && dirc.who === c && !carded;
    v.label.visible = !mine;
    const pov = mine && (dirc.shot === 'pov' || dirc.shot === 'chest');
    if (v.head) v.head.visible = !pov; if (v.helm) v.helm.visible = !pov;
    if (v.shieldGrp && mine && dirc.shot === 'pov') v.shieldGrp.visible = false;   // its own shield would fill the frame (apply() re-shows it each frame)
  }
}

// ---------------------------------------------------------------- loop
// The two floating name tags never overlap on screen: when the fighters stand close (or one is behind the
// other) the tags slide apart sideways, left tag left, right tag right. View only; FighterView.apply puts
// each tag back over its head every frame, so nothing accumulates.
const LABEL_HALF = [0.65, 0.1625], LABEL_GAP = 0.02;   // sprite half-size in metres; gap in NDC
const _lw = [new THREE.Vector3(), new THREE.Vector3()], _lfwd = new THREE.Vector3(), _lright = new THREE.Vector3();
function separateLabels() {
  const tags = COLORS.map((c) => views[c]?.label);
  if (tags.some((t) => !t || !t.visible)) return;
  camera.updateMatrixWorld();
  camera.getWorldDirection(_lfwd); _lright.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), asp = camera.aspect;
  const m = tags.map((t, i) => {
    t.getWorldPosition(_lw[i]);
    const depth = _lw[i].clone().sub(camera.position).dot(_lfwd);
    const n = _lw[i].clone().project(camera);
    return { depth, x: n.x, y: n.y, hw: LABEL_HALF[0] / (depth * tanH * asp), hh: LABEL_HALF[1] / (depth * tanH) };
  });
  if (m.some((q) => q.depth <= 0.1)) return;
  const [a, b] = m;
  if (Math.abs(a.y - b.y) >= a.hh + b.hh) return;
  const need = a.hw + b.hw + LABEL_GAP - Math.abs(a.x - b.x);
  if (need <= 0) return;
  const leftFirst = a.x < b.x || (a.x === b.x && COLORS[0] === 'red');
  tags.forEach((t, i) => {
    const q = m[i], dir = (i === 0) === leftFirst ? -1 : 1;
    const world = _lw[i].clone().addScaledVector(_lright, dir * (need / 2) * q.depth * tanH * asp);
    t.position.copy(t.parent ? t.parent.worldToLocal(world) : world);
  });
}

let last = performance.now(), clock = 0, frameErrs = 0, lastErr = 0;
// The show must not stop on its own. An error in one frame used to kill the requestAnimationFrame loop for good
// (the picture froze and Auto never reached the next episode); now the loop always reschedules, and in Auto a
// frame that keeps failing for 5 s skips to the next episode. Chrome also stops animation frames for a hidden or
// minimised window, so a timer drives the show whenever frames have stalled for more than a quarter second.
function frame(t) {
  requestAnimationFrame(frame);
  runFrame(t);
}
function runFrame(t) {
  try { frameBody(t); frameErrs = 0; }
  catch (err) {
    const now = performance.now();
    if (!frameErrs || now - lastErr > 2000) console.error('frame error', err);
    if (!frameErrs) frameErrs = now;
    lastErr = now;
    if (auto && now - frameErrs > 5000) nextEpisode();
  }
}
setInterval(() => { const now = performance.now(); if (now - last > 250) runFrame(now); }, 100);
// A lost WebGL context (another GPU-heavy app, a driver reset) leaves a dead picture that never comes back by
// itself. Reload the page so it gets a fresh context: Auto resumes at the same episode, a menu match restarts.
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  console.error('WebGL context lost: reloading');
  setTimeout(() => location.replace(location.href), 1500);
});
// Auto watchdog: a phase that outlives any sane length (say a fight that never ends) moves on to the next episode
setInterval(() => {
  if (!auto || S.paused) return;
  const limit = { fight: 900 / simSpeed + 120, practice: 600 / simSpeed, replay: 120, winner: (D.winner ?? 12) + 60 }[S.phase] ?? 180;
  if (S.t > limit) { console.error(`auto watchdog: stuck in ${S.phase} for ${S.t | 0}s`); nextEpisode(); }
}, 5000);
function frameBody(t) {
  const dt = Math.min(0.1, Math.max(0, (t - last) / 1000)); last = t; clock += dt;
  if (cur() !== lastMatch) resetView();
  tickShow(dt);
  stepRagdolls(dt);
  const alpha = Math.max(0, Math.min(1, acc / DT));
  for (const c of COLORS) {
    const p = flowPose(c, poseFor(c, alpha), replayPlan?.frozen === 1 ? 0 : dt * ragRate);
    lastPose[c] = p;
    views[c].apply(p, now_[c].snap, clock, dt);
  }
  if (colGrp.visible) drawColliders(COLORS.map((c) => now_[c].pose && { ...now_[c].pose, strike: WEAPONS[now_[c].snap.loadout.weapon]?.strike }));
  shots.sync(cur().world.projectiles, alpha, dt);
  updateSparks(dt);
  updateDust(dt * Math.max(ragRate, 0.25));
  blood.update(dt * ragRate, COLORS.map((c) => ({ id: c, rate: now_[c].snap.state === 'dead' ? 0 : now_[c].snap.bleeding ?? 0, joints: lastPose[c]?.joints })));
  for (const c of COLORS) fx.trail(c, lastPose[c], now_[c].snap, WEAPONS[now_[c].snap.loadout.weapon]?.strike, trailColor(now_[c].snap.loadout));
  fx.update(dt, camera);
  debris.update(dt * ragRate);
  arena.update(clock, dt);
  updateCamera(dt, clock);
  separateLabels();
  feedTick(dt);
  if (toastT > 0 && (toastT -= dt) <= 0) toastEl.classList.remove('show');
  post.render(dt);
}
requestAnimationFrame(frame);

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === ' ') { S.paused = !S.paused; toast(S.paused ? 'Paused' : 'Running'); e.preventDefault(); }
  else if (k === 'd') { colGrp.visible = !colGrp.visible; toast(colGrp.visible ? 'Colliders on' : 'Colliders off'); }
  else if (k === 'l') logPanel.classList.toggle('hidden');
  else if (k === 'h') document.body.classList.toggle('nohud');
  else if (k === 'm') toast(isMuted() ? 'Sound off' : 'Sound on');   // sound.js toggles it; this only says so
  else if (k === 'c') { dirc.mode = CAM_MODES[(CAM_MODES.indexOf(dirc.mode) + 1) % CAM_MODES.length]; toast(dirc.mode === 'director' ? 'Camera: director' : `Camera: ${SHOTS[dirc.mode].label ?? 'wide'} (locked)`); }
  else if (k === 'escape') location.href = '/web/menu.html';
  else if (k === 'n') { if (['intro', 'explain', 'gear', 'versus', 'countdown', 'roundend'].includes(S.phase)) S.t = 1e6; }
});

window.__sd = { series, S, cur, D, cam, camera, views, blood, debris, kick, dirc, scene, renderer, lastPose, get rags() { return rags; }, get doc() { return window.__lastDoc; } };
