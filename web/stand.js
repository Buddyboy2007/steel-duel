// Stand: an upright guard for the drawn body. View only.
//
// The sim's pose crouches (median knee about 122 degrees) and doubles as its hitboxes, so it stays as it is. The
// reference fights (Elden Ring AI-vs-AI recordings) carry a guard nearer 150 degrees: tall, weight over the feet.
// This pass lifts everything above the hips by one amount, keeps both ankles where the sim planted them, and
// re-solves each knee as a two-bone chain bent the same way it was. Deep bends (a lunge, a duck) are opened only
// part of the way, so a committed move still reads as low.
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a, fb = [0, 0, 1]) => { const l = len(a); return l > 1e-9 ? mul(a, 1 / l) : fb; };

// ?look=souls (judged against heavy-armour duel footage): a lower guard, knees well bent, so the weight reads as
// sitting in the legs. The heft guard below folds the trunk over it.
import { SOULS } from './look.js';
// measured 2026-12-11: the drawn guard sat at a 124 degree median knee (a squat) with the knees falling in between the
// feet. The coliseum reference stands taller, about 150-160, knees over the toes, so souls now lifts toward 152.
export const STAND = SOULS ? { knee: 152, take: 0.8, maxLift: 0.16, out: 0.35 } : { knee: 150, take: 0.75, maxLift: 0.14, out: 0 };
const LAST = {};
const UPPER = ['pelvis', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'hipL', 'hipR'];

export function stand(p, snap, off = false) {
  const J = p?.joints;
  if (!J || p.rag || !snap) return p;
  // a clinch, a fall or a ragdoll hand-back eases the lift away instead of dropping the body 14 cm in a frame
  off ||= ['down', 'dead', 'clinch'].includes(snap.state) || snap.action?.kind === 'roll';   // a roll is a tuck
  let lift = Infinity, cap = Infinity;
  for (const s of ['L', 'R']) {
    const hip = J[`hip${s}`], knee = J[`knee${s}`], ankle = J[`ankle${s}`];
    if (!hip || !knee || !ankle) return p;
    const a = len(sub(knee, hip)), b = len(sub(ankle, knee)), d = len(sub(ankle, hip));
    const now = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b)))) * 180 / Math.PI;
    const want = now >= STAND.knee ? now : now + (STAND.knee - now) * STAND.take;
    const r = (want * Math.PI) / 180, d2 = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(r));
    const h = sub(hip, ankle), flat = h[0] * h[0] + h[2] * h[2], reach = (a + b) * 0.995;
    // never lift a hip past what its leg can reach, and never wish for a length the stride cannot have
    if (reach * reach <= flat) { lift = cap = 0; break; }
    cap = Math.min(cap, Math.sqrt(reach * reach - flat) - h[1]);
    lift = Math.min(lift, cap, d2 * d2 > flat ? Math.sqrt(d2 * d2 - flat) - h[1] : 0);
  }
  const action = snap.action;
  const phase = Math.max(0, Math.min(1, (action?.t ?? 0) / Math.max(.001, action?.dur ?? 1)));
  const committed = action && ['attack', 'counter', 'bash', 'shoot'].includes(action.kind);
  const sink = !committed ? 0 : action.phase === 'windup' ? phase : action.phase === 'active' ? 1 : 1 - phase;
  lift = off ? 0 : Math.max(0, Math.min(STAND.maxLift, lift)) * (1 - .85 * sink);
  // the lift glides: a stride that changes which leg limits it must not pop the body up or down
  const id = snap.id ?? 'x', last = LAST[id] ?? lift;
  lift = LAST[id] = Math.max(0, Math.min(cap, last + Math.max(-0.006, Math.min(0.006, lift - last))));
  if (!(lift > 0.002)) return p;
  const up = [0, lift, 0], out = {};
  for (const k in J) out[k] = UPPER.includes(k) ? add(J[k], up) : J[k];
  for (const s of ['L', 'R']) {
    const hip0 = J[`hip${s}`], knee0 = J[`knee${s}`], ankle = J[`ankle${s}`], hip = out[`hip${s}`];
    const a = len(sub(knee0, hip0)), b = len(sub(ankle, knee0));
    const d = sub(ankle, hip), L = Math.max(Math.abs(a - b) + 1e-5, Math.min(a + b - 1e-5, len(d))), axis = unit(d);
    const q = (a * a - b * b + L * L) / (2 * L), hh = Math.sqrt(Math.max(0, a * a - q * q));
    // the knee bends forward over the toes and a little out, never in toward the other knee (that read as knock-kneed)
    let o = sub(knee0, hip0);
    if (STAND.out && snap.yaw != null && J.pelvis) {
      const fwd = [Math.sin(snap.yaw), 0, Math.cos(snap.yaw)], outw = sub(hip0, J.pelvis); outw[1] = 0;
      const want = add(fwd, mul(unit(outw, [0, 0, 0]), STAND.out));
      o = add(mul(unit(o), 0.35), mul(unit(want), 0.65));
    }
    const side = unit(sub(o, mul(axis, dot(o, axis))));
    out[`knee${s}`] = add(add(hip, mul(axis, q)), mul(side, hh));
  }
  const res = { ...p, joints: out };
  const w = p.weapon;
  if (w?.a && w?.b) res.weapon = { ...w, a: add(w.a, up), b: add(w.b, up), ...(w.grip ? { grip: add(w.grip, up) } : {}) };
  if (p.shield?.center) res.shield = { ...p.shield, center: add(p.shield.center, up) };
  if (p.flask?.at) res.flask = { ...p.flask, at: add(p.flask.at, up) };
  return res;
}

// Steady: the head rides the chest. The authored clips swing the head about 7x more than the sim does
// (head-vs-chest speed p90 1.9 m/s against 0.26), which reads as a wobbling head. The reference fights keep the head
// still and level over the guard, so the neck and head take the sim's own offset from the chest (head slips included,
// since the sim moves the head on purpose), mixed with a little of the clip so it isn't welded on.
export const STEADY = 0.8;
export function steady(p, sim, snap) {
  const J = p?.joints, S = sim?.joints;
  if (!J || !S || p.rag || !J.chest || !S.chest) return p;
  if (snap && ['down', 'dead'].includes(snap.state)) return p;
  const out = { ...J };
  for (const k of ['neck', 'head']) {
    if (!J[k] || !S[k]) continue;
    const want = add(J.chest, sub(S[k], S.chest));
    out[k] = add(mul(J[k], 1 - STEADY), mul(want, STEADY));
  }
  return { ...p, joints: out };
}
