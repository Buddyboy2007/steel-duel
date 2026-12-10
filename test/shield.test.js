// Shield collider regression: hatchet + round shield + helmet vs a halberd. Everything runs through the real World.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runExchange, sweepCase, speedSweep, lateRaiseSweep, CASES } from '../src/sim/shieldcheck.js';
import { Match } from '../src/sim/match.js';
import rules from '../src/rules/index.js';

const IMPACT = ['hit', 'block', 'parry', 'glance'];

test('a raised shield in front stops a swing it covers: block, no health lost, the shield pays instead of stamina', () => {
  const r = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid' });
  assert.equal(r.outcome, 'block');
  assert.equal(r.contact.first, 'shield');
  assert.equal(r.damage, 0);
  assert.ok(100 - r.stamina < 1, 'a shield block costs no stamina');
  assert.ok(r.world.fighters.some((f) => f.shieldCondition < 1), 'it wears the shield');
});

test('exactly one impact resolves per swing: never a full block and a full hit together', () => {
  for (const name of Object.keys(CASES)) for (const style of ['diag_r', 'horizontal_l', 'overhead', 'thrust']) {
    const r = runExchange({ ...CASES[name], style, height: 'mid' });
    const impacts = r.events.filter((e) => IMPACT.includes(e.type));
    assert.ok(impacts.length <= 1, `${name}/${style}: ${impacts.map((e) => e.type)}`);
    assert.ok(r.events.filter((e) => e.type === 'contact').length <= 1);
  }
});

test('a lowered shield gives no free block: the same swings hurt more', () => {
  const up = sweepCase('raised'), down = sweepCase('lowered');
  assert.equal(down.counts.block, 0);
  assert.equal(down.counts.glance, 0);
  assert.equal(down.shieldFirst, 0);
  assert.ok(down.meanDamage > up.meanDamage * 1.5, `lowered ${down.meanDamage} vs raised ${up.meanDamage}`);
});

test('contact outside the shield\'s coverage resolves against the body, not the shield', () => {
  const flank = sweepCase('flank');
  assert.equal(flank.shieldFirst, 0);
  assert.equal(flank.counts.block + flank.counts.glance, 0);
  // and a high overhead passes over a mid-held shield onto the helmet
  const o = runExchange({ ...CASES.raised, style: 'overhead', height: 'high' });
  assert.equal(o.outcome, 'hit');
  assert.equal(o.hit.zone, 'head');
});

test('the contact log records which surface resolved first and the shield state', () => {
  const r = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid' });
  const c = r.contact;
  assert.ok(Array.isArray(c.order) && c.order.length >= 1);
  assert.equal(c.order[0], c.first === 'shield' ? 'shield' : c.order[0]);
  assert.equal(c.shield, 'raised');
  assert.ok(c.coverage > 0 && c.coverage <= 1);
  const lowered = runExchange({ ...CASES.lowered, style: 'diag_r', height: 'mid' });
  assert.equal(lowered.contact.shield, 'lowered');
  assert.ok(r.world.events.some((e) => e.type === 'guard') === false, 'steady guard raises nothing');
  const late = runExchange({ ...CASES.raised, raiseAt: 10, style: 'diag_r', height: 'mid' });
  assert.ok(late.events.some((e) => e.type === 'guard' && e.shield === 'up'), 'raising the guard is logged');
});

test('rapid blade movement cannot skip the shield', () => {
  for (const style of ['diag_r', 'horizontal_r']) {
    const rows = speedSweep(style, 'mid', [1, 2, 3, 4, 6]);
    for (const x of rows) assert.equal(x.swept, rows[0].swept, `${style} at ${x.speed}x`);
    assert.equal(rows[0].swept, 'block');
  }
});

test('a shield raised too late is not active: raise timing decides block, glance or hit', () => {
  const rows = lateRaiseSweep();
  assert.equal(rows[0].outcome, 'block');
  assert.equal(rows.at(-1).outcome, 'hit');
  assert.ok(rows.at(-1).damage > 15);
  // damage is monotone non-decreasing as the raise gets later
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].damage >= rows[i - 1].damage - 1e-9, JSON.stringify(rows[i]));
});

test('the same setup replayed gives the same exchange, bit for bit', () => {
  const a = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid' });
  const b = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid' });
  assert.equal(a.hash, b.hash);
  assert.deepEqual(a.events, b.events);
});

test('colliders() exports the shield disc, weapon segment and body volumes', () => {
  const w = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid' }).world;
  const [d, a] = w.colliders();
  assert.equal(d.id, 'red');
  assert.ok(d.shield && d.shield.radius === 0.40 && Array.isArray(d.shield.center));
  assert.equal(a.shield, null);
  assert.ok(d.weapon.a && d.weapon.b);
  assert.ok(d.body.length >= 8 && d.body.every((c) => c.zone && c.r > 0));
});

test('the regression matchup is the default scenario and is labelled bot vs bot', () => {
  const m = new Match({ seed: 2, rules });
  assert.equal(m.scenario, 'hatchet_vs_polearm');
  assert.deepEqual(m.kinds, { red: 'bot', blue: 'bot' });
  assert.equal(m.loadouts.red.shield, 'round');
  assert.equal(WEAPONS_HANDS(m.loadouts.blue.weapon), 2);
  assert.equal(m.loadouts.blue.shield, 'none');
});

import { WEAPONS } from '../src/sim/catalog.js';
function WEAPONS_HANDS(id) { return WEAPONS[id].hands; }
