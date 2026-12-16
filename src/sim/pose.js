// Pose: a pure function from a fighter's state to joint, weapon, shield and hit-volume
// positions. The engine uses it for hit detection and the viewer uses the same code to
// draw, so what you see is exactly what collided.
import { v, add, sub, scale, norm, lerp, dot, len, clamp, smooth, toWorld, dirToWorld, cross } from './math.js';
import { WEAPONS, SHIELDS, ANCESTRIES } from './catalog.js';
import { STANCES } from './stances.js';

export const BODY = {
  pelvisY: 0.98, headR: 0.115, torsoR: 0.17, upperArm: 0.30, foreArm: 0.29,
  thigh: 0.46, shin: 0.46, hipX: 0.10, shoulderX: 0.20,
};

const PIVOT = v(0.12, 1.40, 0.12); // swing pivot (right-handed), roughly the shoulder pushed forward
export const SWING = { theta0: -1.75, theta1: 1.2 };

// Guard anchors in local space: hand position and blade direction per (h, s).
// h: -1 low .. 1 high. s: -1 protects my left .. +1 protects my right.
const GUARD = {
  '1,-1': { hand: v(0.10, 1.60, 0.36), dir: norm(v(-0.95, 0.32, 0.10)) },
  '1,0':  { hand: v(0.28, 1.62, 0.36), dir: norm(v(-0.95, 0.30, 0.10)) },
  '1,1':  { hand: v(0.46, 1.60, 0.36), dir: norm(v(-0.95, 0.30, 0.10)) },
  '0,-1': { hand: v(-0.20, 1.05, 0.36), dir: norm(v(-0.18, 1, 0.16)) },
  '0,0':  { hand: v(0.02, 1.20, 0.32), dir: norm(v(-0.22, 0.35, 1)) },
  '0,1':  { hand: v(0.34, 1.05, 0.36), dir: norm(v(0.14, 1, 0.16)) },
  '-1,-1': { hand: v(-0.08, 1.02, 0.34), dir: norm(v(-0.35, -0.85, 0.40)) },
  '-1,0':  { hand: v(0.00, 1.00, 0.34), dir: norm(v(-0.22, -0.60, 0.78)) },
  '-1,1':  { hand: v(0.30, 1.02, 0.34), dir: norm(v(0.30, -0.85, 0.40)) },
};

function blendAnchor(h, s) {
  const hs = [-1, 0, 1];
  const hi = clamp(Math.floor(h + 1), 0, 1), si = clamp(Math.floor(s + 1), 0, 1);
  const th = clamp(h + 1 - hi, 0, 1), ts = clamp(s + 1 - si, 0, 1);
  const g = (a, b) => GUARD[`${hs[a]},${hs[b]}`];
  const h0 = lerp(g(hi, si).hand, g(hi, si + 1).hand, ts), h1 = lerp(g(hi + 1, si).hand, g(hi + 1, si + 1).hand, ts);
  const d0 = lerp(g(hi, si).dir, g(hi, si + 1).dir, ts), d1 = lerp(g(hi + 1, si).dir, g(hi + 1, si + 1).dir, ts);
  return { hand: lerp(h0, h1, th), dir: norm(lerp(d0, d1, th)) };
}

export function guardPose(guard, weapon) {
  const p = blendAnchor(guard.h, guard.s);
  if (weapon.id === 'unarmed') return { hand: add(p.hand, v(0, 0.12, -0.08)), dir: norm(v(0, 0.3, 1)) };
  return p;
}

// Swing plane vector for a style, orthogonalized against the aim direction c.
export function styleU(style, c) {
  const u = {
    overhead: v(0, 1, 0), diag_r: norm(v(1, 1, 0)), diag_l: norm(v(-1, 1, 0)),
    horizontal_r: norm(v(1, 0.08, 0)), horizontal_l: norm(v(-1, 0.08, 0)), thrust: v(0, 1, 0),
  }[style] ?? v(0, 1, 0);
  return norm(sub(u, scale(c, dot(u, c))));
}

export function swingPose(weapon, style, c, theta) {
  const u = styleU(style, c);
  const d = norm(add(scale(c, Math.cos(theta)), scale(u, -Math.sin(theta))));
  return { hand: add(PIVOT, scale(d, weapon.reachArm)), dir: d };
}

export function thrustPose(weapon, c, ext) {
  return { hand: add(PIVOT, scale(c, -0.05 + ext * (weapon.reachArm + 0.08))), dir: c };
}

// Aim direction from the pivot toward a target height at a horizontal distance (local).
export function aimDir(height, distance) {
  const y = { high: 1.62, mid: 1.22, low: 0.55 }[height] ?? 1.22;
  return norm(v(-0.06, y - PIVOT[1], clamp(distance, 0.5, 2.2) - PIVOT[2]));
}

const blendPose = (a, b, t) => ({ hand: lerp(a.hand, b.hand, t), dir: norm(add(lerp(a.dir, b.dir, t), v(0, 1e-3, 0))) });

// Start and finish angles, and the active-phase instant when the weapon crosses its aim line.
const ATTACK_ARCS = {
  flick: [-.94, .66, .39],
  lashSweep: [-1.58, 1.16, .49],
  lashReach: [-1.20, .82, .56],
  dagger: [-.98, .64, .41],
  axe: [-1.50, 1.04, .56],
  polearm: [-1.36, .99, .57],
  shield: [-1.30, .94, .46],
  great: [-1.83, 1.31, .62],
  overhead: [-1.86, 1.06, .63],
  sword: [-1.58, 1.11, .52],
};
const THRUST_CONTACT = .74;

export function attackArc(weapon, action, hasShield) {
  if (weapon.category === 'unarmed' || weapon.category === 'fist') return null;
  if (action.style === 'thrust') return weapon.category;
  if (weapon.category === 'whip') return action.lashMotion === 'lashFlick' ? 'flick' : action.lashMotion ?? 'lashSweep';
  if (action.style === 'overhead') return 'overhead';
  if (['dagger', 'axe', 'polearm'].includes(weapon.category)) return weapon.category;
  if (weapon.hands === 2) return 'great';
  return hasShield ? 'shield' : 'sword';
}

export function attackContactPhase(action) {
  if (!action?.arc) return .5;
  return action.style === 'thrust' ? THRUST_CONTACT : ATTACK_ARCS[action.arc]?.[2] ?? .5;
}

function attackPose(weapon, action, progress) {
  const t = clamp(progress, 0, 1);
  if (action.style === 'thrust') {
    const extension = action.arc ? smooth(Math.min(1, t / THRUST_CONTACT)) : t;
    return thrustPose(weapon, action.aim, extension);
  }
  const arc = Object.hasOwn(ATTACK_ARCS, action.arc) ? ATTACK_ARCS[action.arc] : null;
  if (!arc) return swingPose(weapon, action.style, action.aim, SWING.theta0 + (SWING.theta1 - SWING.theta0) * t);
  const [start, end, contact] = arc;
  // Hermite interpolation keeps acceleration readable and prevents a change in speed at the aim line.
  const contactSpeed = 1.65 * Math.min(-start / contact, end / (1 - contact));
  let angle;
  if (t < contact) {
    const u = t / contact;
    angle = start * (1 - smooth(u)) + contactSpeed * contact * u * u * (u - 1);
  } else {
    const u = (t - contact) / (1 - contact);
    angle = end * smooth(u) + contactSpeed * (1 - contact) * u * (1 - u) ** 2;
  }
  return swingPose(weapon, action.style, action.aim, angle);
}
export function attackStartPose(weapon, a) {
  return attackPose(weapon, a, 0);
}
export function attackEndPose(weapon, a) {
  return a.arc ? attackPose(weapon, a, 1) : a.style === 'thrust' ? thrustPose(weapon, a.aim, 1) : swingPose(weapon, a.style, a.aim, SWING.theta1);
}

// Simulation lash path shared by collision and the renderer. A compact, phase-shaped
// arc keeps the tip behind the handle during preparation and releases it during the strike.
export function lashPath(grip, tip, phase, progress, segments = 18, action = null, trim = 0) {
  const release = phase === 'active' ? smooth(clamp(progress, 0, 1))
    : phase === 'recovery' ? 1 - smooth(clamp(progress, 0, 1))
      : phase === 'windup' ? 0.12 + 0.28 * smooth(clamp(progress, 0, 1)) : 0;
  const dx = tip[0] - grip[0], dy = tip[1] - grip[1], dz = tip[2] - grip[2];
  const reach = Math.hypot(dx, dy, dz) || 1;
  let bend = Math.min(.42, reach * .22) * Math.sin(Math.PI * release);
  const handle = action?.arc ? Math.min(.95, .19 / reach) : 0;
  if (action?.arc) {
    const k = clamp(progress, 0, 1), contact = attackContactPhase(action);
    const amplitude = action.lashMotion === 'lashFlick' ? .12 : .24;
    if (phase === 'windup') bend = amplitude * smooth(k);
    else if (phase === 'active') bend = k < contact ? amplitude * (1 - smooth(k / contact))
      : -.09 * smooth((k - contact) / (1 - contact));
    else if (phase === 'recovery') bend = -.09 * (1 - smooth(k));
  }
  const start = trim ? Math.min(.95, trim / reach) : 0;
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = start + (1 - start) * i / segments;
    const cord = Math.max(0, (t - handle) / (1 - handle));
    return [grip[0] + dx * t, grip[1] + dy * t + bend * Math.sin(Math.PI * cord), grip[2] + dz * t];
  });
}

// ---- stances (src/sim/stances.js) ----
// How much of the stance shows in the weapon arm: full at the stance's rest guard, none once the
// guard has moved ~1 guard-unit away to cover a line. Continuous, so it never pops.
export function stanceOf(f) { return STANCES[f.loadout?.stance] ?? null; }
export function stanceWeight(f) {
  const st = stanceOf(f);
  if (!st || !f.guard) return 0;
  return smooth(clamp(1 - Math.hypot(f.guard.h - st.rest[0], f.guard.s - st.rest[1]) / 0.95, 0, 1));
}
// The body part of a stance (feet, crouch, lean) holds whenever the fighter is on its feet.
function stanceBody(f) {
  const st = stanceOf(f);
  if (!st || f.state === 'down' || f.state === 'dead' || f.state === 'clinch') return { width: 1, stagger: 0, crouch: 0, lean: 0 };
  const k = f.state === 'stagger' ? 0.4 : 1;
  return { width: 1 + (st.width - 1) * k, stagger: st.stagger * k, crouch: st.crouch * k, lean: st.lean * k };
}

// Turn a direction by yaw (about up; + swings the tip to the fighter's right) and pitch (+ lifts the tip).
export function turnDir(d, yaw, pitch) {
  if (!yaw && !pitch) return d;
  const az = Math.atan2(d[0], d[2]) + yaw;
  const el = clamp(Math.asin(clamp(d[1], -1, 1)) + pitch, -1.52, 1.52);
  const c = Math.cos(el);
  return v(Math.sin(az) * c, Math.sin(el), Math.cos(az) * c);
}

// Does a weapon (hand, dir) pass through a shield disc? Samples the haft from butt to tip, checks
// every crossing of the disc plane and every sample lying against it, with a small margin.
const OWN_MARGIN = 0.04;
export function weaponCrossesDisc(hand, dir, weapon, sp, margin = OWN_MARGIN) {
  const n = sp.normal, c = sp.center, R = sp.radius + margin;
  const N = 12, from = -(weapon.butt || 0), to = weapon.length;
  let prevD = null, prevP = null;
  for (let i = 0; i <= N; i++) {
    const p = add(hand, scale(dir, from + ((to - from) * i) / N));
    const rel = sub(p, c), dn = dot(n, rel);
    const radial = len(sub(rel, scale(n, dn)));
    if (Math.abs(dn) < 0.035 && radial < R) return true;
    if (prevD !== null && prevD * dn < 0) {
      const q = lerp(prevP, p, prevD / (prevD - dn)), rq = sub(q, c);
      if (len(sub(rq, scale(n, dot(n, rq)))) < R) return true;
    }
    prevD = dn; prevP = p;
  }
  return false;
}

// Smallest change (turn the blade, then slide the hand right) that keeps a weapon out of its owner's
// own shield. Ordered by cost once; the first candidate that clears wins.
const OWN_FIX = (() => {
  const steps = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.2];
  const out = [];
  for (const dx of [0, 0.06, 0.12, 0.2, 0.28]) for (const y of steps) for (const sy of y ? [1, -1] : [1]) for (const pch of steps) for (const sp of pch ? [1, -1] : [1]) {
    const yaw = y * sy, pitch = pch * sp;
    if (!dx && !yaw && !pitch) continue;
    // prefer lifting the tip and swinging it away from the shield (to the right), then sliding the hand
    out.push({ yaw, pitch, dx, cost: Math.abs(yaw) * (yaw > 0 ? 1 : 1.3) + Math.abs(pitch) * (pitch > 0 ? 0.9 : 1.2) + dx * 4 });
  }
  return out.sort((a, b) => a.cost - b.cost);
})();
export function clearOwnShield(f, wp, weapon) {
  if (weapon.id === 'unarmed' || weapon.id === 'knuckles' || weapon.hands === 2) return wp;
  const sp = shieldPoseLocal(f);
  if (!sp || !weaponCrossesDisc(wp.hand, wp.dir, weapon, sp)) return wp;
  for (const c of OWN_FIX) {
    const hand = c.dx ? add(wp.hand, v(c.dx, 0, 0)) : wp.hand, dir = turnDir(wp.dir, c.yaw, c.pitch);
    if (!weaponCrossesDisc(hand, dir, weapon, sp)) return { hand, dir, fixed: c };
  }
  return wp;
}

// Stance-shaped guard: the plain guard anchor, blended toward the stance by stanceWeight, and lowered
// with the crouch so the arms stay attached to a lower body.
function stanceGuard(f, weapon) {
  const g = guardPose(f.guard, weapon);
  const st = stanceOf(f), w = stanceWeight(f), body = stanceBody(f);
  const lift = v(0, -body.crouch * 0.8, 0);
  if (!st || w <= 0) return { hand: add(g.hand, lift), dir: g.dir };
  return { hand: add(lerp(g.hand, st.hand, w), lift), dir: norm(add(lerp(g.dir, st.dir, w), v(0, 1e-3, 0))) };
}

// Weapon pose (local) for any state. Returns { hand, dir }.
function rawWeaponPose(f, weapon) {
  const g = stanceGuard(f, weapon);
  const a = f.action;
  if (f.state === 'action' && a && (a.kind === 'attack' || a.kind === 'counter' || a.kind === 'feint')) {
    const start = attackStartPose(weapon, a);
    const k = a.t / Math.max(a.dur, 1e-6);
    if (a.phase === 'windup') {
      // feints only ever reach part of the windup before they are pulled back
      return blendPose(a.from ?? g, start, smooth(clamp(k, 0, 1)));
    }
    if (a.phase === 'active') return attackPose(weapon, a, k);
    if (a.phase === 'recovery') {
      return blendPose(a.from ?? attackEndPose(weapon, a), g, smooth(clamp(k, 0, 1)));
    }
  }
  if (f.state === 'action' && a && (a.kind === 'shove' || a.kind === 'grapple')) {
    return { hand: v(0.24, 1.1, 0.25), dir: norm(v(0.1, 1, 0.2)) };
  }
  if (f.state === 'down' || f.state === 'dead') return { hand: v(0.45, 0.1, 0.1), dir: norm(v(1, 0, 0.3)) };
  if (f.state === 'clinch' && f.clinch?.mode === 'choke') {
    // rear choke: the choker's right forearm across the throat; the choked one's hands claw at it
    return f.clinch.role === 'choker' ? { hand: v(-0.06, 1.44, 0.36), dir: norm(v(-1, 0.1, 0.2)) } : { hand: v(0.08, 1.36, 0.12), dir: norm(v(0.35, -1, 0.45)) };   // any weapon hangs point-down out of the way
  }
  if (f.state === 'clinch') return { hand: v(0.3, 1.0, 0.2), dir: norm(v(0.2, 1, 0)) };
  return g;
}

// Weapon pose (local) for any state, after the two non-overlap passes:
//  1. f.deflect [yaw, pitch, draw]: the sim's smoothed give when this weapon rests against the
//     opponent's weapon, shield or body (world.js settleOverlaps): a turn, and when bodies are so close
//     no turn clears, the hand drawn back toward the chest by `draw` metres. All 0 when clear.
//  2. never through the owner's own shield (clearOwnShield), except mid-swing where the arc is fixed.
export function weaponPoseLocal(f) {
  const weapon = WEAPONS[f.loadout.weapon];
  let wp = rawWeaponPose(f, weapon);
  if (f.state === 'down' || f.state === 'dead') return wp;
  const dfl = f.deflect;
  if (dfl && (dfl[0] || dfl[1] || dfl[2])) {
    const d = dfl[2] || 0;
    wp = { hand: [wp.hand[0] * (1 - d), wp.hand[1], wp.hand[2] - d], dir: turnDir(wp.dir, dfl[0], dfl[1]) };
  }
  const a = f.action;
  const swinging = f.state === 'action' && a && a.phase === 'active' && (a.kind === 'attack' || a.kind === 'counter');
  if (!swinging) wp = clearOwnShield(f, wp, weapon);
  return wp;
}

// Shield pose in local space. `raise` (0 lowered .. 1 raised) blends between a shield hanging
// at the left hip and one held up in front. Below SHIELD_ACTIVE_RAISE it is not a collider at
// all: a lowered shield gets no free block. A splintered shield (f.shieldBroken) is gone.
export const SHIELD_ACTIVE_RAISE = 0.4;
export function shieldPoseLocal(f) {
  const sh = SHIELDS[f.loadout.shield ?? 'none'];
  if (!sh || sh.radius === 0 || f.shieldBroken) return null;
  const { h, s } = f.guard;
  const raise = sh.fixed ? 1 : (f.shieldRaise ?? 1);   // a fixed shield (tower) is always up
  const rk = smooth(clamp(raise, 0, 1));
  let center = lerp(v(-0.34, 0.72, 0.10), v(-0.30 + 0.32 * (s + 1) / 2, 1.20 + 0.28 * h, 0.40), rk);
  const st = STANCES[f.loadout.stance];
  if (st && f.state !== 'down' && f.state !== 'dead') {
    center = add(center, v(0, -st.crouch * 0.8 * rk, 0));
    if (st.shield) center = add(center, scale(st.shield, rk * stanceWeight(f)));
  }
  let normal = norm(lerp(v(-0.95, 0.05, 0.30), norm(v(0.15 * s, 0.1 * h, 1)), rk));
  if (sh.fixed) { center = v(-0.30 + 0.10 * s, 1.06 + 0.06 * h, 0.36); normal = norm(v(0.15 * s, 0.1 * h, 1)); }   // tower: always up
  const a = f.action;
  if (f.state === 'action' && a?.kind === 'bash') {
    const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
    const ext = a.phase === 'windup' ? -0.12 * smooth(k) : a.phase === 'active' ? -0.12 + 0.45 * smooth(k) : 0.33 * (1 - smooth(k));
    center = v(-0.10, 1.28, 0.40 + ext);
    normal = v(0, 0, 1);
  } else if (f.state === 'down' || f.state === 'dead') {
    center = v(-0.5, 0.08, 0.0); normal = v(0, 1, 0);
  } else if (f.state === 'clinch' || (f.state === 'action' && (a?.kind === 'shove' || a?.kind === 'grapple'))) {
    center = v(-0.32, 1.05, 0.25);
  } else if (f.state === 'action' && a?.kind === 'drink') {
    // the shield rides up on the forearm while that hand brings the flask to the mouth
    const k = drinkK(f);
    center = lerp(center, v(-0.30, 1.30, 0.20), k);
    normal = norm(lerp(normal, v(-0.75, 0.1, 0.65), k));
  }
  const active = raise >= SHIELD_ACTIVE_RAISE || (f.state === 'action' && a?.kind === 'bash');
  return { center, normal, radius: sh.radius, raise, active };
}

// Drinking: 0 at rest .. 1 with the flask at the lips (uncork, drink, flask away).
export function drinkK(f) {
  const a = f.action;
  if (f.state !== 'action' || a?.kind !== 'drink') return 0;
  const k = smooth(clamp(a.t / Math.max(a.dur, 1e-6), 0, 1));
  return a.phase === 'windup' ? k : a.phase === 'active' ? 1 : 1 - k;
}

// Two-bone IK in local space; pole hints which way the joint bends.
function ik(root, target, l1, l2, pole) {
  let d = sub(target, root);
  let dl = len(d);
  const maxL = l1 + l2 - 1e-3;
  if (dl > maxL) { d = scale(d, maxL / dl); dl = maxL; target = add(root, d); }
  const dn = norm(d);
  const a = clamp((l1 * l1 + dl * dl - l2 * l2) / (2 * l1 * dl), -1, 1);
  const along = l1 * a, off = l1 * Math.sqrt(Math.max(0, 1 - a * a));
  const pn = norm(sub(pole, scale(dn, dot(pole, dn))));
  return { mid: add(add(root, scale(dn, along)), scale(pn, off)), end: target };
}

// Rotate about local x: positive lean tips the upper body forward (+z).
const leanRot = (p, lean) => v(p[0], p[1] * Math.cos(lean) - p[2] * Math.sin(lean), p[1] * Math.sin(lean) + p[2] * Math.cos(lean));

// Head movement. A slip leans the torso off the line (dir[0] -1 left, +1 right); a duck (dir[1] 1) drops
// the hips and folds forward under the blow. Eases in over windup, holds through active, eases out in recovery.
// The hit capsules come from this pose, so the head and chest really leave the line.
export function slipK(f) {
  const a = f.action;
  if (f.state !== 'action' || a?.kind !== 'slip') return null;
  const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
  const s = a.phase === 'windup' ? smooth(k) : a.phase === 'active' ? 1 : 1 - smooth(k);
  return { side: (a.dir?.[0] ?? 0) * s, duck: (a.dir?.[1] ?? 0) * s };
}
// Rotate about local z: positive side tips the upper body to +x.
const sideRot = (p, side) => v(p[0] * Math.cos(side) + p[1] * Math.sin(side), -p[0] * Math.sin(side) + p[1] * Math.cos(side), p[2]);

// Full pose in WORLD space.
// Roll progress: { angle, squash } while the tumble runs, else null. The tuck comes in over the
// short windup, the body turns once through the active phase, and unfolds over the first of the recovery.
export function rollK(f) {
  const a = f.action;
  if (f.state !== 'action' || a?.kind !== 'roll') return null;
  const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
  if (a.phase === 'windup') return { angle: 0, squash: 1 - 0.45 * smooth(k) };
  if (a.phase === 'active') return { angle: Math.PI * 2 * smooth(k), squash: 0.55 };
  return k < 0.6 ? { angle: 0, squash: 0.55 + 0.45 * smooth(k / 0.6) } : null;
}

// Frame size by ancestry: { h, w }. Heights and forward reach scale with h, breadth with w.
// Pure size: no stat reads it, but it moves every joint and hit volume the engine checks.
export function bodyScale(f) { return ANCESTRIES[f.loadout?.ancestry]?.body ?? ANCESTRIES.human.body; }
export function bodyToWorld(f, p) { const bs = bodyScale(f); return toWorld(f.pos, f.yaw, v(p[0] * bs.w, p[1] * bs.h, p[2] * bs.h)); }

export function computePose(f) {
  const weapon = WEAPONS[f.loadout.weapon];
  const bs = bodyScale(f);
  const W = (p) => bodyToWorld(f, p);
  const down = f.state === 'down' || f.state === 'dead';
  const J = {};
  let wpCache = null, flaskOut = null, leftFist = false;

  if (down) {
    // Lying on the back, feet toward where they were facing.
    const L = {
      pelvis: v(0, 0.16, 0), chest: v(0, 0.16, -0.45), neck: v(0, 0.15, -0.58), head: v(0, 0.14, -0.72),
      shoulderL: v(-0.2, 0.15, -0.45), shoulderR: v(0.2, 0.15, -0.45), elbowL: v(-0.42, 0.1, -0.3), elbowR: v(0.42, 0.1, -0.3),
      hipL: v(-0.1, 0.14, 0.02), hipR: v(0.1, 0.14, 0.02), kneeL: v(-0.14, 0.25, 0.42), kneeR: v(0.16, 0.12, 0.45),
      ankleL: v(-0.16, 0.08, 0.85), ankleR: v(0.2, 0.08, 0.88),
    };
    for (const k in L) J[k] = W(L[k]);
  } else {
    let lean = 0.05;
    const a = f.action;
    if (f.state === 'action' && a) {
      const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
      if (a.kind === 'attack' || a.kind === 'counter' || a.kind === 'feint') lean += a.phase === 'active' ? 0.22 * k : a.phase === 'windup' ? -0.06 * k : 0.22 * (1 - k);
      if (a.kind === 'evade') lean += -0.1;
      if (a.kind === 'roll') lean += 0.35;
      if (a.kind === 'shove' || a.kind === 'bash' || a.kind === 'grapple') lean += a.power ? 0.4 : 0.2;
      if (a.kind === 'drink') lean -= 0.1 * drinkK(f);   // head back to drink
    }
    if (f.state === 'stagger') lean -= 0.25 * clamp(f.stateT * 3, 0, 1);
    if (f.state === 'clinch') lean += f.clinch?.mode === 'choke' ? (f.clinch.role === 'choker' ? 0.12 : -0.22) : 0.25;
    const body = stanceBody(f);
    lean += body.lean;
    // head movement: slips and ducks, plus a small live weave while squared up (never still, like a boxer)
    let side = 0, tilt = 0, nod = 0;
    const sk = slipK(f);
    if (sk) { side = sk.side * 0.42; tilt = sk.side * 0.25; lean += sk.duck * 0.5; body.crouch += sk.duck * 0.2; }
    if (f.state === 'idle' || f.state === 'stagger' || (f.state === 'action' && a && a.phase === 'windup')) {
      const w = f.weave ?? 0;
      // the weave lives in the neck: the head bobs and sways but the shoulders (and the shield) stay put
      tilt += Math.sin(w * 1.7) * 0.22 + Math.sin(w * 0.63) * 0.12;
      nod = Math.sin(w * 1.3) * 0.12;
    }
    const P = v(0, BODY.pelvisY - body.crouch, 0);
    const T = (p) => add(P, leanRot(sideRot(p, side), lean));
    J.pelvis = W(P);
    J.chest = W(T(v(0, 0.42, 0)));
    J.neck = W(T(v(0, 0.55, 0)));
    J.head = W(T(v(Math.sin(tilt) * 0.13, 0.55 + Math.cos(tilt) * Math.cos(nod) * 0.13, Math.sin(nod) * 0.13)));
    const shL = T(v(-BODY.shoulderX, 0.45, 0)), shR = T(v(BODY.shoulderX, 0.45, 0));
    J.shoulderL = W(shL); J.shoulderR = W(shR);

    // Legs: walk cycle or kick.
    const ph = f.walkPhase ?? 0, amp = f.stepAmp ?? 0;
    const sd = f.stepDir ?? [0, 1];
    const legPose = (side, phase, isKick) => {
      const hip = v(side * BODY.hipX, 0.93 - body.crouch, 0);
      const footX = side * 0.12 * body.width, footZ = -side * body.stagger / 2;   // lead (left) foot forward
      let ankle;
      if (isKick) {
        const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
        const ext = a.phase === 'windup' ? 0.35 * smooth(k) : a.phase === 'active' ? 0.35 + 0.65 * smooth(k) : 1 - smooth(k);
        ankle = lerp(v(footX, 0.08, 0.05 + footZ), v(side * 0.08, 0.92, 0.82), ext);
      } else {
        const sw = Math.sin(phase) * amp * 0.32;
        ankle = v(footX + sd[0] * sw, 0.08 + Math.max(0, Math.cos(phase)) * amp * 0.12, footZ + sd[1] * sw);
      }
      const r = ik(hip, ankle, BODY.thigh, BODY.shin, v(0, 0, 1));
      return { hip, knee: r.mid, ankle: r.end };
    };
    const kicking = f.state === 'action' && a?.kind === 'kick';
    const lL = legPose(-1, ph + Math.PI, false), lR = legPose(1, ph, kicking);
    J.hipL = W(lL.hip); J.kneeL = W(lL.knee); J.ankleL = W(lL.ankle);
    J.hipR = W(lR.hip); J.kneeR = W(lR.knee); J.ankleR = W(lR.ankle);

    // Arms: right hand holds the weapon; left hand on the grip (2h), shield, or free.
    const dk = drinkK(f);
    const wp = (wpCache = weaponPoseLocal(f));
    let handR = wp.hand, handL;
    const sp = shieldPoseLocal(f);
    if (f.state === 'action' && (a?.kind === 'shove' || a?.kind === 'grapple')) {
      const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
      const ext = a.phase === 'windup' ? 0.0 : a.phase === 'active' ? smooth(k) : 1 - smooth(k);
      handR = lerp(v(0.16, 1.32, 0.22), v(0.13, 1.30, 0.66), ext);
      handL = lerp(v(-0.16, 1.32, 0.22), v(-0.13, 1.30, 0.66), ext);
    } else if (f.state === 'clinch' && f.clinch?.mode === 'choke') {
      if (f.clinch.role === 'choker') { handR = v(-0.06, 1.44, 0.36); handL = v(-0.14, 1.52, 0.24); }   // arm across the throat, other hand behind the head
      else {
        // the choked fighter pries at the arm, harder on each escape attempt
        const pry = Math.sin((f.clinch.t ?? 0) * 9) * 0.03;
        handR = v(0.09, 1.36 + pry, 0.12); handL = v(-0.09, 1.38 - pry, 0.12);
      }
    } else if (f.state === 'clinch') {
      handR = v(0.18, 1.40, 0.45); handL = v(-0.18, 1.40, 0.45);
    } else if (f.state === 'action' && a?.kind === 'punch') {
      // off-hand jab: the left fist drives straight out at the face, the weapon hand stays put
      const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
      const ext = a.phase === 'windup' ? 0.15 * smooth(k) : a.phase === 'active' ? 0.15 + 0.85 * smooth(k) : 1 - smooth(k);
      handL = lerp(v(-0.14, 1.34, 0.26), v(-0.06, 1.46, 0.74), ext);
    } else if (f.state === 'action' && a?.kind === 'shoot') {
      // the off hand comes up and out at the target with the bow, crossbow, pistol or spell, then drops back
      const k = clamp(a.t / Math.max(a.dur, 1e-6), 0, 1);
      const ext = a.phase === 'windup' ? smooth(Math.min(1, k * 1.6)) : a.phase === 'active' ? 1 : 1 - smooth(k);
      handL = lerp(v(-0.22, 1.12, 0.28), v(-0.1, 1.36, 0.62), ext);
    } else if (weapon.hands === 2 && weapon.id !== 'unarmed') handL = add(wp.hand, scale(wp.dir, -(weapon.gripSpan || 0.16)));
    else if (sp) handL = add(sp.center, v(0.04, 0, -0.06));
    else if (f.shieldBroken && weapon.id !== 'unarmed' && weapon.id !== 'knuckles') handL = add(wp.hand, scale(wp.dir, -0.11));   // shield gone: both hands on the grip
    else handL = v(-0.22, 1.12, 0.28);
    // Bare fists (MMA, knuckles): both hands up, and the strikes alternate: every other blow is thrown with the left,
    // the right coming back to guard the chin. The mirrored fist carries the 'weapon' segment, so the left hand hits.
    const fists = weapon.id === 'unarmed' || weapon.id === 'knuckles';
    const special = f.state === 'clinch' || (f.state === 'action' && ['shove', 'grapple', 'punch', 'shoot'].includes(a?.kind));
    if (fists && !special && dk <= 0) {
      const mir = (p) => v(-p[0], p[1], p[2]);
      const swing = f.state === 'action' && (a?.kind === 'attack' || a?.kind === 'counter' || a?.kind === 'feint');
      if (swing && (a.seq ?? 0) % 2 === 1) { leftFist = true; handL = mir(wp.hand); handR = v(0.13, 1.42, 0.26); }
      else handL = swing ? v(-0.13, 1.42, 0.26) : mir(wp.hand);
    }
    let flask = null;
    if (dk > 0) {
      // the free hand (or the left hand off a two-hander's grip) brings the flask up to the lips
      const lips = T(v(-0.04, 0.62, 0.13));
      handL = lerp(handL, lips, dk);
      flask = { at: W(handL), tilt: dk };
    }
    const aR = ik(shR, handR, BODY.upperArm, BODY.foreArm, v(0.6, -0.8, -0.3));
    const aL = ik(shL, handL, BODY.upperArm, BODY.foreArm, v(-0.6, -0.8, -0.3));
    J.elbowR = W(aR.mid); J.handR = W(aR.end); J.elbowL = W(aL.mid); J.handL = W(aL.end);
    if (flask) { flask.at = J.handL; flaskOut = flask; }
  }
  if (down) { J.handR = W(v(0.45, 0.1, -0.15)); J.handL = W(v(-0.45, 0.1, -0.15)); }

  // Weapon in world space. The grip follows the (possibly IK-clamped) right hand.
  const wl = wpCache ?? weaponPoseLocal(f);
  const wdir = dirToWorld(f.yaw, leftFist ? v(-wl.dir[0], wl.dir[1], wl.dir[2]) : wl.dir);
  const grip = down ? W(wl.hand) : leftFist ? J.handL : J.handR;
  const weaponSeg = { a: add(grip, scale(wdir, -(weapon.butt || 0))), b: add(grip, scale(wdir, weapon.length)), dir: wdir, grip };

  let shield = null;
  const sp = shieldPoseLocal(f);
  if (sp) shield = { center: W(sp.center), normal: dirToWorld(f.yaw, sp.normal), radius: sp.radius, raise: sp.raise, active: sp.active && f.state !== 'down' && f.state !== 'dead' };

  // A roll tucks the body into a ball and tumbles it once along the roll direction.
  const rk = rollK(f);
  if (rk) {
    const rd = dirToWorld(f.yaw, f.action.dir);
    const ax = norm(cross(v(0, 1, 0), rd));
    const c = add(v(J.pelvis[0], 0, J.pelvis[2]), v(0, 0.48 * bs.h, 0));
    const piv = J.pelvis;
    const rot = (p) => {   // Rodrigues rotation about ax through the origin
      const cs = Math.cos(rk.angle), sn = Math.sin(rk.angle);
      return add(add(scale(p, cs), scale(cross(ax, p), sn)), scale(ax, dot(ax, p) * (1 - cs)));
    };
    const tuck = (p) => { const d = sub(p, piv); return add(c, rot(v(d[0] * 0.75, d[1] * rk.squash, d[2] * 0.75))); };
    for (const k in J) J[k] = tuck(J[k]);
    weaponSeg.grip = tuck(weaponSeg.grip);
    weaponSeg.dir = norm(rot(weaponSeg.dir));
    weaponSeg.a = add(weaponSeg.grip, scale(weaponSeg.dir, -(weapon.butt || 0)));
    weaponSeg.b = add(weaponSeg.grip, scale(weaponSeg.dir, weapon.length));
    if (shield) { shield.center = tuck(shield.center); shield.normal = norm(rot(shield.normal)); shield.active = false; }
  }

  // Hit volumes: capsules { zone, a, b, r }.
  const caps = [
    { zone: 'head', a: J.head, b: J.head, r: BODY.headR },
    { zone: 'torso', a: J.pelvis, b: J.neck, r: BODY.torsoR * bs.w },
    { zone: 'arms', a: J.shoulderL, b: J.elbowL, r: 0.05 * bs.w }, { zone: 'arms', a: J.elbowL, b: J.handL, r: 0.045 * bs.w },
    { zone: 'arms', a: J.shoulderR, b: J.elbowR, r: 0.05 * bs.w }, { zone: 'arms', a: J.elbowR, b: J.handR, r: 0.045 * bs.w },
    { zone: 'legs', a: J.hipL, b: J.kneeL, r: 0.075 * bs.w }, { zone: 'legs', a: J.kneeL, b: J.ankleL, r: 0.055 * bs.w },
    { zone: 'legs', a: J.hipR, b: J.kneeR, r: 0.075 * bs.w }, { zone: 'legs', a: J.kneeR, b: J.ankleR, r: 0.055 * bs.w },
  ];
  return { joints: J, weapon: weaponSeg, shield, caps, flask: flaskOut };
}
