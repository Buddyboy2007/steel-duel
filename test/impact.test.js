import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { meleeImpact, ImpactDust } from '../web/impact.js';
import { WEAPONS } from '../src/sim/catalog.js';

test('a miss has no impact, rim glances are lighter than blocks, and heavy hits get their own response', () => {
  const strike = { style: 'overhead', speed: 17, damage: 18, stagger: .37 };
  assert.equal(meleeImpact({ ...strike, type: 'miss' }, WEAPONS.maul), null);
  const glance = meleeImpact({ ...strike, type: 'glance', by: 'shield' }, WEAPONS.maul, 'wood');
  const block = meleeImpact({ ...strike, type: 'block', by: 'shield' }, WEAPONS.maul, 'wood');
  const hit = meleeImpact({ ...strike, type: 'hit', held: true }, WEAPONS.maul);
  assert.equal(glance.surface, 'wood');
  assert.equal(hit.surface, 'armor');
  assert.equal(hit.form, 'blunt');
  assert.ok(hit.heavy && hit.power > block.power && block.power > glance.power);
});

test('dust moves away from the impact, expands, fades and clears between bouts', () => {
  const dust = new ImpactDust(new THREE.Scene(), '#a89a7e', () => .5);
  const { aAlpha, aSize, position } = dust.geometry.attributes;
  dust.burst([0, .045, 0], 1, 3, [1, 0]);
  dust.update(.02, 720);
  const initialSize = aSize.getX(0);
  const initialX = position.getX(0);
  assert.ok(aAlpha.getX(0) > 0 && initialX > 0);
  dust.update(.14, 720);
  assert.ok(aSize.getX(0) > initialSize && position.getX(0) > initialX);
  for (let i = 0; i < 20; i++) dust.update(.08, 720);
  assert.equal(aAlpha.getX(0), 0);
  dust.burst([0, .045, 0], 1, 3);
  dust.update(.02, 720);
  dust.clear();
  assert.ok(Array.from(aAlpha.array).every(alpha => alpha === 0));
});
