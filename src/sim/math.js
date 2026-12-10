// Minimal 3D vector math on plain arrays [x, y, z]. Pure, allocation-light,
// identical in Node and the browser (both V8) so the sim stays deterministic.
// World: y is up, the arena floor is the x/z plane.
// Fighter local frame: x = fighter's right, y = up, z = forward.

export const v = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.sqrt(dot(a, a));
export const dist = (a, b) => len(sub(a, b));
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const norm = (a) => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
export const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
export const lerp1 = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// Wrap an angle to (-PI, PI].
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a <= -Math.PI) a += 2 * Math.PI;
  return a;
};

// Facing basis for a yaw angle. forward = (sin yaw, 0, cos yaw); right = forward x up.
export const basis = (yaw) => {
  const f = [Math.sin(yaw), 0, Math.cos(yaw)];
  const r = [-f[2], 0, f[0]];
  return { f, r };
};

// Local (x right, y up, z forward) -> world, for a fighter at pos (x, 0, z) with yaw.
export const toWorld = (pos, yaw, l) => {
  const { f, r } = basis(yaw);
  return [pos[0] + r[0] * l[0] + f[0] * l[2], l[1], pos[2] + r[2] * l[0] + f[2] * l[2]];
};
export const dirToWorld = (yaw, d) => {
  const { f, r } = basis(yaw);
  return [r[0] * d[0] + f[0] * d[2], d[1], r[2] * d[0] + f[2] * d[2]];
};
export const toLocal = (pos, yaw, w) => {
  const { f, r } = basis(yaw);
  const d = [w[0] - pos[0], w[1], w[2] - pos[2]];
  return [d[0] * r[0] + d[2] * r[2], d[1], d[0] * f[0] + d[2] * f[2]];
};

// Yaw that faces from a to b on the floor plane.
export const yawTo = (a, b) => Math.atan2(b[0] - a[0], b[2] - a[2]);

// Closest distance between segments p1-q1 and p2-q2 (Ericson, RTCD 5.1.9).
// Returns { d, s, t } where s, t are the parameters on each segment.
export function segSegDist(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-9 && e <= 1e-9) return { d: len(r), s: 0, t: 0 };
  if (a <= 1e-9) { s = 0; t = clamp(f / e, 0, 1); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-9) { t = 0; s = clamp(-c / a, 0, 1); }
    else {
      const b = dot(d1, d2), denom = a * e - b * b;
      s = denom > 1e-9 ? clamp((b * f - c * e) / denom, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = add(p1, scale(d1, s)), c2 = add(p2, scale(d2, t));
  return { d: dist(c1, c2), s, t };
}

export function pointSegDist(p, a, b) {
  const ab = sub(b, a);
  const t = clamp(dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-9), 0, 1);
  return dist(p, add(a, scale(ab, t)));
}

export const round = (x, k = 1e4) => Math.round(x * k) / k;
