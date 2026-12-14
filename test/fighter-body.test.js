import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { parseBody, makeHumanBody, REST, BONES } from '../web/fighter-body.js';

const glb = () => { const b = readFileSync(new URL('../web/models/fighter.glb', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
const m = () => new THREE.MeshStandardMaterial();

test('the human body loads with weights on known bones and three material groups', async () => {
  await parseBody(glb());
  const body = makeHumanBody({ skin: m(), hose: m(), boot: m() });
  const g = body.mesh.geometry, w = g.getAttribute('skinWeight'), ix = g.getAttribute('skinIndex');
  assert.equal(g.groups.length, 3);
  assert.ok(g.getAttribute('position').count > 3000);
  for (let i = 0; i < w.count; i += 7) {
    assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-3);
    for (let k = 0; k < 4; k++) assert.ok(ix.getComponent(i, k) < BONES.length);
  }
});

test('posed at rest, the skinned body reproduces its own bind mesh', async () => {
  await parseBody(glb());
  const body = makeHumanBody({ skin: m(), hose: m(), boot: m() });
  body.apply(structuredClone(REST), new THREE.Vector3(0, 0, 1), new THREE.Quaternion(), 1, false);
  const mesh = body.mesh, p = mesh.geometry.getAttribute('position'), v = new THREE.Vector3();
  let worst = 0;
  for (let i = 0; i < p.count; i += 11) { v.fromBufferAttribute(p, i); const r = v.clone(); mesh.applyBoneTransform(i, v); worst = Math.max(worst, v.distanceTo(r)); }
  assert.ok(worst < 0.005, `rest pose moved a vertex ${worst.toFixed(4)} m`);
});

test('fitted armour shells ride the same skeleton', async () => {
  await parseBody(glb());
  const body = makeHumanBody({ skin: m(), hose: m(), boot: m() });
  for (const slot of ['torso', 'legs']) {
    const s = body.shell(slot, m());
    assert.ok(s?.isSkinnedMesh && s.skeleton === body.skeleton);
    assert.ok(s.geometry.index.count > 300);
  }
});

test('closed helmets hide the skinned head without replacing the neck, rig, or equipment', async () => {
  await parseBody(glb());
  const body=makeHumanBody({skin:m(),hose:m(),boot:m()});
  const original=body.mesh.geometry, rig=body.mesh.skeleton;
  body.coverHead(true);
  const covered=body.mesh.geometry;
  assert.ok(covered.index.count < original.index.count);
  assert.equal(covered.getAttribute('position'), original.getAttribute('position'));
  assert.equal(covered.getAttribute('skinWeight'), original.getAttribute('skinWeight'));
  assert.equal(body.mesh.skeleton,rig);
  for(const i of covered.index.array){
    const p=covered.getAttribute('position');
    assert.ok(p.getY(i)<=1.575 || Math.abs(p.getX(i))>=.145);
  }
  body.coverHead(false);
  assert.equal(body.mesh.geometry, original);
});
