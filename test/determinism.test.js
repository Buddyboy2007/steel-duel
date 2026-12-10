import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../src/sim/match.js';
import { GEAR_BUDGET } from '../src/sim/catalog.js';
import rules from '../src/rules/index.js';

test('same seed gives the same fight', () => {
  const a = new Match({ seed: 7, rules }).run();
  const b = new Match({ seed: 7, rules }).run();
  assert.equal(a.hash, b.hash);
});

test('different seeds give different fights', () => {
  assert.notEqual(new Match({ seed: 7, rules }).run().hash, new Match({ seed: 8, rules }).run().hash);
});

test('replay from recorded controls reproduces the hash', () => {
  for (const seed of [1, 7, 42]) {
    const m = new Match({ seed, rules }); m.run();
    const rep = JSON.parse(JSON.stringify(m.toReplay()));
    const r = new Match({ rules, replay: rep }).run();
    assert.equal(r.hash, rep.result.hash, `seed ${seed}`);
  }
});

test('loadouts are legal, within budget, and the scenario presets are respected', () => {
  const m = new Match({ seed: 3, rules });
  assert.equal(m.loadouts.red.weapon, 'hatchet');
  assert.equal(m.loadouts.red.shield, 'round');
  assert.equal(m.loadouts.red.armor.head, 'iron');
  assert.equal(m.loadouts.blue.weapon, 'halberd');
  assert.equal(m.loadouts.blue.shield, 'none');
  for (const s of ['red', 'blue']) assert.ok(GEAR_BUDGET == null || m.loadouts[s].cost <= GEAR_BUDGET, `${s} over budget`);
  assert.equal(m.kinds.red, 'bot');
});

test('a scenario without presets still works', () => {
  const m = new Match({ seed: 5, scenario: 'sword_vs_mace', rules });
  assert.equal(m.loadouts.red.weapon, 'sword');
  assert.equal(m.loadouts.blue.weapon, 'mace');
  m.run();
});
