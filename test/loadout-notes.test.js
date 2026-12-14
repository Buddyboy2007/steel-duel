import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeed, loadoutNotes } from '../src/sim/feed.js';
import { Match, registerScenario } from '../src/sim/match.js';
import { scenarioFrom } from '../src/sim/custom.js';
import { Hud } from '../web/hud.js';
import rules from '../src/rules/index.js';

function match(id, red, blue) {
  return new Match({ rules, seed: 31, scenario: registerScenario(id, scenarioFrom({ red, blue })) });
}

test('Armory exposes actual built-in shortlist and selected armor plan, not the named model', () => {
  const m = match('custom-armory-engine', { ai: 'grok' }, { ai: 'chatgpt', personality: 'fencer' });
  const f = buildFeed({ match: m, phase: 'gear' }).fighters;
  assert.equal(f.red.gear.notes.weapon.by, 'engine');
  assert.match(f.red.gear.notes.weapon.text, /Boss tank build.*1 eligible/);
  assert.match(f.red.gear.notes.armor.text, /Netherite.*standing armor set/);
  assert.match(f.blue.gear.notes.armor.text, /mobility and stamina recovery/);
  assert.equal(buildFeed({ match: m, phase: 'fight' }).fighters.red.gear.notes, null);
});

test('forced weapon and partial armor are described honestly, including bare locked slots', () => {
  const m = match('custom-armory-preset', { ai: 'gemini', gear: { weapon: 'sword', armor: { head: null } } },
    { ai: 'codex', gear: { armor: { head: 'iron', torso: null, legs: 'bronze' } } });
  const doc = buildFeed({ match: m, phase: 'gear' });
  assert.deepEqual(doc.fighters.red.gear.notes.weapon, { by: 'forced', text: 'Weapon locked by the match preset.' });
  assert.match(doc.fighters.red.gear.notes.armor.text, /Preset locks head/);
  assert.equal(doc.fighters.blue.gear.notes.armor.by, 'forced');
});

test('an actual external model reason is labelled separately; missing notes are not made up', () => {
  const fake = { kinds: { red: 'model' }, loadouts: { red: {} }, picks: { red: { weaponReason: '  Keep reach  ' } } };
  assert.deepEqual(loadoutNotes(fake, 'red').weapon, { by: 'agent', text: 'Keep reach' });
  assert.match(loadoutNotes(fake, 'red').armor.text, /No armor reason submitted/);
});

test('the game HUD actually prints the engine and preset reasons in Armory cards', () => {
  const m = match('custom-armory-ui', { ai: 'grok' }, { ai: 'gemini', gear: { weapon: 'sword', shield: 'buckler', shieldMat: 'sapphire', armor: { head: 'iron', torso: null, legs: null } } });
  const doc = buildFeed({ match: m, phase: 'gear' });
  for (const f of Object.values(doc.fighters)) { f.ai = null; f.skills = []; }
  doc.fighters.blue.shield.name = 'Iron-boss buckler'; // Vanity must never override facing.
  const strings = [];
  const node = () => ({ classList: { toggle() {} }, style: {}, appendChild() {}, set textContent(v) { strings.push(v); } });
  const prior = globalThis.document;
  try {
    globalThis.document = { createElement: node };
    Hud.prototype.renderCard.call({ card: node(), root: node(), cardKey: '' }, doc);
  } finally { globalThis.document = prior; }
  assert.ok(strings.includes('Engine pilot'));
  assert.ok(strings.includes('Test preset'));
  assert.ok(strings.includes('Iron-boss buckler · Material: Sapphire'));
  assert.ok(strings.some((s) => s.includes('3× wood durability')));
  assert.ok(strings.some((s) => s.includes('Boss tank build')));
  assert.ok(strings.some((s) => s.includes('Armor slots locked')));
});

test('the weapon card separates baseline swing damage from actual damage after armor', () => {
  const m = match('custom-damage-feed', { ai:'chatgpt', gear:{ weapon:'sword', blade:'diamond' } },
    { ai:'claude', gear:{ weapon:'sword', blade:'steel' } });
  const feed = () => buildFeed({ match:m, phase:'fight' }).fighters;
  assert.ok(feed().red.weapon.baseHit > feed().blue.weapon.baseHit);
  assert.equal(feed().red.weapon.lastHit, null);
  m.world.log('hit', 'red', { damage:0, held:true });
  m.world.log('shot_hit', 'red', { damage:17 });
  assert.deepEqual(feed().red.weapon.lastHit, {damage:0,armor:true});
  m.world.log('hit', 'red', { damage:12.3 });
  assert.deepEqual(feed().red.weapon.lastHit, {damage:12.3,armor:false});
  assert.equal(feed().blue.weapon.lastHit, null);
});
