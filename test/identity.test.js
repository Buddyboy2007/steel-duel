// AI identities (name, colour, flag, stance), honest pick labels, and the no-overlap guarantees:
// a weapon never shows through its owner's shield, and a resting weapon gives way instead of
// passing through the opponent's weapon, shield or body.
import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules/index.js';
import { ROSTER, DEFAULT_PICKS, validatePicks, mergePicks, identityOf, cornerColors } from '../src/sim/roster.js';
import { FLAGS } from '../src/sim/flags.js';
import { STANCES, stancesFor, resolveStance } from '../src/sim/stances.js';
import { WEAPONS } from '../src/sim/catalog.js';
import { weaponPoseLocal, shieldPoseLocal, weaponCrossesDisc, computePose } from '../src/sim/pose.js';
import { restingSeg, segBlocked } from '../src/sim/world.js';
import { Match, registerScenario } from '../src/sim/match.js';
import { Series } from '../src/sim/series.js';
import { scenarioFrom } from '../src/sim/custom.js';
import { buildFeed } from '../src/sim/feed.js';

test('the roster names the AIs the show asked for, each with a legal colour, flag and stance', () => {
  const ids = ROSTER.map((r) => r.id);
  for (const want of ['chatgpt', 'gemini', 'grok', 'claude', 'codex']) assert.ok(ids.includes(want), want);
  for (const r of ROSTER) {
    const id = identityOf(r.id);
    assert.equal(id.name, r.name);
    assert.ok(validatePicks({ color: id.color, flag: id.flag, stance: id.stance }).ok, r.id);
    assert.ok(FLAGS[id.flag], `${r.id} flag`);
    assert.ok(id.stance === null || STANCES[id.stance], `${r.id} stance`);
  }
});

test('only picks an AI actually made are labelled as its own', () => {
  for (const [ai, p] of Object.entries(DEFAULT_PICKS)) assert.ok(p.by === 'self' ? ai === 'claude' : p.by === 'stand-in', ai);
  const merged = mergePicks({ grok: { color: '#112233', flag: 'JP', stance: null, by: 'self' } });
  assert.equal(merged.grok.by, 'submitted', 'a stored file cannot claim "self"');
  assert.equal(merged.grok.color, '#112233');
});

test('bad submissions are rejected whole, never half-applied', () => {
  assert.equal(validatePicks({ color: 'red', flag: 'JP' }).ok, false);
  assert.equal(validatePicks({ color: '#123456', flag: 'XX' }).ok, false);
  assert.equal(validatePicks({ color: '#123456', flag: 'JP', stance: 'kamehameha' }).ok, false);
  const merged = mergePicks({ gemini: { color: '#123456', flag: 'XX' } });
  assert.deepEqual({ ...merged.gemini, note: undefined }, { ...DEFAULT_PICKS.gemini, note: undefined });
});

test('a mirror match keeps the two corners apart without re-hueing either pick', () => {
  const c = cornerColors('#c8693f', '#c8693f');
  assert.ok(c.blue.adjusted);
  assert.notEqual(c.red.main, c.blue.main);
  assert.equal(c.blue.pick, '#c8693f');
  assert.equal(cornerColors('#c8693f', '#3f6ac8').blue.adjusted, false);
});

test('a stance that does not suit the gear falls back to one that does', () => {
  for (const weapon of Object.keys(WEAPONS)) for (const shield of ['none', 'buckler', 'round', 'heater']) {
    if (WEAPONS[weapon].hands === 2 && shield !== 'none') continue;
    const lo = { weapon, shield };
    for (const id of [null, ...Object.keys(STANCES)]) {
      const got = resolveStance(id, lo);
      assert.ok(got === null || stancesFor(lo).includes(got), `${weapon}/${shield}/${id}`);
    }
  }
});

test('a weapon in guard never shows through its owner\'s shield, in any stance', () => {
  let bad = 0;
  for (const weapon of ['hatchet', 'sword', 'axe', 'mace', 'spear', 'dagger']) for (const shield of ['buckler', 'round', 'heater']) {
    for (const stance of [null, ...stancesFor({ weapon, shield })]) for (let h = -1; h <= 1.001; h += 0.5) for (let s = -1; s <= 1.001; s += 0.5) for (const raise of [0, 0.5, 1]) {
      const f = { loadout: { weapon, shield, stance }, pos: [0, 0, 0], yaw: 0, guard: { h, s }, state: 'idle', stateT: 0, shieldRaise: raise, walkPhase: 0, stepAmp: 0, stepDir: [0, 1], deflect: [0, 0, 0] };
      const wp = weaponPoseLocal(f), sp = shieldPoseLocal(f);
      if (sp && weaponCrossesDisc(wp.hand, wp.dir, WEAPONS[weapon], sp, 0)) bad++;
    }
  }
  assert.equal(bad, 0);
});

test('resting weapons give way instead of passing through the opponent, and stay within limits', () => {
  let eligible = 0, blocked = 0;
  for (const [scenario, seed] of [['hatchet_vs_polearm', 2], ['sword_vs_mace', 1]]) {
    const m = new Match({ seed, scenario, rules });
    while (m.step()) {
      const fs = m.world.fighters, ps = fs.map((f) => computePose(f));
      fs.forEach((f, i) => {
        const o = fs[1 - i];
        assert.ok(Math.abs(f.deflect[0]) <= 0.81 && Math.abs(f.deflect[1]) <= 0.81 && f.deflect[2] >= 0 && f.deflect[2] <= 0.37, `deflect ${f.deflect}`);
        if (!['idle', 'stagger'].includes(f.state) || o.state === 'dead') return;
        if (o.state === 'action' && ['attack', 'counter', 'feint'].includes(o.action?.kind)) return; // its swing may cross ours: that is contact
        eligible++;
        if (segBlocked(restingSeg(f, f.deflect), o, ps[1 - i])) blocked++;
      });
    }
  }
  assert.ok(eligible > 2000, `only ${eligible} resting ticks`);
  assert.ok(blocked / eligible < 0.01, `${blocked}/${eligible} resting ticks still overlap`);
});

test('a fighter\'s identity is recorded in the replay, survives the round trip, and reaches the feed', () => {
  const id = registerScenario('custom-identity-test', scenarioFrom({ red: { ai: 'grok', personality: 'fencer' }, blue: { ai: 'gemini', personality: 'bruiser' } }));
  const m = new Match({ seed: 11, scenario: id, rules });
  m.run();
  const rep = JSON.parse(JSON.stringify(m.toReplay()));
  assert.equal(rep.identity.red.name, 'Grok');
  assert.equal(rep.identity.blue.ai, 'gemini');
  const again = new Match({ rules, replay: rep });
  assert.equal(again.run().hash, rep.result.hash);
  assert.equal(again.identity.red.flag, rep.identity.red.flag);

  const s = new Series({ seed: 4, scenario: id, rules, bestOf: 1 });
  const feed = buildFeed({ series: s, match: s.match ?? null, phase: 'intro' });
  const red = feed.fighters?.red ?? feed.red;
  assert.ok(red, 'feed has a red corner');
  assert.equal(red.ai.name, 'Grok');
  assert.equal(red.ai.picksBy, identityOf('grok').picksBy);
  assert.match(red.ai.main, /^#[0-9a-f]{6}$/);
});
