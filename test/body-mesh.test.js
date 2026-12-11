import test from 'node:test';
import assert from 'node:assert/strict';
import * as Three from 'three';
import { bodyGeometry, makeBodyRig, REST } from '../web/body-mesh.js';
test('new upper and lower bodies have a continuous weighted surface',()=>{
 for(const id of ['upper','lower']){
  const g=bodyGeometry(id),n=g.getAttribute('position').count,w=g.getAttribute('skinWeight'),b=g.getAttribute('skinIndex');
  assert.ok(n>8000);assert.equal(w.count,n);assert.equal(b.count,n);
  assert.ok(g.index.count/3>16000);
  for(let i=0;i<n;i++){
   assert.ok(Math.abs(w.getX(i)+w.getY(i)+w.getZ(i)+w.getW(i)-1)<1e-5);
   assert.ok(b.getX(i)<11 && b.getY(i)<11 && b.getZ(i)<11 && b.getW(i)<11);
  }
 }
});
test('bending a live joint deforms the skinned body without editing the rest mesh',()=>{
 const skin=new Three.MeshStandardMaterial(),rig=makeBodyRig(skin,skin),mesh=rig.group.children[0],p=mesh.geometry.getAttribute('position');
 const find=p.count-Math.round(p.count/3),v0=new Three.Vector3().fromBufferAttribute(p,find),before=v0.clone();
 const J=structuredClone(REST);J.elbowR[2]+=.26;J.handR[2]+=.26;J.neck[0]-=.08;
 rig.apply(J,new Three.Vector3(0,0,1),1);rig.group.updateMatrixWorld(true);
 const v=mesh.applyBoneTransform(find,v0.clone());
 assert.ok(v.toArray().every(Number.isFinite));assert.ok(v.distanceTo(before)>.005);
 assert.ok(new Three.Vector3().fromBufferAttribute(p,find).equals(before));
});
