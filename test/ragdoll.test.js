// The knockdown/defeat ragdoll is view-only but must still behave: same inputs give the same fall (so the key-moment
// replay matches the live KO), the body ends up on the sand, keeps its proportions, and never crosses the
// painted ring, even when the finishing blow lands right at the edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/sim/match.js';
import rules from '../src/rules/index.js';
import { computePose } from '../src/sim/pose.js';
import { Ragdoll, JOINTS, RING_PAINT, mixPose } from '../web/ragdoll.js';

// Run a seeded match up to the tick someone dies; return their last standing pose and the blow.
function deathOf(seed) {
  const m = new Match({ seed, rules });
  let prev2 = null, prev = null;
  for (;;) {
    const before = m.world.snapshot();
    if (!m.step()) break;
    const now = m.world.snapshot();
    const dead = now.find((f) => f.state === 'dead');
    if (dead) {
      const i = now.indexOf(dead), b = before[i], other = now[1 - i];
      const hit = [...m.world.events].reverse().find((e) => e.type === 'hit' && e.target === dead.id);
      return { from: computePose(b), prev: prev ? computePose(prev[i]) : null, blow: hit ? { dir: [b.pos[0] - other.pos[0], b.pos[2] - other.pos[2]], damage: hit.damage, zone: hit.zone } : null, winner: other };
    }
    prev2 = prev; prev = before; void prev2;
  }
  return null;
}

function anyDeath() {
  for (let s = 1; s < 60; s++) { const d = deathOf(s); if (d) return d; }
  throw new Error('no KO in 60 seeds');
}

test('ragdoll is deterministic', () => {
  const d = anyDeath();
  const a = new Ragdoll(d), b = new Ragdoll(d);
  for (let i = 0; i < 200; i++) { a.advance(1 / 60); b.advance(1 / 60); }
  assert.deepEqual(a.pose(), b.pose());
  // frame rate does not change the outcome: 30 fps and 144 fps land in the same place
  const c = new Ragdoll(d), e = new Ragdoll(d);
  for (let i = 0; i < 90; i++) c.advance(1 / 30);
  for (let i = 0; i < 432; i++) e.advance(1 / 144);
  for (const k of JOINTS) for (let j = 0; j < 3; j++) assert.ok(Math.abs(c.pose().joints[k][j] - e.pose().joints[k][j]) < 1e-9, k);
});

test('the body lands on the sand and keeps its proportions', () => {
  const d = anyDeath();
  const r = new Ragdoll(d), J0 = d.from.joints;
  for (let i = 0; i < 240; i++) r.advance(1 / 60);
  const J = r.pose().joints;
  assert.ok(J.pelvis[1] < 0.3, `pelvis at ${J.pelvis[1]}`);
  assert.ok(J.head[1] < 0.35, `head at ${J.head[1]}`);
  for (const [a, b] of [['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'], ['pelvis', 'chest']]) {
    const l0 = Math.hypot(...J0[a].map((x, i) => x - J0[b][i])), l1 = Math.hypot(...J[a].map((x, i) => x - J[b][i]));
    assert.ok(Math.abs(l1 - l0) / l0 < 0.04, `${a}-${b} ${l0.toFixed(3)} → ${l1.toFixed(3)}`);
  }
  for (const k of JOINTS) assert.ok(J[k][1] > 0, `${k} below the sand`);
});

test('a body knocked out at the edge stays inside the painted ring', () => {
  const d = anyDeath();
  // move the whole standing pose to the edge and hit it straight outward, hard
  const c = d.from.joints.pelvis, shift = (p) => [p[0] - c[0] + 6.6, p[1], p[2] - c[2]];
  const mv = (pose) => pose && { joints: Object.fromEntries(Object.entries(pose.joints).map(([k, p]) => [k, shift(p)])), weapon: { a: shift(pose.weapon.a), b: shift(pose.weapon.b) }, shield: pose.shield && { ...pose.shield, center: shift(pose.shield.center) } };
  const r = new Ragdoll({ from: mv(d.from), prev: mv(d.prev), blow: { dir: [1, 0], damage: 60, zone: 'head' } });
  let worst = 0;
  for (let i = 0; i < 300; i++) {
    r.advance(1 / 60);
    const P = r.pose();
    for (const p of [...Object.values(P.joints), P.weapon.a, P.weapon.b]) worst = Math.max(worst, Math.hypot(p[0], p[2]));
  }
  assert.ok(worst <= RING_PAINT + 1e-9, `reached ${worst.toFixed(3)} m`);
});

test('the fall does not pass through a standing winner', () => {
  const d = anyDeath();
  const p = d.from.joints.pelvis, dir = [d.blow?.dir?.[0] ?? 1, d.blow?.dir?.[1] ?? 0], l = Math.hypot(...dir);
  // stand the winner right where the body would fall
  const ob = { x: p[0] + dir[0] / l * 0.7, z: p[2] + dir[1] / l * 0.7, r: 0.26, top: 1.7 };
  const r = new Ragdoll({ ...d, blow: { dir, damage: 40, zone: 'torso' } });
  for (let i = 0; i < 240; i++) {
    r.advance(1 / 60, [ob]);
    for (const [k, q] of Object.entries(r.pose().joints)) assert.ok(Math.hypot(q[0] - ob.x, q[2] - ob.z) >= ob.r + 0.03, `${k} inside the winner`);
  }
});

// Knockdowns: the fallen fighter keeps hold of the weapon, and getting up eases from the ragdoll into the sim pose.
function knockdownOf() {
  for (let seed = 1; seed < 80; seed++) {
    const m = new Match({ seed, rules });
    while (true) {
      const before = m.world.snapshot();
      if (!m.step()) break;
      const now = m.world.snapshot(), i = now.findIndex((f) => f.state === 'down');
      if (i >= 0 && before[i].state !== 'down') {
        let up = null;   // step on to the tick they stand back up
        while (m.step()) { const s = m.world.snapshot()[i]; if (s.state !== 'down') { up = s; break; } }
        return { from: computePose(before[i]), down: now[i], up };
      }
    }
  }
  throw new Error('no knockdown in 80 seeds');
}

test('a knocked-down fighter keeps hold of the weapon', () => {
  const k = knockdownOf();
  const r = new Ragdoll({ from: k.from, keepWeapon: true });
  const L = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const wLen = L(k.from.weapon.a, k.from.weapon.b);
  for (let i = 0; i < 120; i++) {
    r.advance(1 / 60, [], { x: k.down.pos[0], z: k.down.pos[2] });
    const p = r.pose(), w = p.weapon, g = r.grip;
    const at = w.a.map((x, j) => x + (w.b[j] - x) * g);
    assert.ok(L(at, p.joints.handR) < 0.03, `grip ${L(at, p.joints.handR).toFixed(3)} m off the hand`);
    assert.ok(Math.abs(L(w.a, w.b) - wLen) < 0.01);
  }
  assert.ok(r.pose().joints.pelvis[1] < 0.45, 'went down');
  // a defeat after the knockdown lets the weapon go
  r.release(); assert.equal(r.grip, null);
});

test('getting up eases from the ragdoll into the sim pose', () => {
  const k = knockdownOf();
  assert.ok(k.up, 'they got up');
  const r = new Ragdoll({ from: k.from, keepWeapon: true });
  for (let i = 0; i < 78; i++) r.advance(1 / 60);
  const lying = r.pose(), standing = computePose(k.up);
  const a = mixPose(lying, standing, 0, k.up.yaw), b = mixPose(lying, standing, 1, k.up.yaw);
  for (const j of JOINTS) { assert.deepEqual(a.joints[j], lying.joints[j]); for (let n = 0; n < 3; n++) assert.ok(Math.abs(b.joints[j][n] - standing.joints[j][n]) < 1e-12); }
  assert.ok(Math.abs(b.fwd[0] - Math.sin(k.up.yaw)) < 1e-9 && Math.abs(b.fwd[2] - Math.cos(k.up.yaw)) < 1e-9);
  assert.equal(b.rag, false);
});
