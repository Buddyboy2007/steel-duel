// Original armor baked in Blender at the fighter bind pose. Rigid pieces follow named rig bones.
import * as T from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
let groups = [];
export async function loadWorkshopArmor(){
 try{
   const r=await fetch('/assets/workshop/armor.json');
   if(!r.ok)return false;
   const p=await r.json();if(p.version!==1||!Array.isArray(p.groups))return false;
   groups=p.groups.filter(x=>x.position?.length&&x.position.length%9===0&&['torso','legs'].includes(x.slot)).map(x=>{
     const g=new T.BufferGeometry(),a=x.position;
     g.setAttribute('position',new T.Float32BufferAttribute(a,3));
     const uv=[];
     for(let i=0;i<a.length;i+=3)uv.push(.5+Math.atan2(a[i],a[i+2])/Math.PI/2,a[i+1]*1.75);
     g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
     const geo=mergeVertices(g,.0001);geo.computeVertexNormals();geo.computeBoundingSphere();g.dispose();
     return {...x,geometry:geo,position:null};
   });
   return groups.length>0;
 } catch{return false;}
}
export function makeWorkshopArmor(view, materials){
 if(!view.bodyRig||!groups.length)return null;
 const fit=view.loadout.armor?.torso==='leather'?'robe':'plate', bySlot={torso:[],legs:[]};
 const choose=(x)=>x.finish==='armor'?view.armorMats[x.slot]:materials[x.finish]??view.armorMats[x.slot];
 for(const x of groups){
  if(!view.armorMats[x.slot]||x.fit!==(x.slot==='torso'?fit:'plate')||!view.bodyRig.hasBone(x.bone)) continue;
  const m=choose(x);
  if(!m)continue;
  const o=new T.Mesh(x.geometry,m);
  o.name=`Workshop ${fit} ${x.slot} · ${x.bone}`;
  o.matrixAutoUpdate=false;o.castShadow=true;o.receiveShadow=true;view.g.add(o);
  bySlot[x.slot].push({o,bone:x.bone});
 }
 return {
  use(slot){return bySlot[slot]?.length>0;},
  pieces(slot){const ms=bySlot[slot]??[];return ms.map(x=>x.o).filter(o=>o.visible);},
  update(slot, visible){
    for(const x of bySlot[slot]??[]){
      if(visible)view.bodyRig.skinMatrix(x.bone,x.o.matrix);
      x.o.matrixWorldNeedsUpdate=true;
      x.o.visible=visible;
    }
  }
 };
}
