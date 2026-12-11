import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { makeHand, poseHand } from '../web/hand.js';

test('hand mesh has 4 three-jointed fingers and a two-jointed thumb', () => {
  for (const side of [-1, 1]) {
    const hand = makeHand(side, new THREE.MeshStandardMaterial());
    assert.equal(hand.skeleton.bones.length, 15);
    assert.equal(hand.geometry.getAttribute('position').count, hand.geometry.getAttribute('skinWeight').count);
    poseHand(hand, [1,2,3], [1,1,3], new THREE.Vector3(0,0,1), [0,8,0], .95, .25);
    assert.deepEqual(hand.position.toArray(), [1,2,3]);
    assert.ok(hand.quaternion.toArray().every(Number.isFinite));
    assert.ok(hand.skeleton.bones[1].rotation.x < -.9);
    poseHand(hand, [1,2,3], [1,2,3], new THREE.Vector3(0,1,0), null, .2, .25);
    assert.ok(hand.skeleton.bones[1].rotation.x > -.35);
    assert.ok(hand.quaternion.toArray().every(Number.isFinite));
  }
});

test('linen belongs to each hand rig, with mapped strips and no duplicate prop', () => {
  for(const side of [-1,1]) {
    const hand=makeHand(side,new THREE.MeshStandardMaterial(),new THREE.MeshStandardMaterial());
    const wrap=hand.getObjectByName('Fitted hand wrap');
    assert.equal(wrap.parent,hand.skeleton.bones[0]);
    assert.equal(wrap.geometry.getAttribute('uv').count,wrap.geometry.getAttribute('position').count);
    poseHand(hand,[2,1,.5],[1,1,.5],new THREE.Vector3(0,0,1),null,.88,.25);
    hand.updateMatrixWorld(true);
    assert.ok(wrap.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(2,1,.5))<1e-6);
  }
});
