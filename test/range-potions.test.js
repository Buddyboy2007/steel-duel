// Weapon range (long weapons cramped up close, short weapons quick) and the five potions.
import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules/index.js';
import { World, DT } from '../src/sim/world.js';
import { weaponRange } from '../src/sim/catalog.js';
import { POTIONS, POTION_IDS } from '../src/sim/potions.js';
import { Match, REPLAY_VERSION } from '../src/sim/match.js';
import { Series } from '../src/sim/series.js';

const lo = (weapon, shield = 'none', armor = {}) => ({ ancestry: 'human', inspiration: 'none', weapon, shield, armor, stance: null });
function world(red, blue, dist, potions = {}) {
  const w = new World({ seed: 3, rules, red, blue, potions });
  w.red.pos = [0, 0, -dist / 2]; w.blue.pos = [0, 0, dist / 2];
  return w;
}
const stepN = (w, n) => { for (let i = 0; i < n; i++) w.step([{}, {}]); };

test('every weapon has a range class; the long ones jam, the short ones are quick', () => {
  for (const id of ['dagger', 'knuckles', 'unarmed', 'hatchet']) assert.equal(weaponRange(id).cls, 'short', id);
  for (const id of ['sword', 'axe', 'mace']) assert.equal(weaponRange(id).cls, 'medium', id);
  for (const id of ['spear', 'longsword', 'greataxe', 'maul', 'halberd', 'staff']) {
    const R = weaponRange(id);
    assert.equal(R.cls, 'long', id);
    assert.ok(R.jammed > 0.62 && R.jammed < R.crowded && R.crowded < R.sweet, `${id} jammed < crowded < sweet`);
  }
});

test('a long weapon cannot swing chest to chest, but can still kick out', () => {
  const w = world(lo('halberd'), lo('dagger'), 0.7);
  assert.equal(w.tryStart(w.red, { kind: 'attack', style: 'diag_r', height: 'mid' }), false);
  assert.ok(w.events.some((e) => e.type === 'cramped' && e.who === 'red'), 'a cramped note is logged');
  assert.equal(w.tryStart(w.red, { kind: 'kick' }), true);
  const d = world(lo('dagger'), lo('halberd'), 0.7);
  assert.equal(d.tryStart(d.red, { kind: 'attack', style: 'thrust', height: 'mid' }), true, 'the dagger is at home there');
});

test('crowded long weapons are slow and only land the haft; short weapons are faster, faster still close in', () => {
  const far = world(lo('spear'), lo('sword'), 2.0), near = world(lo('spear'), lo('sword'), 1.0);
  near.tryStart(near.red, { kind: 'attack', style: 'diag_r', height: 'mid' });
  far.tryStart(far.red, { kind: 'attack', style: 'diag_r', height: 'mid' });
  assert.equal(near.red.action.cramped, 'long');
  assert.equal(far.red.action.cramped, undefined);
  assert.ok(near.red.action.durs.windup > far.red.action.durs.windup * 1.4, 'crowded windup is much slower');

  const dg = world(lo('dagger'), lo('sword'), 0.8), sw = world(lo('sword'), lo('dagger'), 0.8), dgFar = world(lo('dagger'), lo('sword'), 1.5);
  for (const w of [dg, sw, dgFar]) w.tryStart(w.red, { kind: 'attack', style: 'thrust', height: 'mid' });
  assert.ok(dg.red.action.durs.windup < sw.red.action.durs.windup * 0.7, 'dagger winds up far faster than a sword');
  assert.ok(dg.red.action.durs.windup < dgFar.red.action.durs.windup, 'and faster still in close');
  assert.ok(dg.red.action.close, 'close-in bonus is marked');
});

test('the five potions, one flask, and what each one does', () => {
  assert.deepEqual(POTION_IDS.sort(), ['haste', 'mending', 'surge', 'temper', 'wind']);
  const drink = (w) => { assert.equal(w.tryStart(w.red, { kind: 'drink' }), true); stepN(w, Math.ceil(1.3 / DT)); };   // uncork, drink, flask away

  const s = world(lo('sword'), lo('sword'), 5, { red: 'surge' });
  assert.equal(s.tryStart(s.red, { kind: 'drink' }), false, 'health flasks wait for half health');
  s.red.vitality = 50; drink(s);
  assert.ok(s.red.vitality >= 50 + POTIONS.surge.vitNow - 0.5, `instant heal (${s.red.vitality})`);
  assert.equal(s.tryStart(s.red, { kind: 'drink' }), false, 'only one flask a round');

  const m = world(lo('sword'), lo('sword'), 5, { red: 'mending' });
  m.red.vitality = 40; drink(m); const v0 = m.red.vitality; stepN(m, 300);
  assert.ok(m.red.vitality > v0 + 3, 'health comes back over time');

  const h = world(lo('sword'), lo('sword'), 5, { red: 'haste' });
  drink(h); assert.ok(h.potionMul(h.red, 'moveMul') > 1.1, 'faster feet while it lasts');
  stepN(h, Math.ceil((POTIONS.haste.dur + 0.5) / DT));
  assert.equal(h.potionMul(h.red, 'moveMul'), 1, 'and it wears off');
  assert.ok(h.events.some((e) => e.type === 'potion_end'));

  const st = world(lo('sword'), lo('sword'), 5, { red: 'wind' });
  drink(st); st.red.stamina = 10; stepN(st, 60);
  const plain = world(lo('sword'), lo('sword'), 5, {}); plain.red.stamina = 10; stepN(plain, 60);
  assert.ok(st.red.stamina > plain.red.stamina + 5, 'stamina comes back faster');

  const a = world(lo('sword', 'none', { head: 'iron', torso: 'iron' }), lo('sword'), 5, { red: 'temper' });
  assert.equal(a.tryStart(a.red, { kind: 'drink' }), false, 'no mending fresh armor');
  a.red.armorCondition.head = 0.4; a.red.armorCondition.torso = 0; drink(a); stepN(a, 300);
  assert.ok(a.red.armorCondition.head > 0.5, 'worn armor mends');
  assert.equal(a.red.armorCondition.torso, 0, 'a broken piece stays broken until the next round');
});

test('potions are picked per round by the corner\'s pilot, recorded, replayed, labelled honestly', () => {
  const m = new Match({ seed: 11, rules });
  for (const side of ['red', 'blue']) {
    assert.ok(POTIONS[m.potions[side].id], `${side} carries a real potion`);
    assert.equal(m.potions[side].by, 'engine', 'the built-in pilot chose it, and says so');
  }
  m.run();
  const rep = JSON.parse(JSON.stringify(m.toReplay()));
  assert.equal(rep.version, REPLAY_VERSION); assert.deepEqual(rep.potions, m.potions);
  assert.equal(new Match({ rules, replay: rep }).run().hash, rep.result.hash, 'replay reproduces the fight');

  const s = new Series({ seed: 11, rules, bestOf: 3 });
  const p = s.beginPractice(4);
  assert.deepEqual(p.potions, { red: null, blue: null }, 'practice carries no flasks');
  s.endPractice();
  while (s.match.step()); s.nextRound();
  assert.equal(s.match.round, 2); assert.ok(s.match.potions.red && s.match.potions.blue, 'round 2 picks again');
});

test('a roll costs 20 stamina, swings pass through it, and it leaves a free, quick strike', () => {
  const setup = (roll) => {
    const w = world(lo('sword'), lo('mace'), 1.3);
    assert.equal(w.tryStart(w.blue, { kind: 'attack', style: 'diag_r', height: 'mid' }), true);
    const st0 = w.red.stamina;
    if (roll) { assert.equal(w.tryStart(w.red, { kind: 'roll', dir: [1, -0.3] }), true); assert.equal(st0 - w.red.stamina, 20, 'flat 20 stamina'); }
    const v0 = w.red.vitality;
    for (let i = 0; i < Math.ceil(0.62 / DT) && !w.red.action?.phase?.startsWith('rec'); i++) w.step([{}, {}]);
    return { w, lost: v0 - w.red.vitality };
  };
  const stand = setup(false), rolled = setup(true);
  assert.ok(stand.lost > 0, 'standing still, the mace lands');
  assert.equal(rolled.lost, 0, 'rolling, it passes through');
  assert.ok(rolled.w.events.some((e) => e.type === 'rolled_through' && e.who === 'red'), 'the dodge is logged');
  const w = rolled.w;
  stepN(w, Math.ceil(0.3 / DT));
  assert.ok(w.red.rollOpenUntil > w.t, 'opening after the roll');
  const st = w.red.stamina;
  assert.equal(w.tryStart(w.red, { kind: 'attack', style: 'thrust', height: 'mid' }), true);
  assert.equal(w.red.stamina, st, 'the strike out of a roll is free');
  assert.ok(w.red.action.fromRoll);
  const plain = world(lo('sword'), lo('mace'), w.blue.pos[2] - w.red.pos[2]);
  plain.tryStart(plain.red, { kind: 'attack', style: 'thrust', height: 'mid' });
  assert.ok(w.red.action.durs.windup < plain.red.action.durs.windup * 0.8, 'and it comes quick');
  const tired = world(lo('sword'), lo('mace'), 3); tired.red.stamina = 19;
  assert.equal(tired.tryStart(tired.red, { kind: 'roll', dir: [1, 0] }), false, 'no rolling on fumes');
});

test('the hatchet is easy to parry: a guard that would be late against a sword still parries it', () => {
  const check = (weapon) => {
    const w = world(lo(weapon, 'round'), lo('sword', 'round'), 1.2);
    w.tryStart(w.red, { kind: 'attack', style: 'diag_r', height: 'mid' });
    stepN(w, 20);
    w.blue.guardSetAt = w.red.action.startedAt; w.blue.guardSettledAt = w.t - 0.3;
    return w.isParry(w.blue, w.red);
  };
  assert.equal(check('sword'), false);
  assert.equal(check('hatchet'), true);
});

test('a long weapon can power-shove a foe who got inside: far, costly, once every 20 s', () => {
  const run = (power) => {
    const w = world(lo('halberd'), lo('dagger'), 0.9);
    const st = w.red.stamina;
    assert.equal(w.tryStart(w.red, { kind: 'shove', power }), true);
    const cost = st - w.red.stamina;
    stepN(w, 150);
    return { w, cost, gap: Math.hypot(w.blue.pos[0] - w.red.pos[0], w.blue.pos[2] - w.red.pos[2]) };
  };
  const plain = run(false), heave = run(true);
  assert.ok(heave.cost >= 30, `hefty stamina (${heave.cost})`);
  assert.ok(heave.gap > plain.gap * 2, `pushes far (${heave.gap.toFixed(2)} vs ${plain.gap.toFixed(2)})`);
  assert.ok(heave.w.events.some((e) => e.type === 'shove' && e.power), 'logged as a power shove');
  const w = heave.w;
  w.red.pos = [0, 0, -0.45]; w.blue.pos = [0, 0, 0.45]; w.red.stamina = 100;
  assert.equal(w.tryStart(w.red, { kind: 'shove', power: true }), false, 'cooling down');
  stepN(w, Math.ceil(20 / DT)); w.red.pos = [0, 0, -0.45]; w.blue.pos = [0, 0, 0.45];
  assert.equal(w.tryStart(w.red, { kind: 'shove', power: true }), true, 'ready again after 20 s');
  const sw = world(lo('sword'), lo('dagger'), 0.9);
  assert.equal(sw.tryStart(sw.red, { kind: 'shove', power: true }), false, 'long weapons only');
  const far = world(lo('halberd'), lo('dagger'), 2.2);
  assert.equal(far.tryStart(far.red, { kind: 'shove', power: true }), false, 'only when they are close');
});

test('a shield block costs no stamina but wears the shield, which can splinter', () => {
  const w = world(lo('sword', 'round'), lo('greataxe'), 1.6);
  w.red.shieldRaise = 1;
  let blocks = 0;
  for (let i = 0; i < 40 && !w.red.shieldBroken; i++) {
    const st = w.red.stamina, sc = w.red.shieldCondition;
    const { o } = w.impact(w.blue, w.red, 'weapon', { weapon: { id: 'greataxe', mass: 3.2, damage: { cut: 1.2, blunt: 0.4 }, armorBite: 0.5 }, damageType: 'cut', speed: 8, blockedBy: 'shield', zone: 'torso' });
    assert.equal(o.defenderStamina ?? 0, 0, 'no stamina for a shield block');
    assert.ok(w.red.stamina >= st - 1e-9);
    assert.ok(w.red.shieldCondition < sc || w.red.shieldBroken, 'the shield takes it');
    blocks++;
  }
  assert.ok(w.red.shieldBroken, 'it breaks in the end');
  assert.ok(blocks >= 4 && blocks <= 20, `after ${blocks} greataxe blocks`);
  assert.ok(w.events.some((e) => e.type === 'shield_break' && e.who === 'red'));
});

test('a broken shield frees the off hand: both hands on the grip, and a jab only a one-hander can throw', () => {
  const w = world(lo('sword', 'round'), lo('sword'), 0.9);
  assert.equal(w.tryStart(w.red, { kind: 'punch' }), false, 'shield intact: no free fist');
  w.red.shieldBroken = true;
  assert.equal(w.tryStart(w.red, { kind: 'punch' }), true);
  let landed = false;
  for (let i = 0; i < 40 && !landed; i++) { w.step([{}, {}]); landed = w.events.some((e) => e.type === 'punch'); }
  assert.ok(landed, 'the jab lands at close range');
  assert.ok(w.blue.vitality < 100, 'it hurts a little');
  const two = world(lo('greataxe', 'none'), lo('sword'), 0.9); two.red.shieldBroken = true;
  assert.equal(two.tryStart(two.red, { kind: 'punch' }), false, 'a two-hander keeps both hands on the haft');
});

test('a flexible lash lands a quick attack across all three distances', () => {
  for (const weapon of ['whip', 'chainwhip']) {
    for (const distance of [.7, 1.2, 1.9]) {
      const w = world(lo(weapon, 'tower'), lo('unarmed'), distance);
      assert.ok(w.tryStart(w.red, { kind: 'attack', style: 'diag_r', height: 'mid' }));
      assert.ok(w.red.action.durs.windup < .3);
      assert.equal(w.red.action.cramped, undefined);
      stepN(w, 75);
      const hits = w.events.filter(e => e.type === 'hit');
      assert.equal(hits.length, 1);
      assert.ok(hits[0].damage > 0);
      assert.equal(hits[0].haft, distance === .7);
    }
  }
});

test('a flexible lash misses beyond reach and a fixed tower shield can intercept its curved path', () => {
  const lash = (distance) => {
    const w = world(lo('whip'), lo('unarmed'), distance);
    w.tryStart(w.red, { kind: 'attack', style: 'diag_r', height: 'mid' });
    stepN(w, 75);
    return w;
  };
  assert.equal(lash(3.2).events.some(e => e.type === 'hit'), false, 'beyond reach remains a miss');

  const w = world(lo('whip'), lo('sword', 'tower'), 1.2);
  w.red.pos = [0, 0, -0.6];
  w.blue.pos = [0, 0, 0.6];
  w.blue.shieldRaise = 1;
  const from = [-0.3, 1.2, 0.6], to = [-0.3, 1.2, 0.25];
  const shield = { center: [-0.3, 1.2, 0.3], normal: [0, 0, -1], radius: 0.72 };
  const intercepted = w.shieldContact(w.red, from, null, [from, to], shield);
  assert.ok(intercepted, 'the curved lash segment crossing the shield face is detected');
});
