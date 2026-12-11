// Original display-only hand rig: one skinned mesh per hand, with independent thumb and finger knuckles.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const sphere = new THREE.SphereGeometry(1, 10, 8);
const axis = new THREE.Vector3(0, 1, 0);
const cache = new Map();
const lengths = [[.033,.022,.016],[.037,.025,.017],[.034,.023,.016],[.027,.018,.014]];
const offsets = [-.029,-.010,.010,.029];

function design(side) {
  if (cache.has(side)) return cache.get(side);
  const spec = [{ parent: -1, at: [0, 0, 0] }], parts = [];
  function shape(center, size, bone) {
    const g = sphere.clone().scale(...size).translate(...center), n = g.getAttribute('position').count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    parts.push(g);
  }
  shape([0,-.009,0],[.042,.044,.023],0);
  shape([side * -.025,-.026,-.012],[.019,.025,.014],0);
  for (let f = 0; f < 4; f++) {
    const x = offsets[f] * side, y = .026 - Math.abs(offsets[f]) * .15;
    let parent = 0, base = y;
    for (let k = 0; k < 3; k++) {
      const len = lengths[f][k], at = k ? [0,lengths[f][k-1],0] : [x,y,0];
      const j = spec.push({ parent, at, finger: f, knuckle: k }) - 1;
      const r = [.010,.0085,.007][k] * (f === 3 ? .87 : 1);
      shape([x,base + len * .48,0],[r,len * .72,r * .88],j);
      base += len; parent = j;
    }
  }
  const thumbX = -.031 * side, thumbY = -.014;
  const thumbA = spec.push({ parent: 0, at: [thumbX,thumbY,-.008], thumb: 1 }) - 1;
  const thumbB = spec.push({ parent: thumbA, at: [0,.032,0], thumb: 2 }) - 1;
  shape([thumbX,thumbY + .012,-.008],[.013,.022,.013],thumbA);
  shape([thumbX,thumbY + .041,-.008],[.011,.018,.010],thumbB);
  const geometry = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const result = { geometry, spec };
  cache.set(side, result); return result;
}

const linenGeo = (() => {
  // Real overlapping strips around the wrist and palm, not a separate weapon prop.
  const g = new THREE.BufferGeometry(), p=[], uv=[], idx=[];
  for(let i=0;i<=112;i++){
    const t=i/112, a=t*Math.PI*8.4, y=-.071+t*.096;
    const palm=Taper(y), rx=.028+palm*.015, rz=.018+palm*.007;
    for(const edge of [-1,1]) { p.push(Math.cos(a)*rx,y+edge*.011,Math.sin(a)*rz); uv.push(t*4.2,(edge+1)/2); }
    if(i){const j=i*2;idx.push(j-2,j-1,j,j-1,j+1,j);}
  }
  g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return g;
})();
function Taper(y){return Math.max(0,Math.min(1,(y+.06)/.055));}

export function makeHand(side, material, wrapMaterial = null) {
  const { geometry, spec } = design(side);
  const mesh = new THREE.SkinnedMesh(geometry, material), bones = spec.map(() => new THREE.Bone());
  spec.forEach((b,i) => { bones[i].position.fromArray(b.at); if (b.parent < 0) mesh.add(bones[i]); else bones[b.parent].add(bones[i]); });
  mesh.bind(new THREE.Skeleton(bones));
  if(wrapMaterial) {
    const linen=new THREE.Mesh(linenGeo,wrapMaterial);
    linen.name='Fitted hand wrap';linen.castShadow=true;bones[0].add(linen);
  }
  mesh.castShadow = true; mesh.frustumCulled = false;
  mesh.userData.curl = .7;
  mesh.userData.grip = (amount, dt) => {
    const a = dt > 0 ? -Math.expm1(-16 * dt) : 0;
    const v = mesh.userData.curl += (amount - mesh.userData.curl) * a;
    spec.forEach((b,i) => {
      if (b.thumb) { bones[i].rotation.set(b.thumb === 1 ? -.2 - v * .75 : -.25 - v * .7, 0, b.thumb === 1 ? side * (.81 - v * .14) : -side * .24); }
      else if (b.finger != null) {
        bones[i].rotation.set(-[1.10,1.36,.87][b.knuckle] * v * (1 + b.finger * .04), 0, b.knuckle === 0 ? side * (1.5 - b.finger) * .11 * (1 - v) : 0);
      }
    });
  };
  return mesh;
}

const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), w = new THREE.Vector3(), a = new THREE.Vector3(), fwd = new THREE.Vector3(), mat = new THREE.Matrix4();
export function poseHand(mesh, hand, elbow, forward, weaponAxis, curl, dt) {
  mesh.position.fromArray(hand);
  y.fromArray(hand).sub(a.fromArray(elbow));
  if (y.lengthSq() < 1e-8) y.copy(axis); else y.normalize();
  if (weaponAxis) {
    x.fromArray(weaponAxis).normalize();
    y.addScaledVector(x,-y.dot(x));
    if (y.lengthSq() < 1e-5) { w.copy(Math.abs(x.y) < .8 ? axis : fwd.set(0,0,1)); y.copy(w).addScaledVector(x,-w.dot(x)); }
    y.normalize();
  } else {
    fwd.copy(forward);
    x.crossVectors(y,fwd);
    if (x.lengthSq() < 1e-5) { w.set(Math.abs(y.y) < .8 ? 0 : 1,Math.abs(y.y) < .8 ? 1 : 0,0); x.crossVectors(y,w); }
    x.normalize();
  }
  z.crossVectors(x,y).normalize();
  mat.makeBasis(x,y,z);
  mesh.quaternion.setFromRotationMatrix(mat);
  mesh.userData.grip(curl,dt);
}
