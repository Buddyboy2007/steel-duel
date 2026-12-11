// Local OGRE 1.80 skeletal animation reader. Reads only data from the requested file.
import fs from 'node:fs';
import * as T from 'three';
const V = a => new T.Vector3(...a), Q = a => new T.Quaternion(...a).normalize();

export function readSkeleton(path) {
  const b=fs.readFileSync(path); let p=0;const bones=[],clips=new Map();
  function u(){const v=b.readUInt16LE(p);p+=2;return v;}
  function f(){const v=b.readFloatLE(p);p+=4;return v;}
  function str(){const end=b.indexOf(10,p);if(end<0)throw Error('Missing string terminator');const v=b.toString('utf8',p,end);p=end+1;return v;}
  function chunk(){const start=p,id=u(),n=b.readUInt32LE(p);p+=4;if(n<6||start+n>b.length)throw Error('Invalid chunk at '+start);return {id,n,end:start+n};}
  function floats(n){return Array.from({length:n},()=>f());}
  if(u()!==0x1000||str()!=='[Serializer_v1.80]')throw Error('Unsupported skeleton version');
  while(p<b.length){
    const c=chunk();
    if(c.id===0x2000){
      const before=p,name=str(),stringSize=p-before,id=u();
      bones[id]={name,pos:V(floats(3)),rot:Q(floats(4)),parent:-1,scale:c.n>36?V(floats(3)):new T.Vector3(1,1,1)};
      if(p!==c.end+stringSize)throw Error('Unexpected bone size');
    }else if(c.id===0x3000){const id=u();bones[id].parent=u();p=c.end;}
    else if(c.id===0x4000){
      const name=str(),duration=f(),tracks=new Map();
      while(p<c.end){const a=chunk();if(a.id!==0x4100){p=a.end;continue;}const bone=u(),keys=[];
        while(p<a.end){const k=chunk();if(k.id!==0x4110||k.n<38)throw Error('Invalid frame');
          keys.push({t:f(),rot:Q(floats(4)),pos:V(floats(3)),scale:k.n>38?V(floats(3)):new T.Vector3(1,1,1)});p=k.end;
        }
        tracks.set(bone,keys);
      }
      clips.set(name,{name,duration,tracks});p=c.end;
    }else p=c.end;
  }
  return {bones,clips};
}

function frame(keys,t) {
  if(!keys?.length)return null;
  let lo=0,hi=keys.length-1;
  while(lo+1<hi){const mid=(lo+hi)>>1;if(keys[mid].t<=t)lo=mid;else hi=mid;}
  const a=keys[lo],b=keys[hi],w=T.MathUtils.clamp((t-a.t)/(b.t-a.t||1),0,1);
  return {rot:a.rot.clone().slerp(b.rot,w),pos:a.pos.clone().lerp(b.pos,w),scale:a.scale.clone().lerp(b.scale,w)};
}
export function sample(skeleton,clip,t){
  const out=new Map();
  function fk(id){
    if(out.has(id))return out.get(id);
    const b=skeleton.bones[id],k=frame(clip?.tracks.get(id),t), pos=b.pos.clone(), rot=b.rot.clone(),scale=b.scale.clone();
    if(k){pos.add(k.pos);rot.multiply(k.rot);scale.multiply(k.scale);}
    if(b.parent>=0){const par=fk(b.parent);pos.multiply(par.scale).applyQuaternion(par.rot).add(par.pos);rot.premultiply(par.rot);scale.multiply(par.scale);}
    const v={pos,rot,scale};out.set(id,v);return v;
  }
  skeleton.bones.forEach((_,i)=>fk(i));return out;
}
