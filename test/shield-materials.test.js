import test from 'node:test';
import assert from 'node:assert/strict';
import { BLADES, SHIELDS, SHIELD_MATS, shieldDurability, SHIELD_WEAR_REFORGED, validateLoadout } from '../src/sim/catalog.js';
import { cleanCorner, scenarioFrom } from '../src/sim/custom.js';
import { Match, registerScenario } from '../src/sim/match.js';
import { World } from '../src/sim/world.js';
import { DEFENDER, ATTACKER } from '../src/sim/shieldcheck.js';
import rules from '../src/rules/index.js';

test('new shield shapes have distinct sizes and neither material selector permits leather', () => {
  assert.ok(SHIELDS.kite.radius > SHIELDS.heater.radius);
  assert.ok(SHIELDS.pavise.radius < SHIELDS.tower.radius);
  assert.equal(BLADES.leather, undefined);
  assert.equal(SHIELD_MATS.leather, undefined);
  assert.equal(validateLoadout({ ...DEFENDER, blade: 'leather' }, rules).ok, false);
  assert.equal(validateLoadout({ ...DEFENDER, shieldMat: 'leather' }, rules).ok, false);
});
test('material presets reach the game, and two-handed weapons cannot inherit a shield', () => {
  const gear = { weapon: 'whip', blade: 'netherite', shield: 'tower', shieldMat: 'netherite' };
  const def = scenarioFrom({ red: { ai: 'claude', gear }, blue: { ai: 'chatgpt' } });
  const m = new Match({ rules, seed: 14, scenario: registerScenario('custom-shield-material-test', def), maxTime: 1 });
  for (const k of Object.keys(gear)) assert.equal(m.loadouts.red[k], gear[k]);
  assert.equal(m.toReplay().options.shieldWearVersion, SHIELD_WEAR_REFORGED);
  assert.deepEqual(cleanCorner({ gear: { ...gear, weapon: 'maul' } }).gear, { weapon: 'maul', shield: 'none', blade: 'netherite' });
});
test('a Netherite tower is the toughest but breaks; wear version 2 stays unbreakable', () => {
  const apply = (shape, mat, count, version) => {
    const w = new World({ seed: 2, rules, red: { ...DEFENDER, shield: shape, shieldMat: mat }, blue: ATTACKER, options: { shieldWearVersion: version } });
    for (let i = 0; i < count; i++) w.applyOutcome(w.blue, w.red, { kind: 'projectile', blockedBy: 'shield' }, { shieldWear: 0.3 });
    return w.red;
  };
  const best = shieldDurability('tower', 'netherite');
  assert.ok(Number.isFinite(best));
  for (const sh of Object.keys(SHIELDS)) for (const mat of Object.keys(SHIELD_MATS)) {
    if (sh !== 'tower' || mat !== 'netherite') assert.ok(shieldDurability(sh, mat) < best);
  }
  assert.equal(shieldDurability('tower', 'netherite', 2), Infinity);
  assert.equal(shieldDurability('tower', 'netherite', 1), 10.4);
  assert.ok(apply('heater', 'diamond', 2).shieldCondition > apply('heater', 'iron', 2).shieldCondition);
  assert.ok(apply('tower', 'netherite', 60).shieldCondition < 1);
  assert.equal(apply('tower', 'netherite', 150).shieldBroken, true);
  assert.equal(apply('tower', 'netherite', 150, 2).shieldCondition, 1);
  assert.equal(apply('tower', 'netherite', 60, 1).shieldBroken, true);
});
test('a previously saved replay with no wear version replays on the legacy calculation', () => {
  const g = { weapon: 'sword', shield: 'tower', shieldMat: 'netherite' };
  const def = scenarioFrom({ red: { ai: 'claude', gear: g }, blue: { ai: 'chatgpt' } });
  const m = new Match({ rules, seed: 7, scenario: registerScenario('custom-legacy-shield-test', def), options: { shieldWearVersion: 1 }, maxTime: 4 });
  while (!m.done) m.step();
  const replay = m.toReplay();
  delete replay.options.shieldWearVersion;
  const stored = new Match({ rules, replay, maxTime: 4 });
  assert.equal(stored.options.shieldWearVersion, 1);
  while (!stored.done) stored.step();
  assert.equal(stored.result().hash, m.result().hash);
});

test('new fighters pick matching armor or a full preset without locking either hand material', () => {
  const gear = { weapon: 'sword', blade: 'diamond', shield: 'tower', shieldMat: 'netherite',
    armor: { head: 'gold', torso: 'gold', legs: 'gold' } };
  const def = scenarioFrom({ red: { ai: 'chatgpt', gear }, blue: { ai: 'claude' } });
  const scenario = registerScenario('custom-gold-diamond-netherite', def);
  for (let seed = 1; seed <= 25; seed++) {
    const m = new Match({ rules, seed, scenario, maxTime: 1 });
    assert.deepEqual(m.loadouts.red.armor, gear.armor);
    assert.equal(m.loadouts.red.blade, 'diamond');
    assert.equal(m.loadouts.red.shieldMat, 'netherite');
    assert.ok(new Set(Object.values(m.loadouts.blue.armor).filter(Boolean)).size <= 1);
  }
});
