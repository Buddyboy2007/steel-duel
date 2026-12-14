import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FighterView } from '../web/fighter.js';
import { SHIELDS, SHIELD_MATS } from '../src/sim/catalog.js';

test('each equipped shield facing reaches the rendered surface, not just the name or rim', () => {
  const prior = globalThis.document;
  globalThis.document = { createElement: () => ({
    getContext: () => new Proxy({}, { get: (o, k) => k in o ? o[k] : () => {} }),
  }) };
  try {
    for (const type of ['buckler', 'kite', 'tower']) {
      for (const facing of Object.keys(SHIELD_MATS)) {
        const view = { g: new THREE.Group(), mats: { steel: new THREE.MeshStandardMaterial() },
          classicArmorMaterial: () => new THREE.MeshStandardMaterial() };
        FighterView.prototype.buildShield.call(view, SHIELDS[type], { id: 'viking' }, facing);
        const mat = view.shieldBody.material[type === 'buckler' ? 1 : 0];
        assert.equal(mat.userData.shieldMaterial, facing);
        assert.ok(mat.map.isCanvasTexture);
        assert.equal(!!mat.bumpMap, ['wood', 'briar'].includes(facing));
        if (facing === 'wood') assert.equal(mat.metalness, 0);
        if (facing === 'netherite' || facing === 'iron') assert.ok(mat.metalness >= .8);
      }
    }
  } finally { globalThis.document = prior; }
});
