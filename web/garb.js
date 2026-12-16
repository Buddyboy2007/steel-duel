// Garments over the sculpted body (?garb=1): original cloth and leather kits modelled in Blender around the
// body mesh (tools/blender/build_garb.py -> models/garb.glb). Cosmetic only: nothing here reads or writes the sim.
//
// Each kit is a handful of meshes named garb_<kit>_<cloth|gear>[_hang|_hips]. They are skinned here, once per kit,
// by copying the weights of the nearest body vertex; pieces marked _hang (tabards, skirts, tassets) blend below the
// belt toward the hips and both thighs so they swing with a stride instead of tearing down the middle, and _hips
// pieces (a cape) settle onto the hips alone. The kit is picked from the loadout:
//   magic caster -> robe, heavy torso armour -> knight's tabard and mail, a big two-hander -> brute's fur and
//   harness, everyone else -> duelist's leather tassets and cape.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { BONES, bodyGeometry, loadBody } from './fighter-body.js';
import { WEAPONS, RANGED } from '../src/sim/catalog.js';
import { SOULS, MODERN_ARMOR } from './look.js';
import { applyPBR } from './pbr.js';

export const GARB = MODERN_ARMOR && new URLSearchParams(location.search).get('garb') !== '0';

export function garbKit(loadout) {
  // every fighter carries a spell now, so the robe goes to the staff (and the old magic ranged pick), unless plated
  const torso = loadout?.armor?.torso;
  const heavy = torso && !/leather|hide|cloth|padded|gambeson|none/.test(torso);
  const w = WEAPONS[loadout?.weapon];
  if (!heavy && (w?.category === 'staff' || RANGED[loadout?.ranged]?.magic)) return 'robe';
  if (heavy) return 'knight';
  if (w && w.hands === 2 && w.mass >= 2.4) return 'brute';
  if (!torso && (w?.category === 'fist' || w?.category === 'unarmed')) return 'brute';
  return 'duelist';
}

let LOAD = null;
const KITS = {};   // kit -> [{ geo, mat }] with skin weights filled in
function load() {
  return (LOAD ??= Promise.all([
    new GLTFLoader().loadAsync(new URL('./models/garb.glb', import.meta.url).href),
    loadBody(),
  ]).then(([gltf]) => gltf));
}

const B = Object.fromEntries(BONES.map((n, i) => [n, i]));
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// the body's vertices in a coarse grid, for nearest-vertex lookups
let GRID = null;
function bodyGrid() {
  if (GRID) return GRID;
  const G = bodyGeometry(), pos = G.getAttribute('position'), si = G.getAttribute('skinIndex'), sw = G.getAttribute('skinWeight');
  const cell = 0.04, map = new Map(), key = (x, y, z) => `${x},${y},${z}`;
  const arm = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    let bi = 0, bw = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); bi = si.getComponent(i, k); }
    arm[i] = /arm/.test(BONES[bi]) ? 1 : 0;
    const k = key(Math.floor(pos.getX(i) / cell), Math.floor(pos.getY(i) / cell), Math.floor(pos.getZ(i) / cell));
    (map.get(k) ?? map.set(k, []).get(k)).push(i);
  }
  return (GRID = { pos, si, sw, arm, map, cell, key });
}
function nearest(x, y, z, noArm) {
  const { pos, arm, map, cell, key } = bodyGrid();
  const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
  let best = -1, bd = Infinity;
  for (let r = 1; r < 12 && (best < 0 || r <= 2); r++) {
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) {
      if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== r && r > 1) continue;
      for (const v of map.get(key(cx + i, cy + j, cz + k)) ?? []) {
        if (noArm && arm[v]) continue;
        const d = (pos.getX(v) - x) ** 2 + (pos.getY(v) - y) ** 2 + (pos.getZ(v) - z) ** 2;
        if (d < bd) { bd = d; best = v; }
      }
    }
  }
  return best;
}

function skin(geo, mode) {
  const { si, sw } = bodyGrid(), pos = geo.getAttribute('position'), n = pos.count;
  const I = new Uint16Array(n * 4), W = new Float32Array(n * 4), acc = new Map();
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    acc.clear();
    const add = (b, w) => { if (w > 0) acc.set(b, (acc.get(b) ?? 0) + w); };
    // the trunk's pieces (mantle, cowl, harness) must not catch an arm's weights; sleeves and bracers out past the shoulder do
    const b = nearest(x, y, z, Math.abs(x) < 0.2);
    // how far this vertex leaves the nearest body weights for the hanging ones: none above the belt, all by mid-thigh
    const t = mode ? smooth(1.0, 0.88, y) : 0;
    if (b >= 0) for (let k = 0; k < 4; k++) add(si.getComponent(b, k), sw.getComponent(b, k) * (1 - t));
    if (t > 0) {
      if (mode === 'hang') {
        const k = 0.7 * clamp((0.97 - y) / 0.5), sL = clamp(0.5 - x / 0.10);
        add(B.hips, t * (1 - k)); add(B.thighL, t * k * sL); add(B.thighR, t * k * (1 - sL));
      } else add(B.hips, t);
    }
    const top = [...acc].sort((a, c) => c[1] - a[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) { I[v * 4 + k] = top[k]?.[0] ?? 0; W[v * 4 + k] = (top[k]?.[1] ?? 0) / sum; }
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4));
  geo.computeBoundingSphere();
  return geo;
}

function kitParts(gltf, kit) {
  if (KITS[kit]) return KITS[kit];
  const out = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = (o.parent && !o.parent.isScene && o.parent.name.startsWith('garb_') ? o.parent.name : o.name);
    const m = /^garb_([a-z]+)_(cloth|gear)(?:_(hang|hips))?/.exec(name);
    if (!m || m[1] !== kit) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
    out.push({ geo: skin(g, m[3] ?? null), mat: o.material.name });
  });
  return (KITS[kit] = out);
}

// one fighter's materials: cloth in the team colour, trim in the inspiration's second colour, the rest fixed
function materials(kit, { team, trim }) {
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.9, metalness: o.metal ?? 0, vertexColors: true, side: THREE.DoubleSide });
  let cloth = new THREE.Color(team);
  if (kit === 'robe') cloth.lerp(new THREE.Color('#15110e'), 0.35);
  else if (kit === 'brute') cloth = new THREE.Color('#6e5a40').lerp(new THREE.Color(team), 0.25);
  else cloth.lerp(new THREE.Color('#2a2018'), 0.15);   // dyed wool, not paint
  let tr = new THREE.Color(trim ?? '#b49a62');
  // a trim that would vanish into the cloth becomes undyed linen
  if (Math.hypot(tr.r - cloth.r, tr.g - cloth.g, tr.b - cloth.b) < 0.15) tr = new THREE.Color('#b49a62');
  const mats = {
    cloth: std(cloth, { rough: 0.95 }), trim: std(tr, { rough: 0.85 }),
    leather: std('#4a3424', { rough: 0.75 }), mail: std('#5c5d5f', { rough: 0.55, metal: 0.8 }),
    fur: std('#5a4632', { rough: 1 }), rope: std('#8a7a5a', { rough: 0.95 }), metal: std('#8c7a52', { rough: 0.45, metal: 0.8 }),
  };
  if (SOULS) {
    applyPBR(mats.cloth, 'hessian_230', { map: false, repeat: [5, 5], normal: .72, ao: .35 });
    applyPBR(mats.trim, 'rough_linen', { map: false, repeat: [5, 5], normal: .6, ao: .25 });
    applyPBR(mats.leather, 'brown_leather', { map: false, repeat: [3, 3], normal: .72, ao: .45 });
  }
  return mats;
}

// dress a body made by makeHumanBody; resolves to the meshes added (they sit in body.skinned, so gore and
// remains treat them like the skin they hang on)
export function dress(body, loadout, colors) {
  const kit = garbKit(loadout);
  return load().then((gltf) => {
    const mats = materials(kit, colors), out = [];
    for (const p of kitParts(gltf, kit)) { const m = body.wear(p.geo, mats[p.mat] ?? mats.cloth); m.name = `garb-${kit}-${p.mat}`; out.push(m); }
    return { kit, meshes: out, materials: mats };
  });
}
