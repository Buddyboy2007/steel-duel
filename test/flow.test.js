import test from 'node:test';
import assert from 'node:assert/strict';
import { Flow } from '../web/flow.js';
import { Match } from '../src/sim/match.js';
import { computePose } from '../src/sim/pose.js';
import rules from '../src/rules/index.js';

const dist = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
const snap0 = () => new Match({ seed: 42, rules }).world.snapshot()[0];
test('idle motion is bounded, feet stay planted, and the input pose stays immutable', () => {
  const snap = { ...snap0(), state: 'idle', stepAmp: 0 };
  const pose = computePose(snap), copy = structuredClone(pose);
  const flow = new Flow(), calm = new Flow();
  let sway = 0;
  for (let n = 0; n < 240; n++) {
    const a = flow.apply('red', pose, 1 / 60, snap);
    const b = calm.apply('red', pose, 1 / 60, { ...snap, state: 'action' });
    sway = Math.max(sway, dist(a.joints.pelvis, b.joints.pelvis));
    for (const k of ['ankleL', 'ankleR']) assert.ok(dist(a.joints[k], pose.joints[k]) < 1e-10);
  }
  assert.ok(sway < 0.005, `idle shift: ${sway}`);   // no side-to-side weight shift any more (user: it read as wiggling)
  assert.deepEqual(pose, copy);
});

test('a freeze holds the exact previously drawn pose; reset starts from the new pose', () => {
  const snap = { ...snap0(), state: 'idle', stepAmp: 0 };
  const pose = computePose(snap), flow = new Flow();
  let drawn;
  for (let n = 0; n < 49; n++) drawn = flow.apply('red', pose, 1 / 60, snap);
  const updated = computePose({ ...snap, yaw: snap.yaw + 0.5 });
  assert.strictEqual(flow.apply('red', updated, 0, snap), drawn);
  flow.reset('red');
  // after a reset the springs start at rest on the new pose; it is still run through the bone constraints, which
  // leave a pose that already has the rig's lengths where it was
  const fresh = flow.apply('red', updated, 0, snap);
  for (const j in updated.joints) assert.ok(dist(fresh.joints[j], updated.joints[j]) < 1e-6, j);
});

test('render flow preserves the simulation result in a seeded fight', () => {
  const expected = new Match({ seed: 42, rules }).run();
  const m = new Match({ seed: 42, rules });
  const flow = new Flow();
  while (m.step()) {
    for (const [i, snap] of m.world.snapshot().entries()) {
      const p = flow.apply(i ? 'blue' : 'red', computePose(snap), 1 / 60, snap);
      assert.ok(Object.values(p.joints).every(v => v.every(Number.isFinite)));
    }
  }
  assert.equal(m.result().hash, expected.hash);
});

test('a retargeted clip pose is drawn with the rig\'s bone lengths, not the clip\'s', () => {
  const snap = { ...snap0(), state: 'action' };
  const rig = computePose(snap), flow = new Flow();
  // a clip frame whose arm and shoulder spacing do not match the rig (Kenshi retargets range 5-35 cm per upper arm)
  const clip = structuredClone(rig);
  const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  clip.joints.elbowR = lerp(clip.joints.shoulderR, clip.joints.elbowR, 0.2);
  clip.joints.shoulderL = lerp(clip.joints.chest, clip.joints.shoulderL, 0.4);
  for (let n = 0; n < 30; n++) {
    const p = flow.apply('red', clip, 1 / 60, snap, rig);
    for (const [a, b] of [['shoulderR', 'elbowR'], ['elbowR', 'handR'], ['shoulderL', 'chest'], ['shoulderL', 'elbowL'], ['elbowL', 'handL']])
      assert.ok(Math.abs(dist(p.joints[a], p.joints[b]) - dist(rig.joints[a], rig.joints[b])) < 1e-6, `${a}-${b} frame ${n}`);
  }
});

test('an active strike keeps its drawn grip and edge on the simulated contact path', () => {
  const snap = { ...snap0(), state: 'action', action: { kind: 'attack', phase: 'active' } };
  const rig = computePose(snap0()), flow = new Flow();
  const clip = structuredClone(rig);
  for (const point of Object.values(clip.joints)) point[1] += .12;
  for (const name of ['a', 'b', 'grip']) clip.weapon[name][1] += .12;
  for (let frame = 0; frame < 5; frame++) {
    const pose = flow.apply('red', clip, 1 / 60, snap, rig);
    assert.ok(dist(pose.weapon.grip, rig.weapon.grip) < 1e-6);
    assert.ok(dist(pose.weapon.b, rig.weapon.b) < 1e-6);
    assert.ok(dist(pose.joints.handR, rig.joints.handR) < 1e-6);
  }
});
