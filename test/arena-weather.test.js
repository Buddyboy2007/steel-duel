import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MAPS } from '../web/maps.js';
import { buildArenaWeather, WEATHER } from '../web/arena-weather.js';

test('every map has a distinct atmosphere profile', () => {
  assert.deepEqual(Object.keys(WEATHER).sort(), Object.keys(MAPS).sort());
  assert.equal(new Set(Object.values(WEATHER)).size, Object.keys(MAPS).length);
  assert.ok(MAPS.arctic.motes[0].vy.every((v)=>v<0));
  assert.ok(MAPS.volcanic.motes[0].vy.every((v)=>v<0));
});
test('the downpour and lightning animate, with a reduced-motion lightning option', () => {
  const full=buildArenaWeather(new THREE.Group(),'marsh',7);
  const light=buildArenaWeather(new THREE.Group(),'marsh',7,{reduced:true});
  const rain=full.group.children[0], a=rain.geometry.attributes.position.array[1];
  assert.equal(rain.geometry.attributes.position.count,4700);
  full.update(5.71); light.update(13.31);
  assert.notEqual(rain.geometry.attributes.position.array[1],a);
  assert.ok(full.group.children[2].intensity>0);
  assert.equal(light.group.children[2].intensity,0);
});
test('lava and all background fighters stay beyond the ring', () => {
  const radius=7;
  const volcano=buildArenaWeather(new THREE.Group(),'volcanic',radius);
  for(const seam of volcano.group.children.filter(o=>o.isMesh)) {
    const p=seam.geometry.attributes.position;
    for(let i=0;i<p.count;i++) assert.ok(Math.hypot(p.getX(i),p.getZ(i))>radius);
  }
  const field=buildArenaWeather(new THREE.Group(),'plains',radius), army=field.group.children[0];
  const t=new THREE.Matrix4(), p=new THREE.Vector3();
  assert.equal(army.count,180*6);
  for(const time of [0,1,5,20,100]) {
    field.update(time);
    for(let i=0;i<army.count;i++){
      army.getMatrixAt(i,t); p.setFromMatrixPosition(t); assert.ok(Math.hypot(p.x,p.z)>radius);
    }
  }
});
