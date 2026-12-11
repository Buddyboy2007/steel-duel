// Extracts selected display-only motion curves from the user's installed Workshop files.
// Generated animation data is local-only; do not commit or distribute it.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { Vector3 } from 'three';
import { readSkeleton, sample } from './read-kenshi-skeleton.mjs';

const root=process.argv[2], dest=process.argv[3];
if(!root||!dest) throw Error('Usage: node tools/export-kenshi-poses.mjs <Kenshi Workshop dir> <local output.json>');
const folders={
 standard:['1691422256','character/meshes/male_skeleton/COMBAT_animation_male.skeleton'],
 extended:['1975098793','Extended editon/More Combat Animation/character/meshes/male_skeleton/COMBAT_animation_male.skeleton'],
 great:['2725549481','character/meshes/male_skeleton/MALE_Great_animation_mod.skeleton'],
};
const clips={
 axeH:['extended','hatchet_zangeki3'], axeS:['standard','hatchet_zangeki4'],
 maulH:['great','Heavy big swing'], maulS:['extended','blunt_dageki4'],
 heavyH:['extended','heavy_zangeki1'], heavyS:['great','Heavy angled swing'],
 swordH:['great','Two hand high slash'], swordS:['standard','katana_zangeki3'],
 swordT:['standard','katana_tuki1'], poleS:['great','Polearm slash improved'], poleT:['extended','pole_yoroizuki'],
 evade:['great','Fast dodge'], block:['great','Block up fixed'],
};
const joints={pelvis:'Pelvis',chest:'Spine2',neck:'Neck',head:'Head',
 shoulderL:'L UpperArm',shoulderR:'R UpperArm',elbowL:'L Forearm',elbowR:'R Forearm',
 handL:'L Hand',handR:'R Hand',hipL:'L Thigh',hipR:'R Thigh',kneeL:'L Calf',kneeR:'R Calf',ankleL:'L Foot',ankleR:'R Foot'};
const skels={},sources={};
for(const [key,[id,rel]] of Object.entries(folders)){
 const f=root+'/'+id+'/'+rel,s=readSkeleton(f);
 if(s.bones.length!==30)throw Error('Unexpected rig '+f);
 skels[key]=s;sources[key]={id,hash:createHash('sha256').update(fs.readFileSync(f)).digest('hex'),clipCount:s.clips.size};
}
// Route every compatible single-action clip to an existing action family. Multi-contact combo,
// taunt, locomotion, jumps and root-motion clips aren't mapped onto a single contact animation.
const groupFor = (source, name) => {
 const x=name.toLowerCase();
 if (/_old|_1_1$|run|walk|taunt|battlecry|cannibal|sheathing|savage|drinking/.test(x)) return null;
 if (/^stand /.test(x)) {
  if (/unarmed/.test(x)) return 'stanceFist';
  if (/heavy/.test(x)) return 'stanceHeavy';
  if (/pole/.test(x)) return 'stancePole';
  if (/hatchet/.test(x)) return 'stanceAxe';
  return 'stanceBlade';
 }
 if (/unarmed_d|dodge/.test(x)) return /roll/.test(x)?'roll':'evade';
 if (/block/.test(x)) return 'block';
 if (/unarmed_k|kick|s nogi/.test(x)) return 'kick';
 if (/unarmed_b|unarmed_sp|jab|uppercut|hook|punch/.test(x)) return 'punch';
 // Combo footage is available in the library. A single authored hit in Steel Duel must not pretend it is a multi-hit attack.
 if (/rengeki|combo|master|double slash|jump/.test(x)) return null;
 if (/^pole_.*(tuki|tsuki|yoroizuki)|stabbing two hand/.test(x))return 'poleT';
 if (/^pole_.*(zangeki|nagiharai)|polearm slash/.test(x))return 'poleS';
 if (/hatchet.*(zangeki|kiriharai|bunmawashi)/.test(x))return 'axeS';
 if (/blunt.*dageki|one hand club slash/.test(x))return 'maulS';
 if (/heavy_zangeki|heavy slash|heavy big swing|heavy angled swing|heavy_kiriharai|heavy_raid/.test(x))return 'heavyS';
 if (/tuki|tsuki|^stabbing$/.test(x))return 'swordT';
 if (/two hand high slash|great sword high/.test(x))return 'swordH';
 if (/katan[a-z].*(zangeki|kiriharai|harai|slash)|saber.*zangeki|great sword.*slash|reverse slash|spin attack|harvesting attack/.test(x))return 'swordS';
 return null;
};
const already=new Set(Object.values(clips).map(([source,name])=>source+':'+name));
const variants={};
for (const source of ['standard','extended','great']) {
 let ix=0;
 for (const [name,c] of skels[source].clips) {
  if (already.has(source+':'+name)) continue;
  const route=groupFor(source,name), viable=route&&c.duration>.20&&c.duration<=4.25;
  const key=source+'_'+(++ix);
  clips[key]=[source,name];
  if(viable) (variants[route]??=[]).push(key);
 }
}
const frames=41, out={version:2,sources,clips:{},variants:{},joints:Object.keys(joints)};
for(const [key,[source,name]] of Object.entries(clips)){
 const s=skels[source],c=s.clips.get(name);if(!c)throw Error('Missing source clip '+source+': '+name);
 const ids=Object.fromEntries(Object.entries(joints).map(([k,v])=>[k,s.bones.findIndex(b=>b.name==='Bip01 '+v)]));
 const bind=sample(s,null,0),pel=bind.get(ids.pelvis).pos;
 const scale=.67/bind.get(ids.head).pos.distanceTo(pel);
 const hand=s.bones.findIndex(b=>b.name==='Bip01 R Hand');
 const F=Array.from({length:frames},(_,i)=>sample(s,c,c.duration*i/(frames-1)));
 const speed=F.map((f,i)=>i?f.get(hand).pos.distanceTo(F[i-1].get(hand).pos):0);
 let peak=18;for(let i=8;i<=(frames-1)*.76;i++)if(speed[i]>speed[peak])peak=i;
 // Remove root locomotion and the arbitrary point where the editor authored the clip.
 // Retain relative joint movement and pelvis lift. Subtract endpoint interpolation
 // so importing a pose never forces the sim character to snap into a different guard.
 function point(f,k) {
   const p=f.get(ids[k]).pos.clone(), root=f.get(ids.pelvis).pos;
   return k==='pelvis' ? new Vector3(0,root.y,0) : p.sub(root);
 }
 const r=(v)=>Math.round(v*1e3)/1e3;
 const raw=F.map(f=>Object.keys(ids).flatMap(k=>{
   const root=f.get(ids.pelvis).pos;
   const p=(k==='pelvis'?new Vector3(0,root.y-F[0].get(ids.pelvis).pos.y,0):point(f,k)).multiplyScalar(scale);
   if(!p.toArray().every(Number.isFinite))throw Error('Invalid track '+name);
   return [r(-p.x),r(p.y),r(p.z)];
 }));
 const moving=raw.some(f=>Math.hypot(f[18]-raw[0][18],f[19]-raw[0][19],f[20]-raw[0][20])>.015);
 const role=Object.keys(variants).find(k=>variants[k].includes(key)) ?? (/^[a-z]+_\d+$/.test(key)?null:key);
 out.clips[key]={source,name,duration:c.duration,peak:peak/(frames-1),role:moving?role:null,raw};
}
for(const [group,list] of Object.entries(variants)) {
 const have=[group,...list].filter(k=>out.clips[k]?.role);
 if(have.length) out.variants[group]=have;
}
fs.writeFileSync(dest+'.tmp',JSON.stringify(out));
fs.renameSync(dest+'.tmp',dest);
console.log(JSON.stringify({clips:Object.keys(out.clips).length,live:Object.values(out.clips).filter(x=>x.role).length,groups:Object.fromEntries(Object.entries(out.variants).map(([k,v])=>[k,v.length])),sources:out.sources}));
