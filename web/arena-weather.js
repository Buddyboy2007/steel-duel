// Visual-only arena atmosphere. No fight events, damage, or simulation RNG.
import * as THREE from 'three';

export const WEATHER = Object.freeze({
  coliseum: 'dust', volcanic: 'eruption', arctic: 'snow', plains: 'battlefront',
  mountains: 'flurries', desert: 'sand', marsh: 'downpour', wastes: 'duststorm',
  scarlet: 'redstorm', barrow: 'sleet', ruins: 'gusts', ashlar: 'mist',
});

const TAU = Math.PI * 2;
const wrap = (x, n) => ((x % n) + n) % n;
function rng(seed) {
  return () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
}
function lines(root, segments, color, opacity) {
  const array = new Float32Array(segments * 6), geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(array, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  const shape = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  shape.frustumCulled = false; root.add(shape);
  return { shape, array, attr };
}
function rain(root, { n, height, speed, wind, color, opacity, reach }) {
  const rand = rng(n), drops = Array.from({ length: n }, () => [
    rand()*reach*2, rand()*height, rand()*reach*2, .62 + rand()*.65, .28 + rand()*.56,
  ]);
  const layer = lines(root, n, color, opacity);
  return (t) => {
    const gust = wind * (.83 + Math.sin(t*.48)*.25);
    for (let i=0; i<n; i++) {
      const [u,v,w,s,l] = drops[i], x = wrap(u+t*wind*s,2*reach)-reach;
      const y = wrap(v-t*speed*s,height), z = w-reach;
      layer.array.set([x,y,z,x-gust*l*.12,y+l,z+.08*l],i*6);
    }
    layer.attr.needsUpdate = true;
  };
}
function lightning(root, radius, red, reduced) {
  const layer = lines(root, 16, red ? '#ffab9d' : '#c6d9ff', 0);
  const glow = new THREE.PointLight(red ? '#ff685c' : '#b0cbff',0,58,1.6); root.add(glow);
  let last = -1;
  return (t) => {
    // Strong bolts are distant and brief, not full-screen white flashes.
    const period = reduced ? 13.3 : 5.7, strike = Math.floor(t/period), age = t % period;
    if (strike !== last) {
      last = strike;
      const r = rng(3719 + strike*19231), a = strike*2.399963 + .78;
      const rr = radius + 16 + r()*9, x = Math.cos(a)*rr, z = Math.sin(a)*rr;
      const main = [];
      for (let i=0; i<=10; i++) main.push([x+(i===10 ? 0 : (r()-.5)*7), 29-i*2.84, z+(r()-.5)*2.2]);
      for (let i=0; i<10; i++) layer.array.set([...main[i],...main[i+1]],i*6);
      for (let branch=0; branch<2; branch++) {
        let p = main[3+branch*2];
        for (let i=0; i<3; i++) {
          const q = [p[0]+(branch ? -1 : 1)*(1.2+r()*1.2),p[1]-1.25-r()*1.2,p[2]+r()-.5];
          layer.array.set([...p,...q],(10+branch*3+i)*6); p=q;
        }
      }
      layer.attr.needsUpdate = true; glow.position.set(x,8,z);
    }
    const pulse = age < .34 ? Math.exp(-age*8) : 0;
    layer.shape.visible = pulse > 0;
    layer.shape.material.opacity = pulse*(reduced ? .35 : .94);
    glow.intensity = pulse*(reduced ? 0 : 135);
  };
}
function eruption(root, radius) {
  const rand = rng(7001), out = [];
  const hot = new THREE.MeshBasicMaterial({ color:'#ff5d11',side:THREE.DoubleSide,toneMapped:false });
  const coal = new THREE.MeshBasicMaterial({ color:'#e31606',side:THREE.DoubleSide,toneMapped:false });
  // Exposed molten seams snake through the basalt outside the invisible wall.
  for (let j=0; j<13; j++) {
    const a = j*TAU/13, v = [];
    for (let i=0; i<10; i++) {
      const d=radius+3+i*1.95, b=a+Math.sin(i*.65+j)*.1, w=.16+rand()*.5;
      v.push(Math.cos(b)*d-Math.sin(b)*w,.026,Math.sin(b)*d+Math.cos(b)*w,
             Math.cos(b)*d+Math.sin(b)*w,.026,Math.sin(b)*d-Math.cos(b)*w);
    }
    const index=[]; for(let i=0;i<18;i+=2) index.push(i,i+1,i+2,i+1,i+3,i+2);
    const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(v,3));g.setIndex(index);
    root.add(new THREE.Mesh(g,j%3 ? hot : coal));
    out.push([a,radius+7+rand()*10,rand()*9]);
  }
  const n=220, sparks=lines(root,n,'#ff791e',.82);
  const spots=Array.from({length:n},(_,i)=>[...out[i%out.length],rand()*3.4, (rand()-.5)*7, 5+rand()*8]);
  return (t) => {
    hot.color.setRGB(1,.18+Math.sin(t*2)*.055,.012);
    for(let i=0;i<n;i++){
      const [a,d,phase,dly,dx,v]=spots[i], p=(t+phase+dly)%3.4;
      const x=Math.cos(a)*d+dx*p*.42,z=Math.sin(a)*d+dx*p*.21;
      const y=Math.max(.03,p*v-4.9*p*p);
      sparks.array.set([x,y,z,x-.09*dx,y+.12,z],i*6);
    }
    sparks.attr.needsUpdate=true;
  };
}
function battlefront(root,radius) {
  // Billboard-free low-poly figures. Instanced limbs keep draw calls low even with opposing ranks on all sides.
  const count=180, r=rng(537), dummy=new THREE.Object3D();
  const geom=new THREE.BoxGeometry(1,1,1);
  const batch=new THREE.InstancedMesh(geom,new THREE.MeshStandardMaterial({roughness:.85}),count*6);
  batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);batch.frustumCulled=false;root.add(batch);
  const flags=new THREE.InstancedMesh(geom,new THREE.MeshStandardMaterial({roughness:.88}),12);
  flags.instanceMatrix.setUsage(THREE.DynamicDrawUsage);flags.frustumCulled=false;root.add(flags);
  const bands=['#883326','#354b7a'];
  const troops=Array.from({length:count/2},(_,pair)=>{
    const sector=pair%15, a=(sector+(.25+r()*.5))*TAU/15, d=radius+5+(pair%6)*2.6+r()*2;
    const x=Math.cos(a)*d,z=Math.sin(a)*d;
    return [0,1].map((team)=>[x,z,a,team,pair*.927+team*.43,.87+r()*.25]);
  }).flat();
  for(let i=0;i<12;i++){
    const a=i*TAU/12,d=radius+15;
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.033,.044,2.7,5),new THREE.MeshStandardMaterial({color:'#4d4034'}));
    pole.position.set(Math.cos(a)*d,1.35,Math.sin(a)*d);root.add(pole);
  }
  for(let i=0;i<count;i++)for(let j=0;j<6;j++) batch.setColorAt(i*6+j,new THREE.Color(j===0?bands[i&1]:j===5?'#a9a9a0':'#353330'));
  for(let i=0;i<12;i++)flags.setColorAt(i,new THREE.Color(bands[i&1]));
  const set=(obj,i,x,y,z,w,h,d,yaw,rz=0)=>{
    dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(0,yaw,rz);dummy.updateMatrix();obj.setMatrixAt(i,dummy.matrix);
  };
  let prev=-1;
  return (t)=>{
    const frame=Math.floor(t*24);if(frame===prev)return;prev=frame;
    for(let i=0;i<count;i++){
      const [cx,cz,a,team,phase,s]=troops[i], side=team?1:-1, t0=t*(1.45+(i%7)*.10)+phase;
      const tx=Math.sin(a),tz=-Math.cos(a),yaw=Math.atan2(tx,tz)+(team?Math.PI:0);
      const lunge=.59+Math.sin(t0)*.36, x=cx+tx*lunge*side,z=cz+tz*lunge*side;
      const h=Math.sin(t0*2)*.08,j=i*6;
      set(batch,j,x,.98*s+h,z,.44*s,.69*s,.27*s,yaw,Math.sin(t0)*.10);
      set(batch,j+1,x,1.48*s+h,z,.25*s,.27*s,.24*s,yaw);
      set(batch,j+2,x+.10,.37*s,z,.14*s,.66*s,.16*s,yaw,Math.sin(t0*1.5)*.25);
      set(batch,j+3,x-.10,.37*s,z,.14*s,.66*s,.16*s,yaw,-Math.sin(t0*1.5)*.25);
      set(batch,j+4,x-tz*.22*side,1*s+h,z+tx*.22*side,.32*s,.37*s,.09*s,yaw);
      set(batch,j+5,x+tz*.30*side,1.16*s+h,z-tx*.30*side,.055,.78*s,.055,yaw,Math.sin(t0*1.6)*1.23);
    }
    for(let i=0;i<12;i++){
      const a=i*TAU/12, d=radius+15, x=Math.cos(a)*d,z=Math.sin(a)*d;
      set(flags,i,x,2.25,z,.99,.57,.055,a,Math.sin(t*2.8+i)*.16);
    }
    batch.instanceMatrix.needsUpdate=true;flags.instanceMatrix.needsUpdate=true;
  };
}

export function buildArenaWeather(root, map, radius, { reduced = false } = {}) {
  const kind=WEATHER[map] ?? 'dust', group=new THREE.Group(), ticks=[];
  group.name='Weather · '+kind;root.add(group);
  if (['downpour','redstorm','sleet'].includes(kind)) {
    const n=kind==='downpour'?2350:kind==='redstorm'?1600:850;
    ticks.push(rain(group,{n,height:17,speed:kind==='sleet'?7.5:17,wind:kind==='sleet'?1.8:4.7,
      color:kind==='redstorm'?'#d99c90':'#b8cce0',opacity:kind==='sleet'?.26:.46,reach:radius+10}));
    if(kind!=='sleet')ticks.push(lightning(group,radius,kind==='redstorm',reduced));
  }
  if(kind==='eruption')ticks.push(eruption(group,radius));
  if(kind==='battlefront')ticks.push(battlefront(group,radius));
  const update=(t)=>{if(Number.isFinite(t))for(const tick of ticks)tick(t);};update(0.8);
  return {kind,group,update};
}
