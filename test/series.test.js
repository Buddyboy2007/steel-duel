// Armor durability, round reset, the invisible boundary, the shield-break default, side swaps and the live feed.
// Everything runs through the real World / Match / Series; nothing is mocked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, ARENA } from '../src/sim/world.js';
import { Match } from '../src/sim/match.js';
import { Series } from '../src/sim/series.js';
import { buildFeed, FEED_VERSION } from '../src/sim/feed.js';
import { v } from '../src/sim/math.js';
import rules from '../src/rules/index.js';

const DEF = { ancestry: 'human', inspiration: 'viking', weapon: 'knuckles', shield: 'none',   // not bare fists: those are MMA and slip 70%
  armor: { head: 'iron', torso: 'iron', legs: 'iron' } };
const ATT = { ancestry: 'human', inspiration: 'rome', weapon: 'mace', shield: 'none', armor: { head: null, torso: null, legs: null } };
const still = { move: [0, 0], face: 'opponent', guard: [0, 0], shield: 'up', action: null };

// One mace swing into a standing, unarmed, iron-armored defender. Returns the hit event and the damage.
function swing(style, height, dist, breakSlot) {
  const w = new World({ seed: 1, rules, red: DEF, blue: ATT });
  const [d, a] = w.fighters;
  d.pos = v(0, 0, 0); d.yaw = 0; a.pos = v(0, 0, dist); a.yaw = Math.PI;
  if (breakSlot) w.applyOutcome(a, d, { kind: 'test' }, { armorWear: { [breakSlot]: 1 } });
  for (let i = 0; i < 150; i++) {
    w.step([still, { ...still, action: i === 10 ? { kind: 'attack', style, height } : null }]);
    if (i > 10 && a.state === 'idle') break;
  }
  return { hit: w.events.find((e) => e.type === 'hit'), dmg: 100 - d.vitality, world: w, def: d };
}

test('breaking one armor piece zeroes only that slot, logs it, and only hits on that slot hurt more', () => {
  const w = new World({ seed: 1, rules, red: DEF, blue: ATT });
  const [d, a] = w.fighters;
  w.applyOutcome(a, d, { kind: 'test' }, { armorWear: { torso: 1 } });
  assert.deepEqual(d.armorCondition, { head: 1, torso: 0, legs: 1 });
  const ev = w.events.filter((e) => e.type === 'armor_break');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].slot, 'torso');

  // torso hit: more damage once the torso piece is gone
  const torsoWhole = swing('diag_l', 'mid', 1.3, null), torsoBroken = swing('diag_l', 'mid', 1.3, 'torso');
  assert.equal(torsoWhole.hit?.zone, 'torso');
  assert.ok(torsoBroken.dmg > torsoWhole.dmg + 1, `torso: ${torsoWhole.dmg} -> ${torsoBroken.dmg}`);
  // head hit: unchanged by a broken torso
  const headWhole = swing('overhead', 'high', 1.2, null), headBroken = swing('overhead', 'high', 1.2, 'torso');
  assert.equal(headWhole.hit?.zone, 'head');
  assert.ok(Math.abs(headBroken.dmg - headWhole.dmg) < 1e-6, `head: ${headWhole.dmg} vs ${headBroken.dmg}`);
  // a broken head piece does change the head hit
  const headOwn = swing('overhead', 'high', 1.2, 'head');
  assert.ok(headOwn.dmg > headWhole.dmg + 1);
});

test('armor durability is far above fighter health and the feed shows BROKEN per slot', () => {
  const m = new Match({ seed: 4, rules, loadouts: { red: DEF, blue: ATT } });
  const snap = m.world.snapshot()[0];
  for (const slot of ['head', 'torso', 'legs']) assert.ok(snap.armorMax[slot] > 100, `${slot} max ${snap.armorMax[slot]}`);
  m.world.applyOutcome(m.world.fighters[1], m.world.fighters[0], { kind: 'test' }, { armorWear: { legs: 1 } });
  const f = buildFeed({ match: m, phase: 'fight' }).fighters.red;
  const bySlot = Object.fromEntries(f.armor.map((p) => [p.slot, p]));
  assert.equal(bySlot.legs.broken, true);
  assert.equal(bySlot.legs.cur, 0);
  assert.equal(bySlot.head.broken, false);
  assert.equal(bySlot.head.cur, bySlot.head.max);
});

test('round two restores broken armor and keeps the same loadouts', () => {
  const s = new Series({ seed: 11, rules, bestOf: 3 });
  const before = JSON.stringify(s.loadouts);
  const w1 = s.match.world;
  w1.applyOutcome(w1.fighters[1], w1.fighters[0], { kind: 'test' }, { armorWear: { torso: 1, head: 1 } });
  assert.equal(w1.fighters[0].armorCondition.torso, 0);
  s.match.run();
  s.nextRound();
  assert.equal(s.n, 2);
  for (const f of s.match.world.fighters) for (const c of Object.values(f.armorCondition)) assert.equal(c, 1);
  assert.equal(JSON.stringify(s.loadouts), before);
  // the competitors kept their own gear even though they swapped corners
  assert.equal(s.swapped, true);
  assert.equal(JSON.stringify(s.match.loadouts.red), JSON.stringify(s.loadouts.blue));
  const feed = buildFeed({ series: s, phase: 'fight' });
  assert.equal(feed.fighters.red.weapon.id, s.loadouts.red.weapon);
  assert.equal(feed.fighters.red.corner, 'north');
  assert.equal(feed.round.n, 2);
});

test('a practice bout is unscored and leaves the real round untouched', () => {
  const s = new Series({ seed: 5, rules, bestOf: 3 });
  const hash0 = new Match({ seed: 5, rules }).run().hash;
  const p = s.beginPractice(4);
  p.run();
  assert.equal(p.world.tick <= 4 * 60 + 1, true);
  s.endPractice();
  assert.deepEqual(s.wins, { red: 0, blue: 0 });
  assert.equal(s.rounds.length, 0);
  assert.equal(s.match.world.tick, 0);
  assert.equal(s.match.run().hash, hash0, 'practice must not change the scored round');
});

test('nobody leaves the circle: walking, dodging, shoving and falling, many seeds', () => {
  const limit = ARENA.radius - ARENA.wallMargin + 1e-6;
  let worst = 0, ticks = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const m = new Match({ seed, rules });
    while (!m.done) {
      m.step();
      for (const f of m.world.fighters) worst = Math.max(worst, Math.hypot(f.pos[0], f.pos[2]));
      ticks++;
    }
  }
  assert.ok(worst <= limit, `worst ${worst.toFixed(4)} > ${limit}`);
  assert.ok(ticks > 1000);
});

test('the boundary holds against fighters driven straight at it, dodging and pushing each other', () => {
  const limit = ARENA.radius - ARENA.wallMargin + 1e-6;
  for (const ang of [0, 0.7, 1.9, 3.1, 4.4]) {
    const w = new World({ seed: 2, rules, red: ATT, blue: ATT });
    const [a, b] = w.fighters;
    const dir = [Math.sin(ang), Math.cos(ang)];
    a.pos = v(dir[0] * 5.5, 0, dir[1] * 5.5); b.pos = v(dir[0] * 4.6, 0, dir[1] * 4.6);
    let worst = 0;
    for (let i = 0; i < 600; i++) {
      // a sprints/dodges outward; b shoves a toward the edge from behind
      const out = { move: [0, 1], face: ang, guard: [0, 0], shield: 'down', action: i % 40 === 0 ? { kind: 'dodge', dir: 'back' } : null };
      const push = { move: [0, 1], face: 'opponent', guard: [0, 0], shield: 'down', action: i % 30 === 5 ? { kind: 'shove' } : null };
      w.step([out, push]);
      for (const f of w.fighters) worst = Math.max(worst, Math.hypot(f.pos[0], f.pos[2]));
      if (w.over) break;
    }
    assert.ok(worst <= limit, `angle ${ang}: ${worst.toFixed(4)}`);
  }
});

test('shields wear and break by default, a match can turn that off, and the choice is recorded in the replay', () => {
  const m = new Match({ seed: 3, rules });
  assert.equal(m.world.options.shieldBreak, true);
  assert.equal(m.toReplay().options.shieldBreak, true);
  const off = new Match({ seed: 3, rules, options: { shieldBreak: false } });
  assert.equal(off.toReplay().options.shieldBreak, false);
  off.run();
  assert.equal(off.world.events.some((e) => e.type === 'shield_break'), false);
  for (const f of off.world.fighters) { assert.equal(f.shieldBroken, false); assert.equal(f.shieldCondition, 1); }
});

test('the feed has the documented shape and keeps colour on the same side', () => {
  const s = new Series({ seed: 9, rules });
  for (let i = 0; i < 200; i++) s.step();
  const f = buildFeed({ series: s, phase: 'fight', seq: 3, wallTime: 1, episode: { title: 'Ep 1', subtitle: 'x' } });
  assert.equal(f.v, FEED_VERSION);
  assert.equal(f.seq, 3);
  for (const c of ['red', 'blue']) {
    const x = f.fighters[c];
    assert.equal(x.side, c);
    for (const k of ['name', 'kind', 'weapon', 'health', 'stamina', 'armor', 'decision', 'decisions', 'corner']) assert.ok(k in x, `${c}.${k}`);
    assert.ok(['bot', 'model', 'fallback'].includes(x.kind));
    assert.ok(x.health.cur <= x.health.max);
    assert.equal(typeof x.weapon.class, 'string');
    for (const p of x.armor) for (const k of ['slot', 'material', 'cur', 'max', 'broken']) assert.ok(k in p);
  }
  assert.ok(JSON.stringify(f).length < 20000);
});
