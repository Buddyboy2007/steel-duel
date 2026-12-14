// Fighting styles (src/agents/reactive.js PERSONALITIES): every style is well-formed, the original three
// still fight exactly as before, the new ones measurably fight differently, and the chosen style travels
// to the replay and the HUD feed with an honest note of who chose it.
import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../src/rules/index.js';
import { PERSONALITIES, STYLE_DEFAULTS, styleOf } from '../src/agents/reactive.js';
import { WEAPONS, SHIELDS } from '../src/sim/catalog.js';
import { STANCES } from '../src/sim/stances.js';
import { DEFAULT_PICKS, validatePicks, mergePicks, identityOf } from '../src/sim/roster.js';
import { Match, registerScenario, REPLAY_VERSION } from '../src/sim/match.js';
import { Series } from '../src/sim/series.js';
import { scenarioFrom, randomMatchup } from '../src/sim/custom.js';
import { buildFeed } from '../src/sim/feed.js';

const TEMPERAMENT = ['aggression', 'caution', 'feintRate', 'grapple', 'footwork', 'armorTaste'];
const OPTIONAL = ['name', 'blurb', 'weapons', 'shield', 'stances'];

test('every style is well-formed: known levers, real gear and stance ids, a name and a description', () => {
  assert.ok(Object.keys(PERSONALITIES).length >= 9, 'at least nine styles');
  for (const [id, p] of Object.entries(PERSONALITIES)) {
    for (const k of TEMPERAMENT) assert.ok(k in p, `${id}.${k}`);
    for (const k of Object.keys(p)) assert.ok(TEMPERAMENT.includes(k) || OPTIONAL.includes(k) || k in STYLE_DEFAULTS, `${id}: unknown lever ${k}`);
    assert.ok(p.name && p.blurb, `${id} has a name and blurb`);
    for (const w of p.weapons ?? []) assert.ok(WEAPONS[w], `${id}: weapon ${w}`);
    if (p.shield) assert.ok(SHIELDS[p.shield], `${id}: shield ${p.shield}`);
    for (const s of Object.keys(p.stances ?? {})) assert.ok(STANCES[s], `${id}: stance ${s}`);
    const full = styleOf(id);
    for (const k of Object.keys(STYLE_DEFAULTS)) assert.ok(full[k] !== undefined, `${id}: ${k} filled in`);
  }
  assert.equal(styleOf('nope').name, 'Duelist', 'unknown ids fall back to the duelist');
});

test('the original duelist, bruiser and fencer set no levers, so they fight exactly as before', () => {
  for (const id of ['duelist', 'bruiser', 'fencer']) {
    const extra = Object.keys(PERSONALITIES[id]).filter((k) => !TEMPERAMENT.includes(k) && k !== 'name' && k !== 'blurb');
    assert.deepEqual(extra, [], `${id} overrides nothing`);
  }
  // the neutral values are the constants the engine used before styles had levers
  assert.equal(STYLE_DEFAULTS.recoverAt, 0.22); assert.equal(STYLE_DEFAULTS.recoverUntil, 0.45);
  assert.equal(STYLE_DEFAULTS.strafeKeep, 0.75); assert.deepEqual(STYLE_DEFAULTS.strafeTime, [0.8, 2.2]);
  assert.equal(STYLE_DEFAULTS.lineNoise, 0.08); assert.equal(STYLE_DEFAULTS.punishReach, 0.1);
  assert.equal(STYLE_DEFAULTS.closeRange, 1.0); assert.equal(STYLE_DEFAULTS.closeChance, 0.55);
  assert.equal(STYLE_DEFAULTS.initiative, 1); assert.equal(STYLE_DEFAULTS.thinkMul, 1);
});

// count what the red corner does over a few bouts against a duelist
// same sword and round shield on both sides, so the gear draw cannot swamp the style; fixed ancestries
// too, since frames differ in size (corners never share one, so red is human and blue an elf throughout)
const GEAR = { weapon: 'sword', shield: 'round', blade: 'steel', element: 'none', armor: { head: 'iron', torso: 'iron', legs: 'iron' } };
// 16 bouts each: with a three-flask belt, 8 was too few to keep sampling noise below the 1.5× gaps asserted below
function profile(style, seeds = Array.from({ length: 16 }, (_, i) => 31 * (i + 1))) {
  const n = { attack: 0, feint: 0, grapple: 0, shove: 0, bash: 0, evade: 0, secs: 0, dist: 0, ticks: 0 };
  for (const seed of seeds) {
    const id = `custom-style-${style}-${seed}`;
    registerScenario(id, scenarioFrom({ red: { ai: null, personality: style, gear: { ...GEAR, ancestry: 'human' } }, blue: { ai: null, personality: 'duelist', gear: { ...GEAR, ancestry: 'elf' } }, maxTime: 40 }));
    const m = new Match({ seed, scenario: id, rules }); let last = null;
    while (m.step()) {
      const [r, b] = m.world.fighters;
      n.dist += Math.hypot(r.pos[0] - b.pos[0], r.pos[2] - b.pos[2]); n.ticks++;
      if (r.action && r.action !== last && r.action.kind in n) n[r.action.kind]++;
      last = r.action;
    }
    n.secs += m.result().time;
  }
  const perMin = (k) => n[k] / (n.secs / 60);
  return { attack: perMin('attack'), feint: perMin('feint'), grapple: perMin('grapple'), close: perMin('shove') + perMin('bash') + perMin('grapple'), evade: perMin('evade'), dist: n.dist / n.ticks };
}

test('the styles measurably fight differently', () => {
  const P = Object.fromEntries(['duelist', 'grappler', 'trickster', 'sentinel', 'berserker', 'skirmisher'].map((s) => [s, profile(s)]));
  assert.ok(P.grappler.grapple > P.duelist.grapple + 1, `grappler grabs (${P.grappler.grapple.toFixed(1)}/min vs ${P.duelist.grapple.toFixed(1)})`);
  assert.ok(P.grappler.dist < P.duelist.dist - 0.05, `grappler fights closer (${P.grappler.dist.toFixed(2)} vs ${P.duelist.dist.toFixed(2)} m)`);
  assert.ok(P.trickster.feint > P.duelist.feint * 1.5, `trickster feints more (${P.trickster.feint.toFixed(1)} vs ${P.duelist.feint.toFixed(1)})`);
  assert.ok(P.sentinel.attack < P.berserker.attack * 0.9, `sentinel attacks less than berserker (${P.sentinel.attack.toFixed(1)} vs ${P.berserker.attack.toFixed(1)})`);
  assert.ok(P.sentinel.evade < P.skirmisher.evade, 'sentinel stands its ground, skirmisher steps out');
  assert.ok(P.skirmisher.evade > P.duelist.evade * 1.5, `skirmisher steps out more (${P.skirmisher.evade.toFixed(1)} vs ${P.duelist.evade.toFixed(1)})`);
  assert.ok(P.berserker.dist < P.duelist.dist, 'berserker crowds in');
});

test('style picks: validated, kept as submitted, Claude\'s own is marked self, stand-ins have none', () => {
  assert.equal(DEFAULT_PICKS.claude.by, 'self');
  assert.ok(PERSONALITIES[DEFAULT_PICKS.claude.style], 'Claude picked a real style');
  for (const [ai, p] of Object.entries(DEFAULT_PICKS)) if (p.by === 'stand-in') assert.ok(!p.style, `${ai} stand-in has no style pick`);
  assert.equal(validatePicks({ color: '#336699', flag: 'JP', stance: null, style: 'nope' }).ok, false, 'unknown style rejected');
  assert.equal(validatePicks({ color: '#336699', flag: 'JP', stance: null, style: 'trickster' }).ok, true);
  const merged = mergePicks({ gemini: { color: '#336699', flag: 'JP', stance: null, style: 'trickster' } });
  assert.equal(merged.gemini.style, 'trickster'); assert.equal(merged.gemini.by, 'submitted');
  assert.equal(identityOf('gemini', merged).style, 'trickster');
});

test('the style travels to the replay and the HUD feed, with an honest own-pick flag', () => {
  const id = 'custom-style-feed';
  registerScenario(id, scenarioFrom({ red: { ai: 'claude' }, blue: { ai: 'grok', personality: 'grappler' } }));
  const m = new Match({ seed: 5, scenario: id, rules });
  assert.equal(m.styles.red, DEFAULT_PICKS.claude.style, 'no style given: Claude fights in its own pick');
  assert.equal(m.styles.blue, 'grappler');
  m.run();
  const rep = JSON.parse(JSON.stringify(m.toReplay()));
  assert.equal(rep.version, REPLAY_VERSION); assert.deepEqual(rep.styles, { red: DEFAULT_PICKS.claude.style, blue: 'grappler' });
  const again = new Match({ rules, replay: rep });
  assert.equal(again.run().hash, rep.result.hash); assert.equal(again.styles.blue, 'grappler');

  const s = new Series({ seed: 5, scenario: id, rules, bestOf: 1 });
  const feed = buildFeed({ series: s, match: s.match ?? null, phase: 'intro' });
  const red = feed.fighters.red, blue = feed.fighters.blue;
  assert.equal(red.style.name, PERSONALITIES[DEFAULT_PICKS.claude.style].name);
  assert.equal(red.style.own, true, 'Claude made its own style pick');
  assert.equal(blue.style.id, 'grappler'); assert.equal(blue.style.own, false, 'chosen in the menu, not by Grok');
});

test('Auto matchups use an AI\'s own style pick and roll the rest', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const mu = randomMatchup(seed);
    for (const c of [mu.red, mu.blue]) {
      assert.ok(PERSONALITIES[c.personality]);
      if (c.ai === 'claude') assert.equal(c.personality, DEFAULT_PICKS.claude.style);
    }
  }
});
