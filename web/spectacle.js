import * as THREE from 'three';

const Y = [0, 1, 0];
const ZERO = new THREE.Matrix4().makeScale(0,0,0);
const BOLT_Y=new THREE.Vector3(0,1,0);
const ZONE_TICKS = (()=>{const v=[]; for(let i=0;i<32;i++){const a=i*Math.PI/16; for(const [r,t] of [[.83,a-.026],[.94,a],[.94,a],[.83,a+.026]])v.push(Math.cos(t)*r,Math.sin(t)*r,0);} const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));return g;})();
const HUES = { storm: '#bdb0ff', blizzard: '#b2e5ff', eruption: '#ff6d28', wave: '#cfa477', mend: '#b3f89c' };

// Ground markers are driven by the sim's real zones rather than by guesses about cast positions.
export class Spectacle {
  constructor(scene, fx, rng) {
    this.scene = scene; this.fx = fx; this.random = rng; this.zones = new Map();
    this.dummy = new THREE.Object3D(); this.rockAt = 0;
    this.rocks = Array.from({length: 64}, () => ({life: 0}));
    this.rockMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1,0), new THREE.MeshStandardMaterial({color:'#857565', roughness:1, flatShading:true}), this.rocks.length);
    this.rockMesh.frustumCulled = false;
    for (let i=0;i<this.rocks.length;i++) this.rockMesh.setMatrixAt(i,ZERO);
    scene.add(this.rockMesh);
    this.zoneGeo = new THREE.RingGeometry(.94,1,72);
    this.discGeo = new THREE.CircleGeometry(1,72);
    const beam = new THREE.CylinderGeometry(1,1,1,5,1,true), flameShape = new THREE.ConeGeometry(1,1,12,1,true);
    const glow = (hex,k,opacity) => new THREE.MeshBasicMaterial({color:new THREE.Color(hex).multiplyScalar(k),opacity,transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending,toneMapped:false});
    this.bolts = Array.from({length:5}, () => {
      const node=new THREE.Group(), core=glow('#eee5ff',3.6,.93), halo=glow('#8c52ff',2.2,.48);
      const segments=Array.from({length:22},()=> {
        const solid=new THREE.Mesh(beam,core), soft=new THREE.Mesh(beam,halo);
        node.add(solid,soft);return {solid,soft};
      });
      const light=new THREE.PointLight('#b29aff',0,7,1.7);node.add(light);node.visible=false;scene.add(node);
      return {node,segments,core,halo,light,life:0};
    });
    this.flames=Array.from({length:3},()=>{
      const node=new THREE.Group(), parts=[];
      for(const [hex,k] of [['#ff5216',2.1],['#ff9b25',2.6],['#ffe6a0',3.2]]){
        const o=new THREE.Mesh(flameShape,glow(hex,k,.55));node.add(o);parts.push(o);
      }
      node.visible=false;scene.add(node);return {node,parts,life:0};
    });
    this.flameAt=0;

    this.boltAt = 0;
  }
  scatter(at, color, power=1, count=21) {
    const [x,y,z]=at; const rand=this.random, tint=new THREE.Color(color);
    for(let i=0;i<count;i++){
      const ix=this.rockAt++ % this.rocks.length,r=this.rocks[ix],a=rand()*Math.PI*2,k=(1.5+rand()*5)*power;
      Object.assign(r,{life:.48+rand()*.55,x,y,z,vx:Math.cos(a)*k,vy:(2+rand()*6)*power,vz:Math.sin(a)*k,size:.028+rand()*.076,spin:3+rand()*12});
      this.rockMesh.setColorAt(ix,tint.clone().multiplyScalar(.65+rand()*.55));
    }
    this.rockMesh.instanceColor.needsUpdate=true;
  }
  bolt(at) {
    const b=this.bolts[this.boltAt++ % this.bolts.length], random=this.random;
    b.node.position.fromArray(at);
    const p = Array.from({length:11},(_,i)=>new THREE.Vector3((random()-.5)*.73*(i/10),i*.72,(random()-.5)*.65*(i/10)));
    function place(seg,a,z,r) {
      const dir=z.clone().sub(a), l=dir.length();
      for(const [obj,k] of [[seg.solid,1],[seg.soft,3.2]]){
        obj.position.copy(a).addScaledVector(dir,.5);obj.quaternion.setFromUnitVectors(BOLT_Y,dir.normalize());obj.scale.set(r*k,l,r*k);obj.visible=true;
        dir.copy(z).sub(a);
      }
    }
    for(let i=0;i<10;i++)place(b.segments[i],p[i],p[i+1],.069-(i*.0025));
    let k=10;
    for(let j=0;j<4;j++){
      let a=p[2+j*2].clone();const angle=j*1.57+random(),dx=Math.cos(angle),dz=Math.sin(angle);
      for(let i=0;i<3;i++){
        const z=a.clone().add(new THREE.Vector3(dx*(.35+i*.17)+(random()-.5)*.27,.43+random()*.28,dz*(.35+i*.17)));
        place(b.segments[k++],a,z,.027-i*.0045);a=z;
      }
    }
    b.light.position.set(0,1.2,0);b.life=.43;b.node.visible=true;
  }
  spire(at) {
    const f=this.flames[this.flameAt++%this.flames.length];
    f.node.position.fromArray(at); f.life=.80; f.node.visible=true;
  }
  shock(at,color,size=1) {
    this.fx.ring([at[0],.035,at[2]],color,{size:.18*size,grow:9,dur:.54,alpha:.72,normal:Y});
  }
  update(zones,dt) {
    const seen=new Set();
    for(const zone of zones){
      seen.add(zone.id);let z=this.zones.get(zone.id);
      if(!z){
        const color=HUES[zone.kind]??'#ffffff';
        const mat=opacity=>new THREE.MeshBasicMaterial({color,opacity,transparent:true,depthWrite:false,side:THREE.DoubleSide,blending:THREE.AdditiveBlending});
        const ring=new THREE.Mesh(this.zoneGeo,mat(.68)),disc=new THREE.Mesh(this.discGeo,mat(.12));
        ring.material.color.multiplyScalar(1.8); ring.material.toneMapped=false;
        const runes=new THREE.LineSegments(ZONE_TICKS, new THREE.LineBasicMaterial({color:new THREE.Color(color).multiplyScalar(1.7),transparent:true,opacity:.76,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));
        for(const o of [ring,disc,runes]){o.rotation.x=-Math.PI/2;this.scene.add(o);}
        z={ring,disc,runes};this.zones.set(zone.id,z);
      }
      const a=Math.min(1,zone.t/(zone.dur||1)),r=Math.max(.01,zone.kind==='mend'?.75:zone.r);
      for(const [i,o] of [z.ring,z.disc].entries()){o.position.set(zone.center[0],.033-i*.004,zone.center[2]);o.scale.setScalar(r);}
      z.runes.position.set(zone.center[0],.045,zone.center[2]);z.runes.scale.setScalar(r);z.runes.rotation.z=zone.t*(zone.kind==='wave'?.24:.8);
      z.runes.visible=zone.kind!=='wave';
      z.ring.material.opacity=zone.kind==='eruption'?.34+.52*a:.48+.13*Math.sin(zone.t*12);
      z.disc.material.opacity=zone.kind==='wave'?0:zone.kind==='eruption'?.08+a*.16:.08+.04*Math.sin(zone.t*9);
    }
    for(const [id,z] of this.zones)if(!seen.has(id)){z.ring.removeFromParent();z.disc.removeFromParent();z.runes.removeFromParent();z.ring.material.dispose();z.disc.material.dispose();z.runes.material.dispose();this.zones.delete(id);}
    for(const b of this.bolts)if(b.life>0){
      b.life=Math.max(0,b.life-dt);b.node.visible=b.life>0;const t=b.life/.43;
      b.core.opacity=t**.8;b.halo.opacity=.52*t;b.light.intensity=8*t*t;
    }
    for(const f of this.flames)if(f.life>0){
      f.life=Math.max(0,f.life-dt);f.node.visible=f.life>0;
      const t=1-f.life/.8, rise=Math.min(1,t*6);
      f.parts.forEach((o,i)=>{const height=(3.9-i*.62)*(.18+rise*.82),r=(1.12-i*.23)*(.59+t*.8);
        o.position.y=height*.49;o.scale.set(r,height,r);o.rotation.y=t*(i===1?-5:4);o.material.opacity=(.46+i*.10)*(1-t)**1.27;});
    }
    let moved=false;
    for(let i=0;i<this.rocks.length;i++){
      const r=this.rocks[i];if(r.life<=0)continue;moved=true;r.life-=dt;r.vy-=17*dt;r.x+=r.vx*dt;r.y+=r.vy*dt;r.z+=r.vz*dt;
      if(r.y<.035){r.y=.035;r.vy=Math.abs(r.vy)*.21;r.vx*=.65;r.vz*=.65;}
      if(r.life<=0){this.rockMesh.setMatrixAt(i,ZERO);continue;}
      this.dummy.position.set(r.x,r.y,r.z);this.dummy.rotation.set(r.life*r.spin,r.life*4,r.life*7);
      const s=r.size*Math.min(1,r.life*8);this.dummy.scale.set(s, s*.75, s*1.16);this.dummy.updateMatrix();this.rockMesh.setMatrixAt(i,this.dummy.matrix);
    }
    if(moved)this.rockMesh.instanceMatrix.needsUpdate=true;
  }
  reset(){
    for(let i=0;i<this.rocks.length;i++){this.rocks[i].life=0;this.rockMesh.setMatrixAt(i,ZERO);}
    this.rockMesh.instanceMatrix.needsUpdate=true;
    for(const b of [...this.bolts,...this.flames]){b.life=0;b.node.visible=false;}
    this.update([],0);
  }
}
