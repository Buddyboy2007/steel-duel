// The human fighter body: one sculpted, skinned mesh (web/models/fighter.glb, built by
// tools/blender/build_fighter.py) driven straight from the drawn pose's joints every frame.
//
// The GLB gives only geometry and skin weights. Bones are never posed by animation clips: each bone's world
// matrix is solved from the 16 sim joints (see solve()), and its bind inverse is the same solve run on the REST
// joints the mesh was sculpted in, so the rest pose reproduces the mesh exactly and any pose deforms it.
// Limbs get a hinge-aware twist (elbows and knees bend about their real axis, so creases never wring), the
// torso splits its twist between hips and chest, and the head follows the same frame the helm and hair use.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// joints the mesh was sculpted in (metres, face +Z, sim "R" side +X); identical to the Blender script's REST
export const REST = {
  pelvis: [0, .98, 0], chest: [0, 1.40, 0], neck: [0, 1.53, 0], head: [0, 1.66, 0],
  shoulderL: [-.205, 1.43, 0], elbowL: [-.38, 1.18, .014], handL: [-.54, .945, .055],
  shoulderR: [.205, 1.43, 0], elbowR: [.38, 1.18, .014], handR: [.54, .945, .055],
  hipL: [-.104, .93, 0], kneeL: [-.124, .54, .065], ankleL: [-.125, .105, 0],
  hipR: [.104, .93, 0], kneeR: [.124, .54, .065], ankleR: [.125, .105, 0],
};
// the classic head attachments (hair, helm, ears, beard) were sized for a bigger head; scale them by this,
// in head space, to sit on the sculpted one
export const HEAD_FIT = [0.86, 0.99, 0.94];

// a broad body (orc) gets a somewhat bigger head, not a pin head on a barrel chest
export const headScale = (RW) => RW ** 0.35;

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'upperarmL', 'forearmL', 'clavR', 'upperarmR', 'forearmR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V(), _t = V(), _u = V(), _q = Q(), _q2 = Q();
const UP = new THREE.Vector3(0, 1, 0);
const vec = (a, o = V()) => o.set(a[0], a[1], a[2]);
const sub = (a, b, o = V()) => o.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const lerpA = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// rotation whose Y is y and whose X is x made orthogonal to it
function basisXY(x, y, out) {
  _y.copy(y).normalize(); _x.copy(x).addScaledVector(_y, -x.dot(_y));
  if (_x.lengthSq() < 1e-8) _x.set(1, 0, 0).addScaledVector(_y, -_y.x);
  _x.normalize(); _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
function basisYZ(y, z, out) {
  _y.copy(y).normalize(); _z.copy(z).addScaledVector(_y, -z.dot(_y));
  if (_z.lengthSq() < 1e-8) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize(); _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

// Per-limb rest data, filled once by solving REST: the bone's rotation in its parent's frame and its direction
// in that frame, so a live pose swings the rest bone onto the live direction (no twist invented).
function limbs() {
  const L = [];
  for (const s of ['L', 'R']) {
    L.push({ bone: `upperarm${s}`, parent: 'chest', a: `shoulder${s}`, b: `elbow${s}`, c: `hand${s}`, hinge: -1, child: `forearm${s}` });
    L.push({ bone: `thigh${s}`, parent: 'hips', a: `hip${s}`, b: `knee${s}`, c: `ankle${s}`, hinge: 1, child: `shin${s}` });
  }
  return L;
}

// Solve every bone's world frame from joints. out[name] = { p: origin, q: rotation, s: scale }.
// rest: the per-limb rest data (null while building it). fwd: facing. hq: the head frame. RW: breadth.
function solve(J, fwd, hq, RW, rest, out) {
  const side = _t.crossVectors(UP, fwd).normalize().clone();   // +X at rest: the sim's R side
  const F = (n) => out[n] ??= { p: V(), q: Q(), s: new THREE.Vector3(1, 1, 1) };
  const lenRatio = (a, b, ra, rb) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), r = Math.hypot(ra[0] - rb[0], ra[1] - rb[1], ra[2] - rb[2]); return r > 1e-6 ? l / r : 1; };
  const hipLine = sub(J.hipR, J.hipL), shLine = sub(J.shoulderR, J.shoulderL);
  if (hipLine.lengthSq() < 1e-8) hipLine.copy(side); if (shLine.lengthSq() < 1e-8) shLine.copy(side);
  const trunk = sub(J.chest, J.pelvis);
  // hips: pelvis, up the trunk, across the hips
  let f = F('hips'); vec(J.pelvis, f.p); basisXY(hipLine, trunk, f.q); f.s.set(RW, 1, RW);
  // spine: carries half the twist between hip line and shoulder line
  f = F('spine'); vec(lerpA(J.pelvis, J.chest, 0.15), f.p);
  basisXY(_u.copy(hipLine).normalize().add(shLine.clone().normalize()), trunk, f.q);
  f.s.set(RW, lenRatio(J.chest, J.pelvis, REST.chest, REST.pelvis), RW);
  f = F('chest'); vec(J.chest, f.p); basisXY(shLine, sub(J.neck, J.chest), f.q);
  f.s.set(RW, lenRatio(J.neck, J.chest, REST.neck, REST.chest), RW);
  // neck and head face where the head does
  const hz = V().set(0, 0, 1).applyQuaternion(hq);
  f = F('neck'); vec(J.neck, f.p); basisYZ(sub(J.head, J.neck), hz, f.q); f.s.set(RW ** 0.7, lenRatio(J.head, J.neck, REST.head, REST.neck), RW ** 0.7);
  f = F('head'); vec(J.head, f.p); f.q.copy(hq); f.s.setScalar(headScale(RW));
  // collarbones: swung from the chest onto the shoulder
  for (const s of ['L', 'R']) {
    const piv = lerpA(J.neck, J.chest, 0.5), rp = lerpA(REST.neck, REST.chest, 0.5);
    const c = out.chest, d = sub(J[`shoulder${s}`], piv), rd = sub(REST[`shoulder${s}`], rp);
    f = F(`clav${s}`); vec(piv, f.p);
    if (!rest) { basisXY(_u.set(0, 0, 1).cross(rd).normalize(), rd, f.q); }   // rest: Y to the shoulder
    else {
      const R = rest[`clav${s}`];
      _q.copy(c.q).invert(); const dl = d.clone().normalize().applyQuaternion(_q);
      _q2.setFromUnitVectors(R.dir, dl); f.q.copy(c.q).multiply(_q2).multiply(R.local);
    }
    f.s.set(RW, lenRatio(J[`shoulder${s}`], piv, REST[`shoulder${s}`], rp), RW);
  }
  // limbs: swing from the parent, then turn about the bone so the elbow/knee bends on its hinge
  for (const l of limbs()) {
    const P = out[l.parent], up = sub(J[l.b], J[l.a]).normalize(), lo = sub(J[l.c], J[l.b]).normalize();
    f = F(l.bone); vec(J[l.a], f.p);
    if (!rest) {
      // rest hinge: elbows bend forward (axis -side), knees bend back (axis +side)
      basisXY(side.clone().multiplyScalar(l.hinge), up, f.q);
    } else {
      const R = rest[l.bone];
      _q.copy(P.q).invert(); const dl = up.clone().applyQuaternion(_q);
      _q2.setFromUnitVectors(R.dir, dl); f.q.copy(P.q).multiply(_q2).multiply(R.local);
      // the bend plane, once the joint is clearly bent, decides the twist
      const ang = Math.acos(Math.min(1, Math.max(-1, up.dot(lo)))), w = smooth(0.3, 0.75, ang);
      if (w > 0) {
        const xs = V().set(1, 0, 0).applyQuaternion(f.q), xb = V().crossVectors(up, lo);
        if (xb.lengthSq() > 1e-6) {
          xb.normalize(); if (xb.dot(xs) < 0) xb.negate();
          basisXY(xs.lerp(xb, w), up, f.q);
        }
      }
    }
    f.s.set(RW, lenRatio(J[l.b], J[l.a], REST[l.b], REST[l.a]), RW);
    // the lower limb swings on from the upper one
    const C = F(l.child); vec(J[l.b], C.p);
    if (!rest) basisXY(V().set(1, 0, 0).applyQuaternion(f.q), lo, C.q);
    else {
      const R = rest[l.child];
      _q.copy(f.q).invert(); const dl = lo.clone().applyQuaternion(_q);
      _q2.setFromUnitVectors(R.dir, dl); C.q.copy(f.q).multiply(_q2).multiply(R.local);
    }
    C.s.set(RW, lenRatio(J[l.c], J[l.b], REST[l.c], REST[l.b]), RW);
  }
  // feet: flat on the floor, toes where the knee points (and the body faces); a limp body's foot stays square to the shin
  for (const s of ['L', 'R']) {
    f = F(`foot${s}`); vec(J[`ankle${s}`], f.p);
    const kx = V().set(1, 0, 0).applyQuaternion(out[`shin${s}`].q);   // knee hinge (+side at rest)
    const toe = V().crossVectors(kx, UP); toe.y = 0;
    if (toe.lengthSq() < 1e-4) toe.copy(fwd); toe.normalize();
    if (toe.dot(fwd) < 0.2) toe.lerp(fwd, 0.6).normalize();
    if (rest && rest.limp) { f.q.copy(out[`shin${s}`].q).multiply(rest[`foot${s}`].shinLocal); }
    else basisYZ(UP, toe, f.q);
    f.s.set(RW, 1, RW);
  }
  return out;
}

function restData() {
  const fr = solve(REST, new THREE.Vector3(0, 0, 1), Q(), 1, null, {}), rest = {};
  const inv = (q) => q.clone().invert();
  for (const s of ['L', 'R']) {
    const piv = lerpA(REST.neck, REST.chest, 0.5);
    rest[`clav${s}`] = { dir: sub(REST[`shoulder${s}`], piv).normalize().applyQuaternion(inv(fr.chest.q)), local: inv(fr.chest.q).multiply(fr[`clav${s}`].q) };
    rest[`foot${s}`] = { shinLocal: inv(fr[`shin${s}`].q).multiply(fr[`foot${s}`].q) };
  }
  for (const l of limbs()) {
    const P = fr[l.parent], B = fr[l.bone], C = fr[l.child];
    rest[l.bone] = { dir: sub(REST[l.b], REST[l.a]).normalize().applyQuaternion(inv(P.q)), local: inv(P.q).multiply(B.q) };
    rest[l.child] = { dir: sub(REST[l.c], REST[l.b]).normalize().applyQuaternion(inv(B.q)), local: inv(B.q).multiply(C.q) };
  }
  return { rest, frames: fr };
}

const compose = (f, m) => m.compose(f.p, f.q, f.s);

let REST_DATA = null;
export function restFrames() { return (REST_DATA ??= restData()); }

// cylindrical UVs round the body's own axis (each limb round its own), so the grime and bump maps the
// fighter's materials carry land on the skin, hose and plate at a sensible scale
function wrapUV(pos) {
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const cx = Math.abs(x) > 0.24 ? Math.sign(x) * 0.36 : y < 0.93 ? Math.sign(x) * 0.115 : 0;   // arm, leg or trunk axis
    uv[i * 2] = (Math.atan2(x - cx, z) / (2 * Math.PI) + 0.5) * (cx ? 0.8 : 1.6); uv[i * 2 + 1] = y * 2.2;
  }
  return new THREE.BufferAttribute(uv, 2);
}
// one geometry with three groups: skin, hose (legs and the breechcloth) and boot (feet), sorted by rest height
let GEO = null, OCCLUDED_HEAD = null, LOADING = null;
function split(geo) {
  const pos = geo.getAttribute('position'), idx = geo.index.array, groups = [[], [], []];
  for (let i = 0; i < idx.length; i += 3) {
    let y = 0; for (let k = 0; k < 3; k++) y += pos.getY(idx[i + k]); y /= 3;
    groups[y < 0.135 ? 2 : y < 1.045 ? 1 : 0].push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const all = groups.flat(); geo.setIndex(all); geo.clearGroups();
  let o = 0; for (const [m, g] of groups.entries()) { geo.addGroup(o, g.length, m); o += g.length; }
  return geo;
}
export function loadBody(url = new URL('./models/fighter.glb', import.meta.url).href) {
  return (LOADING ??= new GLTFLoader().loadAsync(url).then(useGltf));
}
// node tests hand the file's bytes in directly
export function parseBody(buf) { return new GLTFLoader().parseAsync(buf, '').then(useGltf); }
function useGltf(gltf) {
  {
    gltf.scene.updateMatrixWorld(true);
    const parts = [];
    gltf.scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld);
      // remap the file's joint order onto BONES
      const map = o.skeleton.bones.map((b) => BONES.indexOf(b.name)), si = g.getAttribute('skinIndex');
      for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) si.setComponent(i, k, Math.max(0, map[si.getComponent(i, k)]));
      for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'skinIndex', 'skinWeight'].includes(n) || n === 'uv') g.deleteAttribute(n);
      if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      parts.push(g);
    });
    GEO = split(mergeGeometries(parts, false));
    OCCLUDED_HEAD = null;
    GEO.setAttribute('uv', wrapUV(GEO.getAttribute('position')));
    GEO.computeBoundingSphere();
    return GEO;
  }
}
export const bodyReady = () => !!GEO;
// the merged rest-pose body (positions, normals, skin weights), for things fitted to it elsewhere (garb.js); null until loaded
export const bodyGeometry = () => GEO;

// Closed helmets only need the neck, not the skin and ears underneath. Swap the render indices, not the
// skeleton or pose, so an intact helmet can never intersect the hidden faces and a broken helmet reveals them.
function occludedHeadGeometry() {
  if (OCCLUDED_HEAD || !GEO) return OCCLUDED_HEAD;
  const geometry = new THREE.BufferGeometry();
  for (const [name,attribute] of Object.entries(GEO.attributes)) geometry.setAttribute(name,attribute);
  const pos=GEO.getAttribute('position'), idx=GEO.index.array, out=[];
  const ji=GEO.getAttribute('skinIndex'), jw=GEO.getAttribute('skinWeight'), head=BONES.indexOf('head');
  const hidden=(i)=>{
    if(pos.getY(i)>1.575 && Math.abs(pos.getX(i))<.145) return true;
    let sum=0;
    for(let k=0;k<4;k++) if(ji.getComponent(i,k)===head) sum+=jw.getComponent(i,k);
    return sum>.45;
  };
  for(const group of GEO.groups) {
    const start=out.length;
    for(let i=group.start;i<group.start+group.count;i+=3) {
      const a=idx[i],b=idx[i+1],c=idx[i+2];
      if(!(hidden(a)||hidden(b)||hidden(c)))out.push(a,b,c);
    }
    geometry.addGroup(start,out.length-start,group.materialIndex);
  }
  geometry.setIndex(out);geometry.boundingSphere=GEO.boundingSphere?.clone()??null;
  return (OCCLUDED_HEAD=geometry);
}

// Armour shells: the body's own surface in a region, pushed out along its normals and smoothed (so a cuirass
// takes the torso's shape without every ab), skinned with the body's weights. They ride the same bones as
// the skin under them, so they cannot clip through it or pop off it in any pose.
// ?look=souls: heavier plate. A thicker cuirass that runs down over the hips as a skirt of tassets, and the arms
// covered too (rerebrace and vambrace, elbow left to bend), so no bare skin shows between the plates.
import { SOULS } from './look.js';
const SHELLS = {
  // the trunk from the sash to the collar, arms excluded; a muscled cuirass
  torso: SOULS
    ? { off: 0.04, smooth: 34, cuts: [0.8, 1.5], keep: (x, y, z, b) => ((y > 0.99 && y < 1.5 && !/arm/.test(b) && Math.abs(x) < 0.215) || (y > 0.8 && y <= 0.99 && !/shin|foot|arm/.test(b))) }
    : { off: 0.026, smooth: 30, cuts: [0.99, 1.5], keep: (x, y, z, b) => y > 0.99 && y < 1.5 && !/arm/.test(b) && Math.abs(x) < 0.215 },
  // thighs and shins, knee left to the cop and ankle to the boot
  legs: { off: SOULS ? 0.024 : 0.018, smooth: 12, cuts: [0.16, 0.47, 0.6, SOULS ? 0.8 : 0.92], keep: (x, y, z, b) => /thigh|shin/.test(b) && ((y > 0.6 && y < (SOULS ? 0.8 : 0.92) && Math.abs(x) > 0.035) || (y > 0.16 && y < 0.47)) },
  // arms: cut across the arm (|x| along it in the rest pose), the elbow band and the wrist left open
  arms: { off: 0.02, smooth: 10, axis: 'x', cuts: [0.215, 0.37, 0.39, 0.5], keep: (x, y, z, b) => /arm/.test(b) && ((Math.abs(x) > 0.215 && Math.abs(x) < 0.37) || (Math.abs(x) > 0.39 && Math.abs(x) < 0.5)) },
};
const SHELL_GEO = {};
function shellGeometry(slot) {
  if (SHELL_GEO[slot] || !GEO) return SHELL_GEO[slot];
  const S = SHELLS[slot], pos = GEO.getAttribute('position'), nor = GEO.getAttribute('normal');
  const si = GEO.getAttribute('skinIndex'), sw = GEO.getAttribute('skinWeight'), idx = GEO.index.array;
  const dom = (i) => { let bi = 0, bw = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); bi = si.getComponent(i, k); } return BONES[bi]; };
  const ok = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) ok[i] = S.keep(pos.getX(i), pos.getY(i), pos.getZ(i), dom(i)) ? 1 : 0;
  const remap = new Int32Array(pos.count).fill(-1), src = [], tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (!(ok[a] && ok[b] && ok[c])) continue;
    for (const v of [a, b, c]) { if (remap[v] < 0) { remap[v] = src.length; src.push(v); } tris.push(remap[v]); }
  }
  const n = src.length, P = new Float32Array(n * 3);
  for (let j = 0; j < n; j++) { const v = src[j]; P[j * 3] = pos.getX(v) + nor.getX(v) * S.off; P[j * 3 + 1] = pos.getY(v) + nor.getY(v) * S.off; P[j * 3 + 2] = pos.getZ(v) + nor.getZ(v) * S.off; }
  // Taubin smoothing over the shell's own edges: irons the muscle relief down to plate
  const nb = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) { const a = tris[i + k], b = tris[i + (k + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  const edge = new Uint8Array(n);   // open-boundary vertices stay put so the rim keeps its line
  { const cnt = new Map(); for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) { const a = tris[i + k], b = tris[i + (k + 1) % 3], key = a < b ? a * n + b : b * n + a; cnt.set(key, (cnt.get(key) ?? 0) + 1); }
    for (const [key, c] of cnt) if (c === 1) { edge[Math.floor(key / n)] = 1; edge[key % n] = 1; } }
  // rim vertices near a cut line snap onto it, so the plate ends on a clean line rather than a staircase of triangles
  for (let j = 0; j < n; j++) if (edge[j]) {
    const X = S.axis === 'x', y = X ? Math.abs(pos.getX(src[j])) : pos.getY(src[j]); let best = null;
    for (const c of S.cuts) if (Math.abs(y - c) < 0.02 && (best === null || Math.abs(y - c) < Math.abs(y - best))) best = c;
    if (best !== null) { if (X) P[j * 3] += Math.sign(pos.getX(src[j])) * (best - y); else P[j * 3 + 1] += best - y; }
  }
  const T = new Float32Array(n * 3);
  for (let it = 0; it < S.smooth * 2; it++) {
    const lam = it % 2 ? -0.53 : 0.5;
    for (let j = 0; j < n; j++) {
      if (edge[j] || !nb[j].size) { T[j * 3] = P[j * 3]; T[j * 3 + 1] = P[j * 3 + 1]; T[j * 3 + 2] = P[j * 3 + 2]; continue; }
      let x = 0, y = 0, z = 0; for (const k of nb[j]) { x += P[k * 3]; y += P[k * 3 + 1]; z += P[k * 3 + 2]; } const m = nb[j].size;
      T[j * 3] = P[j * 3] + lam * (x / m - P[j * 3]); T[j * 3 + 1] = P[j * 3 + 1] + lam * (y / m - P[j * 3 + 1]); T[j * 3 + 2] = P[j * 3 + 2] + lam * (z / m - P[j * 3 + 2]);
    }
    P.set(T);
  }
  if (SOULS) {
    // Pressed flutes catch a narrow highlight, while rolled edges and the seams between
    // courses deepen the silhouette. The detail is part of the same skinned surface.
    for (let j = 0; j < n; j++) {
      const v = src[j], p = j * 3;
      const x = P[p], y = P[p + 1], z = P[p + 2];
      const torso = slot === 'torso';
      const across = torso ? Math.abs(x) : Math.abs(pos.getX(v));
      const front = torso ? smooth(.05, .124, z) : smooth(.014, .058, nor.getZ(v));
      const fluted = torso ? front * smooth(1.12, 1.22, y) * (1 - smooth(1.41, 1.48, y)) : front;
      const ripple = .5 + .5 * Math.cos(across * (torso ? 115 : 146) - (torso ? y * 6 : 0));
      const course = y + .20 * x * x;
      const overlap = torso ? (1 - smooth(.003, .012, Math.abs(course - 1.125))) : 0;
      const relief = (ripple ** 4 * fluted + overlap * .65 + edge[j] * .67) * .004;
      for (let k = 0; k < 3; k++) P[p + k] += nor.getComponent(v, k) * relief;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const I = new Uint16Array(n * 4), W = new Float32Array(n * 4);
  for (let j = 0; j < n; j++) for (let k = 0; k < 4; k++) { I[j * 4 + k] = si.getComponent(src[j], k); W[j * 4 + k] = sw.getComponent(src[j], k); }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4));
  const uv = GEO.getAttribute('uv'), U = new Float32Array(n * 2);
  for (let j = 0; j < n; j++) { U[j * 2] = uv.getX(src[j]); U[j * 2 + 1] = uv.getY(src[j]); }
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(tris); g.computeVertexNormals(); g.computeBoundingSphere();
  return (SHELL_GEO[slot] = g);
}

// The live body for one fighter. mats: { skin, hose, boot } (cloned here so cavity shading can be switched on).
export function makeHumanBody(mats) {
  const { frames } = restFrames();
  const bones = BONES.map((n) => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = false; return b; });
  const inverses = BONES.map((n) => compose(frames[n], new THREE.Matrix4()).invert());
  const skeleton = new THREE.Skeleton(bones, inverses);
  const own = [mats.skin, mats.hose, mats.boot].map((m) => { const c = m.clone(); c.vertexColors = true; return c; });
  const group = new THREE.Group(); group.name = 'human-body';
  let mesh = null, headCovered = false; const out = {};
  const attach = () => {
    if (mesh || !GEO) return;
    mesh = new THREE.SkinnedMesh(headCovered ? occludedHeadGeometry() : GEO, own);
    mesh.bindMode = 'detached'; mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh); api.skinned.add(mesh);
  };
  if (!GEO && typeof window !== 'undefined') loadBody().then(attach, (e) => console.warn('fighter body:', e));
  const api = {
    group, materials: own, skeleton, skinned: new Set(),
    // a fitted armour shell for 'torso', 'legs' or 'arms' in this material, riding this body's bones (null until loaded)
    shell(slot, material) {
      const g = shellGeometry(slot); if (!g) return null;
      const m = new THREE.SkinnedMesh(g, material);
      m.bindMode = 'detached'; m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      group.add(m); api.skinned.add(m); return m;
    },
    // any rest-pose geometry that carries its own skinIndex/skinWeight over BONES (garb.js garments), riding this body
    wear(geo, material) {
      const m = new THREE.SkinnedMesh(geo, material);
      m.bindMode = 'detached'; m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true;
      group.add(m); api.skinned.add(m); return m;
    },
    coverHead(cover) {
      if(headCovered===cover)return;
      headCovered=cover;
      if(mesh)mesh.geometry=(cover?occludedHeadGeometry():GEO);
    },
    get ready() { return !!mesh; },
    get mesh() { return mesh; },
    // J: joints (world), fwd: facing, hq: head rotation, RW: breadth, limp: a ragdoll (feet hang off the shin)
    apply(J, fwd, hq, RW = 1, limp = false) {
      attach();
      const { rest } = restFrames(); rest.limp = limp;
      solve(J, fwd, hq, RW, rest, out);
      for (const [i, n] of BONES.entries()) { compose(out[n], bones[i].matrixWorld); }
      rest.limp = false;
    },
    frame(n) { return out[n]; },
    // a still copy of a skinned piece as it stands now (for armour torn off as debris)
    bake(m) {
      skeleton.update(); const src = m.geometry.getAttribute('position'), P = new Float32Array(src.count * 3), v = new THREE.Vector3();
      for (let i = 0; i < src.count; i++) { v.fromBufferAttribute(src, i); m.applyBoneTransform(i, v); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(m.geometry.index); g.computeVertexNormals();
      const o = new THREE.Mesh(g, m.material); o.castShadow = true; return o;
    },
    hasBone: (n) => BONES.includes(n),
    // matrix of a bone relative to rest, for things that ride a bone (armour plates)
    skinMatrix(n, m) { const i = BONES.indexOf(n); return m.multiplyMatrices(bones[i].matrixWorld, inverses[i]); },
    dispose() { for (const m of own) m.dispose(); group.removeFromParent(); },
  };
  attach();
  return api;
}
