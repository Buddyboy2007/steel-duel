// Blood: droplets that spray from a wound and fall under gravity, drips while a fighter bleeds,
// and splats left on the sand where drops land. Display only: the sim decides who bleeds and how much
// (snap.bleeding is the bleed rate); this only shows it. Normal blending, so blood reads dark, not glowing.
import * as THREE from 'three';
import { DROP } from './dot.js';

const DROP_N = 600, SPLAT_N = 220, FLOOR = 0.006;

// the stain's shape: a dense core that breaks up into speckle at the rim (white = blood)
function stainMap() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const x = c.getContext('2d'), img = x.createImageData(n, n);
  let seed = 7; const r = () => ((seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + 0x9e3779b9 >>> 0) / 4294967296);
  const lump = Array.from({ length: 9 }, () => [r() * 6.28, 0.06 + r() * 0.1]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = i / n - 0.5, dy = j / n - 0.5, d = Math.hypot(dx, dy) * 2, a = Math.atan2(dy, dx);
    const edge = 0.78 + lump.reduce((s, [p, k]) => s + Math.sin(a * 3 + p) * k * 0.5, 0);
    const v = Math.max(0, Math.min(1, (edge - d) / 0.12)) * (d > edge - 0.2 ? (r() < 0.75 ? 1 : 0.35) : 1);
    const o = (j * n + i) * 4; img.data[o] = img.data[o + 1] = img.data[o + 2] = v * 255; img.data[o + 3] = 255;
  }
  x.putImageData(img, 0, 0); return new THREE.CanvasTexture(c);
}

export class BloodFX {
  constructor(scene, rand = Math.random) {
    this.rand = rand;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DROP_N * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(DROP_N * 3), 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.035, map: DROP, alphaTest: 0.05, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
    this.points.frustumCulled = false; scene.add(this.points);
    this.drops = Array.from({ length: DROP_N }, () => ({ live: false, p: [0, -9, 0], v: [0, 0, 0], s: 1, c: 0 }));
    this.next = 0;
    // splats: one instanced disc, each a squashed blot lying on the floor
    const disc = new THREE.CircleGeometry(1, 10); disc.rotateX(-Math.PI / 2);
    // ragged edge so a splat is never a perfect circle
    const pos = disc.attributes.position;
    for (let i = 1; i < pos.count; i++) { const k = 0.75 + 0.5 * Math.abs(Math.sin(i * 2.7)); pos.setX(i, pos.getX(i) * k); pos.setZ(i, pos.getZ(i) * k); }
    // a soaked-in stain, not a glossy disc: dark venous red, a soft ragged edge from a noise alpha map, and very little
    // sky reflection (a glossy splat mirrored the grey overcast and read as pink-mauve petals on the sand)
    const uv = disc.attributes.uv; for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + pos.getX(i) * 0.4, 0.5 + pos.getZ(i) * 0.4);
    this.splats = new THREE.InstancedMesh(disc, new THREE.MeshStandardMaterial({ color: '#3a0603', roughness: 0.6, metalness: 0, envMapIntensity: 0.2, alphaMap: stainMap(), transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), SPLAT_N);
    this.splats.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.splats.count = 0; this.splats.receiveShadow = true; this.splats.renderOrder = 1;
    this.splats.frustumCulled = false; scene.add(this.splats);
    this.splatNext = 0; this.splatTotal = 0;
    this.drip = {};   // per fighter: { acc, zone }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._p = new THREE.Vector3(); this._y = new THREE.Vector3(0, 1, 0);
  }

  // A spray out of a wound: n drops thrown mostly along dir (the blow's direction), some straight down.
  spray(at, n, dir = null, speed = 2.2) {
    const r = this.rand;
    for (let i = 0; i < n; i++) {
      const d = this.drops[this.next]; this.next = (this.next + 1) % DROP_N;
      const th = r() * Math.PI * 2, k = speed * (0.25 + r() * 0.9);
      let vx = Math.cos(th) * k * 0.6, vy = (r() * 0.9 + 0.2) * k * 0.7, vz = Math.sin(th) * k * 0.6;
      if (dir) { vx += dir[0] * k * 0.8; vz += dir[2] * k * 0.8; vy += (dir[1] ?? 0) * k * 0.4; }
      d.live = true; d.p = [at[0] + (r() - 0.5) * 0.04, at[1] + (r() - 0.5) * 0.04, at[2] + (r() - 0.5) * 0.04]; d.v = [vx, vy, vz];
      d.s = 0.5 + r() * 0.9; d.c = 0.28 + r() * 0.2;
    }
  }

  // A drop that lands leaves a blot; big sprays leave a few big ones.
  splat(x, z, size) {
    const i = this.splatNext; this.splatNext = (this.splatNext + 1) % SPLAT_N; this.splatTotal++;
    const r = this.rand, s = size * (0.6 + r() * 0.8);
    this._q.setFromAxisAngle(this._y, r() * Math.PI * 2);
    this._s.set(s * (1 + r() * 0.8), 1, s);
    this._p.set(x, FLOOR + (this.splatTotal % 7) * 0.0004, z);   // tiny stagger so overlapping blots never z-fight
    this._m.compose(this._p, this._q, this._s);
    this.splats.setMatrixAt(i, this._m);
    this.splats.count = Math.min(SPLAT_N, Math.max(this.splats.count, i + 1));
    this.splats.instanceMatrix.needsUpdate = true;
  }

  // Note which body part opened the latest wound, so the drips come from there.
  wound(who, zone) { (this.drip[who] ??= { acc: 0, zone }).zone = zone; }

  // Per frame: bleeders drip from the wound at a pace set by their bleed rate; drops fall and land.
  update(dt, bleeders) {
    const r = this.rand;
    for (const b of bleeders) {
      if (!(b.rate > 0.02) || !b.joints) continue;
      const st = (this.drip[b.id] ??= { acc: 0, zone: 'torso' });
      st.acc += dt * (1.5 + b.rate * 7);
      const J = b.joints, src = st.zone === 'head' ? J.neck : st.zone === 'legs' ? J.kneeL : st.zone === 'arms' ? J.elbowR : J.chest;
      while (st.acc >= 1) {
        st.acc -= 1;
        const d = this.drops[this.next]; this.next = (this.next + 1) % DROP_N;
        d.live = true; d.p = [src[0] + (r() - 0.5) * 0.12, src[1] - 0.05 - r() * 0.1, src[2] + (r() - 0.5) * 0.12]; d.v = [(r() - 0.5) * 0.2, -0.2, (r() - 0.5) * 0.2];
        d.s = 0.4 + r() * 0.4; d.c = 0.25 + r() * 0.15;
      }
    }
    const P = this.points.geometry.attributes.position.array, C = this.points.geometry.attributes.color.array;
    for (let i = 0; i < DROP_N; i++) {
      const d = this.drops[i];
      if (d.live) {
        d.v[1] -= 9.8 * dt;
        for (let k = 0; k < 3; k++) d.p[k] += d.v[k] * dt;
        if (d.p[1] <= FLOOR) { d.live = false; this.splat(d.p[0], d.p[2], 0.018 + d.s * 0.03); }
      }
      P[i * 3] = d.p[0]; P[i * 3 + 1] = d.live ? d.p[1] : -50; P[i * 3 + 2] = d.p[2];
      C[i * 3] = d.c; C[i * 3 + 1] = d.c * 0.08; C[i * 3 + 2] = d.c * 0.06;
    }
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.color.needsUpdate = true;
  }

  clear() {
    for (const d of this.drops) d.live = false;
    this.splats.count = 0; this.splatNext = 0; this.splatTotal = 0; this.drip = {};
  }
}
