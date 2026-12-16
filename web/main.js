import { hosted, listCharacters, saveReplay } from './storage.js';
import { makeRng } from '../src/sim/rng.js';
import { COUNTRIES } from '../src/sim/countries.js';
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
import { scenarioFrom, randomMatchup, cornersFromParams, AI_IDS } from '../src/sim/custom.js';
import { setActivePicks, cornerColors } from '../src/sim/roster.js';
import { DT, ARENA } from '../src/sim/world.js';
import { computePose } from '../src/sim/pose.js';
import { WEAPONS, ELEMENTS } from '../src/sim/catalog.js';
import { POTIONS } from '../src/sim/potions.js';
import { buildFeed } from '../src/sim/feed.js';
import { skinFor } from '../src/sim/vanity.js';
import { buildArena, skyEnvironment } from './arena.js';
import { mapFor, MAPS } from './maps.js';
import { makePost } from './post.js';
import { Heft } from './heft.js';
import { Flow } from './flow.js';
import { loadKenshi, blendKenshi, pickMotion } from './kenshi-motion.js';
import { Gore, cutFor, CUTS, restOf } from './gore.js';
import { FighterView, lerpPose, MATERIAL_LOOK } from './fighter.js';
import { CombatFX, GLOW, STAR } from './fx.js';
import { SPARK } from './dot.js';
import { stand, steady } from './stand.js';
import { shapeKitGuard } from './kit-stance.js';
import { setSkillTable } from '../src/sim/skills.js';
import { Spectacle } from './spectacle.js';
import { loadWorkshopArmor } from './workshop-armor.js';
import { ShotView, SHOT_IMPACT } from './shots.js';
import { BloodFX } from './blood.js';
import { Remains } from './remains.js';
import { SpellFX } from './spellfx.js';
import { ArmorDebris } from './debris.js';
import { RANGED } from '../src/sim/catalog.js';
import { Ragdoll, mixPose } from './ragdoll.js';
import { Hud } from './hud.js';
import { sfx, isMuted, music, resumeSound, onSoundState } from './sound.js';
import { ImpactDust, meleeImpact } from './impact.js';
import { SOULS, HDR } from './look.js';
import { photoSky } from './pbr.js';

const q = new URLSearchParams(location.search);
const num = (k, d) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : d);
// Auto mode (?auto=1): a fresh random matchup every episode, both AIs pick their own gear, and the next
// episode starts by itself a few seconds after the winner card. No input needed; Esc returns to the menu.
const customBouts = q.get('custom') === '1';
const auto = customBouts || q.get('auto') === '1';
const seed = (q.has('seed') && Number.isFinite(+q.get('seed')) ? +q.get('seed') : auto ? (Math.random() * 2 ** 31) | 0 : 7) >>> 0;
// Menu picks (?red={json}&blue={json}) or an Auto roll become a run-time scenario; replays carry its definition.
// Each AI's colour/flag/stance picks: the server's data/picks.json merged over the defaults (roster.js).
if (!hosted) try { const r = await fetch('/api/picks', { cache: 'no-store' }); if (r.ok) setActivePicks((await r.json()).picks ?? {}); } catch { /* defaults */ }
// Gauntlet (Auto): the winner stays on. ?king=<ai> keeps last episode's champion in the red corner against a
// fresh challenger; ?streak counts the defences. A draw, or GAUNTLET_MAX defences, opens the field again.
const GAUNTLET_MAX = 7;
const king = auto && !customBouts && AI_IDS.includes(q.get('king')) ? q.get('king') : null;
function gauntletMatchup(s0) {
  for (let i = 0; i < 400; i++) {
    const m = randomMatchup((s0 + i * 7919) >>> 0);
    if (m.red.ai === king) return m;
    if (m.blue.ai === king) return { red: m.blue, blue: m.red };
  }
  return randomMatchup(s0);
}
async function drawCustomPair() {
  let error = 'load';
  try {
    const characters = await listCharacters();
    if (Array.isArray(characters)) {
      const roster = Array.from(new Map(characters.filter(c => c?.id).map(c => [c.id, c])).values());
      if (roster.length >= 2) {
        const random = makeRng(seed);
        const red = random.pick(roster);
        const blue = random.pick(roster.filter(character => character.id !== red.id));
        return { red, blue };
      }
      error = 'roster';
    }
  } catch { /* The creator can show the failure and allow a retry. */ }
  location.replace(`creator.html?customError=${error}`);
  return new Promise(() => {});
}
const corners = customBouts ? await drawCustomPair()
  : auto ? (king ? gauntletMatchup(seed) : randomMatchup(seed)) : cornersFromParams(q);
const scenario = customBouts && corners
  ? registerScenario('custom-characters', {
      title: `${corners.red.name} vs ${corners.blue.name} · custom characters`, custom: true, customCharacters: true, maxTime: 600,
      red: { name: corners.red.name, kind: 'custom', personality: corners.red.style, identity: { color: '#a84641', flag: Object.hasOwn(COUNTRIES, corners.red.country) ? corners.red.country : null, hair: corners.red.hair, empire: corners.red.empire, characterId: corners.red.id, maker: 'Custom fighter' },
        constraints: { force: { weapon: corners.red.weapon, shield: corners.red.shield, ancestry: corners.red.race, armor: corners.red.armor, blade: corners.red.material, shieldMat: corners.red.shieldMat, spells: [corners.red.spell] } } },
      blue: { name: corners.blue.name, kind: 'custom', personality: corners.blue.style, identity: { color: '#4684ad', flag: Object.hasOwn(COUNTRIES, corners.blue.country) ? corners.blue.country : null, hair: corners.blue.hair, empire: corners.blue.empire, characterId: corners.blue.id, maker: 'Custom fighter' },
        constraints: { force: { weapon: corners.blue.weapon, shield: corners.blue.shield, ancestry: corners.blue.race, armor: corners.blue.armor, blade: corners.blue.material, shieldMat: corners.blue.shieldMat, spells: [corners.blue.spell] } } },
    })
  : corners ? registerScenario('custom-menu', scenarioFrom(corners))
  : SCENARIOS[q.get('scenario')] ? q.get('scenario') : DEFAULT_SCENARIO;
const bestOf = Math.max(1, Math.round(num('bestOf', num('rounds', 3))));
const practiceSec = Math.max(0, num('practice', 10));
const simSpeed = Math.max(0.1, num('speed', 1));
const clean = q.get('clean') === '1', publish = !hosted && q.get('publish') !== '0', fast = q.get('fast') === '1';
document.body.classList.toggle('clean', clean);
document.body.classList.toggle('full', q.get('full') === '1');
if (auto) { const b = document.getElementById('autobadge'); b.textContent = `${customBouts ? 'CUSTOM AUTO' : 'AUTO'} · EP ${+q.get('ep') || 1}${king ? ` · GAUNTLET ${+q.get('streak') || 1}` : ''}`; b.classList.remove('hidden'); }

// Card and pause lengths, in seconds. Short on purpose: the fight is the show.
const D = fast
  ? { intro: 0.6, explain: 0.6, gear: 0.6, versus: 0.4, count: 0.4, roundend: 0.5, freeze: 0.4, winner: 1e9 }
  : { intro: 5, explain: 9, gear: 9, versus: 2.6, count: 2.4, roundend: 4.2, freeze: 2.8, winner: 1e9 };
if (auto) D.winner = num('next', fast ? 2 : 12);   // seconds on the winner card before the next Auto episode

// ---------------------------------------------------------------- series
// Shields wear and break by default (blocks cost the shield, not stamina); ?shieldBreak=0 turns it off and says so
const shieldBreak = q.get('shieldBreak') !== '0';
// each AI's lasting skill growth (src/sim/skills.js), loaded before the agents are built so it shapes this series
if (!hosted) try { const r = await fetch('/api/skills', { cache: 'no-store' }); if (r.ok) setSkillTable(await r.json()); } catch { /* none yet */ }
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
renderer.localClippingEnabled = true;   // severing finishers clip meshes at the cut (gore.js)
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
// image-based light: a soft studio room baked once into a prefiltered env map, so metal armour and blades reflect
// something instead of flat black, and skin picks up gentle fill. One-off cost at load; nothing per frame.
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.32; pm.dispose(); }
const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
camera.position.set(0, 3.4, ARENA.radius + 0.1); camera.lookAt(0, 0.9, 0);   // where the card orbit starts, inside the wall
// souls (default, look.js): heavier, more painful impacts, a cold drained grade; barrow only by ?map=barrow
const mapId = mapFor(q.get('map'), seed);           // cosmetic only: the sim never sees the map
// SOULS / HDR are on by default now (look.js; ?classic=1 undoes the lot)
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const arena = buildArena(scene, { radius: ARENA.radius, map: mapId, hdr: HDR, reducedWeather: reducedMotion.matches });
const MAPDEF = MAPS[mapId] ?? MAPS.coliseum;
if (HDR) { skyEnvironment(renderer, scene, mapId); renderer.toneMappingExposure = MAPDEF.hdr?.exposure ?? 1.24; }
if (SOULS && HDR) photoSky(renderer, scene, mapId, arena.sky, { env: MAPDEF.hdr?.env ?? 0.95 });   // photographed sky + its reflections (pbr.js)
if (SOULS && !HDR) renderer.toneMappingExposure *= 0.95;
const post = makePost(renderer, scene, camera, { enabled: q.get('fx') !== '0', grim: !!MAPDEF.grim, ao: HDR, souls: SOULS, grade: q.get('grade') ?? 'lands' });
// weight on impact (view only): a heavy blow freezes the picture for a few frames (hitstop), a finishing blow
// drops the fight into slow motion for a beat, and both kick the lens
const impact = { stop: 0, slow: 0, catchPose: false };
const cameraImpulse = { time: 0, power: 0, direction: null };
const heft = new Heft();                             // whole-body windups and recoil, view only (heft.js)
function resize() {
  const r = stage.getBoundingClientRect();
  renderer.setSize(Math.max(1, r.width), Math.max(1, r.height), false);
  post?.setSize(Math.max(1, r.width), Math.max(1, r.height));
  camera.aspect = Math.max(1, r.width) / Math.max(1, r.height); camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const workshopLoaded = q.get('armor') === 'workshop' && await loadWorkshopArmor();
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
const sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.07, map: SPARK, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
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

const dust = new ImpactDust(scene, MAPDEF.floor.base, vfxRng);
const dustBurst = (at, count, speed, direction) => dust.burst(at, count, speed, direction);

// slash trails, hit flashes, block rings, parry stars and weapon clashes (fx.js)
const fx = new CombatFX(scene);
const spectacle = new Spectacle(scene, fx, vfxRng);
const floorSlam = {};
const brokenHelm = {};
const debris = new ArmorDebris(scene);
// arrows, bolts, bullets and spells in flight (shots.js)
const shots = new ShotView(scene, burst);
// blood: sprays from wounds, drips while bleeding, splats on the sand (blood.js)
const blood = new BloodFX(scene, vfxRng);
// ?remains=1: the fallen and their blood stay on the floor for the rest of the match (remains.js; view only)
const remains = q.get('remains') === '1' ? new Remains(scene, blood) : null;
// ?spells=er: ice spikes out of the floor, billowing fire, lightning from the clouds with a scorch (spellfx.js; view only)
const spellfx = q.get('spells') === 'er' || (SOULS && q.get('spells') !== 'base')
  ? new SpellFX(scene, vfxRng) : null;
const gore = new Gore(scene, (c) => new FighterView({ side: c, name: series.names[c], kind: series.kinds[c], fallbackFor: series.fallbackFor[c], loadout: LO[c], identity: IDS[c] ?? null, shades: SHADES[c] ?? null }), blood);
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
const shieldRecoil = {};
const swungSeq = {};
function resetView() {
  heft.reset();
  dust.clear();
  impact.stop = impact.slow = 0;
  impact.catchPose = false;
  cameraImpulse.power = 0;
  cameraImpulse.direction = null;
  for (const c of COLORS) {
    delete shieldRecoil[c];
    delete floorSlam[c];
    delete swungSeq[c];
    if (views[c]) views[c].stain = 0;
    flow.reset(c);
    classicFlow[c] = null;
  }
  spellfx?.clear();
  gore.clear();
  spectacle.reset();
  shots?.clear();
  blood?.clear();
  debris?.clear();
  prev = prev2 = now_ = capture(cur());
  acc = 0;
  evIdx = cur().world.events.length;
  lastMatch = cur();
  for (const c of COLORS) {
    brokenHelm[c] = (now_[c]?.snap?.armorCondition?.head ?? 1) <= .001;
    if (views[c]) views[c].helmetShattered = brokenHelm[c];
  }
  rags = ragsOf(cur());
  spawnRagdolls();
}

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
// A blade's finishing blow cuts the body apart where it landed (view only, see gore.js): the body's ragdoll is
// copied, and each copy treats the other's side of the cut as ghosts.
const SEVER = q.get('gore') !== '0';   // severing finishers stay on (user: gore in, censorship out); ?gore=0 turns them off
function severIf(c, body, blow) {
  if (!SEVER) return;
  const o = COLORS.find((x) => x !== c);
  const key = cutFor(blow, now_[o]?.snap?.loadout?.weapon, cur().world.tick);
  if (!key) return;
  const cut = CUTS[key];
  const piece = Object.assign(Object.create(Object.getPrototypeOf(body)), structuredClone({ ...body }));
  body.sever(cut.piece);
  const dmg = blow.damage ?? 14;
  piece.sever(restOf(cut.piece), { dir: blow.dir, power: Math.min(6, 2.4 + dmg * 0.06), up: key === 'head' ? 4.2 : key === 'waist' ? 1.6 : 3.0 });
  (rags.cut ??= {})[c] = { key, rag: piece };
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
      if (st === 'dead' && r.kind !== 'dead') { r.kind = 'dead'; r.release(); if (blow) { r.launch(blow, true); severIf(c, r, blow); } }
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
    if (st === 'dead') { rags[c].launch(blow); severIf(c, rags[c], blow); }   // a defeat flies back from the impact; a knockdown just falls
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
    rags.cut?.[c]?.rag.advance(dt * ragRate, obstacles, null);
  }
}
function poseFor(c, alpha) {
  if (rags[c]) return rags[c].pose();
  const p = lerpPose(prev?.[c]?.pose, now_[c].pose, alpha), u = rags.up[c];
  if (!u) return p;
  return mixPose(u.from, p, ease(u.t / GETUP), now_[c].snap.yaw);
}
// Flow (flow.js): the drawn body follows the hefted pose through a critically damped spring, so a change of state
// blends with continuous velocity instead of snapping between ticks. Ragdolls and get-ups bypass it. View only.
const modernMotion = q.get('motion') === 'modern' || (!q.has('motion') && q.get('classic') !== '1');
const FLOW_TAU = 0.045, FLOW_SNAP = 0.9;              // seconds; a jump bigger than this (metres) is a cut, not motion
const classicFlow = { red: null, blue: null };
function classicFlowPose(c, p, dt) {
  const s = classicFlow[c];
  if (!p) { classicFlow[c] = null; return p; }
  if (!s || rags[c] || rags.up[c] || !(dt >= 0)) { classicFlow[c] = p && !rags[c] ? clonePose(p) : null; return p; }
  if (Math.hypot(...[0, 1, 2].map((i) => p.joints.pelvis[i] - s.joints.pelvis[i])) > FLOW_SNAP) { classicFlow[c] = clonePose(p); return p; }
  const k = dt > 0 ? 1 - Math.exp(-dt / FLOW_TAU) : 0;
  const E = (a, b) => { a[0] += (b[0] - a[0]) * k; a[1] += (b[1] - a[1]) * k; a[2] += (b[2] - a[2]) * k; return a; };
  for (const j in p.joints) s.joints[j] = s.joints[j] ? E(s.joints[j], p.joints[j]) : [...p.joints[j]];
  const off = (w, hand) => [w[0] - hand[0], w[1] - hand[1], w[2] - hand[2]];
  const at = (hand, o) => [hand[0] + o[0], hand[1] + o[1], hand[2] + o[2]];
  const g = p.weapon.grip;
  const distance = (h) => Math.hypot(...off(g, p.joints[h]));
  const hand = g && distance('handL') + 0.01 < distance('handR') ? 'handL' : 'handR';
  const hR = s.joints[hand], oa = off(p.weapon.a, p.joints[hand]), ob = off(p.weapon.b, p.joints[hand]);
  const out = { ...p, joints: { ...s.joints }, weapon: { ...p.weapon, a: at(hR, oa), b: at(hR, ob), ...(g ? { grip: at(hR, off(g, p.joints[hand])) } : {}) } };
  if (p.shield) { s.shield = s.shield ? { ...p.shield, center: E(s.shield.center, p.shield.center), normal: E(s.shield.normal, p.shield.normal) } : clonePose({ joints: {}, shield: p.shield }).shield; out.shield = { ...p.shield, center: [...s.shield.center], normal: [...s.shield.normal] }; }
  else s.shield = null;
  if (p.flask) out.flask = { ...p.flask, at: [...s.joints.handL] };
  return out;
}
const flow = new Flow();
let kenshiMotion = null;
const kenshiDebug = q.get('motionDebug') === '1' ? Object.assign(document.createElement('output'), { id: 'kenshi-debug' }) : null;
if (kenshiDebug) document.body.append(kenshiDebug);
if (modernMotion && !hosted && q.get('kenshi') !== '0') void loadKenshi().then(pack => { kenshiMotion = pack; });
// Original Blender-keyed weapon actions. Use ?anim=base to compare with the prior motion.
let erMotion = null;
const anim = q.get('anim');
if (modernMotion && anim !== 'base') {
  void loadKenshi(new URL('./models/er-moves.json', import.meta.url).href).then(pack => { erMotion = pack; });
}
const STOOP = q.get('stand') === '0';   // ?stand=0 draws the sim's own crouch (see stand.js)
function flowPose(c, p, dt, ref) {
  if (!p || rags[c] || rags.up[c]) { flow.reset(c); return p; }
  return flow.apply(c, p, dt, now_[c].snap, ref);
}
function clonePose(p) {
  const joints = {}; for (const j in p.joints) joints[j] = [...p.joints[j]];
  return { joints, shield: p.shield ? { ...p.shield, center: [...p.shield.center], normal: [...p.shield.normal] } : null };
}
resetView();

let status = '';
const STATUS_TYPES = new Set(['hit', 'block', 'parry', 'glance', 'knockdown', 'armor_break', 'shield_break', 'counter', 'feint', 'throw', 'clinch', 'stagger', 'ko', 'dead', 'wall', 'bash', 'potion', 'potion_end', 'cramped', 'shot', 'shot_hit', 'shot_block', 'shot_parry', 'shot_dodge', 'reflect', 'burn', 'chill', 'bleed', 'choke', 'choke_escape', 'choke_hold', 'hobble']);
function onEvent(e) {
  const m = cur();
  const col = (id) => (id === 'red' || id === 'blue' ? series.colorOf(id) : null);
  const poseOf = (id) => now_?.[col(id)]?.pose;
  const hit = e.type === 'hit', attackerId = hit ? e.who : e.attacker, defenderId = hit ? e.target : e.who;
  const attacker = attackerId && m.world[attackerId], defender = defenderId && m.world[defenderId];
  const contact = meleeImpact(e, WEAPONS[attacker?.loadout?.weapon], defender?.loadout?.shieldMat);
  directorEvent(e, contact);
  if (contact && defender?.pos) {
    const { power, heavy, glance, parry } = contact;
    const from = attacker?.pos, to = defender.pos;
    const dx = from ? to[0] - from[0] : Math.sin(defender.yaw), dz = from ? to[2] - from[2] : Math.cos(defender.yaw);
    const len = Math.hypot(dx, dz) || 1;
    const direction = [dx / len, dz / len];
    if (hit && col(defenderId)) heft.struck(col(defenderId), direction, power, e.zone);
    if (!glance && !parry) {
      const ankle = poseOf(defenderId)?.joints?.ankleR ?? to;
      const ground = [ankle[0], .045, ankle[2]];
      if (hit || heavy || (e.by === 'shield' && power > .40)) {
        dustBurst(ground, Math.round((hit ? 7 : 3) + power * (heavy ? 32 : 16)), .8 + power * 2.5, direction);
      }
      if (heavy && hit) spectacle.scatter(ground, MAPDEF.floor.base, .34 + power * .30, 7 + Math.round(power * 7));
    }
    const shake = glance || parry ? .055 + power * .09 : hit ? .12 + power * power * .68 : .06 + power * power * .45;
    kick(shake, .79, direction);
    if (S.phase === 'fight' || S.phase === 'practice') {
      if (heavy && !glance && !parry) {
        impact.stop = Math.max(impact.stop, .018 + power * (hit ? .071 : .039));
        impact.catchPose = true;
      }
      if (hit && power > .41) post.punch(reducedMotion.matches ? power * .12 : power * .61);
    }
  }
  if (e.by === 'shield' && ['block', 'glance', 'parry', 'shot_block'].includes(e.type) && col(e.who)) {
    shieldRecoil[col(e.who)] = {
      start: m.world.t,
      strength: e.type === 'glance' ? .045 : Math.min(.12, .065 + (e.stagger ?? 0) * .12),
    };
  }
  if (STATUS_TYPES.has(e.type) && e.text) status = named(e.text);
  logLine(e);
  if (spellfx) spellfx.event(e, e.at ?? (e.shot != null ? shots?.where(e.shot) : null) ?? (e.type === 'shot_hit' ? poseOf(e.who)?.joints?.chest : null));
  if (e.type === 'bolt' && e.at) {
    spectacle.bolt(e.at);
    spectacle.shock(e.at, '#daccff', .82);
    burst(e.at, '#e1dbff', 24, 4, 5);
    fx.sprite([e.at[0], .8, e.at[2]], GLOW, '#d1b3ff', { size: 1.5, grow: 2.7, dur: .44, alpha: .72 });
    sfx.thunder(); kick(.28);
  } else if (e.type === 'erupt' && e.at) {
    spectacle.shock(e.at, '#ffb66a', 1.6);
    spectacle.shock([e.at[0],.08,e.at[2]], '#ff5516', 2.3);
    spectacle.spire(e.at);
    spectacle.scatter(e.at, '#8c4028', 1.15, 32);
    dustBurst(e.at, 48, 3.6); burst(e.at, '#ff5d1a', 76, 6.2, -2);
    for (let i = 0; i < 3; i++) fx.sprite([e.at[0], .5+i*.6, e.at[2]], GLOW, i ? '#ff751c' : '#ffd085', {size:1.2,grow:2.7,dur:.56+i*.10,alpha:.62});
    sfx.groundSlam(.95); kick(.48,.60);
  } else if (e.type === 'zone_hit' && e.at) {
    fx.sprite(e.at, GLOW, RANGED[e.spell]?.color ?? '#fff0b0', {size:.68,grow:2.1,dur:.29,alpha:.6});
    if (e.area === 'wave') { dustBurst(e.at, 24, 2.9); sfx.groundSlam(.60); kick(.32); }
  } else if (e.type === 'hit') {
    const p = poseOf(e.target); const c = col(e.target);
    const J = p?.joints; const at = J ? (e.zone === 'head' ? J.head : e.zone === 'legs' ? J.kneeL : e.zone === 'arms' ? J.elbowR : J.chest) : [0, 1, 0];
    const pt = e.at ?? at, heavy = .54 + (contact?.power ?? .35) * 1.04;
    if (e.held) burst(pt, '#ffd27a', Math.round(9 + heavy * 15), 1.9 + heavy * 1.6);
    else {
      burst(pt, '#ff3a1c', 6 + Math.min(16, (e.damage ?? 10) * 0.4), 2.2);
      // flesh: blood thrown along the blow, more for a harder hit; the struck body carries the mark
      const ap = poseOf(e.who)?.joints?.chest, dir = ap ? norm3([pt[0] - ap[0], 0, pt[2] - ap[2]]) : null;
      if ((e.damage ?? 0) > 0) blood.spray(pt, 6 + Math.min(40, (e.damage ?? 0) * 1.2), dir, 1.6 + Math.min(1.6, (e.damage ?? 0) * 0.04));
      if (c && (e.damage ?? 0) > 0) views[c].stain = Math.min(1, (views[c].stain ?? 0) + (e.damage ?? 0) / 90);
    }
    if (e.element === 'fire') burst(pt, '#ff8a2a', 14, 1.6, -1.5);       // embers drift up
    if (e.element === 'frost') burst(pt, '#d8f6ff', 14, 2.4, 6);
    fx.hit(pt, { held: !!e.held, element: e.element, heavy, form: contact?.form });
    if (c) views[c].flash(e.held ? '#ffe2a0' : '#ff2a12', 0.24);
  } else if (e.type === 'block' || e.type === 'parry' || e.type === 'glance') {
    const p = poseOf(e.who); const c = col(e.who);
    const at = e.by === 'shield' && p?.shield ? p.shield.center : p ? p.weapon.b : [0, 1, 0];
    const pt = e.at ?? at, weapon = e.by === 'weapon';
    const timber = contact?.surface === 'wood';
    const sparks = e.type === 'glance' ? 5 : weapon ? 27 : timber ? 7 : 22;
    burst(pt, e.type === 'parry' ? '#fff3c4' : timber ? '#bb9056' : '#ffc040', sparks, weapon ? 3.9 : 2 + (contact?.power ?? .3) * 2.1);
    if (e.type !== 'glance') fx.block(pt, { shieldNormal: e.by === 'shield' ? p?.shield?.normal : null,
      parry: e.type === 'parry', weapon, timber, power: contact?.power });
    else fx.glint(pt);
    if (c) { views[c].pulseShield(); views[c].flash(e.type === 'parry' ? '#ffffff' : '#c7a35a', 0.12); }
  } else if (e.type === 'armor_break' || e.type === 'shield_break') {
    const p = poseOf(e.who), c = col(e.who);
    burst(p?.joints?.chest ?? [0, 1, 0], '#ffffff', 40, 3.5);
    if (c) views[c].flash('#ffffff', 0.4);
    // the broken armour tears off and flies apart
    if (e.type === 'armor_break' && c && e.slot === 'head') {
      const head = p?.joints?.head;
      const from = poseOf(e.by ?? e.attacker)?.joints?.chest;
      if (head && !brokenHelm[c]) {
        brokenHelm[c] = true;
        views[c].helmetShattered = true;
        debris.shatterHelmet(views[c].helm, head, from ? head.map((v,i) => v-from[i]) : undefined);
      }
    } else if (e.type === 'armor_break' && c && e.slot) {
      debris.shatter(views[c].armorPieces(e.slot), p?.joints?.chest ?? [0, 1, 0]);
    }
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
      if (e.area === 'wave' && e.center) { spectacle.scatter(e.center, MAPDEF.floor.base, 1.06, 25); dustBurst(e.center, 38, 3.1); sfx.groundSlam(.78); kick(.36); }
      if (R?.magic) fx.ring(at, R.color, { size: .20, grow: 3.4, dur: .23, alpha: .55 });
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
        if (RANGED[e.ranged]?.magic) {
          const big = ['meteor','fireball','holy'].includes(e.ranged), color = RANGED[e.ranged].color;
          fx.sprite(at, GLOW, color, { size:big ? 1.55 : .92,grow:2.6,dur:big ? .55 : .40,alpha:.87 });
          fx.sprite(at, STAR, '#fff6dc', {size: big ? 1.27 : .59,grow:1.55,dur:.24,alpha:.82});
          fx.ring(at, color, {size:.24,grow:big ? 7 : 5,dur:.42,alpha:.65});
          const floor = [at[0],.045,at[2]];
          spectacle.shock(floor,color,big ? 1.25 : .72);
          if (big) { spectacle.scatter(floor, MAPDEF.floor.base,.78,16); dustBurst(floor,30,2.6); }
          sfx.groundSlam(big ? .67 : .3); kick(big ? .38 : .19);
        }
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
  series.nextRound(); setBanners(); resetView(); remains?.commit(); go('versus');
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
// The round's highlights: up to three big moments before the key one (armor and shields giving way, knockdowns,
// throws, parries, the heaviest hits), spaced apart so the clips never overlap, in the order they happened.
const HL_PRE = 50, HL_POST = 40, KEY_PRE = 150, KEY_POST = 60;
function highlights(row, km) {
  const ev = row.replay.events ?? [], scored = [];
  for (const e of ev) {
    if (e === km.e || e.tick > km.e.tick - KEY_PRE - HL_POST) continue;
    const s = e.type === 'armor_break' ? 7 : e.type === 'shield_break' ? 7 : e.type === 'knockdown' ? 8 : e.type === 'throw' ? 6
      : e.type === 'hit' ? (e.damage ?? 0) / 6 + (e.counter ? 2 : 0) : e.type === 'shot_hit' ? (e.damage ?? 0) / 6 : e.type === 'parry' || e.type === 'shot_parry' ? 3 : 0;
    if (s >= 2.5) scored.push({ e, s });
  }
  scored.sort((x, y) => y.s - x.s);
  const pick = [];
  for (const c of scored) { if (pick.length >= 3) break; if (pick.every((p) => Math.abs(p.e.tick - c.e.tick) > HL_PRE + HL_POST + 20)) pick.push(c); }
  const label = (e) => ({ armor_break: 'Armor gives way', shield_break: 'Shield shattered', knockdown: 'Knockdown', throw: 'Thrown', parry: 'The parry', shot_parry: 'The parry' })[e.type] ?? 'Big hit';
  return pick.sort((x, y) => x.e.tick - y.e.tick).map((p, i) => ({ e: p.e, label: `Highlight ${i + 1}: ${label(p.e)}`, pre: HL_PRE, post: HL_POST, freeze: false }));
}
function startReplay(row) {
  const km = keyMoment(row);
  if (!km) return false;
  // The reel: the highlights, then the key moment (the finishing blow when there was one), which holds still.
  // Rewinding re-simulates the round. Done in one go it blocked the page for seconds at every round end (the
  // stream froze "after a strike"), so it runs a few milliseconds per frame (seekReplay) while the finished round
  // stays on screen. One re-simulation runs forward through every clip, fast-forwarding the gaps between them.
  const clips = [...highlights(row, km), { e: km.e, label: km.label, pre: KEY_PRE, post: KEY_POST, freeze: true }];
  const sm = new Match({ replay: row.replay, rules });
  sm.replies = series.match.replies;
  replayPlan = { row, clips, ci: -1, seek: sm };
  return nextClip(replayPlan);
}
// move the reel on to its next clip; false once there is none
function nextClip(P) {
  const c = P.clips[++P.ci];
  if (!c) return false;
  const n = P.clips.length;
  Object.assign(P, { km: c, tick: c.e.tick, end: c.e.tick + c.post, freeze: c.freeze, frozen: 0, frozenT: 0,
    text: breakdownText(P.row, c), label: `${c.label} · round ${P.row.n}${n > 1 ? ` · ${P.ci + 1}/${n}` : ''}`,
    seekTo: Math.max(0, c.e.tick - c.pre) });
  if (!P.seek && replayM) {
    // carry on in the same re-simulation; its fallen bodies are rebuilt fresh at the next clip
    P.seek = replayM; replayM = null; ragStore.delete(P.seek); resetView();
  }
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
  return m.step();
}
function advanceSim(dt, speed) {
  acc += dt * speed;
  let alive = true, n = 0;
  while (acc >= DT && n < 40) {
    acc -= DT; n++;
    prev2 = prev; prev = now_;
    alive = stepOnce();
    now_ = capture(cur());
    const events = cur().world.events;
    while (evIdx < events.length) onEvent(events[evIdx++]);
    spawnRagdolls();
    if (!alive) { acc = 0; break; }
    if (replayM && replayPlan?.freeze && !replayPlan.frozen && cur().world.tick >= replayPlan.tick) { replayPlan.frozen = 1; acc = 0; break; }
    if (impact.stop > 0 && ['fight', 'practice'].includes(S.phase)) { acc = 0; break; }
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
      if (impact.stop > 0) { impact.stop -= Math.max(dt, 1 / 60); ragRate = 0; }
      else advanceSim(dt, simSpeed);
      if (m.done) { series.endPractice(); S.practiced = true; resetView(); status = 'Practice over: nothing it did counts'; go('versus'); }
      else if (w.over) S.banner = 'PRACTICE OVER';
      break;
    }
    case 'fight': {
      if (impact.stop > 0) { impact.stop = Math.min(impact.stop, 0.2) - Math.max(dt, 1 / 60); ragRate = 0; }   // never longer than a blink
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
      if (S.t > D.roundend) { remains?.capture(COLORS.filter((c) => isDown(now_?.[c]?.snap.state)).flatMap((c) => [views[c]?.g, gore.on[c]?.pv.g])); if (startReplay(row)) go('replay'); else afterRound(); }
      break;
    }
    case 'replay': {
      const P = replayPlan;
      if (seekReplay(P)) { S.breakdown = { title: P.label, text: P.ci ? 'On to the next moment…' : 'Rewinding the round…', speed: 0 }; status = 'Rewinding to the next moment of the round'; break; }
      const tk = cur().world.tick;
      let speed, title = P.label;
      if (P.frozen === 1) { speed = 0; P.frozenT = (P.frozenT ?? 0) + dt; if (P.frozenT > D.freeze) P.frozen = 2; }
      else if (!P.freeze) speed = tk < P.tick - 15 ? 0.8 : tk < P.tick ? 0.3 : 0.55;   // a highlight: brisk, slowing over the moment
      else speed = tk < P.tick - 40 ? 0.7 : tk < P.tick ? 0.25 : 0.4;
      S.breakdown = { title, text: P.text, speed };
      status = P.freeze ? 'Replay of the key moment, with what each fighter had decided' : 'Round highlights';
      ragRate = speed * simSpeed;
      const alive = speed > 0 ? advanceSim(dt, speed * simSpeed) : true;
      if (!alive || tk >= P.end) { if (!nextClip(P)) { stopReplay(); afterRound(); } }
      break;
    }
    case 'winner':
      if (auto && S.t >= D.winner && (S.saved !== 'saving' || S.t >= D.winner + 8)) nextEpisode();
      break;
  }
}

// Auto mode: on to the next episode (a fresh seed and matchup)
function nextEpisode() {
  if (S.leaving) return;
  S.leaving = true;
  const n = new URLSearchParams(location.search); n.delete('seed'); n.set('auto', '1');
  n.set('ep', String((+n.get('ep') || 1) + 1));
  // winner stays on: carry the champion's AI into the next episode, until a draw or the streak cap
  const champAi = series.champion ? corners?.[series.champion]?.ai : null;
  const streak = champAi && champAi === king ? (+q.get('streak') || 1) + 1 : 1;
  if (champAi && streak <= GAUNTLET_MAX) { n.set('king', champAi); n.set('streak', String(streak)); }
  else { n.delete('king'); n.delete('streak'); }
  location.replace(`${location.pathname}?${n}`);
}

function saveSeries() {
  if (S.saved) return;
  S.saved = 'saving';
  saveReplay(series.toReplay())
    .then((j) => {
      if (!j.saved) throw new Error('Missing save confirmation');
      S.saved = j.saved;
      S.memory = { state: 'saved', grown: Array.isArray(j.grown) ? j.grown : [] };
      toast(`Series replay saved: ${S.saved}`);
    })
    .catch(() => { S.saved = 'failed'; toast('Could not save the series replay from this session'); });
}
const toastEl = document.getElementById('toast');
const soundPrompt = document.createElement('button');
soundPrompt.id = 'sound-enable'; soundPrompt.hidden = true; soundPrompt.type = 'button'; soundPrompt.textContent = 'Enable sound';
document.body.append(soundPrompt);
let soundHintReady = false;
onSoundState(({state,muted}) => { soundPrompt.hidden = !soundHintReady || muted || state === 'running' || state === 'idle'; });
soundPrompt.addEventListener('click',()=>resumeSound(true));
setTimeout(()=>{ soundHintReady = true; resumeSound(); },1250);
resumeSound();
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
  return buildFeed({ series, match: cur(), phase: feedPhase(), seq: ++seq, wallTime: Date.now(), replay, vanity, episode, banner: S.banner, status, breakdown: S.breakdown, memory: S.memory ?? { state: S.saved === 'failed' ? 'failed' : 'saving', grown: [] }, realTime: real, map: { id: arena.map, name: arena.mapName } });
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
const RIDERS = q.get('riders') === '1';
// ?view=er: the broadcast wide shot drops to chest height and stands further back, side-on, like the reference
// tournament recordings (a long, low lens across the floor rather than a look down from the stand)
const ERVIEW = q.get('view') === 'er' || (SOULS && q.get('view') !== 'high');   // the low, wide over-the-arena view is the default look now; ?view=high is the old one
const dirc = { mode: CAM_MODES.includes(q.get('cam')) ? q.get('cam') : (ERVIEW ? 'wide' : 'director'), shot: 'wide', who: 'red', t: 0, hold: 6, cut: false, rng: (seed ^ 0x2545f491) >>> 0, fov: 40 };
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
  // the reference fights (Elden Ring AI-vs-AI recordings) hold a wide side-on shot: rider shots (first person, chest,
  // weapon, over the shoulder) filled the frame with a helmet or a back, so the director only uses them with ?riders=1
  const pool = Object.entries(SHOTS).filter(([k, d]) => k !== 'wide' && d.w && (!d.rider || (RIDERS && both && sep < 4.5)));
  let tot = pool.reduce((a, [, d]) => a + d.w, 0), x = drand() * tot, pick = pool[0][0];
  for (const [k, d] of pool) { x -= d.w; if (x <= 0) { pick = k; break; } }
  cutTo(pick, drand() < 0.5 ? 'red' : 'blue');
}
// big moments hand the director a cut back to the wide shot, held a little longer
const nanPose = (q) => !!q?.joints && !Object.values(q.joints).every((v) => Number.isFinite(v[0] + v[1] + v[2]));
const nanSeen = {}, goodPose = {};
function directorEvent(e, contact) {
  // sound: one place for every match event (the viewer replays them in order, so sound stays in step with the blows)
  const mma = (id) => { const lo = cur().world?.fighters?.find((f) => f.id === id)?.loadout; return lo?.weapon === 'unarmed' && (lo.shield ?? 'none') === 'none'; };
  const shieldMaterial = () => cur().world?.fighters?.find(f => f.id === e.who)?.loadout?.shieldMat ?? 'wood';
  if (contact) {
    sfx.meleeImpact(contact);
    music.duck(contact.power);
  }
  else if (mma(e.who) && e.type === 'punch') sfx.mmaPunch();
  else if (mma(e.who) && ['kick', 'clinch', 'throw', 'choke'].includes(e.type)) sfx.mmaHeavy();
  else if (e.type === 'kick' || e.type === 'punch' || e.type === 'bash') sfx.kick();
  else if (['shove', 'throw'].includes(e.type)) sfx.whoosh(e.type === 'shove' ? 0.8 : 1);
  else if (e.type === 'knockdown') sfx.knockdown();
  else if (e.type === 'shield_break' || e.type === 'armor_break') sfx.shatter();
  else if (e.type === 'ko' || e.type === 'dead') sfx.ko();
  else if (e.type === 'shot') sfx.shot(e.ranged);
  else if (e.type === 'shot_hit') sfx.shotHit(e.ranged);
  else if (e.type === 'reflect') sfx.reflect();
  else if (e.type === 'shot_parry') sfx.parry();
  else if (e.type === 'shot_block') { if (e.by === 'weapon') sfx.weaponClash(); else sfx.shieldBlock(shieldMaterial()); }
  else if (e.type === 'shot_dodge') sfx.whoosh(1.3);
  // the score heats up with every blow that lands, most of all the heavy ones
  if (e.type === 'hit' || e.type === 'shot_hit') music.heat(Math.min(0.25, 0.06 + (e.damage ?? 8) * 0.008));
  else if (['knockdown', 'armor_break', 'shield_break'].includes(e.type)) music.heat(0.3);
  if (e.type === 'knockdown') sfx.dust();
  if (['kick', 'punch', 'bash', 'shove', 'throw'].includes(e.type)) kick(0.12);
  else if (e.type === 'knockdown') kick(0.25);
  else if (e.type === 'armor_break' || e.type === 'shield_break') kick(1, 1);   // armour giving way shakes the whole screen hard
  else if (e.type === 'ko' || e.type === 'dead') kick(0.5);
  if (S.phase === 'fight') {
    if (e.type === 'armor_break' || e.type === 'shield_break') {
      impact.stop = Math.max(impact.stop, .095);
      impact.catchPose = true;
      post.punch(reducedMotion.matches ? .17 : .84);
    }
    else if (e.type === 'knockdown') post.punch(0.5);
    else if (e.type === 'ko' || e.type === 'dead') { impact.stop = 0.16; impact.slow = 1.4; post.calm(); }   // the final hit stays sharp (user: no blur)
  }
  if (['knockdown', 'ko', 'dead', 'throw'].includes(e.type)) {
    const c = series.colorOf(e.target ?? e.who), P = c && now_?.[c]?.snap?.pos;
    if (P) dustBurst([P[0], .05, P[2]], 38, 2.8);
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
// A sharp displacement along the blow, with an oppositely directed rebound.
// This offsets only the rendered camera, leaving the framing servo and shot axis alone.
function kick(amount, cap = .5, direction = null) {
  const power = Math.min(cap, amount) * (reducedMotion.matches ? .23 : 1);
  const remaining = cameraImpulse.power * Math.exp(-cameraImpulse.time * 8);
  if (power < remaining) return;
  Object.assign(cameraImpulse, { power, time: 0, direction });
}
function shakeCamera(dt) {
  const t = cameraImpulse.time, amp = cameraImpulse.power * Math.exp(-t * (replayM ? 6 : 9));
  cam.shake = amp;
  if (amp < .004) { cam.roll = 0; return; }
  const [x, z] = cameraImpulse.direction ?? [Math.sin(cam.ang), -Math.cos(cam.ang)];
  const kick = Math.cos(t * 24) * amp;
  const side = Math.sin(cam.ang) * x - Math.cos(cam.ang) * z;
  camera.position.x += x * kick * .27;
  camera.position.z += z * kick * .27;
  camera.position.y -= amp * .13 * Math.cos(t * 31);
  cam.roll = side * kick * .056;
  cameraImpulse.time += Math.min(dt, .033);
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
    const longWeapon = Math.max(...COLORS.map(c => WEAPONS[now_[c].snap.loadout.weapon]?.length ?? 0));
    const overheadRoom = ERVIEW ? THREE.MathUtils.clamp((longWeapon - 1.05) * .58, 0, .31) : 0;
    const dist = ERVIEW ? Math.min(9, Math.max(4.7 + overheadRoom, 3.65 + sep * 1.15))
      : Math.min(8.2, Math.max(4.8, sep * 1.25 + 3.6));
    const h = ERVIEW ? 1.38 + sep * .055 : MAPDEF.grim ? 1.3 + sep * .07 : 2.1 + sep * .14;
    if (ERVIEW) fov = Math.min(49, 39 + Math.max(0, sep - 3) * 1.5);
    goalTarget = new THREE.Vector3(mid[0], (ERVIEW ? 1.0 : MAPDEF.grim ? 1.2 : 1.0) + overheadRoom * .30, mid[1]);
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
    if (pov && v.head) v.head.visible = false; // apply() owns visibility; the camera only hides.
    // Camera visibility is subtractive: it must never resurrect broken equipment.
    if (v.helm) v.helm.visible = !pov && !!v._helmOn && !v.helmetShattered;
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
function braceShield(pose, reaction, time) {
  if (!pose.shield || !reaction || pose.rag) return pose;
  const phase = Math.max(0, (time - reaction.start) / .22);
  if (phase >= 1) return pose;
  // Quick compression into the off arm, then a slower recovery. Shield and hand move together.
  const amount = reaction.strength * (phase < .19 ? phase / .19 : ((1 - phase) / .81) ** 2);
  const n = pose.shield.normal;
  const shift = (point, gain) => point.map((coord, i) => coord - amount * n[i] * gain);
  const joints = { ...pose.joints };
  joints.handL = shift(joints.handL, 1);
  joints.elbowL = shift(joints.elbowL, .62);
  joints.shoulderL = shift(joints.shoulderL, .39);
  // The leading shoulder compresses first. The trunk and tucked head follow as
  // the fighter catches the load, while the feet stay planted.
  const brace = Math.sin(Math.PI * phase) * reaction.strength;
  for (const [joint, gain] of [['chest', .18], ['neck', .23], ['head', .31]]) {
    const p = shift(joints[joint], gain);
    p[1] -= brace * gain;
    joints[joint] = p;
  }
  return { ...pose, joints, shield: { ...pose.shield, center: shift(pose.shield.center, 1) } };
}
function frameBody(t) {
  const dt = Math.min(0.1, Math.max(0, (t - last) / 1000)); last = t; clock += dt;
  if (cur() !== lastMatch) resetView();
  tickShow(dt);
  stepRagdolls(dt);
  const alpha = impact.stop > 0 ? 1 : Math.max(0, Math.min(1, acc / DT));
  const catchPose = impact.catchPose;
  impact.catchPose = false;
  for (const c of COLORS) {
    const simPose=poseFor(c,alpha);
    const authored=!modernMotion||rags[c]||rags.up[c]?simPose:blendKenshi(pickMotion(erMotion,kenshiMotion,now_[c].snap),simPose,now_[c].snap,{seed:cur().seed,clock:cur().world.t});
    // Commit to one body-motion source per frame. Stacking Heft's torso turn on a source clip
    // was multiplying shoulder and elbow movement during the same swing.
    const fallbackPose = q.get('motion') === 'original' || rags[c] || rags.up[c] ? simPose : shapeKitGuard(simPose, now_[c].snap);
    const imported=!modernMotion || authored?.kenshiClip ? authored : heft.apply(c,fallbackPose,now_[c].snap);
    const stood = !modernMotion || rags[c] || STOOP ? imported : stand(steady(imported, simPose, now_[c].snap), now_[c].snap, !!rags.up[c]);
    const poseDt = replayPlan?.frozen === 1 ? 0 : catchPose ? Math.min(.035, dt + DT) : impact.stop > 0 ? 0 : dt * ragRate;
    const carry = fallbackPose;
    let p = modernMotion ? flowPose(c, stood, poseDt, simPose) : classicFlowPose(c, carry, poseDt);
    p = heft.apply(c, p, now_[c].snap, true);
    if (modernMotion) p = braceShield(p, shieldRecoil[c], cur().world.t + alpha * DT);
    // a pose with a NaN joint must never reach the views: it blanks the fighter, and the gore cut plane built from it
    // throws inside three's uniform upload, which kills the whole frame (the black box over a final blow). Keep the
    // last good pose, and note once which stage first went bad.
    if (nanPose(p)) {
      if (!nanSeen[c]) { nanSeen[c] = [['sim', simPose], ['authored', authored], ['imported', imported], ['stood', stood], ['flow', p]].find(([, q]) => nanPose(q))?.[0] ?? '?'; console.warn('pose NaN', c, 'first at', nanSeen[c], 'state', now_[c].snap.state, now_[c].snap.action?.kind); (window.__nan ??= {})[c] = nanSeen[c]; }
      p = goodPose[c] ?? (nanPose(simPose) ? null : simPose);
      if (!p) continue;
    } else goodPose[c] = p;
    lastPose[c] = p;
    const snap = now_[c].snap, a = snap.action;
    // a weapon coming round makes the air rush the moment its swing releases (once per swing, by action seq)
    if (!rags[c] && (a?.kind === 'attack' || a?.kind === 'counter') && a.phase === 'active' && swungSeq[c] !== a.seq && !replayPlan?.frozen) {
      swungSeq[c] = a.seq;
      sfx.weaponRelease(WEAPONS[snap.loadout.weapon], a);
    }
    if (!rags[c] && snap.loadout.weapon === 'maul' && a?.kind === 'attack' && a.phase === 'active' &&
        a.style === 'overhead' && a.t / a.dur > .50 && p.weapon.b[1] <= .28 && floorSlam[c] !== a.seq) {
      floorSlam[c] = a.seq;
      const floor = [p.weapon.b[0],.04,p.weapon.b[2]];
      spectacle.scatter(floor,MAPDEF.floor.base,1.2,27); spectacle.shock(floor,'#d9aa78',1.25);
      dustBurst(floor,65,4.1); sfx.groundSlam(); kick(.62,.7);
    }
    // Snapshot fallback covers armor loss during skipped frames or simultaneous KO.
    if (views[c].helm && !brokenHelm[c] && (snap.armorCondition?.head ?? 1) <= .001) {
      brokenHelm[c]=true; views[c].helmetShattered=true; debris.shatterHelmet(views[c].helm,p.joints.head);
    }
    const spell = a?.kind === 'shoot' && a.phase === 'windup' ? RANGED[a.ranged] : null;
    spellfx?.charge(c, spell?.magic ? p.joints.handL : null, spell?.color ?? '#aacfff',
      spell && a.dur > 0 ? a.t / a.dur : 0, cur().world.t);
    views[c].apply(p, now_[c].snap, clock, dt, poseDt);
    const src = (rags[c] && rags.cut?.[c]) || null, gs = gore.sync(c, src, views[c]);
    if (gs) { const pp = src.rag.pose(); gs.pv.helmetShattered=views[c].helmetShattered; gs.pv.apply(pp, now_[c].snap, clock, dt); gore.frame(c, p, pp, replayPlan?.frozen === 1 ? 0 : dt * ragRate); }
  }
  if (kenshiDebug) kenshiDebug.textContent = COLORS.map(c => `${c}: ${lastPose[c]?.kenshiClip ?? 'game pose'}`).join(' | ');
  if (colGrp.visible) drawColliders(COLORS.map((c) => now_[c].pose && { ...now_[c].pose, strike: WEAPONS[now_[c].snap.loadout.weapon]?.strike }));
  shots.sync(cur().world.projectiles, alpha, dt);
  spectacle.update(cur().world.zones, replayPlan?.frozen === 1 ? 0 : dt * ragRate);
  spellfx?.update(replayPlan?.frozen === 1 ? 0 : dt * ragRate);
  if (impact.stop <= 0) heft.update(dt * ragRate);
  updateSparks(dt);
  dust.update(S.paused || replayPlan?.frozen === 1 ? 0 : dt, canvas.height);
  blood.update(dt * ragRate, COLORS.map((c) => ({ id: c, rate: now_[c].snap.state === 'dead' ? 0 : now_[c].snap.bleeding ?? 0, joints: lastPose[c]?.joints })));
  for (const c of COLORS) fx.trail(c, lastPose[c], now_[c].snap, WEAPONS[now_[c].snap.loadout.weapon]?.strike, trailColor(now_[c].snap.loadout), views[c].lash?.p, S.paused || replayPlan?.frozen ? 0 : dt * ragRate);
  fx.update(dt, camera);
  debris.update(dt * ragRate, S.paused ? 0 : dt);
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
  else if (k === 'escape') location.href = 'menu.html';
  else if (k === 'n') { if (['intro', 'explain', 'gear', 'versus', 'countdown', 'roundend'].includes(S.phase)) S.t = 1e6; }
});

window.__sd = { series, S, cur, D, workshopLoaded, cam, camera, views, blood, debris, gore, kick, dirc, scene, renderer, lastPose, get rags() { return rags; }, get doc() { return window.__lastDoc; } };
