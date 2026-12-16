// Modelled helmets from Blender (tools/blender/build_helms.py -> models/helms.glb), used in place of the
// procedural primitives for each style the file has. Until the file arrives, or where it has no such style, the
// fighter keeps its procedural helm; when it arrives, helms already built are swapped over in place.
//
// The file carries three material slots by name: 'metal' takes the fighter's armour material (cloned so the baked
// cavity shading in the vertex colours can multiply it, and kept in step with the original every frame, so armour
// damage and tier colour still show), 'inner' the dark lining, 'trim' the fighter's trim.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MODERN_ARMOR } from './look.js';

let NODES = null, LOADING = null;
const waiting = new Set();

export function loadHelms(url = new URL('./models/helms.glb', import.meta.url).href) {
  return (LOADING ??= new GLTFLoader().loadAsync(url).then((g) => {
    NODES = {};
    g.scene.traverse((o) => { if (/^helm_/.test(o.name) && !NODES[o.name]) NODES[o.name] = o; });
    for (const fn of waiting) fn(); waiting.clear();
    return NODES;
  }, (e) => { console.warn('helms:', e); NODES = {}; }));
}
if (typeof window !== 'undefined') {
  const q = new URLSearchParams(window.location?.search ?? '');
  if (MODERN_ARMOR && q.get('helms') !== '0') loadHelms();
}

export const hasHelm = (style) => !!NODES?.[`helm_${style}`];
// run fn once the file has loaded (now, if it already has)
export const onHelms = (fn) => { if (NODES) fn(); else waiting.add(fn); };

const SYNC = ['color', 'emissive'], SCAL = ['roughness', 'metalness', 'opacity', 'clearcoat', 'emissiveIntensity'];
function follow(src) {
  const m = src.clone(); m.vertexColors = true; m.side = THREE.FrontSide;
  m.userData = { ...src.userData, follows: src };
  return m;
}

// a fresh copy of the modelled helm for `style`, its materials bound to this fighter's; null if there is none
export function helmMesh(style, { metal, inner, trim }) {
  const node = NODES?.[`helm_${style}`]; if (!node) return null;
  const root = node.clone(true), metalM = follow(metal);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = (Array.isArray(o.material) ? o.material[0] : o.material)?.name ?? '';
    o.material = name.startsWith('inner') ? inner : name.startsWith('trim') ? (trim ?? metal) : metalM;
    o.castShadow = true; o.receiveShadow = true;
    o.userData.srcMat = metal;   // debris shards take this, not the vertex-coloured copy
    if (o.material === metalM) o.onBeforeRender = () => {
      for (const k of SYNC) metalM[k].copy(metal[k]);
      for (const k of SCAL) if (k in metal) metalM[k] = metal[k];
      metalM.visible = metal.visible;
    };
  });
  root.position.set(0, 0, 0); root.quaternion.identity(); root.scale.set(1, 1, 1);
  return root;
}
