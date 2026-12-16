// Heft (view only): puts the whole body behind every blow, and throws the struck body back from it.
// The sim moves the weapon on its arc and the feet where they stand. This layer leaves both the weapon and
// the hands exactly where the sim put them, so every hit lands where the sim says it did, and moves only
// the body around them:
//  - the attacker coils the trunk away on the windup, drives the hips and shoulders round through the
//    blow, sinks into the knees and lunges the lead foot in, then settles back over the recovery;
//  - the struck fighter's trunk and head snap back along the blow and spring back, harder for a heavier hit.
// The sim and its hash never see any of it.
import { WEAPONS } from '../src/sim/catalog.js';

// Momentum (?momentum=1 while it is judged): the hips lead the blow and the shoulders follow, the weight rocks back
// onto the rear foot in the windup and over the lead foot through the blow, and the trunk carries past the end of
// the swing and settles back. Still view only: hands, weapon and feet stay exactly where the sim put them.
import { SOULS, MOMENTUM } from './look.js';
const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };
const UPPER = ['chest', 'neck', 'head', 'shoulderL', 'shoulderR'];

function ik(root, target, l1, l2, pole) {
  const d = [target[0] - root[0], target[1] - root[1], target[2] - root[2]];
  let L = Math.hypot(d[0], d[1], d[2]) || 1e-6;
  const reach = Math.min(L, l1 + l2 - 1e-4);
  const u = [d[0] / L, d[1] / L, d[2] / L];
  const a = (l1 * l1 - l2 * l2 + reach * reach) / (2 * reach), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  // pole direction, made perpendicular to the limb
  const pd = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
  let p = [pole[0] - u[0] * pd, pole[1] - u[1] * pd, pole[2] - u[2] * pd];
  const pl = Math.hypot(p[0], p[1], p[2]) || 1; p = [p[0] / pl, p[1] / pl, p[2] / pl];
  return [root[0] + u[0] * a + p[0] * h, root[1] + u[1] * a + p[1] * h, root[2] + u[2] * a + p[2] * h];
}
// rotate p about the vertical axis through c by angle a
function yawAbout(p, c, a) {
  const x = p[0] - c[0], z = p[2] - c[2], cs = Math.cos(a), sn = Math.sin(a);
  return [c[0] + x * cs + z * sn, p[1], c[2] - x * sn + z * cs];
}

// rotate p about the axis ax (unit) through c by angle an (Rodrigues): bones keep their length
function rotAbout(p, c, ax, an) {
  const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], cs = Math.cos(an), sn = Math.sin(an);
  const d = ax[0] * v[0] + ax[1] * v[1] + ax[2] * v[2];
  const x = [ax[1] * v[2] - ax[2] * v[1], ax[2] * v[0] - ax[0] * v[2], ax[0] * v[1] - ax[1] * v[0]];
  return [0, 1, 2].map((i) => c[i] + v[i] * cs + x[i] * sn + ax[i] * d * (1 - cs));
}

// how much body a weapon asks for: a dagger is mostly wrist, a greatsword is the whole frame
function weightOf(snap) {
  const w = WEAPONS[snap.loadout?.weapon];
  if (!w || w.id === 'unarmed' || w.id === 'knuckles') return 0.75;
  return Math.min(SOULS ? 1.7 : 1.45, (0.6 + (w.mass ?? 1.2) * 0.28 + (w.hands === 2 ? 0.15 : 0)) * (SOULS ? 1.18 : 1));
}

// Every weapon family moves the body its own way (inspired by the per-weapon move sets of the big
// third-person action games, built from scratch here): chopping weapons rise and crash down, polearms drive
// long and straight, short blades and fists stay low and fast. Multipliers on the attack curve below.
const FAMILY = {
  axe:     { coil: 1.1,  lift: 1.5, sink: 1.25, lunge: 0.9, pitch: 1.4 },
  mace:    { coil: 1.15, lift: 1.4, sink: 1.3,  lunge: 0.9, pitch: 1.3 },
  flail:   { coil: 1.35, lift: 1.2, sink: 1.1,  lunge: 0.8, pitch: 1.0 },
  polearm: { coil: 0.6,  lift: 0.8, sink: 1.0,  lunge: 1.45, pitch: 0.8 },
  staff:   { coil: 0.8,  lift: 1.0, sink: 1.0,  lunge: 1.2, pitch: 0.9 },
  sword:   { coil: 1.0,  lift: 1.0, sink: 1.0,  lunge: 1.0, pitch: 1.0 },
  dagger:  { coil: 0.65, lift: 0.5, sink: 1.6,  lunge: 1.35, pitch: 1.2 },
  fist:    { coil: 0.7,  lift: 0.4, sink: 1.5,  lunge: 1.3, pitch: 1.1 },
  unarmed: { coil: 0.7,  lift: 0.4, sink: 1.5,  lunge: 1.3, pitch: 1.1 },
  whip:    { coil: 1.2,  lift: 1.1, sink: 0.8,  lunge: 0.7, pitch: 0.7 },
};
const familyOf = (snap) => FAMILY[WEAPONS[snap.loadout?.weapon]?.category] ?? FAMILY.sword;

// The attack's body curve: twist (radians, + = toward the off side through the blow), sink (m), lunge (m),
// lift (m, the shoulders rising), pitch (m per m of height: the trunk folding forward over the hips).
function attackCurve(snap) {
  const a = snap.action;
  if (snap.state !== 'action' || !a) return null;
  const striking = a.kind === 'attack' || a.kind === 'counter' || a.kind === 'feint';
  const k = Math.min(1, Math.max(0, a.t / Math.max(a.dur, 1e-6)));
  if (striking) {
    const F = familyOf(snap);
    const thrust = a.style === 'thrust', over = a.style === 'overhead', flat = a.style?.startsWith('horizontal');
    // a swing from the left is a backhand: the body coils the other way and unwinds the other way
    const hand = a.style?.endsWith('_l') ? -1 : 1;
    // exaggerated on purpose: a deep coil, a hard drive through, and an overhead that rises onto the toes then crashes down
    const coil = (thrust ? 0.3 : over ? 0.45 : flat ? 1.05 : 0.9) * F.coil * hand, drive = (thrust ? 0.22 : over ? 0.4 : flat ? 0.85 : 0.75) * F.coil * hand;
    const feint = a.kind === 'feint' ? 0.5 : 1;
    const up = (over ? 0.13 : 0.03) * F.lift, dip = (over ? 0.24 : 0.15) * F.sink, reach = (thrust ? 0.42 : 0.34) * F.lunge;
    const fold = (over ? 0.32 : thrust ? 0.18 : 0.14) * F.pitch;
    // Three linked poses: the same key closes one phase and opens the next.
    // Keep the held beat and follow-through distinct for heavy heads vs long thrusts.
    const weapon = WEAPONS[snap.loadout?.weapon];
    const heavy = over || ['axe', 'mace', 'flail'].includes(weapon?.category);
    const load = { twist: -coil * feint, sink: (over ? -0.02 : 0.06) * feint, lunge: -0.08 * feint, lift: up * feint, pitch: -fold * 0.35 * feint, hip: -coil * 0.45 * feint, shift: -0.07 * feint };
    const follow = { twist: drive, sink: (over ? 0.16 : 0.1) * F.sink, lunge: reach * 0.76, lift: 0, pitch: fold, hip: drive * 0.7, shift: 0.09 };
    const zero = { twist: 0, sink: 0, lunge: 0, lift: 0, pitch: 0, hip: 0, shift: 0 };
    const blend = (a, b, t) => Object.fromEntries(Object.keys(a).map(key => [key, a[key] + (b[key] - a[key]) * t]));
    if (a.phase === 'windup') return blend(zero, load, smooth(k / (heavy ? 0.78 : 0.93)));
    if (a.phase === 'active') {
      const e = smooth(k), curve = blend(load, follow, e);
      curve.sink += dip * 0.6 * (Math.sin(Math.PI * k) ** 2) * feint;
      if (MOMENTUM) {
        // the hips fire first and the weight crosses early; the shoulders are dragged round after them
        curve.hip = load.hip + (follow.hip - load.hip) * smooth(k * 1.7);
        curve.shift = load.shift + (follow.shift - load.shift) * smooth(k * 1.5);
        curve.twist = load.twist + (follow.twist - load.twist) * smooth(k ** 1.25);
      }
      return curve;
    }
    if (a.phase === 'recovery') {
      const c = blend(follow, zero, smooth(k ** (heavy ? 1.35 : thrust ? 0.85 : 1)));
      if (MOMENTUM) {
        // follow-through: the trunk's momentum carries it on past the end of the arc before it is reined back in
        const over = Math.sin(Math.PI * Math.min(1, k / 0.45)) * (heavy ? 0.3 : 0.18) * feint;
        c.twist += drive * over; c.pitch += fold * over * 0.6; c.hip += follow.hip * over * 0.4;
      }
      return c;
    }
  }
  if (a.kind === 'bash' || a.kind === 'shove' || a.kind === 'kick' || a.kind === 'punch') {
    const s = a.phase === 'windup' ? -0.3 * smooth(k) : a.phase === 'active' ? -0.3 + 0.55 * smooth(k) : 0.25 * (1 - smooth(k));
    // a shield bash is a shoulder charge: low, leaning, the whole weight behind the boss
    const bash = a.kind === 'bash' || a.kind === 'shove';
    return { twist: a.kind === 'punch' ? -s * 0.6 : s * 0.3, sink: (bash ? 0.1 : 0.05) * Math.abs(s), lunge: Math.max(0, s) * (bash ? 0.55 : 0.3), lift: 0, pitch: bash ? Math.max(0, s) * 0.5 : 0 };
  }
  return null;
}

// Guard stance: with the shield up the fighter tucks in behind it, knees bent, trunk leaning in and the shield
// shoulder turned forward; with no shield, a lower, square fighting crouch. Fades out as a swing begins and back
// in through the recovery, so it never pops.
function guardCurve(snap) {
  let w;
  if (snap.state === 'idle') w = Math.min(1, (snap.stateT ?? 1) / 0.2);
  else if (snap.state === 'action' && snap.action) {
    const k = Math.min(1, Math.max(0, snap.action.t / Math.max(snap.action.dur, 1e-6)));
    w = snap.action.phase === 'windup' ? 1 - smooth(k * 2.5) : snap.action.phase === 'recovery' ? smooth(k) : 0;
  } else return null;
  if (!(w > 0)) return null;
  const shielded = snap.loadout?.shield && snap.loadout.shield !== 'none' && !snap.shieldBroken;
  const up = shielded ? smooth(snap.shieldRaise ?? 0) : 0.5;
  w *= up;
  if (SOULS) {
    // look=souls: a bladed, forward-leaning guard. Shield up: the trunk folds in behind it and the shield shoulder
    // leads; no shield: the weapon side turns back and the weight sits low. A slow breath rides it while it holds.
    const t = snap.state === 'idle' ? (snap.stateT ?? 0) : 0, breath = Math.sin(t * 2.3) * 0.012 * w;
    const pole = !shielded && WEAPONS[snap.loadout?.weapon]?.category === 'polearm';
    return shielded ? { twist: 0.36 * w, sink: 0.12 * w + breath * 0.5, lunge: 0.03 * w, lift: breath, pitch: 0.26 * w }
      : { twist: (pole ? 0.3 : 0.22) * w, sink: 0.11 * w + breath * 0.5, lunge: 0, lift: breath, pitch: (pole ? 0.12 : 0.2) * w };
  }
  if (!shielded && WEAPONS[snap.loadout?.weapon]?.category === 'polearm')
    return { twist: 0.18 * w, sink: 0.105 * w, lunge: 0, lift: 0, pitch: 0.04 * w };
  return shielded ? { twist: 0.28 * w, sink: 0.09 * w, lunge: 0.02 * w, lift: 0, pitch: 0.16 * w }
    : { twist: 0.12 * w, sink: 0.07 * w, lunge: 0, lift: 0, pitch: 0.1 * w };
}

// Stagger (parried, recoiling, guard broken): the trunk arches back off the hips and reels, then gathers itself.
function staggerCurve(snap) {
  if (snap.state !== 'stagger') return null;
  const t = snap.stateT ?? 0;
  if (SOULS) {   // look=souls: a deeper, slower reel; the knees give and the trunk sags before it gathers
    const e = smooth(t / 0.1) * Math.exp(-t * 1.5);
    return { twist: Math.sin(t * 7) * 0.3 * e, sink: 0.15 * e, lunge: -0.2 * e, lift: 0.01 * e, pitch: -0.5 * e + 0.18 * smooth((t - 0.25) / 0.3) * e };
  }
  const e = smooth(t / 0.08) * Math.exp(-t * 2.2);
  return { twist: Math.sin(t * 11) * 0.25 * e, sink: 0.08 * e, lunge: -0.12 * e, lift: 0.02 * e, pitch: -0.42 * e };
}

const addCurves = (...cs) => {
  const xs = cs.filter(Boolean); if (!xs.length) return null;
  const o = { twist: 0, sink: 0, lunge: 0, lift: 0, pitch: 0, hip: 0, shift: 0 };
  for (const c of xs) for (const k in o) o[k] += c[k] ?? 0;
  return o;
};

export class Heft {
  constructor() { this.rec = {}; }
  reset() { this.rec = {}; }
  // a blow landed on fighter c: dir is the horizontal direction it was travelling (attacker toward c)
  struck(c, dir, power, zone) {
    const l = Math.hypot(dir[0], dir[1]) || 1;
    const r = this.rec[c];
    this.rec[c] = { d: [dir[0] / l, dir[1] / l], amt: Math.max(power, r && r.t < .08 ? r.amt * .86 : 0), zone, t: 0 };
  }
  // dt in sim seconds (frozen by hitstop, slowed in slow motion)
  update(dt) { for (const c in this.rec) { const r = this.rec[c]; if (r) { r.t += dt; if (r.t > (SOULS ? 1.2 : 0.8)) this.rec[c] = null; } } }

  apply(c, pose, snap, reactionOnly = false) {
    try { return this.applyRaw(c, pose, snap, reactionOnly); } catch (err) { console.error('heft', err); return pose; }   // cosmetic: never stall a frame
  }
  applyRaw(c, pose, snap, reactionOnly) {
    if (!pose?.joints || pose.rag || snap.state === 'down' || snap.state === 'dead' || snap.state === 'clinch') return pose;
    const atk = reactionOnly ? null : attackCurve(snap), r = reactionOnly ? this.rec[c] : null;
    const cv = reactionOnly ? null : addCurves(atk && { ...atk, ...['twist', 'sink', 'lunge', 'lift', 'pitch', 'hip', 'shift'].reduce((o, k) => (o[k] = (atk[k] ?? 0) * weightOf(snap), o), {}) }, guardCurve(snap), staggerCurve(snap));
    if (!cv && !r) return pose;
    const J0 = pose.joints;
    const fwd = [Math.sin(snap.yaw), 0, Math.cos(snap.yaw)], right = [fwd[2], 0, -fwd[0]];
    const pel = J0.pelvis;
    const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const armR = len(J0.shoulderR, J0.elbowR) + len(J0.elbowR, J0.handR), armL = len(J0.shoulderL, J0.elbowL) + len(J0.elbowL, J0.handL);
    const okR = Math.max(len(J0.shoulderR, J0.handR), armR * 0.97), okL = Math.max(len(J0.shoulderL, J0.handL), armL * 0.97);
    let J, lastF = 1;
    // the body is moved round the hands the sim placed; if that would pull a shoulder out of an arm's reach of
    // its hand, the whole move is scaled back until it fits, so an arm never stretches
    for (let f = 1, tries = 0; ; f = tries >= 6 ? 0 : f * 0.75, tries++) {   // the last try is no move at all
      J = {}; for (const k in J0) J[k] = [...J0[k]];
      if (cv) {
        const w = f; lastF = f;
        const tw = cv.twist * w, sink = cv.sink * w, lunge = cv.lunge * w, lift = cv.lift * w, pitch = cv.pitch * w;
        // trunk turns about the spine; the shoulders swing round with it and the chest leans into the blow
        for (const k of UPPER) J[k] = yawAbout(J[k], pel, -tw);
        if (MOMENTUM) {
          // the hips turn under it (feet planted, knees re-solve) and the weight rocks between the feet:
          // + shift is over the lead (left) foot
          const hip = (cv.hip ?? 0) * w, sh = (cv.shift ?? 0) * w;
          for (const k of ['hipL', 'hipR']) J[k] = yawAbout(J[k], pel, -hip);
          for (const k of ['pelvis', 'hipL', 'hipR', ...UPPER]) J[k] = [J[k][0] - right[0] * sh, J[k][1] - Math.abs(sh) * 0.15, J[k][2] - right[2] * sh];
        }
        // the whole body drops into the knees and travels into the blow (hips half as far as the trunk) ...
        for (const k of ['pelvis', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'hipL', 'hipR']) {
          const t = 0.5;
          J[k] = [J[k][0] + fwd[0] * lunge * t, J[k][1] - sink, J[k][2] + fwd[2] * lunge * t];
        }
        // ... and the trunk pivots over the hips: folding forward into a lunge or a chop, rearing back as an
        // overhead rises or in a stagger. A true rotation, so no bone ever stretches.
        const lean = Math.max(-0.75, Math.min(0.95, pitch * 1.6 + lunge * 0.8 - lift * 2.5));
        if (lean) for (const k of UPPER) J[k] = rotAbout(J[k], J.pelvis, right, lean);
        // lead (left) foot steps in on the blow, the rear heel drives back
        const step = Math.min(0.42, Math.max(0, lunge) * 1.1), push = Math.max(0, lunge) * 0.35;
        J.ankleL = [J0.ankleL[0] + fwd[0] * step, J0.ankleL[1], J0.ankleL[2] + fwd[2] * step];
        J.ankleR = [J0.ankleR[0] - fwd[0] * push, J0.ankleR[1], J0.ankleR[2] - fwd[2] * push];
      }
      if (!cv || f === 0 || (len(J.shoulderR, J.handR) <= okR && len(J.shoulderL, J.handL) <= okL)) break;
    }
    let moveHands = false, shieldTurn = 0, recoilAxis, recoilAngle = 0;
    // a shield is strapped to the forearm: it rides with the shoulder and turns with the trunk, instead of hanging
    // where the sim left it while the body coils and leans around it (view only; the sim keeps its own shield)
    if (cv && pose.shield) {
      const dS = J.shoulderL.map((x, i) => x - J0.shoulderL[i]);
      J.handL = J0.handL.map((x, i) => x + dS[i]);
      shieldTurn = -cv.twist * lastF;
      moveHands = true;
    }
    if (r) {
      // The first visible contact already has recoil. Recover in one sustained
      // motion so the fighter doesn't spring forward and back like a rubber joint.
      const peak = .046, recover = .16 + r.amt * .20;
      const e = r.t < peak ? .56 + .44 * smooth(r.t / peak)
        : 1 - smooth(Math.min(1, (r.t - peak) / recover));
      const m = r.amt * e;
      if (m < .001) return pose;
      const d = [r.d[0], 0, r.d[1]];
      // the trunk is knocked back over the hips along the blow, and the head whips back further on the neck
      const ax = [d[2], 0, -d[0]], arms = ['elbowL', 'elbowR', 'handL', 'handR'];
      recoilAxis = ax;
      recoilAngle = m * (r.zone === 'legs' ? .20 : .37);
      for (const k of [...UPPER, ...arms]) J[k] = rotAbout(J[k], J.pelvis, ax, recoilAngle);
      J.head = rotAbout(J.head, J.neck, ax, m * (r.zone === 'head' ? .37 : .19));
      const push = SOULS ? .105 : .065, drop = r.zone === 'legs' ? .14 : .065;
      for (const k of ['pelvis', 'hipL', 'hipR', ...UPPER, ...arms]) J[k] = [J[k][0] + d[0] * m * push, J[k][1] - Math.abs(m) * drop, J[k][2] + d[2] * m * push];
      // the struck side twists away from the blow
      const side = d[0] * right[0] + d[2] * right[2];
      for (const k of UPPER) J[k] = yawAbout(J[k], J.pelvis, side * m * 0.35);
      moveHands = true;
    }
    // elbows re-solve from the moved shoulders to the hands; the legs from the moved hips to the feet
    // each elbow keeps bending the way the sim bent it: the pole is its old elbow's offset from the old arm line
    const poleOf = (sh, el, ha) => [el[0] - (sh[0] + ha[0]) / 2, el[1] - (sh[1] + ha[1]) / 2, el[2] - (sh[2] + ha[2]) / 2];
    J.elbowR = ik(J.shoulderR, J.handR, len(J0.shoulderR, J0.elbowR), len(J0.elbowR, J0.handR), poleOf(J0.shoulderR, J0.elbowR, J0.handR));
    J.elbowL = ik(J.shoulderL, J.handL, len(J0.shoulderL, J0.elbowL), len(J0.elbowL, J0.handL), poleOf(J0.shoulderL, J0.elbowL, J0.handL));
    for (const s of ['L', 'R']) {
      const thigh = Math.hypot(...J0[`knee${s}`].map((v, i) => v - J0[`hip${s}`][i])), shin = Math.hypot(...J0[`ankle${s}`].map((v, i) => v - J0[`knee${s}`][i]));
      J[`knee${s}`] = ik(J[`hip${s}`], J[`ankle${s}`], thigh, shin, fwd);
    }
    const out = { ...pose, joints: J };
    if (moveHands) {
      // the weapon and shield ride with the hands they are held in
      const dR = J.handR.map((v, i) => v - J0.handR[i]), dL = J.handL.map((v, i) => v - J0.handL[i]);
      const add = (p, dd) => p && [p[0] + dd[0], p[1] + dd[1], p[2] + dd[2]];
      // the interpolated pose carries no grip: the weapon goes with whichever hand is nearer its butt
      const g = pose.weapon?.grip ?? pose.weapon?.a, dist = (h) => (g && h ? Math.hypot(g[0] - h[0], g[1] - h[1], g[2] - h[2]) : 9);
      const lf = dist(J0.handL) < dist(J0.handR);
      const dw = lf ? dL : dR;
      const follow = (point, pivot, delta) => point && add(recoilAxis ? rotAbout(point, pivot, recoilAxis, recoilAngle) : point, delta);
      if (pose.weapon) out.weapon = { ...pose.weapon, a: follow(pose.weapon.a, g, dw), b: follow(pose.weapon.b, g, dw),
        ...(pose.weapon.grip ? { grip: add(g, dw) } : {}) };
      if (pose.shield) {
        const normal = pose.shield.normal;
        out.shield = { ...pose.shield, center: follow(pose.shield.center, J0.handL, dL),
          normal: !normal ? normal : recoilAxis ? rotAbout(normal, [0, 0, 0], recoilAxis, recoilAngle)
            : yawAbout(normal, [0, 0, 0], shieldTurn) };
      }
      if (pose.flask) out.flask = { ...pose.flask, at: J.handL };
      if (recoilAxis) {
        const head = J.head.map((x, i) => x - J.neck[i]), length = Math.hypot(...head) || 1;
        out.headUp = head.map(x => x / length);
      }
    }
    return out;
  }
}
