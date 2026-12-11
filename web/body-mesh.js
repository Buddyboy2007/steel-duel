// Original continuous character meshes. Built in bind space once and skinned onto the live pose.
import * as T from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const REST={
 pelvis:[0,.98,0],chest:[0,1.40,0],neck:[0,1.53,0],head:[0,1.66,0],
 shoulderL:[-.205,1.43,0],elbowL:[-.38,1.18,.014],handL:[-.54,.945,.055],
 shoulderR:[.205,1.43,0],elbowR:[.38,1.18,.014],handR:[.54,.945,.055],
 hipL:[-.104,.93,0],kneeL:[-.124,.54,.065],ankleL:[-.125,.105,0],
 hipR:[.104,.93,0],kneeR:[.124,.54,.065],ankleR:[.125,.105,0],
};
const segments=[
 ['pelvis','chest'],['chest','neck'],['neck','head'],
 ['shoulderL','elbowL'],['elbowL','handL'],['shoulderR','elbowR'],['elbowR','handR'],
 ['hipL','kneeL'],['kneeL','ankleL'],['hipR','kneeR'],['kneeR','ankleR'],
];
const bump = (t,c,w,a)=>a*Math.exp(-(((t-c)/w)**2));
// An integrated nose, jaw, lips and cheeks; the head stays eyeless.
export const headG = (() => {
  const g = new T.SphereGeometry(1, 40, 32), p = g.getAttribute('position');
  for (let i = 0; i < p.count; ++i) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const front = Math.max(0, z) ** 1.8, jaw = bump(y, -.53, .22, .11);
    const nose = bump(x, 0, .22, 1) * (bump(y, -.075, .2, .25) + bump(y, .15, .27, .075));
    const lips = bump(x, 0, .36, 1) * (bump(y, -.37, .062, .085) - bump(y, -.43, .035, .055));
    const cheek = bump(Math.abs(x), .47, .24, .055) * bump(y, -.09, .24, 1);
    p.setXYZ(i, x * (.96 + jaw), y, z + front * (nose + lips + cheek + bump(y, -.61, .17, .10)));
  }
  g.computeVertexNormals();
  return g;
})();
// Closed leather boot with a heel, broader instep, round toe, and flattened sole.
export const bootG=(()=>{
 const sections=[[-.5,.02,.02,.13],[-.46,.35,.35,.04],[-.30,.43,.55,-.04],[-.10,.47,.55,-.05],[.16,.51,.43,.03],[.37,.46,.29,.14],[.47,.33,.23,.20],[.5,.02,.02,.23]], n=20;
 const p=[],uv=[],idx=[];
 for(const [i,[y,rx,rz,off]] of sections.entries()) for(let j=0;j<=n;j++){
  const a=j/n*Math.PI*2,c=Math.cos(a),z=Math.sin(a);
  p.push(c*rx,y,Math.min(.53,z*rz+off));uv.push(j/n,y+.5);
  if(i&&j){const q=i*(n+1)+j;idx.push(q-n-2,q,q-n-1,q-n-2,q-1,q);}
 }
 for (const [end,sec] of [[0,sections[0]],[1,sections.at(-1)]]) {
  const center=p.length/3;p.push(0,sec[0],sec[3]);uv.push(.5,sec[0]+.5);
  const start=end?(sections.length-1)*(n+1):0;
  for(let j=0;j<n;j++) if(end)idx.push(center,start+j+1,start+j);else idx.push(center,start+j,start+j+1);
 }
 const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
})();
const gauss=(d,s)=>Math.exp(-(d*d)/(s*s));
const smin=(a,b,k)=>{const h=Math.max(k-Math.abs(a-b),0)/k;return Math.min(a,b)-h*h*k*.25;};

function ell(cx,cy,cz,rx,ry,rz) {
  const mn=Math.min(rx,ry,rz);
  return (x,y,z)=>(Math.hypot((x-cx)/rx,(y-cy)/ry,(z-cz)/rz)-1)*mn;
}
function cap(a,b,r0,r1,zScale=1) {
  const dx=b[0]-a[0],dy=b[1]-a[1],dz=(b[2]-a[2])/zScale, inv=1/(dx*dx+dy*dy+dz*dz);
  return(x,y,z)=>{const X=x-a[0],Y=y-a[1],Z=(z-a[2])/zScale;
    const t=Math.max(0,Math.min(1,(X*dx+Y*dy+Z*dz)*inv));
    return Math.hypot(X-dx*t,Y-dy*t,Z-dz*t)-(r0+(r1-r0)*t);
  };
}
const a=(x,y,z)=>[x,y,z], U=[], D=[];
U.push(ell(0,1.04,0,.149,.151,.104),ell(0,1.19,-.005,.144,.16,.107),ell(0,1.37,-.01,.202,.172,.127),
 ell(0,1.44,-.014,.175,.104,.099),cap(a(0,1.44,.006),a(0,1.59,.008),.066,.048,.93));
D.push(ell(0,.932,-.009,.164,.112,.131),ell(0,.849,-.012,.159,.113,.124));
for(const [side,k] of [['L',-1],['R',1]]){
  const sh=REST['shoulder'+side],el=REST['elbow'+side],ha=REST['hand'+side],hip=REST['hip'+side],kn=REST['knee'+side],an=REST['ankle'+side];
  U.push(ell(k*.103,1.405,.066,.099,.087,.076),ell(k*.104,1.384,-.072,.097,.142,.076),
    ell(k*.185,1.421,0,.082,.089,.079),ell(k*.066,1.27,.082,.071,.104,.039),
    ell(k*.064,1.15,.070,.069,.108,.044),cap(sh,el,.066,.049,.92),
    cap(a(k*.255,1.371,.006),a(k*.342,1.252,.027),.065,.054,.95),
    cap(el,ha,.052,.027,.82),ell(k*.424,1.105,.031,.056,.078,.044));
  D.push(cap(hip,kn,.092,.056,1.06),ell(k*.107,.824,-.059,.092,.14,.092),
    ell(k*.111,.722,.037,.079,.151,.084),ell(k*.124,.54,.054,.058,.059,.058),
    cap(kn,an,.057,.036,.89),ell(k*.126,.388,-.034,.065,.123,.062));
}
const weightsCache=new Map();
function weights(which,x,y,z) {
  if(which==='upper'){
    const L=x<0,offset=L?3:5, X=Math.abs(x), sign=L?-1:1;
    const arm=Math.max(0,Math.min(1,(X-.145)/.135));
    const fore=Math.max(0,Math.min(1,(X-.315)/.128));
    const torsoBlend=Math.max(0,Math.min(1,(y-1.08)/.28));
    const cervical=Math.max(0,Math.min(1,(y-1.47)/.107))*gauss(x,.085);
    return [[0,(1-arm)*(1-torsoBlend)*(1-cervical)],[1,(1-arm)*torsoBlend*(1-cervical)],
      [2,(1-arm)*cervical],[offset,arm*(1-fore)],[offset+1,arm*fore]];
  }
  const offset=x<0?7:9,k=Math.max(0,Math.min(1,(.66-y)/.22)),p=Math.max(0,Math.min(1,(y-.80)/.18));
  return [[0,p],[offset,(1-p)*(1-k)],[offset+1,(1-p)*k]];
}
export function bodyGeometry(which) {
  if(weightsCache.has(which))return weightsCache.get(which);
  const upper=which==='upper', s=upper?[.74,.38,.22]:[.28,.54,.24], y0=upper?1.29:.55;
  const forms=upper?U:D,N=61,mc=new MarchingCubes(N,new T.MeshBasicMaterial(),false,false,42000);
  mc.isolation=0;
  for(let k=0;k<N;k++)for(let j=0;j<N;j++)for(let i=0;i<N;i++){
    const x=(2*i/N-1)*s[0],y=(2*j/N-1)*s[1]+y0,z=(2*k/N-1)*s[2];
    let q=1e6;
    for(const f of forms)q=smin(q,f(x,y,z),upper?.032:.033);
    mc.field[i+j*N+k*N*N]=-q;
  }
  mc.update();
  const n=Math.min(mc.count,mc.positionArray.length/3), geo=new T.BufferGeometry();
  const p=new Float32Array(n*3),nor=new Float32Array(n*3),c=new Float32Array(n*3),uv=new Float32Array(n*2),si=new Uint16Array(n*4),sw=new Float32Array(n*4);
  for(let i=0;i<n;i++){
    const m=i*3, x=mc.positionArray[m]*s[0], y=mc.positionArray[m+1]*s[1]+y0, z=mc.positionArray[m+2]*s[2];
    p.set([x,y,z],m);
    const nx=mc.normalArray[m]/s[0],ny=mc.normalArray[m+1]/s[1],nz=mc.normalArray[m+2]/s[2],ln=Math.hypot(nx,ny,nz)||1;
    nor.set([nx/ln,ny/ln,nz/ln],m);
    uv.set([.5+Math.atan2(x,z)/Math.PI/2,y*1.5],i*2);
    const grit=.92+.046*Math.sin(x*127+y*86-z*171)*Math.sin(y*167+z*101)+.025*Math.sin(x*24+z*18);
    c.set([grit,grit*.975,grit*.952],m);
    const w=weights(which,x,y,z).filter(q=>q[1]>.0001).sort((a,b)=>b[1]-a[1]).slice(0,4);
    const total=w.reduce((a,b)=>a+b[1],0)||1;
    w.forEach(([id,v],j)=>{si[i*4+j]=id;sw[i*4+j]=v/total;});
  }
  for(const [key,arr,dim] of [['position',p,3],['normal',nor,3],['color',c,3],['uv',uv,2],['skinIndex',si,4],['skinWeight',sw,4]])
    geo.setAttribute(key,new T.BufferAttribute(arr,dim));geo.computeBoundingSphere();
  const indexed=mergeVertices(geo, .00004);indexed.computeBoundingSphere();
  geo.dispose();mc.geometry.dispose();mc.material.dispose();weightsCache.set(which,indexed);return indexed;
}

const X=new T.Vector3(), Y=new T.Vector3(),Z=new T.Vector3(),P=new T.Vector3(),E=new T.Vector3(),M=new T.Matrix4();
const f0=new T.Vector3(0,0,1);
const LEN=segments.map(([a,b])=>new T.Vector3(...REST[a]).distanceTo(new T.Vector3(...REST[b])));
function updateBones(bones,J,fwd,width=1) {
  segments.forEach(([a,b],i)=>{
    const bone=bones[i];P.fromArray(J[a]);E.fromArray(J[b]);Y.subVectors(E,P);const l=Y.length();
    if (!(l>1e-6))return;
    Y.divideScalar(l);Z.copy(fwd).addScaledVector(Y,-fwd.dot(Y));
    if(Z.lengthSq()<1e-6){Z.set(0,1,0).addScaledVector(Y,-Y.y);if(Z.lengthSq()<1e-6)Z.set(0,0,1);}
    Z.normalize();X.crossVectors(Y,Z).normalize();M.makeBasis(X,Y,Z);
    bone.position.copy(P);bone.quaternion.setFromRotationMatrix(M);bone.scale.set(width,T.MathUtils.clamp(l/LEN[i],.62,1.48),1);
  });
}
export function makeBodyRig(skin,trousers) {
  const group=new T.Group();group.name='Continuous fighter body';
  const parts=[], links=[], bind=[];
  for(const [id,m] of [['upper',skin],['lower',trousers]]){
    const paint=m.clone();paint.vertexColors=true;paint.name=id==='upper'?'Worn skin':'Woven trousers';
    const mesh=new T.SkinnedMesh(bodyGeometry(id),paint);mesh.name=paint.name;mesh.castShadow=true;mesh.frustumCulled=false;
    const bones=segments.map(([a,b])=>{const o=new T.Bone();o.name=a+' to '+b;mesh.add(o);return o;});
    updateBones(bones,REST,f0);mesh.bind(new T.Skeleton(bones));group.add(mesh);bind.push(mesh.skeleton.boneInverses);
    links.push([paint,m]);parts.push(bones);
  }
  const indices=new Map(segments.map(([a,b],i)=>[a+' to '+b,i]));
  return {group,apply(J,fwd,width){for(const b of parts)updateBones(b,J,fwd,width);
    for(const [m,o] of links){m.color.copy(o.color);m.emissive.copy(o.emissive);}},
    hasBone(name){return indices.has(name);},
    skinMatrix(name,out){const i=indices.get(name);if(i==null)return out.identity();const b=parts[0][i];b.updateMatrix();return out.multiplyMatrices(b.matrix,bind[0][i]);},
    dispose(){for(const [m] of links)m.dispose();}};
}
