// Ragdoll for a fighter who goes down (knocked down or defeated): presentation only, never fed back into the sim.
//
// When the sim marks a fighter down or dead it snaps them to a lying pose. The viewer replaces that with a
// Verlet ragdoll that starts from the last standing pose, takes the finishing blow's direction as
// a shove, and falls under gravity. It is deterministic: a fixed 120 Hz step, no randomness, and
// inputs taken only from sim snapshots and events. That way the key-moment replay of a KO shows
// exactly the same fall as the live round. Every particle stays inside the painted ring
// (it is a boundary for falling bodies too) and out of the standing winner.
//
// Pure math with no three.js, so node tests can run it.

export const RING_PAINT = 6.92;           // inner edge of the lime-wash ring (arena radius 7.0 − 0.08)
const H = 1 / 120, G = -9.81, ITER = 10, DAMP = 0.995;

const RAD = {
  pelvis: 0.12, chest: 0.14, neck: 0.07, head: 0.11, shoulderL: 0.07, shoulderR: 0.07, elbowL: 0.05, elbowR: 0.05,
  handL: 0.05, handR: 0.05, hipL: 0.08, hipR: 0.08, kneeL: 0.07, kneeR: 0.07, ankleL: 0.06, ankleR: 0.06,
};
export const JOINTS = Object.keys(RAD);
// inverse mass: the trunk is heavy, hands and feet light
const INV = { pelvis: 0.5, chest: 0.5, neck: 1, head: 0.9, shoulderL: 0.8, shoulderR: 0.8, hipL: 0.8, hipR: 0.8, elbowL: 1.4, elbowR: 1.4, handL: 1.8, handR: 1.8, kneeL: 1.2, kneeR: 1.2, ankleL: 1.5, ankleR: 1.5 };

// [a, b, stiffness]: rest lengths are measured from the starting pose, so the body keeps its proportions
const LINKS = [
  // upper trunk, rigid: chest, neck, shoulders, head
  ...pairs(['chest', 'neck', 'shoulderL', 'shoulderR', 'head']).map(([a, b]) => [a, b, 1]),
  // lower trunk, rigid: pelvis and hips
  ...pairs(['pelvis', 'hipL', 'hipR']).map(([a, b]) => [a, b, 1]),
  // spine: firm along its length, a little give for bending
  ['pelvis', 'chest', 1], ['pelvis', 'neck', 0.35], ['hipL', 'chest', 0.25], ['hipR', 'chest', 0.25], ['pelvis', 'shoulderL', 0.2], ['pelvis', 'shoulderR', 0.2],
  // limbs
  ['shoulderL', 'elbowL', 1], ['elbowL', 'handL', 1], ['shoulderR', 'elbowR', 1], ['elbowR', 'handR', 1],
  ['hipL', 'kneeL', 1], ['kneeL', 'ankleL', 1], ['hipR', 'kneeR', 1], ['kneeR', 'ankleR', 1],
];
// [a, b, minimum distance]: stop limbs folding through themselves
const APART = [['hipL', 'ankleL', 0.36], ['hipR', 'ankleR', 0.36], ['shoulderL', 'handL', 0.2], ['shoulderR', 'handR', 0.2], ['pelvis', 'head', 0.6], ['kneeL', 'kneeR', 0.14], ['ankleL', 'ankleR', 0.12], ['handL', 'head', 0.14], ['handR', 'head', 0.14]];

function pairs(ids) { const o = []; for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) o.push([ids[i], ids[j]]); return o; }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addS = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clampLen = (a, m) => { const l = len(a); return l > m ? [a[0] * m / l, a[1] * m / l, a[2] * m / l] : a; };

// Body forward, from the trunk: up × (right shoulder − left shoulder). Matches the sim's yaw when standing.
export function bodyForward(J) { return norm(cross(norm(sub(J.neck, J.pelvis)), sub(J.shoulderR, J.shoulderL))); }

export class Ragdoll {
  // from:  the last standing pose { joints, weapon, shield } (world space)
  // prev:  the pose one sim tick earlier (for the body's own momentum), or null
  // dtPose: seconds between prev and from
  // blow:  { dir:[x,z], damage, zone } for the hit that dropped them, or null (bled out: a backward slump)
  // keepWeapon: a knockdown keeps hold of the weapon; a defeat lets it go
  constructor({ from, prev = null, dtPose = 1 / 60, blow = null, keepWeapon = false }) {
    this.p = {}; this.o = {}; this.inv = { ...INV }; this.rad = { ...RAD };
    const vel = {};
    for (const k of JOINTS) {
      this.p[k] = [...from.joints[k]];
      vel[k] = prev?.joints?.[k] ? clampLen(sub(from.joints[k], prev.joints[k]).map((x) => x / dtPose), 4) : [0, 0, 0];
    }
    // the weapon: held at its grip through a knockdown, or out of the hand on a defeat
    const w = from.weapon;
    this.p.wa = [...w.a]; this.p.wb = [...w.b]; this.inv.wa = this.inv.wb = 1.2; this.rad.wa = this.rad.wb = 0.035;
    vel.wa = vel.wb = [...vel.handR];
    this.wLen = len(sub(w.b, w.a));
    this.grip = keepWeapon ? Math.min(1, Math.max(0, dot(sub(from.joints.handR, w.a), norm(sub(w.b, w.a))) / (this.wLen || 1))) : null;
    // the shield stays strapped to the left forearm: a particle held rigid to elbow and hand
    this.shieldBase = from.shield ? { ...from.shield, active: false } : null;
    if (this.shieldBase) {
      this.p.sh = [...from.shield.center]; this.inv.sh = 0.9; this.rad.sh = 0.04; vel.sh = [...vel.handL];
      const fr = this.forearmFrame(); const n = from.shield.normal;
      this.shN = [dot(n, fr.u), dot(n, fr.c), dot(n, fr.w)];
    }
    // the finishing blow shoves the struck part hardest, the upper body next, the whole body a little
    const fwd = bodyForward(from.joints);
    const s = blow ? Math.min(3.4, 1.3 + (blow.damage ?? 10) * 0.045) : 0.7;
    const d = blow ? norm([blow.dir[0], 0, blow.dir[1]]) : [-fwd[0], 0, -fwd[2]];
    const zoneJ = { head: ['head', 'neck'], torso: ['chest', 'neck'], arms: ['elbowL', 'elbowR', 'shoulderL', 'shoulderR'], legs: ['kneeL', 'kneeR'] }[blow?.zone] ?? ['chest'];
    for (const k of JOINTS) {
      let v = addS(vel[k], d, s * 0.3);
      if (['chest', 'neck', 'head', 'shoulderL', 'shoulderR'].includes(k)) v = addS(v, d, s * 0.45);
      if (zoneJ.includes(k)) v = addS(v, d, s * 0.6);
      if (k === 'pelvis' || k === 'hipL' || k === 'hipR') v = addS(v, [0, -1, 0], 0.9);   // the legs go out from under them
      if (k === 'kneeL' || k === 'kneeR') v = addS(addS(v, fwd, 0.9), [0, -1, 0], 0.4);
      vel[k] = v;
    }
    for (const k of Object.keys(this.p)) this.o[k] = addS(this.p[k], vel[k], -H);
    this.rest = LINKS.map(([a, b, k]) => [a, b, k, len(sub(this.p[a], this.p[b]))]);
    // a body that went down hunched keeps its hunch: no minimum gap wider than the one it started with
    this.apart = APART.map(([a, b, m]) => [a, b, Math.min(m, len(sub(this.p[a], this.p[b])))]);
    if (this.shieldBase) for (const j of ['elbowL', 'handL']) this.rest.push(['sh', j, 1, len(sub(this.p.sh, this.p[j]))]);
    this.clock = 0; this.steps = 0; this.t = 0; this.still = 0; this.asleep = false;
  }

  forearmFrame() {
    const u = norm(sub(this.p.handL, this.p.elbowL));
    const off = sub(this.p.sh, this.p.elbowL), c0 = addS(off, u, -dot(off, u));
    const c = len(c0) > 1e-4 ? norm(c0) : norm(cross(u, [0, 1, 0.001]));
    return { u, c, w: cross(u, c) };
  }
  shieldNormal() { const f = this.forearmFrame(), n = this.shN; return norm([f.u[0] * n[0] + f.c[0] * n[1] + f.w[0] * n[2], f.u[1] * n[0] + f.c[1] * n[1] + f.w[1] * n[2], f.u[2] * n[0] + f.c[2] * n[1] + f.w[2] * n[2]]); }

  release() { this.grip = null; this.asleep = false; this.still = 0; }

  // A defeat (never a knockdown): the finishing impact throws the body back and off its feet. The upper body
  // leads, the pelvis lifts, the legs trail, so it reads as flying back from the blow rather than a slide.
  // onGround: finished while already lying down, so it is a heave along the ground, not a flight.
  launch(blow, onGround = false) {
    const fwd = bodyForward(this.p);
    const d = blow ? norm([blow.dir[0], 0, blow.dir[1]]) : [-fwd[0], 0, -fwd[2]];
    const power = blow ? Math.min(6.2, 3.4 + (blow.damage ?? 14) * 0.07) : 2.4;
    const lift = (onGround ? 0.9 : 2.3) * (blow ? 1 : 0.6);
    const k = onGround ? 0.55 : 1;
    const upper = ['chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR'];
    for (const j of JOINTS) {
      const lead = upper.includes(j) ? 1.15 : j.startsWith('hip') || j === 'pelvis' ? 1 : 0.7;
      const up = upper.includes(j) ? lift : j.startsWith('hip') || j === 'pelvis' ? lift * 0.9 : lift * 0.55;
      this.o[j] = addS(addS(this.o[j], d, -power * lead * k * H), [0, 1, 0], -up * H);
    }
    for (const j of ['wa', 'wb', 'sh']) if (this.o[j]) this.o[j] = addS(addS(this.o[j], d, -power * 0.8 * k * H), [0, 1, 0], -lift * 0.8 * H);
    this.asleep = false; this.still = 0; this.launched = true;
  }

  // a further hit while already down (or the finishing blow on a knocked-down body): a shove, no new fall
  shove(blow) {
    if (!blow) return;
    const s = Math.min(2.4, 0.8 + (blow.damage ?? 10) * 0.035), d = norm([blow.dir[0], 0, blow.dir[1]]);
    const zoneJ = { head: ['head', 'neck'], torso: ['chest', 'neck'], arms: ['elbowL', 'elbowR', 'shoulderL', 'shoulderR'], legs: ['kneeL', 'kneeR', 'ankleL', 'ankleR'] }[blow.zone] ?? ['chest'];
    for (const k of JOINTS) {
      let v = addS([0, 0.25, 0], d, s * 0.2);
      if (zoneJ.includes(k)) v = addS(v, d, s * 0.8);
      this.o[k] = addS(this.o[k], v, -H);
    }
    this.asleep = false; this.still = 0;
  }

  // A severing finisher (view only). The viewer runs two copies of the same ragdoll, one for the body and one for the
  // piece cut away. In each, the joints on the far side of the cut become ghosts: near-weightless, no gravity,
  // no floor, and held rigid to the cut, so the stub's mesh keeps its shape. They are never drawn; the view
  // clips at the cut. throwPiece: { dir:[x,z], power } sends this copy's real joints flying.
  sever(ghosts, throwPiece = null) {
    this.ghost = new Set(ghosts);
    for (const k of this.ghost) { this.inv[k] = (this.inv[k] ?? 1) * 40; this.rad[k] = 0; }
    this.rest = this.rest.map(([a, b, k, r]) => [a, b, this.ghost.has(a) || this.ghost.has(b) ? 1 : k, r]);
    this.apart = this.apart.filter(([a, b]) => !this.ghost.has(a) && !this.ghost.has(b));
    if (this.ghost.has('handR')) this.grip = null;
    if (throwPiece) {
      const d = norm([throwPiece.dir[0], 0, throwPiece.dir[1]]), side = [-d[2], 0, d[0]], pw = throwPiece.power;
      for (const j of JOINTS) if (!this.ghost.has(j)) {
        const sp = (JOINTS.indexOf(j) % 3 - 1) * 0.35;   // a little spread so the piece tumbles
        this.o[j] = addS(addS(addS(this.o[j], d, -pw * H), [0, 1, 0], -(throwPiece.up ?? 2.6) * H), side, -sp * pw * H);
      }
    }
    this.asleep = false; this.still = 0;
  }

  // Advance by sim seconds (scaled by play speed; 0 while paused or frozen). obstacles: [{ x, z, r, top }].
  // anchor { x, z }: where the sim says the fighter lies; a knocked-down body drifts back toward it so getting up starts close.
  advance(dt, obstacles = [], anchor = null) {
    this.anchor = anchor;
    if (this.asleep || !(dt > 0)) return;
    // count whole steps from the total so frame rate never changes how many steps run
    this.clock += dt;
    const due = Math.floor(this.clock / H + 1e-6);
    let n = 0;
    while (!this.asleep && this.steps < due && n++ < 480) { this.steps++; this.step(obstacles); }
    if (this.steps < due) { this.steps = due; this.clock = due * H; }   // a very long hitch: drop the backlog
  }

  step(obstacles) {
    const P = this.p, O = this.o, ids = Object.keys(P);
    let moved = 0;
    for (const k of ids) {
      const p = P[k], o = O[k];
      const v = [(p[0] - o[0]) * DAMP, (p[1] - o[1]) * DAMP, (p[2] - o[2]) * DAMP];
      moved = Math.max(moved, len(v));
      O[k] = p; P[k] = [p[0] + v[0], p[1] + v[1] + (this.ghost?.has(k) ? 0 : G * H * H), p[2] + v[2]];
    }
    if (this.anchor && this.t > 0.4) { const pv = P.pelvis; pv[0] += (this.anchor.x - pv[0]) * 0.006; pv[2] += (this.anchor.z - pv[2]) * 0.006; }
    for (let it = 0; it < ITER; it++) {
      for (const [a, b, k, r] of this.rest) this.link(a, b, r, k, false);
      for (const [a, b, m] of this.apart) this.link(a, b, m, 1, true);
      this.link('wa', 'wb', this.wLen, 1, false);
      if (this.grip != null) this.hold();
      this.knees();
      for (const k of ids) if (!this.ghost?.has(k)) this.bounds(k, obstacles);
    }
    // sand friction: whatever touches the ground loses most of its slide
    for (const k of ids) {
      const p = P[k], o = O[k], r = this.rad[k];
      if (p[1] <= r + 0.004) { o[0] += (p[0] - o[0]) * 0.25; o[2] += (p[2] - o[2]) * 0.25; }
    }
    this.t += H;
    this.still = moved < 0.0004 ? this.still + 1 : 0;
    if (this.t > 2 && this.still > 60) this.asleep = true;
  }

  link(a, b, rest, k, minOnly) {
    const pa = this.p[a], pb = this.p[b], d = sub(pb, pa), l = len(d) || 1e-6;
    if (minOnly && l >= rest) return;
    const wa = this.inv[a], wb = this.inv[b], f = ((l - rest) / l) * k / (wa + wb);
    this.p[a] = addS(pa, d, f * wa); this.p[b] = addS(pb, d, -f * wb);
  }

  // the right hand keeps hold of the weapon's grip; the weapon swings loose around it
  hold() {
    const a = this.p.wa, b = this.p.wb, g = this.grip, h = this.p.handR;
    const at = [a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g, a[2] + (b[2] - a[2]) * g], d = sub(h, at);
    const wh = this.inv.handR, ww = 0.6, k = ww / (wh + ww);
    this.p.wa = addS(a, d, k); this.p.wb = addS(b, d, k); this.p.handR = addS(h, d, -(1 - k));
  }

  // knees only bend one way: keep each knee on the front side of its hip→ankle line
  knees() {
    const fwd = bodyForward(this.p);
    for (const s of ['L', 'R']) {
      const hip = this.p[`hip${s}`], an = this.p[`ankle${s}`], kn = this.p[`knee${s}`];
      const ax = norm(sub(an, hip)), f = norm(addS(fwd, ax, -dot(fwd, ax)));
      const mid = [(hip[0] + an[0]) / 2, (hip[1] + an[1]) / 2, (hip[2] + an[2]) / 2];
      const c = dot(sub(kn, mid), f);
      if (c < 0.03) this.p[`knee${s}`] = addS(kn, f, 0.03 - c);
    }
  }

  bounds(k, obstacles) {
    const p = this.p[k], r = this.rad[k];
    let floor = r;
    if (k === 'sh' && this.shieldBase) { const n = this.shieldNormal(); floor = Math.max(r, this.shieldBase.radius * Math.sqrt(Math.max(0, 1 - n[1] * n[1])) * 0.9); }
    if (p[1] < floor) p[1] = floor;
    // the painted ring holds bodies in while they fall, exactly as it does on foot
    const h = Math.hypot(p[0], p[2]), max = RING_PAINT - r;
    if (h > max) { p[0] *= max / h; p[2] *= max / h; }
    for (const ob of obstacles) {
      if (p[1] > ob.top) continue;
      const dx = p[0] - ob.x, dz = p[2] - ob.z, dd = Math.hypot(dx, dz), m = ob.r + r;
      if (dd < m && dd > 1e-6) { p[0] = ob.x + dx * m / dd; p[2] = ob.z + dz * m / dd; }
    }
  }

  // world-space pose in the shape FighterView.apply takes, plus the trunk and head frames it needs once upright is gone
  pose() {
    const J = {}; for (const k of JOINTS) J[k] = [...this.p[k]];
    const shield = this.shieldBase ? { ...this.shieldBase, center: [...this.p.sh], normal: this.shieldNormal() } : null;
    return { joints: J, weapon: { a: [...this.p.wa], b: [...this.p.wb] }, shield, rag: true, fwd: bodyForward(J), headUp: norm(sub(J.head, J.neck)), at: [J.pelvis[0], 0, J.pelvis[2]] };
  }
}

// Blend two poses (ragdoll or sim) by t in [0, 1]: smooths a ragdoll between sim ticks and eases a fighter
// from where they lay back into the sim's own pose as they get up. A sim pose has no frames, so give
// its yaw to fill them in.
export function mixPose(a, b, t, yawB = null) {
  const L = (x, y) => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  const frame = (p, key) => p[key] ?? (key === 'headUp' ? [0, 1, 0] : yawB != null ? [Math.sin(yawB), 0, Math.cos(yawB)] : null);
  const joints = {}; for (const k of JOINTS) joints[k] = L(a.joints[k], b.joints[k]);
  const out = { joints, weapon: { a: L(a.weapon.a, b.weapon.a), b: L(a.weapon.b, b.weapon.b) }, shield: null, rag: !!b.rag };
  if (b.shield) { const s0 = a.shield ?? b.shield; out.shield = { ...b.shield, center: L(s0.center, b.shield.center), normal: norm(L(s0.normal, b.shield.normal)) }; }
  const fa = frame(a, 'fwd'), fb = frame(b, 'fwd');
  if (fa && fb) { out.fwd = norm(L(fa, fb)); out.headUp = norm(L(frame(a, 'headUp'), frame(b, 'headUp'))); }
  if (a.at || b.at) out.at = L(a.at ?? b.at, b.at ?? a.at);
  return out;
}
