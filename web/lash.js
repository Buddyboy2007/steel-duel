// A living lash or chain (view only): a verlet rope from the grip to the weapon's tip. The sim still treats the
// weapon as one straight segment (its hitbox never changes); this only decides how the rope is DRAWN between the
// hand and that segment's tip. At rest it hangs and drags on the sand; in a windup it trails the hand; in the
// strike it rolls out along the sim's line and its end is pinned to the sim tip, so a hit lands where it is drawn.
import * as THREE from 'three';

const G = 9.8, FLOOR = 0.015, ITER = 10, _v = new THREE.Vector3(), _w = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);

export class Lash {
  // parent: the group to draw in (world space). n: nodes. length: rope length (m).
  // seg(i, n): a Mesh for the span from node i to i+1, unit tall along +y (scaled to the span each frame).
  // end: an Object3D drawn at the last node, its +y along the last span. sag: how much it droops at rest.
  constructor({ parent, n = 18, length = 1.3, seg, end = null, heavy = 0 }) {
    this.n = n; this.L = length / (n - 1); this.heavy = heavy;
    this.p = Array.from({ length: n }, () => new THREE.Vector3());
    this.q = Array.from({ length: n }, () => new THREE.Vector3());
    this.segs = []; for (let i = 0; i < n - 1; i++) { const m = seg(i, n); m.castShadow = true; m.matrixAutoUpdate = true; parent.add(m); this.segs.push(m); }
    this.end = end; if (end) parent.add(end);
    this.fresh = true; this.prevDrive = 0;
  }
  set visible(v) { for (const m of this.segs) m.visible = v; if (this.end) this.end.visible = v; }

  // Place the same authored curve that the collision sweep evaluates.
  setPath(points) {
    if (!points || points.length !== this.n) return;
    for (let i = 0; i < this.n; i++) {
      this.p[i].fromArray(points[i]);
      this.q[i].copy(this.p[i]);
    }
    this.fresh = false;
    for (let i = 0; i < this.n - 1; i++) {
      const m = this.segs[i], a = this.p[i], b = this.p[i + 1];
      _v.subVectors(b, a);
      const d = _v.length();
      m.position.addVectors(a, b).multiplyScalar(0.5);
      if (d > 1e-5) m.quaternion.setFromUnitVectors(Y, _v.multiplyScalar(1 / d));
      if (m.userData.stretch !== false) m.scale.y = Math.max(d, 1e-4) * (m.userData.over ?? 1.04);
      if (m.userData.twist) m.rotateY(i % 2 ? Math.PI / 2 : 0);
    }
    if (this.end) {
      const a = this.p[this.n - 2], b = this.p[this.n - 1];
      _v.subVectors(b, a);
      const d = _v.length();
      this.end.position.copy(b);
      if (d > 1e-5) this.end.quaternion.setFromUnitVectors(Y, _v.multiplyScalar(1 / d));
    }
  }

  // anchor: the grip end (world). tip: the sim's weapon tip (world). drive: 0 slack, 1 a strike rolling out.
  update(anchor, tip, drive, dt) {
    const { p, q, n, L } = this;
    if (!Number.isFinite(anchor.x + anchor.y + anchor.z + tip.x + tip.y + tip.z)) return;
    if (this.fresh || p[0].distanceToSquared(anchor) > 1.5) {
      // lay it out along the sim's line, so the first frame is not a rope falling from the sky
      for (let i = 0; i < n; i++) {
        const t = i / (n-1);
        if(drive > .8) p[i].lerpVectors(anchor,tip,t);
        else { p[i].lerpVectors(anchor,tip,t*.28);p[i].y=Math.max(FLOOR,anchor.y-i*L*.94); }
        q[i].copy(p[i]);
      }
      this.fresh = false;
    }
    const h = Math.min(dt, 1 / 30);
    if (h > 0) {
      // verlet: carry the motion on (a little air drag), fall, stay on the floor
      for (let i = 1; i < n; i++) {
        _v.subVectors(p[i], q[i]).multiplyScalar(0.985); q[i].copy(p[i]);
        p[i].add(_v); p[i].y -= G * h * h * (1 + this.heavy * (i === n - 1 ? 2 : 0));
        if (p[i].y < FLOOR) { p[i].y = FLOOR; q[i].x = p[i].x - (p[i].x - q[i].x) * 0.6; q[i].z = p[i].z - (p[i].z - q[i].z) * 0.6; }
      }
      // the arm's intent: pull each node toward its place on the sim's straight line, harder toward the tip,
      // so the stroke rolls out from the hand like a wave instead of moving as a rod
      if (drive > 0.001) for (let i = 1; i < n; i++) {
        const t = i / (n - 1), k = drive * (0.25 + 0.75 * t) * (drive > 0.8 ? 0.9 : 0.35);
        _w.lerpVectors(anchor, tip, t); p[i].lerp(_w, k);
      }
    }
    p[0].copy(anchor); q[0].copy(anchor);
    const pin = drive > 0.8;
    for (let it = 0; it < ITER; it++) {
      for (let i = 0; i < n - 1; i++) {
        const a = p[i], b = p[i + 1]; _v.subVectors(b, a); const d = _v.length() || 1e-6, e = (d - L) / d;
        if (i === 0) b.addScaledVector(_v, -e);
        else { a.addScaledVector(_v, e * 0.5); b.addScaledVector(_v, -e * 0.5); }
      }
      for (let i = 1; i < n; i++) p[i].y = Math.max(FLOOR, p[i].y);
      if (pin) p[n - 1].copy(tip);
      p[0].copy(anchor);
    }
    // draw: each span is a unit-tall piece stretched between its two nodes
    for (let i = 0; i < n - 1; i++) {
      const m = this.segs[i], a = p[i], b = p[i + 1];
      _v.subVectors(b, a); const d = _v.length();
      m.position.addVectors(a, b).multiplyScalar(0.5);
      if (d > 1e-5) m.quaternion.setFromUnitVectors(Y, _v.multiplyScalar(1 / d));
      if (m.userData.stretch !== false) m.scale.y = Math.max(d, 1e-4) * (m.userData.over ?? 1.04);
      if (m.userData.twist) m.rotateY(i % 2 ? Math.PI / 2 : 0);
    }
    if (this.end) {
      const a = p[n - 2], b = p[n - 1]; _v.subVectors(b, a); const d = _v.length();
      this.end.position.copy(b); if (d > 1e-5) this.end.quaternion.setFromUnitVectors(Y, _v.multiplyScalar(1 / d));
    }
  }
  tipPos() { return this.p[this.n - 1]; }
  dispose() { for (const m of this.segs) m.removeFromParent(); this.end?.removeFromParent(); }
}
