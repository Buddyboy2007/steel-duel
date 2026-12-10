// Projectiles on screen, view only: one look per ranged kind, synced each frame to world.projectiles.
//   fireball  — a roiling orange core in a big glow, shedding embers that rise
//   iceball   — a faceted pale-blue ball in a cold halo, shedding frost that falls
//   lightning — a jagged violet-white bolt re-drawn every frame along its path
//   arrow     — wooden shaft, iron head, fletching; turns with its flight
//   crossbow  — a short thick bolt with stiff vanes
//   revolver  — a bright tracer streak (the ball itself is too small and fast to see)
// Every shot also leaves a fading streak behind it. Nothing here touches the sim.
import * as THREE from 'three';
import { RANGED } from '../src/sim/catalog.js';
import { GLOW } from './fx.js';

const Z = new THREE.Vector3(0, 0, 1), _v = new THREE.Vector3(), _q = new THREE.Quaternion();
const TRAIL_N = 14, BOLT_N = 9;
const add = (m) => { m.blending = THREE.AdditiveBlending; m.transparent = true; m.depthWrite = false; return m; };

function shaft(len, r, head, fletch, wood) {
  const g = new THREE.Group();
  const s = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), wood); s.rotation.x = Math.PI / 2; g.add(s);
  const h = new THREE.Mesh(new THREE.ConeGeometry(r * 3, head, 6), new THREE.MeshStandardMaterial({ color: '#7d8186', metalness: 0.8, roughness: 0.4 }));
  h.rotation.x = Math.PI / 2; h.position.z = len / 2 + head / 2; g.add(h);
  for (let k = 0; k < 3; k++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(fletch[0], fletch[1]), new THREE.MeshStandardMaterial({ color: fletch[2], side: THREE.DoubleSide, roughness: 0.9 }));
    f.position.z = -len / 2 + fletch[1] / 2; f.rotation.set(Math.PI / 2, 0, 0); const w = new THREE.Group(); w.rotation.z = (k / 3) * Math.PI * 2; f.position.x = fletch[0] / 2; w.add(f); g.add(w);
  }
  return g;
}

function build(kind) {
  const R = RANGED[kind] ?? RANGED.arrow, g = new THREE.Group(), col = new THREE.Color(R.color);
  const glow = (size, color, a = 1) => { const s = new THREE.Sprite(add(new THREE.SpriteMaterial({ map: GLOW, color, opacity: a }))); s.scale.setScalar(size); g.add(s); return s; };
  const v = { g, kind, glows: [], spin: null, bolt: null };
  switch (R.look ?? kind) {
    case 'ice': {   // hail: a cluster of jagged shards
      const c = new THREE.Group(); g.add(c);
      for (let k = 0; k < 5; k++) {
        const s = new THREE.Mesh(new THREE.OctahedronGeometry(R.radius * (0.45 + 0.1 * k), 0), new THREE.MeshPhysicalMaterial({ color: '#e0f6ff', emissive: '#3a8fb8', emissiveIntensity: 0.5, roughness: 0.1, clearcoat: 1, flatShading: true }));
        s.position.set(Math.sin(k * 2.4) * R.radius * 0.6, Math.cos(k * 1.7) * R.radius * 0.6, Math.sin(k * 3.1) * R.radius * 0.5); s.scale.set(0.6, 1.6, 0.6); c.add(s);
      }
      v.spin = c; v.glows.push(glow(R.radius * 4, '#bfeaff', 0.7));
      break;
    }
    case 'orb': {   // aero, bio, holy, drain: a glowing core in its own colour
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(R.radius * 0.7, 1), add(new THREE.MeshBasicMaterial({ color: col.clone().lerp(new THREE.Color('#ffffff'), 0.5) })));
      g.add(core); v.spin = core;
      v.glows.push(glow(R.radius * (kind === 'holy' ? 7 : 5), R.color), glow(R.radius * 2.4, '#ffffff', 0.8));
      break;
    }
    case 'rock':
    case 'meteor': {   // quake's boulder, meteor's burning rock
      const core = new THREE.Mesh(new THREE.DodecahedronGeometry(R.radius, 0), new THREE.MeshStandardMaterial({ color: kind === 'meteor' ? '#3a2a22' : '#7a5a3a', emissive: kind === 'meteor' ? '#a02a08' : '#000000', emissiveIntensity: 0.8, roughness: 0.95, flatShading: true }));
      g.add(core); v.spin = core;
      if (kind === 'meteor') v.glows.push(glow(R.radius * 6, '#ff5a1a'), glow(R.radius * 3, '#ffc060'));
      break;
    }
    case 'fireball': {
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(R.radius * 0.8, 1), add(new THREE.MeshBasicMaterial({ color: '#ffd080' })));
      g.add(core); v.spin = core;
      v.glows.push(glow(R.radius * 5, '#ff7a1a'), glow(R.radius * 2.6, '#ffe0a0'));
      break;
    }
    case 'iceball': {
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(R.radius, 0), new THREE.MeshPhysicalMaterial({ color: '#c8f0ff', emissive: '#3a8fb8', emissiveIntensity: 0.6, roughness: 0.1, metalness: 0, clearcoat: 1, flatShading: true }));
      g.add(core); v.spin = core;
      v.glows.push(glow(R.radius * 4.5, '#7fd4ff', 0.8));
      break;
    }
    case 'lightning': {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BOLT_N * 3), 3));
      v.bolt = new THREE.Line(geo, add(new THREE.LineBasicMaterial({ color: '#f4f0ff' }))); v.bolt.frustumCulled = false;
      v.bolt2 = new THREE.Line(geo.clone(), add(new THREE.LineBasicMaterial({ color: '#9c86ff', opacity: 0.7 }))); v.bolt2.frustumCulled = false;
      v.glows.push(glow(0.5, '#b8a8ff', 0.9), glow(0.18, '#ffffff'));
      break;
    }
    case 'arrow': g.add(shaft(0.7, 0.006, 0.05, [0.025, 0.1, '#e9e2d0'], new THREE.MeshStandardMaterial({ color: '#a88456', roughness: 0.8 }))); break;
    case 'crossbow': g.add(shaft(0.36, 0.009, 0.045, [0.02, 0.06, '#5a3e28'], new THREE.MeshStandardMaterial({ color: '#6e5236', roughness: 0.8 }))); break;
    case 'revolver': {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.002, 1.4, 5), add(new THREE.MeshBasicMaterial({ color: '#ffe3a0' })));
      tr.rotation.x = Math.PI / 2; tr.position.z = -0.7; g.add(tr);
      v.glows.push(glow(0.12, '#ffd27a'));
      break;
    }
  }
  // the streak left behind: a line through the last few positions, fading to nothing
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  tg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  v.trail = new THREE.Line(tg, add(new THREE.LineBasicMaterial({ vertexColors: true }))); v.trail.frustumCulled = false;
  v.trailCol = kind === 'arrow' || kind === 'crossbow' ? new THREE.Color('#d8ccb0').multiplyScalar(0.5) : col;
  v.hist = []; v.g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return v;
}

export class ShotView {
  // emit(at, color, n, speed, gravity): the viewer's spark burst, used for embers and frost
  constructor(scene, emit) { this.scene = scene; this.emit = emit; this.live = new Map(); this.t = 0; }

  sync(projectiles, alpha, dt) {
    this.t += dt;
    const seen = new Set();
    for (const p of projectiles ?? []) {
      seen.add(p.id);
      let v = this.live.get(p.id);
      if (!v) { v = build(p.kind); this.live.set(p.id, v); this.scene.add(v.g, v.trail); if (v.bolt) this.scene.add(v.bolt, v.bolt2); }
      const a = p.prev ?? p.pos, at = [a[0] + (p.pos[0] - a[0]) * alpha, a[1] + (p.pos[1] - a[1]) * alpha, a[2] + (p.pos[2] - a[2]) * alpha];
      v.g.position.fromArray(at);
      _v.fromArray(p.vel); const sp = _v.length() || 1; _v.divideScalar(sp);
      _q.setFromUnitVectors(Z, _v); v.g.quaternion.copy(_q);
      if (v.spin) { v.spin.rotation.x += dt * 9; v.spin.rotation.y += dt * 6; }
      const flick = 0.85 + 0.15 * Math.sin(this.t * 37 + p.id) * Math.sin(this.t * 13.7);
      for (const s of v.glows) s.material.opacity = Math.min(1, flick);
      if (p.kind === 'fireball' && Math.random() < 0.8) this.emit(at, Math.random() < 0.5 ? '#ff8a2a' : '#ffd060', 2, 0.6, -1.2);
      if ((p.kind === 'iceball' || p.kind === 'hail') && Math.random() < 0.6) this.emit(at, '#e0f8ff', 1, 0.4, 4);
      if (p.kind === 'meteor' && Math.random() < 0.9) this.emit(at, Math.random() < 0.5 ? '#ff6a1a' : '#ffd060', 3, 0.8, -1);
      if (p.kind === 'bio' && Math.random() < 0.5) this.emit(at, '#a8e060', 1, 0.3, -0.5);
      if (p.kind === 'quake' && Math.random() < 0.5) this.emit(at, '#a08060', 1, 0.6, 8);
      if ((p.kind === 'aero' || p.kind === 'holy' || p.kind === 'drain') && Math.random() < 0.5) this.emit(at, RANGED[p.kind].color, 1, 0.5, 0);
      if (v.bolt) this.zigzag(v, at, _v);
      // trail
      v.hist.unshift(at); if (v.hist.length > TRAIL_N) v.hist.length = TRAIL_N;
      const P = v.trail.geometry.attributes.position.array, C = v.trail.geometry.attributes.color.array;
      for (let i = 0; i < TRAIL_N; i++) {
        const h = v.hist[Math.min(i, v.hist.length - 1)], k = (1 - i / (TRAIL_N - 1)) * (i < v.hist.length ? 1 : 0);
        P[i * 3] = h[0]; P[i * 3 + 1] = h[1]; P[i * 3 + 2] = h[2];
        C[i * 3] = v.trailCol.r * k; C[i * 3 + 1] = v.trailCol.g * k; C[i * 3 + 2] = v.trailCol.b * k;
      }
      v.trail.geometry.attributes.position.needsUpdate = true; v.trail.geometry.attributes.color.needsUpdate = true;
    }
    for (const [id, v] of this.live) if (!seen.has(id)) this.drop(id, v);
  }

  // a fresh crooked bolt from the head of the shot back along its path, every frame
  zigzag(v, at, dir) {
    const side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize(), up = new THREE.Vector3().crossVectors(side, dir);
    for (const line of [v.bolt, v.bolt2]) {
      const P = line.geometry.attributes.position.array;
      for (let i = 0; i < BOLT_N; i++) {
        const back = (i / (BOLT_N - 1)) * 1.6, j = i === 0 ? 0 : 0.07 * (1 + i * 0.1);
        const a = (Math.random() - 0.5) * 2 * j, b = (Math.random() - 0.5) * 2 * j;
        P[i * 3] = at[0] - dir.x * back + side.x * a + up.x * b; P[i * 3 + 1] = at[1] - dir.y * back + side.y * a + up.y * b; P[i * 3 + 2] = at[2] - dir.z * back + side.z * a + up.z * b;
      }
      line.geometry.attributes.position.needsUpdate = true;
    }
  }

  drop(id, v) {
    v.g.removeFromParent(); v.trail.removeFromParent(); v.bolt?.removeFromParent(); v.bolt2?.removeFromParent();
    v.g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); v.trail.geometry.dispose(); v.bolt?.geometry.dispose(); v.bolt2?.geometry.dispose();
    this.live.delete(id);
  }
  where(id) { const v = this.live.get(id); return v ? v.g.position.toArray() : null; }
  clear() { for (const [id, v] of this.live) this.drop(id, v); }
}

// what a shot looks like when it lands or is stopped, per kind: [spark colour, count, speed, gravity, glow colour]
export const SHOT_IMPACT = {
  fireball:  ['#ff8a2a', 34, 2.6, -1, '#ff7a1a'],
  iceball:   ['#e4f8ff', 30, 2.8, 7, '#8fdcff'],
  lightning: ['#e6deff', 30, 4.5, 2, '#b8a8ff'],
  hail:      ['#e4f8ff', 36, 3.2, 8, '#bfeaff'],
  aero:      ['#c8ffe0', 30, 4, 0, '#9ff0c8'],
  bio:       ['#a8e060', 28, 1.6, -0.5, '#8fd14a'],
  quake:     ['#a08060', 40, 3, 9, '#c09060'],
  holy:      ['#fffbe8', 44, 3.5, 0, '#fff6d0'],
  meteor:    ['#ff7a2a', 60, 4, 4, '#ff5a1a'],
  drain:     ['#e070c0', 30, 2.4, 0, '#c04aa0'],
  arrow:     ['#d8c8a0', 10, 2.2, 9, '#ffe0a0'],
  crossbow:  ['#c8b890', 14, 2.6, 9, '#ffe0a0'],
  revolver:  ['#ffd27a', 16, 4, 9, '#fff0c0'],
};
