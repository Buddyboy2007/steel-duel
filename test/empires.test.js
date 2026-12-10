// Historic empire cosmetics: tied to the AI's flag, shown under its name, never in the fight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPIRES, EMPIRE_BY_FLAG, empireFor } from '../src/sim/empires.js';
import { FLAGS } from '../src/sim/flags.js';

test('the Inca covers Chile, Peru and Ecuador; Aztec is Mexico; Greek is Greece', () => {
  for (const c of ['CL', 'PE', 'EC']) assert.equal(empireFor(c).name, 'Inca Empire', c);
  assert.equal(empireFor('MX').name, 'Aztec Empire');
  assert.equal(empireFor('GR').name, 'Ancient Greece');
  assert.equal(empireFor('US'), null, 'no empire where none fits');
});

test('every mapped country is a real flag and every empire is complete', () => {
  for (const [code, id] of Object.entries(EMPIRE_BY_FLAG)) { assert.ok(FLAGS[code], code); assert.ok(EMPIRES[id], id); }
  for (const [id, e] of Object.entries(EMPIRES)) {
    assert.ok(e.name && e.era && e.motif, id);
    assert.equal(e.sash.length, 3, id);
    for (const c of [e.field, e.ink, ...e.sash]) assert.match(c, /^#[0-9a-f]{6}$/i, id);
  }
});
