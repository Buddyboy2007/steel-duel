// Flow: the last pass before a body is drawn. View only: the sim never sees it.
//
// The sim hands the viewer a fresh pose each tick, and that pose can change shape outright:
//   - guard to swing;
//   - a new action;
//   - stagger to stance;
//   - heft's recoil kicking the head.
// Drawn as-is, those changes read as a snap. Easing positions alone (the old pass) still left a kink, because
// velocity jumped on the frame the target changed.
//
// Each joint therefore follows its target through a critically damped spring. Position and velocity both stay
// continuous, so motion carries through a change the way a real body does: a swing that starts from a guard
// accelerates out of it instead of teleporting into its first frame.
//
// The spring alone would let limbs grow and shrink as joints lag by different amounts. So afterwards:
//   1. the spine, neck and head are put back to the target pose's bone lengths, keeping the smoothed directions;
//   2. each arm is re-solved as a two-bone chain (shoulder, elbow, hand), with the elbow bent toward where the
//      spring put it;
//   3. the weapon rides the smoothed weapon hand rigidly, and a second hand on the grip stays on the grip;
//   4. a shield stays strapped to its forearm.
// Legs only spring, since the feet are planted by the sim and must not slide.
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const dist = (a, b) => len(sub(a, b));
const unit = (a, fb = [0, 1, 0]) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : fb; };
const segDist = (p, a, b) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1))); return dist(p, add(a, mul(ab, t))); };

export const FLOW = {
  omega: 44,     // rad/s: a critically damped spring trails a steady motion by 2/omega, about 45 ms (the old pass's lag)
  snap: 0.9,     // metres: a pelvis jump bigger than this is a cut (new round, replay seek), not motion
  pole: 16,      // rad/s: how fast an elbow's bend direction turns to a new side (it never flips in one frame)
  // overlapping action: the hips lead, the trunk follows, the head trails a little behind, so a turn or a lunge
  // ripples up the body instead of moving it as one block. The weapon hand stays at the base rate: it carries the
  // blade, and the trail and sparks are drawn from where it is.
  joint: { pelvis: 56, hipL: 60, hipR: 60, kneeL: 60, kneeR: 60, ankleL: 64, ankleR: 64, chest: 40, neck: 32, head: 24, elbowR: 40, elbowL: 36, handL: 38 },
};
const SPINE = [['pelvis', 'chest'], ['chest', 'neck'], ['neck', 'head']];

export class Flow {
  constructor() { this.s = {}; }
  reset(c) { delete this.s[c]; }
  // p: the pose to draw (already hefted); dt: seconds of play since the last frame (0 while frozen).
  // ref (optional): the sim's own pose for this frame. Bone lengths come from it, since an authored clip retargeted
  // onto the rig (Kenshi) does not keep them: an upper arm read off a clip ranges 5-35 cm, and that reads as a limb
  // telescoping. Directions still come from p.
  apply(c, p, dt, snap, ref) {
    if (!p?.joints) { delete this.s[c]; return p; }
    let s = this.s[c];
    if (dt === 0 && s) return s.last ?? p;
    // a cut starts the springs at rest on the new pose, but the pose still goes through the constraints below:
    // a clip's first frame must not be drawn with the clip's own bone lengths
    if (!s || !(dt >= 0) || dist(p.joints.pelvis, s.x.pelvis ?? p.joints.pelvis) > FLOW.snap) { s = this.s[c] = seed(p); dt = 0; }
    // exact critically damped step toward a target held fixed over dt (stable at any frame rate)
    const spring = (x, v, tgt, w) => {
      const e = Math.exp(-w * dt);
      for (let i = 0; i < 3; i++) {
        const d = x[i] - tgt[i], q = (v[i] + w * d) * dt;
        x[i] = tgt[i] + (d + q) * e; v[i] = (v[i] - w * q) * e;
      }
    };
    // Put the weight shift above the planted feet. Fade smoothly as walking or an action takes over.
    const available = snap?.state === 'idle' ? 1 - Math.max(0, Math.min(1, (snap.stepAmp ?? 0) * 2.5)) : 0;
    s.idle += (available - s.idle) * -Math.expm1(-(available > s.idle ? 5 : 12) * dt);
    s.time += dt;
    const phase = s.time + (c === 'blue' ? 1.13 : 0);
    const side = unit(sub(p.joints.shoulderR ?? p.joints.pelvis, p.joints.shoulderL ?? p.joints.pelvis), [1, 0, 0]);
    const shift = mul(side, Math.sin(phase * 1.85) * 0.018 * s.idle);
    const breath = Math.sin(phase * 3.3) * 0.014 * s.idle;
    const weights = { pelvis: 0.70, hipL: 0.70, hipR: 0.70, kneeL: 0.26, kneeR: 0.26, chest: 1, neck: 0.92, head: 0.75, shoulderL: 1, shoulderR: 1 };
    for (const j in p.joints) {
      if (!s.x[j]) { s.x[j] = [...p.joints[j]]; s.v[j] = [0, 0, 0]; continue; }
      const w = weights[j] ?? 0;
      const target = w && s.idle > 0.0001
        ? add(p.joints[j], add(mul(shift, w), [0, breath * (w >= 0.75 ? w : w * 0.22), 0]))
        : p.joints[j];
      spring(s.x[j], s.v[j], target, FLOW.joint[j] ?? FLOW.omega);
    }
    const J = Object.fromEntries(Object.entries(s.x).filter(([k]) => k in p.joints).map(([k, v]) => [k, [...v]]));
    const T = p.joints, R = ref?.joints ?? T;
    const bl = (a, b) => dist(R[a] ?? T[a], R[b] ?? T[b]);
    // 1: the spine keeps its bone lengths
    for (const [a, b] of SPINE) if (J[a] && J[b]) J[b] = add(J[a], mul(unit(sub(J[b], J[a]), unit(sub(T[b], T[a]))), bl(a, b)));
    // the shoulders keep their distance from the chest; their direction is sprung like everything else, so a trunk
    // that the sim turns in one tick (a stagger, a recoil) turns over a few frames instead of jumping
    for (const sd of ['L', 'R']) { const k = `shoulder${sd}`; if (J[k] && J.chest) J[k] = add(J.chest, mul(unit(sub(J[k], J.chest), unit(sub(T[k], T.chest))), bl(k, 'chest'))); }
    // 3, before the arms: does the off hand hold the weapon? (two-handed grips, a half-sword)
    const W = p.weapon;
    const leftWeapon = W?.grip && T.handL && T.handR && dist(W.grip, T.handL) + 0.01 < dist(W.grip, T.handR);
    const offOnGrip = !leftWeapon && !!(W?.a && W?.b && T.handL && segDist(T.handL, W.a, W.b) < 0.08);
    // 2: arms as two-bone chains with their target lengths
    for (const sd of ['R', 'L']) {
      const sh = J[`shoulder${sd}`], el = `elbow${sd}`, hd = `hand${sd}`;
      if (!sh || !J[el] || !J[hd]) continue;
      if (sd === 'L' && offOnGrip) J[hd] = add(J.handR, sub(T.handL, T.handR));   // the off hand stays where it grips
      ik(J, T, sh, `shoulder${sd}`, el, hd, s.pole ??= {}, sd, 1 - Math.exp(-FLOW.pole * dt), bl);
    }
    const out = { ...p, joints: J };
    if (W?.a && W?.b && T.handR) {
      const hand = leftWeapon ? 'handL' : 'handR';
      const o = sub(J[hand], T[hand]);
      out.weapon = { ...W, a: add(W.a, o), b: add(W.b, o), ...(W.grip ? { grip: add(W.grip, o) } : {}) };
    }
    // 4: the shield is strapped to the off forearm: carried rigidly with the hand, its facing turned with the forearm
    if (p.shield && T.handL && T.elbowL) {
      const r = rotBetween(unit(sub(T.handL, T.elbowL)), unit(sub(J.handL, J.elbowL)));
      out.shield = { ...p.shield, center: add(J.handL, r(sub(p.shield.center, T.handL))), ...(p.shield.normal ? { normal: unit(r(p.shield.normal)) } : {}) };
    }
    if (p.flask) out.flask = { ...p.flask, at: [...J.handL] };
    s.last = out;
    return out;
  }
}
function seed(p) {
  return { idle: 0, time: 0, last: p, x: Object.fromEntries(Object.entries(p.joints).map(([k, v]) => [k, [...v]])), v: Object.fromEntries(Object.keys(p.joints).map((k) => [k, [0, 0, 0]])) };
}
// Two-bone IK. The hand is clamped to the arm's reach, and the elbow sits on the circle allowed by the bone lengths.
// Which way it bends (the pole) is its own eased state: it turns toward the target pose's bend at FLOW.pole, so an
// elbow that the sim swings to the other side rolls round instead of flipping in one frame.
function ik(J, T, sh, shK, elK, hdK, poles, side, k, bl) {
  const u = bl(shK, elK), f = bl(elK, hdK);
  let axis = sub(J[hdK], sh), d = len(axis);
  // soft reach: past 88% of the arm's length the reach eases into a 98.5% ceiling (tanh), so the arm settles into
  // full extension instead of the elbow snapping straight (the bend falls off infinitely fast at full reach)
  const L = u + f, d0 = L * 0.88, cap = L * 0.985, minD = Math.abs(u - f) + 1e-4;
  const dd = d > d0 ? d0 + (cap - d0) * Math.tanh((d - d0) / (cap - d0)) : Math.max(minD, d);
  if (dd !== d) { J[hdK] = add(sh, mul(unit(axis, unit(sub(T[hdK], T[shK]))), dd)); axis = sub(J[hdK], sh); d = dd; }
  const n = unit(axis);
  const a = (u * u - f * f + d * d) / (2 * d), h = Math.sqrt(Math.max(0, u * u - a * a));
  const flat = (v) => { const q = sub(v, mul(n, dot(v, n))); return len(q) > 1e-6 ? unit(q) : null; };
  // the target's bend; a straight target arm keeps whatever bend the eased pole already has
  const tPole = flat(sub(T[elK], T[shK]));
  let pole = poles[side] && flat(poles[side]);
  if (!pole) pole = tPole ?? flat([0, -1, 0]) ?? flat([1, 0, 0]);
  else if (tPole) {
    // turning to the opposite side goes round through the side between, never through the arm's own line
    const goal = dot(pole, tPole) < -0.3 ? unit([n[1] * pole[2] - n[2] * pole[1], n[2] * pole[0] - n[0] * pole[2], n[0] * pole[1] - n[1] * pole[0]]) : tPole;
    pole = flat(add(pole, mul(sub(goal, pole), k))) ?? pole;
  }
  poles[side] = pole;
  J[elK] = add(add(sh, mul(n, a)), mul(pole, h));
}
// rotation taking unit vector a onto unit vector b (Rodrigues), as a function on vectors
function rotBetween(a, b) {
  const c = dot(a, b);
  const ax = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], sn = len(ax);
  if (sn < 1e-9) return c > 0 ? (v) => [...v] : (v) => mul(v, -1);
  const k = mul(ax, 1 / sn);
  return (v) => add(add(mul(v, c), mul([k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]], sn)), mul(k, dot(k, v) * (1 - c)));
}
