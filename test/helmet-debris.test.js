import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ArmorDebris } from '../web/debris.js';

test('helmet drops independently during a cinematic freeze and settles on the floor', () => {
  const scene=new THREE.Scene(), rubble=new ArmorDebris(scene), fighter=new THREE.Group();
  fighter.position.set(2,1,3);
  const h=new THREE.Group(), m=new THREE.MeshStandardMaterial();
  m.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,1,0),0)];
  const shell=new THREE.Mesh(new THREE.BoxGeometry(.2,.28,.20),m); shell.layers.set(7); h.position.set(0,.7,0);
  h.add(shell);fighter.add(h);scene.add(fighter);
  assert.equal(rubble.releaseHelmet(h,[2,1.7,3]),true);
  const b=rubble.bits.find(b=>b.helmet);
  assert.equal(h.visible,false);
  assert.equal(b.obj.children[0].layers.mask,1);
  assert.equal(b.obj.children[0].material.clippingPlanes,null);
  assert.equal(m.clippingPlanes.length,1);
  const launch=b.obj.position.clone();
  fighter.position.x+=5;
  for(let i=0;i<120;i++)rubble.update(0,1/60);
  assert.ok(b.obj.position.y<launch.y-.8);
  assert.ok(b.obj.position.x<launch.x+4);
  const floor=new THREE.Box3().setFromObject(b.obj).min.y;
  assert.ok(Math.abs(floor-.02)<.001);
  for(let i=0;i<160;i++)rubble.update(0,1/60);
  assert.equal(rubble.bits.includes(b),false);
});

test('the live helmet break creates moving fragments, never a suspended complete helmet', () => {
  const scene=new THREE.Scene(), rubble=new ArmorDebris(scene), h=new THREE.Group();
  const m=new THREE.MeshStandardMaterial(), shell=new THREE.Mesh(new THREE.BoxGeometry(.2,.28,.20),m);
  h.add(shell);h.position.set(41,83,19);scene.add(h);
  assert.equal(rubble.shatterHelmet(h,[2,1.7,3]),9);
  assert.equal(h.visible,false);
  assert.ok(rubble.bits.every(b=>b.helmet&&!b.whole&&b.obj.position.distanceTo(new THREE.Vector3(2,1.7,3))<.15));
  for(let i=0;i<150;i++)rubble.update(0,1/60);
  assert.ok(rubble.bits.every(b=>b.obj.position.y<.04));
});
