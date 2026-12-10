import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, SHIELDS, WEAPON_CATEGORIES, GEAR_BUDGET, weaponCard, weaponTable, validateLoadout } from '../src/sim/catalog.js';
import { thrustPose, aimDir } from '../src/sim/pose.js';
import { len, sub, add, scale } from '../src/sim/math.js';
import rules from '../src/rules/index.js';

test('catalog is melee only and every weapon belongs to a category', () => {
  for (const w of Object.values(WEAPONS)) {
    assert.ok(WEAPON_CATEGORIES[w.category], `${w.id} has category ${w.category}`);
    assert.ok(!/bow|crossbow|gun|musket|wand|thrown|javelin|sling/i.test(`${w.id} ${w.name} ${w.category}`), `${w.id} must be melee`);
  }
  for (const k of Object.keys(WEAPON_CATEGORIES)) assert.ok(!/bow|gun|wand|thrown|ranged/i.test(k));
});

test('gear cards show hand requirement, shield compatibility, stamina cost and reach', () => {
  const rows = weaponTable(rules);
  assert.equal(rows.length, Object.keys(WEAPONS).length);
  for (const r of rows) {
    assert.ok(r.hands === 1 || r.hands === 2);
    assert.equal(r.takesShield, r.hands === 1);
    assert.ok(r.stamina.attack > 0 || r.id === 'unarmed');
    assert.ok(r.reach > 0.5 && r.reach < 2.5);
    // the card agrees with the validator: a two-hander + shield is refused, a one-hander + shield is not
    const lo = { ancestry: 'human', inspiration: 'rome', weapon: r.id, shield: 'buckler', armor: { head: null, torso: null, legs: null } };
    assert.equal(validateLoadout(lo, rules).ok, r.takesShield, `${r.id} shield compatibility`);
  }
  // heavier things cost more to swing, and the polearm out-reaches the hatchet
  assert.ok(weaponCard('halberd', rules).stamina.attack > weaponCard('hatchet', rules).stamina.attack);
  assert.ok(weaponCard('halberd', rules).reach > weaponCard('hatchet', rules).reach + 0.8);
});

test('card reach matches the pose geometry (a full thrust from the shoulder pivot)', () => {
  const PIVOT = [0.12, 1.4, 0.12];
  for (const id of Object.keys(WEAPONS)) {
    const w = WEAPONS[id];
    const c = aimDir('mid', 1.2);
    const { hand, dir } = thrustPose(w, c, 1);
    const tip = add(hand, scale(dir, w.length));
    const measured = len(sub(tip, PIVOT));
    assert.ok(Math.abs(measured - weaponCard(id, rules).reach) < 0.08, `${id}: measured ${measured.toFixed(2)} vs card ${weaponCard(id, rules).reach}`);
  }
});

test('the first-build regression kit fits the budget', () => {
  const lo = { ancestry: 'human', inspiration: 'viking', weapon: 'hatchet', shield: 'round', armor: { head: 'iron', torso: null, legs: null } };
  assert.ok(validateLoadout(lo, rules).ok);
  assert.ok(GEAR_BUDGET === null && SHIELDS.round.radius > 0.3 && SHIELDS.tower.fixed === true && SHIELDS.tower.radius > SHIELDS.round.radius);
});
