import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { WEAPONS } from '../src/sim/catalog.js';
import { shapeKitGuard, kitStanceOf } from '../web/kit-stance.js';
import { Lash } from '../web/lash.js';
test('one-handed spear with a shield has its own guard',()=>{
  assert.equal(kitStanceOf({weapon:'spear',shield:'round'}),'poleShield');
  assert.equal(kitStanceOf({weapon:'halberd',shield:'none'}),'pole');
});
test('all weapon classes keep planted feet, contact pose, and weapon length',()=>{
  const j={shoulderR:[.2,1.42,0],elbowR:[.3,1.19,.17],handR:[.26,1.26,.39],shoulderL:[-.2,1.42,0],elbowL:[-.29,1.19,.17],handL:[-.19,1.26,.39],ankleL:[-.16,.1,.05],ankleR:[.16,.1,-.05]};
  const p={joints:j,fwd:[0,0,1],weapon:{a:[.26,1.26,.35],b:[.26,1.26,1.29],grip:[.26,1.26,.39]}};
  const raw=JSON.stringify(p), used=new Set(), length=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
  for(const id of Object.keys(WEAPONS)) for(const shield of ['none','round']) {
    const snap={state:'idle',loadout:{weapon:id,shield}}; used.add(kitStanceOf(snap.loadout));
    const n=shapeKitGuard(p,snap); assert.equal(n.joints.ankleL,j.ankleL); assert.equal(n.joints.ankleR,j.ankleR);
    assert.ok(Object.values(n.joints).every(v=>v.every(Number.isFinite))); assert.equal(JSON.stringify(p),raw);
    assert.equal(shapeKitGuard(p,{...snap,state:'action',action:{kind:'attack',phase:'active'}}),p);
    assert.ok(Math.abs(length(n.weapon.a,n.weapon.b)-length(p.weapon.a,p.weapon.b))<1e-6);
  }
  assert.ok(used.size>=12);
});
test('a lash settles above the floor and its active tip meets the game contact point',()=>{
 const lash=new Lash({parent:new THREE.Group(),length:1.3,seg:()=>new THREE.Object3D()});
 const a=new THREE.Vector3(0,.76,0), b=new THREE.Vector3(0,.9,1.3);
 for(let i=0;i<90;i++)lash.update(a,b,.02,1/60);
 assert.ok(lash.tipPos().y < a.y);
 assert.ok(lash.p.every(v=>v.y>=.015));
 lash.update(a,b,1,1/60);
 assert.ok(lash.tipPos().equals(b));assert.ok(lash.p[0].equals(a));
});
