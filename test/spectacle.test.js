import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Spectacle } from '../web/spectacle.js';
import { Match } from '../src/sim/match.js';
import { RANGED } from '../src/sim/catalog.js';
import rules from '../src/rules/index.js';

test('area marker tracks the simulation radius and cleans up when it ends', () => {
  const scene = new THREE.Scene(), rings = [], art = new Spectacle(scene, {ring:(...a)=>rings.push(a)}, () => .5);
  const wave = {id:1,kind:'wave',center:[2,0,3],t:.15,dur:3,r:1};
  art.update([wave],1/60); assert.equal(art.zones.get(1).ring.scale.x,1);
  art.update([{...wave,r:2.1,t:.3}],1/60); assert.equal(art.zones.get(1).ring.scale.x,2.1);
  art.bolt([2,0,3]); assert.equal(art.bolts[0].node.visible,true);
  art.scatter([2,.04,3],'tan'); art.shock([2,.04,3],'tan'); assert.equal(rings.length,1);
  art.reset(); assert.equal(art.zones.size,0); assert.ok(art.rocks.every(x=>x.life===0));
});

test('new fireballs and eruptions hit harder while the same armor and guard rules apply', () => {
  function damage(impactBalance, kind) {
    const {world:w} = new Match({ seed:42, rules, options:{impactBalance} });
    const [a,b]=w.fighters; b.armorCondition.torso=0;
    if(kind==='eruption') {w.zoneHurt({kind:'eruption',owner:a.id,spell:'eruption'},b,12,'eruption',[0,0,0]);return 100-b.vitality;}
    return w.impact(a,b,'projectile',{projectile:RANGED.fireball,zone:'torso',damageType:'blunt',speed:12,blockedBy:kind}).o.vitalityDamage;
  }
  assert.ok(damage(true,'none') > damage(false,'none')*1.6);
  assert.ok(damage(true,'eruption') > damage(false,'eruption')*1.5);
  assert.equal(damage(true,'shield'),0);
});

test('new balance is replayed, older runs without the setting keep legacy balance', () => {
  for (const state of [true,false]) {
    const m = new Match({ seed:7,rules,options:{impactBalance:state} });m.run();
    const replay=m.toReplay();
    if(!state) { delete replay.options.impactBalance; replay.version=9; }
    const playback = new Match({rules,replay});
    assert.equal(playback.options.impactBalance,state);
    assert.equal(playback.run().hash,replay.result.hash);
  }
});

test('brighter lightning has branches, fire columns expire, and tier 2 adds storm damage only for new bouts', () => {
  const art=new Spectacle(new THREE.Scene(),{ring(){}},()=>.5);
  art.bolt([2,0,1]);art.spire([2,0,1]);art.update([],1/60);
  assert.equal(art.bolts[0].segments.length,22);
  assert.ok(art.bolts[0].light.intensity > 1);
  assert.ok(art.flames[0].parts[0].scale.y > 0);
  art.update([],1);
  assert.equal(art.bolts[0].node.visible,false);
  assert.equal(art.flames[0].node.visible,false);
  const newMatch=new Match({seed:12,rules});
  assert.equal(newMatch.options.impactBalance,2);
  const damage=mode=>{
    const {world:w}=new Match({seed:12,rules,options:{impactBalance:mode}});
    const [a,b]=w.fighters;w.zoneHurt({kind:'storm',owner:a.id,spell:'lightning'},b,5,'lightning',[0,0,0]);return 100-b.vitality;
  };
  assert.ok(damage(2) > damage(true)*1.3);
});
