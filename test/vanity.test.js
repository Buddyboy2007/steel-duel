import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePack, buildVanity, skinFor, BUILTIN_VANITY } from '../src/sim/vanity.js';
import { WEAPONS, SHIELDS } from '../src/sim/catalog.js';
import { Match } from '../src/sim/match.js';
import rules from '../src/rules/index.js';

test('every built-in skin points at a real gameplay profile, and every weapon has one', () => {
  for (const id of Object.keys(BUILTIN_VANITY.weapon)) assert.ok(WEAPONS[id], id);
  for (const id of Object.keys(BUILTIN_VANITY.shield)) assert.ok(SHIELDS[id], id);
  for (const id of Object.keys(WEAPONS)) assert.ok(BUILTIN_VANITY.weapon[id]?.length, `no skin for ${id}`);
});

test('a pack without a license, or with its own stats, is rejected', () => {
  const item = { id: 'a', kind: 'weapon', profile: 'hatchet', name: 'Oak hatchet' };
  assert.equal(validatePack({ id: 'p', items: [item] }).ok, false);
  const lic = { holder: 'me', terms: 'CC0', proof: 'LICENSE.txt', permission: true };
  assert.equal(validatePack({ id: 'p', license: lic, items: [item] }).ok, true);
  assert.equal(validatePack({ id: 'p', license: { ...lic, permission: false }, items: [item] }).ok, false);
  assert.equal(validatePack({ id: 'p', license: lic, items: [{ ...item, dps: 40 }] }).ok, false);
  assert.equal(validatePack({ id: 'p', license: lic, items: [{ ...item, profile: 'crossbow' }] }).ok, false);
  const { table, rejected } = buildVanity([{ id: 'bad', items: [item] }, { id: 'good', license: lic, items: [item] }]);
  assert.equal(rejected.length, 1);
  assert.ok(table.weapon.hatchet.some((s) => s.id === 'good:a'));
});

test('skins never change the fight: same seed, different skins, same hash', () => {
  const base = { ancestry: 'human', inspiration: 'viking', weapon: 'hatchet', shield: 'round', armor: { head: 'iron', torso: null, legs: null } };
  const foe = { ancestry: 'human', inspiration: 'rome', weapon: 'halberd', shield: 'none', armor: { head: null, torso: null, legs: null } };
  const a = new Match({ seed: 8, rules, loadouts: { red: base, blue: foe } }).run().hash;
  const b = new Match({ seed: 8, rules, loadouts: { red: { ...base, skin: { weapon: 'hatchet.ridge' } }, blue: foe } }).run().hash;
  assert.equal(a, b);
  const s1 = skinFor(base, { seed: 8, side: 'red' }), s2 = skinFor(base, { seed: 8, side: 'red' });
  assert.deepEqual(s1, s2);
  assert.equal(s1.weapon.profile, 'hatchet');
  assert.equal(skinFor(base, { seed: 8, picked: { weapon: 'hatchet.camp' } }).weapon.id, 'hatchet.camp');
  assert.notEqual(skinFor(base, { seed: 8, picked: { weapon: 'sword.arming' } }).weapon.profile, 'sword', 'a skin from another profile is ignored');
});
