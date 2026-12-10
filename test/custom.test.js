// Menu / Auto matchups: presets are cleaned and forced, fair corners pick their own gear,
// and a saved custom series replays without the menu that made it.
import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules/index.js';
import { cleanCorner, scenarioFrom, randomMatchup, AI_IDS } from '../src/sim/custom.js';
import { registerScenario, SCENARIOS } from '../src/sim/match.js';
import { Series } from '../src/sim/series.js';
import { WEAPONS } from '../src/sim/catalog.js';

test('cleanCorner drops unknown ids and never puts a shield beside a two-hander', () => {
  const c = cleanCorner({ ai: '<b>X</b>', personality: 'nope', gear: { weapon: 'maul', shield: 'round', bogus: 1 } });
  assert.equal(c.personality, 'counter', 'an unknown style falls back to the AI\'s own style pick (Claude: counterpuncher)');
  assert.equal(cleanCorner({ ai: 'grok', personality: 'nope' }).personality, 'duelist', 'and to the duelist for an AI on stand-in picks');
  assert.equal(c.ai, 'claude');
  assert.equal(c.name, 'Claude');
  assert.equal(cleanCorner({ ai: 'grok' }).name, 'Grok');
  assert.deepEqual(c.gear, { weapon: 'maul', shield: 'none' });
  assert.deepEqual(cleanCorner({ gear: { weapon: 'laser' } }).gear, {});
});

test('forced preset is honoured and recorded; the fair corner picks for itself', () => {
  const id = registerScenario('custom-test', scenarioFrom({
    red: { ai: 'gemini', personality: 'fencer', gear: { weapon: 'sword', shield: 'heater' } },
    blue: { ai: 'codex', personality: 'bruiser', gear: {} },
  }));
  const s = new Series({ seed: 5, scenario: id, rules, bestOf: 1 });
  assert.equal(s.loadouts.red.weapon, 'sword');
  assert.equal(s.loadouts.red.shield, 'heater');
  assert.deepEqual(s.picks.red.forced.sort(), ['shield', 'weapon']);
  assert.deepEqual(s.picks.blue.forced, []);
  assert.match(s.match.sc.title, /test preset/);
});

test('a forced shield keeps the agent off two-handers', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const id = registerScenario('custom-test', scenarioFrom({ red: { ai: 'grok', personality: 'bruiser', gear: { shield: 'round' } }, blue: { ai: 'chatgpt' } }));
    const s = new Series({ seed, scenario: id, rules, bestOf: 1 });
    assert.equal(WEAPONS[s.loadouts.red.weapon].hands, 1, `seed ${seed}`);
  }
});

test('randomMatchup: two different AIs from the roster, no presets, deterministic per seed', () => {
  for (let seed = 1; seed < 50; seed++) {
    const m = randomMatchup(seed);
    assert.notEqual(m.red.ai, m.blue.ai);
    assert.ok(AI_IDS.includes(m.red.ai) && AI_IDS.includes(m.blue.ai));
    assert.deepEqual(m.red.gear, {}); assert.deepEqual(m.blue.gear, {});
    assert.deepEqual(randomMatchup(seed), m);
  }
});

test('custom series replay carries its scenario definition', () => {
  const id = registerScenario('custom-replay', scenarioFrom(randomMatchup(9)));
  const s = new Series({ seed: 9, scenario: id, rules, bestOf: 1 });
  const rep = s.toReplay();
  assert.equal(rep.scenarioDef.red.name, SCENARIOS[id].red.name);
  assert.ok(rep.rounds.every((r) => !r || r.scenarioDef?.custom));
  assert.throws(() => registerScenario('hatchet_vs_polearm', {}), /custom-/);
});
