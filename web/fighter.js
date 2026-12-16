// A fighter on screen: a posable humanoid built from primitives. The shape of the body, the
// weapon and the shield all come straight from the sim's pose (computePose), so what you see is
// where the colliders are. Ancestry sets the frame (pose.js scales height and breadth) and adds ears, tusks,
// a beard, a snout or a tail. Inspiration only recolours cloth, helm and shield art.
import * as THREE from 'three';
const BLOOD_STAIN = new THREE.Color('#4a0a07');
import { makeHand, poseHand } from './hand.js';
import { SPARK } from './dot.js';
import { makeBodyRig, headG, bootG } from './body-mesh.js';
import { makeHumanBody, HEAD_FIT, headScale } from './fighter-body.js';
import { makeWorkshopArmor } from './workshop-armor.js';
import { POTIONS } from '../src/sim/potions.js';
import { WEAPONS, SHIELDS, ANCESTRIES, INSPIRATIONS } from '../src/sim/catalog.js';
import { shieldTexture } from './arena.js';
import { drawFlag } from '../src/sim/flags.js';
import { empireForIdentity } from '../src/sim/empires.js';
import { SOULS, HUMAN, MODERN_ARMOR as modernArmor } from './look.js';
import { applyPBR } from './pbr.js';
import { Lash } from './lash.js';
import { FighterFace } from './face.js';
import { lashPath } from '../src/sim/pose.js';
import { helmMesh, hasHelm, onHelms } from './helms.js';   // see armorMaterial
import { GARB, dress } from './garb.js';   // ?garb=1: Blender-made tabards, robes, leathers over the body

// Two fantasy alternatives, intentionally not historical reconstructions. Keep the same head-joint pivot,
// material, and breakable group as the old helmet; outline only applies to these two gear styles.
function compactHelmet(style, steel, lining, trim) {
  const egypt=style==='khepresh', group=new THREE.Group();
  group.name=egypt?'Egypt compact great helm':'Haudenosaunee swept helm';
  const patch=(cols,rows,fn,skip,mat)=>{
    const g=new THREE.BufferGeometry(), points=[], tri=[],uv=[];
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){points.push(...fn(i/cols,j/rows));uv.push(i/cols,j/rows);}
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++)if(!skip?.(i,j)){
      const k=j*(cols+1)+i, l=k+cols+1;tri.push(k,k+1,l,l,k+1,l+1);
    }
    g.setAttribute('position',new THREE.Float32BufferAttribute(points,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(tri);g.computeVertexNormals();
    const m=new THREE.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;group.add(m);return m;
  };
  const N=64,M=30, angle=u=>(u-.5)*Math.PI*2;
  const shell=(u,v,p=0)=>{
    const a=angle(u), crown=Math.max(0,(v-.79)/.21), fit=.009*Math.exp(-Math.pow((v-.49)/.25,2));
    const rx=(.126-.006*v+fit)*(1-.94*crown*crown)+p;
    const rz=(.137-.003*v+fit)*(1-.94*crown*crown)+p;
    const rear=Math.max(0,-Math.cos(a)), front=Math.max(0,Math.cos(a));
    const yy= -.143+v*.304+(egypt?0:.020*rear*(1-v));
    const fold=egypt?.012*front**18*(1-crown):.005*front**12*(1-crown);
    return [rx*Math.sin(a),yy,rz*Math.cos(a)+fold];
  };
  patch(N,M,shell,(i,j)=>{const a=angle((i+.5)/N),v=(j+.5)/M;
    return (.52<v&&v<.60&&.09<Math.abs(a)&&Math.abs(a)<.75)
     || (egypt&&.25<v&&v<.37&&.22<Math.abs(a)&&Math.abs(a)<.62&&(i%3===0));
  },steel);
  // Dark backing is inset so the visor reads as a slit instead of a painted eye.
  const liner=new THREE.MeshBasicMaterial({color:'#171311',side:THREE.DoubleSide,toneMapped:false});
  const padding=new THREE.Mesh(new THREE.CylinderGeometry(.138,.128,.18,48,1,true),liner);
  padding.scale.x=.92;padding.position.y=-.022;group.add(padding);
  if(egypt){
    for(const row of [.11,.73]) patch(N,3,(u,v)=>shell(u,row+v*.052,.003),null,trim);
    patch(8,15,(u,v)=>shell(.488+.024*u,.11+.66*v,.004),null,trim);
  }else{
    // Shoehorn brim: slight front/back sweep, tapered edges, narrow ridge instead of the bulbous spikes.
    const brim=(u,v,h=0)=>{const a=angle(u),tip=Math.abs(Math.cos(a))**5;
      return [(.116+v*.049)*Math.sin(a), .069+(tip*.055-.020)*v+h, (.126+v*(.041+.033*tip))*Math.cos(a)];};
    patch(N,5,brim,null,steel);
    patch(N,2,(u,v)=>brim(u,.93+.07*v,.002),null,trim);
    patch(10,26,(u,v)=>{const a=.22+v*(Math.PI-.44);return [(.5-u)*.016,.104+.069*Math.sin(a)+(1-Math.abs(2*u-1))*.022,Math.cos(a)*.120];},null,steel);
  }
  return group;
}

export const TEAM = { red: '#c4402f', blue: '#3f7fc0' };
export const MATERIAL_LOOK = {
  leather:   { color: '#6e4b2f', metal: 0.0,  rough: 0.85 },
  emerald:   { color: '#1f9d55', metal: 0.6,  rough: 0.15, emissive: '#06301a' },
  iron:      { color: '#8c9198', metal: 0.85, rough: 0.45 },
  bronze:    { color: '#a0683a', metal: 0.85, rough: 0.4 },
  gold:      { color: '#d6ac3c', metal: 0.95, rough: 0.3 },
  diamond:   { color: '#63d6e0', metal: 0.5,  rough: 0.15, emissive: '#0b3a40' },
  netherite: { color: '#3a2f3c', metal: 0.8,  rough: 0.4 },
  sapphire:  { color: '#2f5fc4', metal: 0.55, rough: 0.2,  emissive: '#0a1640' },
  ruby:      { color: '#b3243a', metal: 0.55, rough: 0.22, emissive: '#3a0610' },
  mithril:   { color: '#d4dff0', metal: 0.95, rough: 0.18, emissive: '#101824' },
  briar:     { color: '#4f6b2a', metal: 0.0,  rough: 0.9 },
  stormsteel:{ color: '#6a5fd0', metal: 0.8,  rough: 0.3,  emissive: '#1c1060' },
  bone:      { color: '#e6dcc2', metal: 0.0,  rough: 0.7 },
};

const Y = new THREE.Vector3(0, 1, 0);
const HEAD_RIGHT = new THREE.Vector3(1, 0, 0);
const _lv = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
// enchantment looks: weapon glow, its motes, and the status tint a struck fighter carries
const ELEMENT_LOOK = {
  fire:  { glow: '#ff5a10', mote: '#ffb347', size: 0.035, base: 0.55, pulse: 0.5, rate: 11, rise: true },
  frost: { glow: '#7fd4ff', mote: '#e8f8ff', size: 0.028, base: 0.45, pulse: 0.25, rate: 2.4, rise: false },
  storm: { glow: '#a898ff', mote: '#f0ecff', size: 0.022, base: 0.5, pulse: 0.9, rate: 8, rise: false },
  thorns:{ glow: '#6fae3a', mote: '#b8e070', size: 0.02, base: 0.3, pulse: 0.2, rate: 3, rise: false },
  venom: { glow: '#8fd14a', mote: '#d0ff80', size: 0.03, base: 0.45, pulse: 0.35, rate: 4, rise: true },
  acid:  { glow: '#d8f040', mote: '#f4ff9a', size: 0.026, base: 0.6, pulse: 0.4, rate: 5, rise: false },
  vine:  { glow: '#4fae3a', mote: '#9be070', size: 0.024, base: 0.4, pulse: 0.25, rate: 2.5, rise: true },
  // netherite's forced enchant: a black-violet fire with pale motes
  // (it was '#9b3dff' at up to 1.4x over every metal part: under bloom a halberd head became a solid magenta blob)
  darkflame: { glow: '#5b24a8', mote: '#d8bff5', size: 0.034, base: 0.32, pulse: 0.28, rate: 9, rise: true, rune: 0.9 },
};
const STATUS_BURN = new THREE.Color('#ff5a10'), STATUS_CHILL = new THREE.Color('#6fc8ff'), STATUS_POISON = new THREE.Color('#7fc832'), STATUS_SHOCK = new THREE.Color('#b8a8ff');
const cyl = new THREE.CylinderGeometry(1, 1, 1, 12), taper = new THREE.CylinderGeometry(1, 0.78, 1, 12), sph = new THREE.SphereGeometry(1, 16, 12), box = new THREE.BoxGeometry(1, 1, 1), cone = new THREE.ConeGeometry(1, 1, 10);
// Shaped body parts: unit-height lathes (y -0.5..0.5, widest radius normalised to 1) so the pose's
// place()/scale calls work exactly as they did for the tapers, but with muscle, waist and joint shapes
// and closed ends. A profile is r(t) with t the height along the part.
const bump = (t, c, w, a) => a * Math.exp(-(((t - c) / w) ** 2));
function lathe(r, n = 26, seg = 20) {
  const raw = [];
  for (let i = 0; i <= n; i++) { const t = -0.5 + i / n; raw.push([Math.max(0.02, r(t)), t]); }
  const m = Math.max(...raw.map((p) => p[0]));
  const pts = [new THREE.Vector2(0, -0.5), ...raw.map(([x, y]) => new THREE.Vector2(x / m, y)), new THREE.Vector2(0, 0.5)];
  return new THREE.LatheGeometry(pts, seg);
}
const torsoR = (t) => 0.84 + bump(t, 0.2, 0.25, 0.18) - bump(t, -0.15, 0.18, 0.12) + 0.05 * t;   // pelvis, waist pinch, chest, shoulder
const plateR = (t) => torsoR(t) + bump(t, 0.22, 0.2, 0.06) + bump(t, -0.42, 0.08, 0.05);          // breastplate: fuller chest, flared lower edge
const pointedEar = (() => {
  const geometry = lathe(t => Math.max(.025, (.5 - t) * (1 - Math.exp(-(t + .5) * 18))), 24, 20);
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const outer = Math.max(0, y + .3);
    const fold = Math.max(0, z) ** 3 * bump(y, -.12, .24, .45);
    position.setXYZ(i, x * .81, y + .07, z * .67 - fold - outer * outer * .53);
  }
  geometry.computeVertexNormals();
  return geometry;
})();
const shoulderPlate = new THREE.SphereGeometry(1, 24, 13, 0, Math.PI * 2, 0, Math.PI * .61);

// Offset muscle volumes around each joint instead of revolving a perfectly round tube.
function limbForm(profile, flex) {
  const g = lathe(profile, 28, 24), a = g.getAttribute('position');
  for (let i = 0; i < a.count; ++i) {
    const x = a.getX(i), t = a.getY(i), z = a.getZ(i), r = Math.hypot(x, z);
    if (r < 1e-6) continue;
    const front = z / r, outside = x / r, fm = bump(t, .12, .28, flex);
    a.setXYZ(i, x * (.94 + fm * (.45 + outside * .22)), t,
      z * (.93 + fm * (.46 + front * .36)) + fm * .09);
  }
  g.computeVertexNormals();
  return g;
}
const upperArmG = limbForm((t) => .68 + .15 * (t + .5) + bump(t,.13,.24,.25), .24);
const foreArmG = limbForm((t) => .48 + .24 * (t + .5) + bump(t,-.15,.21,.22), .28);
const thighG = limbForm((t) => .66 + .27 * (t + .5) + bump(t,-.1,.30,.20), .19);
const calfG = limbForm((t) => .50 + .23 * (t + .5) + bump(t,-.12,.22,.29), .31);
const greaveG = lathe((t) => calfR(t) + bump(t, -0.45, 0.06, 0.04));
function calfR(t) { return 0.6 + 0.12 * (t + 0.5) + bump(t, 0.12, 0.2, 0.3); }
const classicPlateG = lathe(plateR), classicCuisseG = lathe((t) => 0.66 + 0.34 * (t + 0.5) + bump(t, 0.2, 0.3, 0.12));
const torsoG = lathe(torsoR), plateG = (() => {
  const g=lathe(plateR,34,36), a=g.getAttribute('position');
  for(let i=0;i<a.count;i++){
    const x=a.getX(i),y=a.getY(i),z=a.getZ(i), r=Math.hypot(x,z);
    if(r<.005)continue;
    const front=Math.max(0,z/r), edge=bump(Math.abs(x),.62,.38,1), chest=bump(y,.14,.25,1);
    const frontRelief=front*(.11*chest+.12*chest*(1-edge)+.044*bump(y,-.30,.077,1));
    a.setXYZ(i,x*(1-.045*chest),y-.021*front*chest,z*(.92+frontRelief));
  }
  g.computeVertexNormals();return g;
})(), beltG = lathe(() => 1, 2, 24);   // unit cylinder for the sash
// The bare torso: same lathe, turned half round so the texture's centre (u 0.5) faces forward instead of its seam.
const bareTorsoG = lathe(torsoR, 26, 32).rotateY(Math.PI);

// Muscle relief painted procedurally (original, no borrowed art): a bump map and a matching shade map for the
// chest piece (pecs, breastbone, upper abs, shoulder blades) and the belly piece (abs, navel, obliques, spine).
// Canvas x is round the body (128 = front centre, 0/256 = spine); canvas y is top-down along the part.
const muscleCache = {};
function muscleTex(part) {
  if (muscleCache[part]) return muscleCache[part];
  const draw = (g, tone) => {
    const N = 256, mid = 128;
    const base = tone ? 230 : 128, hi = (k) => `rgba(255,255,255,${(tone ? 0.25 : 0.55) * k})`, lo = (k) => `rgba(${tone ? '60,25,10' : '0,0,0'},${(tone ? 0.45 : 0.6) * k})`;
    g.fillStyle = `rgb(${base},${base},${base})`; g.fillRect(0, 0, N, N);
    const blob = (x, y, rx, ry, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, 1); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(rx, ry); g.translate(-x, -y); g.fillStyle = gr; g.beginPath(); g.arc(x, y, 1, 0, Math.PI * 2); g.fill(); g.restore(); };
    const groove = (pts, w, k) => { g.save(); g.filter = 'blur(3px)'; g.strokeStyle = lo(k); g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length; i += 2) g.quadraticCurveTo(...pts[i], ...pts[i + 1]); g.stroke(); g.restore(); };
    if (part === 'chest') {
      // two pectoral slabs, their lower edge, the breastbone between, upper abs below; blades and spine behind
      for (const sx of [-1, 1]) {
        blob(mid + sx * 30, 120, 40, 34, hi(1));
        groove([[mid + sx * 4, 170], [mid + sx * 34, 178], [mid + sx * 62, 138]], 7, 1);
        blob(mid + sx * 64, 70, 22, 40, hi(0.7));                               // front deltoid where the arm meets
        blob(mid + sx * 14, 214, 12, 14, hi(0.8)); groove([[mid + sx * 2, 230], [mid + sx * 14, 234], [mid + sx * 26, 230]], 4, 0.7);
        blob(sx < 0 ? 40 : 216, 120, 30, 40, hi(0.6));                          // shoulder blades
        groove([[mid + sx * 70, 170], [mid + sx * 78, 220], [mid + sx * 74, 256]], 5, 0.5);   // lats
      }
      groove([[mid, 60], [mid, 160], [mid, 256]], 5, 0.9);
      groove([[2, 40], [2, 150], [2, 256]], 6, 0.8); groove([[254, 40], [254, 150], [254, 256]], 6, 0.8);
    } else {
      // abs in three rows, navel, the V of the obliques toward the hips, and the spine groove
      for (const sx of [-1, 1]) for (const [y, h] of [[20, 26], [72, 26], [124, 24]]) { blob(mid + sx * 15, y + h / 2, 13, h / 2 + 3, hi(0.9)); groove([[mid + sx * 2, y + h + 6], [mid + sx * 15, y + h + 10], [mid + sx * 28, y + h + 6]], 4, 0.7); }
      for (const sx of [-1, 1]) { groove([[mid + sx * 52, 40], [mid + sx * 40, 170], [mid + sx * 14, 250]], 6, 0.8); blob(mid + sx * 60, 110, 18, 60, hi(0.6)); }
      groove([[mid, 0], [mid, 90], [mid, 170]], 5, 0.9);
      blob(mid, 188, 5, 7, lo(1)); blob(mid, 188, 5, 7, lo(1));
      groove([[2, 0], [2, 120], [2, 256]], 6, 0.8); groove([[254, 0], [254, 120], [254, 256]], 6, 0.8);
    }
  };
  const mk = (tone) => { const c = document.createElement('canvas'); c.width = c.height = 256; draw(c.getContext('2d'), tone); const t = new THREE.CanvasTexture(c); if (tone) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
  return (muscleCache[part] = { bump: mk(false), tone: mk(true) });
}
const bodySkin = (color, part) => { const t = muscleTex(part); const m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0, map: t.tone, bumpMap: t.bump, bumpScale: 2.2 }); return m; };

// Place a unit cylinder-like mesh between two points. rx/rz scale the cross-section; with a
// forward vector the cross-section keeps its orientation (needed for flattened torso and blades).
// Breadth of the fighter being drawn (ancestry frame w): fattens limbs and torso to match its hit volumes.
let RW = 1;
function place(mesh, a, b, rx, rz = rx, fwd = null) {
  _a.fromArray(a); _b.fromArray(b); _d.subVectors(_b, _a); const L = _d.length() || 1e-4; _d.divideScalar(L);
  mesh.position.copy(_a).addScaledVector(_d.set(_d.x, _d.y, _d.z), L * 0.5);
  _d.subVectors(_b, _a).divideScalar(L);
  if (fwd) {
    _z.copy(fwd).addScaledVector(_d, -fwd.dot(_d)); if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_d, -_d.z); _z.normalize();
    _x.crossVectors(_d, _z).normalize(); _m.makeBasis(_x, _d, _z); mesh.quaternion.setFromRotationMatrix(_m);
  } else mesh.quaternion.setFromUnitVectors(Y, _d);
  mesh.scale.set(rx * RW, L, rz * RW);
}
function dot3(mesh, p, r) { mesh.position.fromArray(p); mesh.scale.setScalar(r * RW); }
function orient(obj, p, fwd, up = Y) { obj.position.fromArray(p); _x.crossVectors(up, fwd).normalize(); _z.copy(fwd); _m.makeBasis(_x, _d.crossVectors(_z, _x).normalize(), _z); obj.quaternion.setFromRotationMatrix(_m); }

// Wear and grime, shared by every fighter: a light map with dirt blotches, rust bloom, scratches and dents that
// multiplies whatever colour a material has, plus a matching roughness and bump map. Nothing here is copied art:
// it is all noise and strokes drawn at load.
let GRIME = null;
function grime() {
  if (GRIME) return GRIME;
  let sd = 1234567; const r = () => ((sd = Math.imul(sd ^ (sd >>> 15), 2246822507) + 0x9e3779b9 >>> 0) / 4294967296);
  const S = 256, mk = (fn, srgb) => { const c = document.createElement('canvas'); c.width = c.height = S; fn(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const blots = [], scr = [];
  for (let i = 0; i < 70; i++) blots.push([r() * S, r() * S, 6 + r() * 34, r()]);
  for (let i = 0; i < 110; i++) { const x = r() * S, y = r() * S, a = r() * Math.PI, l = 6 + r() * 40; scr.push([x, y, x + Math.cos(a) * l, y + Math.sin(a) * l, r()]); }
  const wrap = (g, f) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { g.save(); g.translate(dx, dy); f(); g.restore(); } };
  const map = mk((g) => {
    g.fillStyle = '#d8d2c8'; g.fillRect(0, 0, S, S);
    wrap(g, () => { for (const [x, y, rad, k] of blots) { const gr = g.createRadialGradient(x, y, 0, x, y, rad); const col = k < 0.35 ? '120,70,40' : k < 0.7 ? '70,58,46' : '150,130,105'; gr.addColorStop(0, `rgba(${col},${0.35 + k * 0.25})`); gr.addColorStop(1, `rgba(${col},0)`); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); } });
    wrap(g, () => { g.lineCap = 'round'; for (const [x0, y0, x1, y1, k] of scr) { g.strokeStyle = k < 0.5 ? `rgba(255,250,240,${0.25 + k * 0.4})` : `rgba(30,22,16,${0.2 + k * 0.3})`; g.lineWidth = 0.6 + k * 1.2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); } });
    const id = g.getImageData(0, 0, S, S), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0);
  }, true);
  const rough = mk((g) => {
    g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, S, S);
    wrap(g, () => { for (const [x, y, rad, k] of blots) { g.fillStyle = `rgba(255,255,255,${0.25 + k * 0.3})`; g.beginPath(); g.arc(x, y, rad * 0.7, 0, 7); g.fill(); } for (const [x0, y0, x1, y1] of scr) { g.strokeStyle = 'rgba(20,20,20,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); } });
  });
  const bump = mk((g) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, S, S);
    wrap(g, () => { for (const [x, y, rad, k] of blots) if (k > 0.6) { const gr = g.createRadialGradient(x, y, 0, x, y, rad * 0.5); gr.addColorStop(0, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); } for (const [x0, y0, x1, y1] of scr) { g.strokeStyle = 'rgba(0,0,0,0.7)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); } });
  });
  return (GRIME = { map, rough, bump });
}
// dirty a material in place: grime multiplies its colour; metals also get the scratch roughness and dents
function weather(m, metal = false) {
  const G = grime(); if (!m.map) m.map = G.map; m.bumpMap = G.bump; m.bumpScale = metal ? 0.9 : 1.4;
  if (metal) { m.roughnessMap = G.rough; m.roughness = Math.min(1, m.roughness + 0.25); if ('clearcoat' in m) m.clearcoat *= 0.35; }
  m.needsUpdate = true; return m;
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.85, metalness: o.metal ?? 0, emissive: o.emissive ?? '#000000', side: o.side ?? THREE.FrontSide, map: o.map ?? null });
// Anything above leather gets a lacquer: a clearcoat layer so it catches light in a bright sheen. Leather stays matte.
const shiny = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: o.rough ?? 0.3, metalness: o.metal ?? 0, emissive: o.emissive ?? '#000000', side: o.side ?? THREE.FrontSide, map: o.map ?? null, clearcoat: o.clearcoat ?? 0.7, clearcoatRoughness: 0.12 });

function labelSprite(text, sub, color, flag) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = 'rgba(14,11,9,0.78)'; g.beginPath(); g.roundRect(8, 24, 496, 84, 10); g.fill();
  g.fillStyle = color; g.fillRect(8, 24, 14, 84);
  let x = 38;
  if (flag) { drawFlag(g, flag, 38, 38, 63, 42); g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 2; g.strokeRect(38, 38, 63, 42); x = 116; }
  g.fillStyle = '#efe3c8'; g.font = '700 38px Georgia, serif'; g.textBaseline = 'middle'; g.fillText(text, x, 56);
  g.fillStyle = '#b9a98a'; g.font = '600 22px Georgia, serif'; g.fillText(sub, x, 90);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  s.scale.set(1.3, 0.325, 1); s.renderOrder = 10; return s;
}

// Three-band woven sash for an empire's colours, with a small step pattern on the middle band.
const sashCache = new Map();
function sashMaterial(cols) {
  const key = cols.join();
  if (!sashCache.has(key)) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 32; const g = c.getContext('2d');
    g.fillStyle = cols[0]; g.fillRect(0, 0, 64, 11); g.fillStyle = cols[1]; g.fillRect(0, 11, 64, 10); g.fillStyle = cols[2]; g.fillRect(0, 21, 64, 11);
    g.fillStyle = cols[0]; for (let x = 0; x < 64; x += 8) { g.fillRect(x, 14, 4, 4); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    sashCache.set(key, new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 }));
  }
  return sashCache.get(key);
}

export class FighterView {
  // identity: the AI this fighter is named for (roster.js identityOf); shades: its colour as shown
  // ({ main, hi }, from cornerColors so two near-identical picks still read apart).
  constructor({ side, name, kind, fallbackFor, loadout, identity = null, shades = null, garments = GARB }) {
    this.side = side; this.loadout = loadout;
    const team = shades?.main ?? TEAM[side];
    this.team = team;
    this.g = new THREE.Group(); this.g.name = `fighter-${side}`;
    const anc = ANCESTRIES[loadout.ancestry] ?? ANCESTRIES.human, ins = INSPIRATIONS[loadout.inspiration] ?? INSPIRATIONS.rome;
    this.anc = anc; this.ins = ins;
    const [p0, p1, p2] = ins.palette;
    this.mats = {
      skin: mat(anc.look.skin, { rough: 0.7 }), cloth: mat(p0, { rough: 0.95 }), trim: mat(identity ? team : p1, { rough: 0.8 }),
      // coloured hose: woollen leggings in the fighter's own colour, a touch dusty
      trouser: mat(new THREE.Color(team).lerp(new THREE.Color(p0), 0.25).lerp(new THREE.Color('#2a2018'), 0.18), { rough: 0.92 }),
      chestSkin: bodySkin(anc.look.skin, 'chest'), bellySkin: bodySkin(anc.look.skin, 'belly'),
      boot: mat('#2b211a', { rough: 0.9 }), wood: mat('#6b5136', { rough: 0.9 }), steel: shiny('#b7bcc2', { metal: 0.9, rough: 0.28 }), grip: mat('#33261b', { rough: 0.95 }),
      hair: mat(anc.id === 'dwarf' ? '#9b5a2c' : anc.id === 'elf' ? '#d9cfa6' : '#3a2a1e', { rough: 0.95 }), bone: mat('#e6ddc4', { rough: 0.6 }), dark: mat('#17120f', { rough: 0.4 }),
    };
    // everything worn or carried has seen hard use
    for (const k of ['cloth', 'trim', 'trouser', 'boot', 'wood', 'grip']) weather(this.mats[k]);
    weather(this.mats.steel, true);
    // a tattered cloak in the fighter's colour, darkened and dusty
    this.mats.cloak = weather(mat(new THREE.Color(team).lerp(new THREE.Color('#1c1510'), 0.45), { rough: 0.97, side: THREE.DoubleSide }));
    if (SOULS) {   // scanned relief under the grime: weave in the cloth, grain in the hide, wear on the wood and steel
      for (const k of ['cloth', 'cloak']) applyPBR(this.mats[k], 'hessian_230', { repeat: [3, 3], map: false, normal: 1.2, ao: 0.6 });
      applyPBR(this.mats.trim, 'rough_linen', { repeat: [3, 3], map: false, normal: 1, ao: 0.5 });
      applyPBR(this.mats.trouser, 'rough_linen', { repeat: [2, 4], map: false, normal: 0.9, ao: 0.5 });
      for (const k of ['boot', 'grip']) applyPBR(this.mats[k], 'brown_leather', { repeat: [2, 2], map: false, normal: 1.2, ao: 0.6 });
      applyPBR(this.mats.wood, 'bark_brown_02', { repeat: [1, 3], map: false, normal: 0.6, ao: 0.4 });
      applyPBR(this.mats.steel, 'metal_plate', { repeat: [1, 2], map: false, normal: 0.5, rough: 0.55, ao: 0 });
    }
    this.armorMats = {};
    for (const [slot, m] of Object.entries(loadout.armor ?? {})) if (m) this.armorMats[slot] = modernArmor ? this.armorMaterial(m) : this.classicArmorMaterial(m);
    this.flashT = 0; this.flashColor = new THREE.Color(); this.cond = {}; this.pulse = 0;
    this.headTilt = 0;

    const add = (geo, m, name) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = false; if (name) this[name] = o; this.g.add(o); return o; };
    // body
    // bare-chested: the torso is skin with muscle relief; armour, when worn, goes over it
    add(bareTorsoG, this.mats.bellySkin, 'waist'); add(bareTorsoG, this.mats.chestSkin, 'chest'); add(cyl, this.mats.skin, 'neck'); add(headG, this.mats.skin, 'head');
    // the belt is a sash in the colours of the historic empire tied to the AI's flag (cosmetic only)
    const emp = empireForIdentity(identity);
    add(beltG, emp ? sashMaterial(emp.sash) : this.mats.trim, 'belt');   // a sash wrapped round the waist, not a box
    add(box, this.mats.cloth, 'flapF'); add(box, this.mats.cloth, 'flapB');   // a cloth hanging fore and aft from the sash
    const wrapMat = ['unarmed','knuckles'].includes(loadout.weapon)
      ? weather(mat(loadout.weapon === 'knuckles' ? '#a4997f' : '#d2c1a1', { rough: .97, side: THREE.DoubleSide }))
      : null;
    for (const s of ['L', 'R']) {
      add(upperArmG, this.mats.skin, `uarm${s}`); add(foreArmG, this.mats.skin, `farm${s}`); this[`hand${s}`] = makeHand(s === 'R' ? 1 : -1, this.mats.skin, wrapMat); this.g.add(this[`hand${s}`]); add(sph, this.mats.skin, `shoulder${s}`);
      add(thighG, this.mats.trouser, `thigh${s}`); add(calfG, this.mats.trouser, `shin${s}`); add(bootG, this.mats.boot, `foot${s}`); add(sph, this.mats.trouser, `knee${s}`);
    }
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('body') === 'mesh') {   // opt-in: the smooth body mesh hid the armour and looked squat (user), so the armoured classic body is the default
      this.bodyRig = makeBodyRig(this.mats.skin,this.mats.trouser);
      this.g.add(this.bodyRig.group);
      this.classicBody = [this.waist,this.chest,this.neck,...['L','R'].flatMap(s=>['uarm','farm','shoulder','thigh','shin','knee'].map(k=>this[k+s]))];
    }
    // the sculpted human body (opt-in while it is tuned): one skinned mesh driven by the drawn joints; it replaces
    // the capsule torso, limbs, head and boots, and the fists, hair, helm and armour stay as they are
    if (HUMAN) {
      this.human = makeHumanBody({ skin: this.mats.skin, hose: this.mats.trouser, boot: this.mats.boot });
      this.g.add(this.human.group);
      this.humanHides = [this.waist, this.chest, this.neck, this.head, ...['L', 'R'].flatMap((s) => ['uarm', 'farm', 'shoulder', 'thigh', 'shin', 'knee', 'foot'].map((k) => this[k + s]))];
      if (modernArmor && garments) {
        dress(this.human, loadout, { team, trim: ins.palette[1] }).then(result => {
          if (this.disposed) for (const material of Object.values(result.materials)) material.dispose();
          else this.garb = result;
        }, error => console.warn('garb:', error));
      }
    }
    // no chest tabard: the flat plane stuck out of the torso, so the team colour and flag live on the sash and name tag
    // hair/cap when the head is bare
    this.hair = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), this.mats.hair); this.hair.castShadow = true; this.g.add(this.hair);
    this.buildHair(anc, `${name ?? side}|${loadout.weapon}|${loadout.ancestry}|${loadout.inspiration}`, identity?.hair);
    this.buildFace(anc); (modernArmor ? this.buildArmor : this.buildClassicArmor).call(this, loadout, ins);
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('armor') === 'workshop') {   // opt-in, see body=mesh
      this.workshopArmor = makeWorkshopArmor(this,{trim:weather(shiny('#ad7639',{metal:.72,rough:.25,clearcoat:.46}),true),cloth:this.mats.trim,hide:this.mats.boot});
    }
    this.buildWeapon(WEAPONS[loadout.weapon], loadout.blade ?? 'steel', loadout.element ?? 'none');
    this.buildShield(SHIELDS[loadout.shield ?? 'none'], ins, loadout.shieldMat ?? 'wood');
    // a name tag; no ring on the sand: bodies collide limb against limb, so a circle round the feet would lie
    const lab = kind === 'model' ? 'MODEL' : kind === 'fallback' ? `FALLBACK for ${fallbackFor ?? '?'}` : identity ? identity.maker : '';
    this.label = labelSprite(name, lab, team, identity?.flag); this.g.add(this.label);
    this.world = new THREE.Group(); // parent for tail etc. in world space
    this.g.matrixAutoUpdate = true;
  }

  classicArmorMaterial(id) {
    const L = MATERIAL_LOOK[id] ?? MATERIAL_LOOK.iron;
    const metal = L.metal >= .45;
    const color = new THREE.Color(L.color);
    const rough = metal ? Math.max(.13, L.rough * .47) : L.rough;
    const m = metal ? shiny(color, { metal: Math.max(.72, L.metal), rough, clearcoat: .93, emissive: L.emissive })
      : mat(color, { metal: L.metal, rough, emissive: L.emissive });
    m.userData = { base: color.clone(), metal: m.metalness, rough };
    if (metal) { m.clearcoatRoughness = .09; m.envMapIntensity = 1.32; }
    else { weather(m, false); if (id === 'leather') m.bumpScale *= .36; }
    return m;
  }

  armorMaterial(id) {
    const L = MATERIAL_LOOK[id] ?? MATERIAL_LOOK.iron;
    const color = new THREE.Color(L.color).lerp(new THREE.Color('#655f56'), id==='leather'?.07:.19);
    const rough = Math.max(id==='leather'?.82:.30,L.rough);
    const m = id === 'leather'
      ? mat(color,{metal:L.metal,rough,emissive:L.emissive ?? '#000000'})
      : shiny(color,{metal:L.metal,rough,clearcoat:.80,emissive:L.emissive ?? '#000000'});
    weather(m, id !== 'leather');
    if ('clearcoatRoughness' in m) m.clearcoatRoughness = .23;
    m.userData = { base: color.clone(), metal: L.metal, rough: id==='leather' ? m.roughness : Math.min(.50,Math.max(.24,L.rough)+.08) };
    if (SOULS) {
      // Preserve the metal's identifying color under the common sky, with a satin rather than lacquered finish.
      const iron = ['iron', 'steel', 'netherite'].includes(id);
      const fantasy = ['stormsteel', 'sapphire', 'diamond', 'emerald', 'ruby', 'briar'].includes(id);
      color.lerp(new THREE.Color(id === 'leather' ? '#3a3028' : '#67696b'), id === 'leather' ? .35 : fantasy ? .56 : .32);
      if (id === 'leather') color.multiplyScalar(.85);
      m.color.copy(color); m.userData.base = color.clone();
      if (id !== 'leather') { m.metalness = Math.min(m.metalness, .65); m.userData.metal = m.metalness; }
      if ('clearcoat' in m) m.clearcoat = .09;
      m.userData.rough = id === 'leather' ? Math.max(.85, m.roughness) : fantasy || iron ? .54 : .46;
      m.roughness = m.userData.rough;
      // scanned wear: hammered plate (or pitted iron/bronze) and grained hide, relief only so the colour and grime stay;
      // the scan's roughness map breaks the satin into polished high points and dull hollows
      const scan = id === 'leather' ? 'fabric_leather_02' : ['iron', 'bronze', 'netherite'].includes(id) ? 'rusty_metal_02' : 'metal_plate';
      applyPBR(m, scan, { repeat: [2, 2], map: false, normal: id === 'leather' ? 1.3 : 0.8, rough: id === 'leather' ? 1 : 0.75, ao: 0.5 });
      m.userData.rough = m.roughness;
    }
    return m;
  }

  // Hair and facial hair, chosen deterministically per fighter. Each part is [geometry, [x,y,z] in head space,
  // [sx,sy,sz], [rx,ry,rz] euler]; hair parts show only on a bare head, facial hair unless a closed helm covers the face.
  buildHair(anc, seed, selected) {
    let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const pick = (arr, shift) => arr[(h >>> shift) % arr.length];
    const L = anc.look;
    this.hairStyle = ({ none: 'bald', short: 'short', long: 'long', braid: 'topknot' })[selected] ?? (anc.id === 'orc' ? pick(['mohawk', 'short', 'bald'], 2) : pick(['short', 'long', 'topknot', 'mohawk', 'long', 'shaggy'], 2));
    const part = (geo, mat, pos, sc, rot = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; this.g.add(m); return { m, pos, sc, rot }; };
    const H = this.mats.hair, parts = [];
    switch (this.hairStyle) {
      case 'long': parts.push(part(taper, H, [0, -0.1, -0.075], [0.1, 0.34, 0.05], [0.12, 0, 0])); break;
      case 'shaggy': parts.push(part(taper, H, [0, -0.05, -0.08], [0.115, 0.2, 0.05], [0.1, 0, 0]), part(sph, H, [-0.1, 0.0, -0.01], [0.03, 0.07, 0.07]), part(sph, H, [0.1, 0.0, -0.01], [0.03, 0.07, 0.07])); break;
      case 'topknot': parts.push(part(sph, H, [0, 0.145, -0.03], [0.045, 0.045, 0.045]), part(cyl, H, [0, 0.115, -0.03], [0.018, 0.04, 0.018])); break;
      case 'mohawk': parts.push(part(box, H, [0, 0.13, -0.01], [0.022, 0.07, 0.2], [-0.15, 0, 0])); break;
      default: break;
    }
    this.hairParts = parts;
    this.faceHairParts = [];
    this.markParts = [];
  }

  buildFace(anc) {
    const L = anc.look, add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; this.g.add(o); return o; };
    this.ears = L.ears === 'none' ? [] : [add(L.ears === 'round' ? sph : pointedEar, this.mats.skin), add(L.ears === 'round' ? sph : pointedEar, this.mats.skin)];
    this.face = new FighterFace(this.mats.skin, !!L.tusks, this.side);
    this.g.add(this.face.root);
    this.beard = null;
    this.snout = null;
    this.tail = L.tail ? Array.from({ length: 7 }, () => add(taper, this.mats.skin)) : [];
    this.crest = L.snout ? add(box, mat(new THREE.Color(L.skin).multiplyScalar(0.7))) : null;
  }

  buildClassicArmor(loadout, ins) {
    const A = this.armorMats, add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; this.g.add(o); return o; };
    this.armor = { head: [], torso: [], legs: [] };
    this.helm = null;
    if (A.head) {
      const grp = new THREE.Group(); const m = A.head, shape = ins.helm;
      // Every shell is a lathe whose profile stays outside the head ellipsoid (0.108 x 0.125 x 0.12) at every
      // height, so no helmet can be clipped through by the head it sits on. x is narrowed to the head's width.
      m.side = THREE.DoubleSide;
      const HX = 0.108 / 0.12, HZ = 0.12, HY = 0.125;
      const headR = (y) => HZ * Math.sqrt(Math.max(0, 1 - (y / HY) ** 2));
      const skull = (k) => (y) => HZ * k * Math.sqrt(Math.max(0, 1 - (y / (HY * k)) ** 2));
      const shell = (rf, y0, y1, mm = m, n = 18) => {
        const pts = [];
        for (let i = 0; i <= n; i++) { const y = y0 + (y1 - y0) * (i / n); pts.push(new THREE.Vector2(Math.max(rf(y), headR(y) * 1.1, 0.0005), y)); }
        pts.push(new THREE.Vector2(0.0005, y1));
        const g = new THREE.LatheGeometry(pts, 24); g.scale(HX, 1, 1); return new THREE.Mesh(g, mm);
      };
      const ogive = (k, tip) => (y) => Math.max(skull(k)(y), y > 0 ? HZ * k * (1 - y / tip) * 1.02 : 0);
      const dark = this.mats.dark, box = (w, h, d, x, y, z, mm = m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mm); b.position.set(x, y, z); return b; };
      const front = (y, k = 1.12) => Math.max(skull(k)(y), headR(y) * 1.1) + 0.004;   // z of the shell's face at height y
      const aventail = () => {   // mail hanging from the rim round the back and sides, open at the face
        const a = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.15, 0.15, 20, 1, true, 0.95, Math.PI * 2 - 1.9), this.mats.mail ?? mat('#55595e', { metal: 0.7, rough: 0.6 }));
        a.material.side = THREE.DoubleSide; a.scale.x = HX * 1.05; a.position.y = -0.045; return a;
      };
      const crest = (r, col, arc = Math.PI * 0.92, w = 0.55) => { const c = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 6, 20, arc), mat(col, { rough: 0.95 })); c.rotation.y = Math.PI / 2; c.scale.z = w; return c; };
      const parts = [];
      let closed = false;
      // Full-coverage pieces, so every helm wraps the whole head down to the chin (great helms, close helms,
      // bascinets), not a cap perched on top. The jaw shell closes the face below the brow; the visor bits sit on it.
      const JAW = 0.138;
      const jaw = (top = 0.045, r = JAW, mm = m) => parts.push(shell((y) => r * (0.9 + 0.1 * Math.min(1, (y + 0.17) / 0.08)), -0.17, top, mm));
      const slit = (y = 0.018, w = 0.16, h = 0.016, z = JAW + 0.003) => parts.push(box(w * HX, h, 0.01, 0, y, z, dark));
      const breaths = (sx = 1, rows = 3, cols = 3, y0 = -0.035) => {   // a cluster of breathing holes on one cheek
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const a = sx * (0.22 + c * 0.17), y = y0 - r * 0.024;
          const hole = box(0.008, 0.012, 0.01, Math.sin(a) * JAW * HX, y, Math.cos(a) * JAW + 0.002, dark); hole.rotation.y = a; parts.push(hole);
        }
      };
      const vents = (sx = 1, n = 4, y0 = -0.03) => {   // vertical breath slots, like a close helm's visor
        for (let k = 0; k < n; k++) { const a = sx * (0.18 + k * 0.13), v2 = box(0.007, 0.04, 0.01, Math.sin(a) * JAW * HX, y0, Math.cos(a) * JAW + 0.002, dark); v2.rotation.y = a; parts.push(v2); }
      };
      const comb = (h = 0.03, mm = m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.008, 24, 1, false, -Math.PI * 0.55, Math.PI * 1.1), mm); c.rotation.z = Math.PI / 2; c.scale.set(1, 1, 1); c.position.y = h - 0.15 + 0.13; parts.push(c); };
      const rivets = (y, n = 12, r = JAW + 0.004, mm = this.mats.trim ?? m) => { for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, d = new THREE.Mesh(new THREE.SphereGeometry(0.006, 5, 4), mm); d.position.set(Math.sin(a) * r * HX, y, Math.cos(a) * r); parts.push(d); } };
      const brass = mat('#c9a03a', { metal: 0.85, rough: 0.3 });
      switch (shape) {
        case 'pot': {   // great helm: a flat-topped drum from crown to chin, eye slits and breaths
          closed = true;
          parts.push(shell((y) => (y < 0.09 ? 0.137 : 0.137 * Math.sqrt(Math.max(0, 1 - ((y - 0.09) / 0.055) ** 2))), -0.155, 0.145));
          for (const sy of [1, -1]) parts.push(box(0.085, 0.014, 0.012, sy * 0.05 * HX, 0.022, 0.134, dark));
          parts.push(box(0.024, 0.27, 0.012, 0, -0.01, 0.14, brass)); parts.push(box(0.2 * HX, 0.022, 0.012, 0, 0.05, 0.139, brass));   // the cross
          for (const y of [0.09, -0.15]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.139, 0.007, 6, 28), brass); band.rotation.x = Math.PI / 2; band.scale.x = HX; band.position.y = y; parts.push(band); }
          breaths(1, 4, 3, -0.03); breaths(-1, 4, 3, -0.03);
          break;
        }
        case 'nasal': {   // Smooth enclosed visor, with no protruding nose.
          closed = true;
          parts.push(shell(ogive(1.14, 0.22), 0.0, 0.22)); jaw(0.045);
          slit(0.018, 0.145, 0.012); breaths(1, 2, 3, -0.045); breaths(-1, 2, 3, -0.045);
          parts.push(aventail());
          break;
        }
        case 'spectacle': {   // Viking shell and mail, with a single visor slit.
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          closed = true; jaw(0.045);
          slit(0.018, 0.16, 0.013); vents(1, 3, -0.06); vents(-1, 3, -0.06);
          parts.push(aventail());
          break;
        }
        case 'galea': {
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          closed = true; jaw(0.0); slit(0.02, 0.17, 0.02); parts.push(box(0.012, 0.1, 0.01, 0, -0.06, JAW + 0.003, dark));   // a Y-shaped face opening
          const nk = box(0.2, 0.012, 0.07, 0, -0.035, -0.135); nk.rotation.x = -0.45; parts.push(nk);
          parts.push(box(0.2, 0.014, 0.02, 0, 0.045, JAW + 0.01));   // brow ridge
          parts.push(crest(0.16, '#9b2020', Math.PI * 0.8));
          break;
        }
        case 'corinthian': {   // covers the face down to the chin, with a T-shaped opening
          closed = true;
          parts.push(shell((y) => (y >= 0 ? skull(1.15)(y) : 0.138 * (1 - 0.3 * (y / 0.15) ** 2)), -0.15, HY * 1.15));
          parts.push(box(0.11, 0.024, 0.014, 0, 0.018, 0.139, dark)); parts.push(box(0.026, 0.1, 0.014, 0, -0.045, 0.137, dark));
          parts.push(crest(0.17, '#8c2b1f'));
          break;
        }
        case 'khepresh': {
          closed = true; parts.push(compactHelmet('khepresh', m, dark, brass));
          break;
        }
        case 'chichak': {
          parts.push(shell(ogive(1.12, 0.21), 0.03, 0.21));
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.11, 8), m); sp.position.y = 0.25; parts.push(sp);
          const peak = box(0.15, 0.008, 0.06, 0, 0.035, front(0.035) + 0.02); peak.rotation.x = 0.2; parts.push(peak);
          closed = true; jaw(0.0); slit(0.02, 0.15, 0.018);
          vents(1, 3, -0.06); vents(-1, 3, -0.06); parts.push(aventail());
          break;
        }
        case 'shishak': { closed = true; parts.push(shell(ogive(1.12, 0.3), 0.0, 0.3)); jaw(0.0); slit(0.02, 0.16, 0.018); breaths(1, 3, 2, -0.04); breaths(-1, 3, 2, -0.04); parts.push(aventail()); break; }
        case 'feathered': {   // padded cap with a fan of feathers standing up behind
          closed = true; parts.push(shell(skull(1.12), 0.0, HY * 1.12)); jaw(0.0); slit(0.02, 0.17, 0.02); vents(1, 3, -0.055); vents(-1, 3, -0.055);
          const cols = ['#1b8a7a', '#d9472b', '#f0d36b'];
          for (let k = -4; k <= 4; k++) {
            const f = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.2, 6), mat(cols[(k + 4) % 3], { rough: 0.9 }));
            f.scale.z = 0.35; f.position.set(Math.sin(k * 0.26) * 0.11, 0.05 + Math.cos(k * 0.26) * 0.11, -0.12); f.rotation.set(-0.35, 0, -k * 0.26); parts.push(f);
          }
          break;
        }
        case 'roach': {
          closed = true; parts.push(compactHelmet('roach', m, dark, brass));
          break;
        }
        default: {   // 'round': a close helm (armet): round skull with a raised comb, a visor with an eye slit
          closed = true;
          parts.push(shell(skull(1.13), 0.0, HY * 1.13)); jaw(0.045);
          const vz = new THREE.Mesh(new THREE.CylinderGeometry(JAW + 0.012, JAW + 0.012, 0.075, 24, 1, true, -1.25, 2.5), m); vz.material.side = THREE.DoubleSide; vz.scale.x = HX; vz.position.y = -0.03; parts.push(vz);   // the visor plate
          slit(0.03, 0.17, 0.016, JAW + 0.006); vents(1, 4, -0.03); vents(-1, 2, -0.03);
          const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.143, 0.009, 6, 24, Math.PI), m); ridge.rotation.y = Math.PI / 2; ridge.scale.set(1, 1, 1); parts.push(ridge);   // the comb, front to back
          rivets(-0.12, 14);
        }
      }
      // closed helms hide whatever of the face would poke through them; any helm hides a head crest
      // (remembered, so a broken helm gives the face back)
      this.helmHides = closed ? [...this.ears.filter(() => this.anc.look.ears === 'long' || ['khepresh','roach'].includes(shape)), this.snout].filter(Boolean) : [];
      if (this.crest) this.helmHides.push(this.crest);
      for (const o of this.helmHides) o.visible = false;
      this.helmClosed = closed;
      for (const p of parts) { p.castShadow = true; grp.add(p); }
      this.helm = grp; this.g.add(grp); this.armor.head.push(grp);
    }
    if (A.torso) {
      this.cuirass = add(classicPlateG, A.torso); this.armor.torso.push(this.cuirass);
      this.pauldron = [add(sph, A.torso), add(sph, A.torso)]; this.armor.torso.push(...this.pauldron);
      this.lame = [add(sph, A.torso), add(sph, A.torso)];
      this.armor.torso.push(...this.lame);
      this.cloak = Array.from({ length: 6 }, (_, i) => ({ m: add(box, this.mats.cloak), len: 0.5 + ((i * 7919) % 11) / 11 * 0.28, ph: i * 1.7 }));
    }
    if (A.legs) {
      this.cuisse = [add(classicCuisseG, A.legs), add(classicCuisseG, A.legs)]; this.greave = [add(greaveG, A.legs), add(greaveG, A.legs)]; this.cop = [add(sph, A.legs), add(sph, A.legs)];
      this.armor.legs.push(...this.cuisse, ...this.greave, ...this.cop);
    }
  }

  buildArmor(loadout, ins) {
    const A = this.armorMats, add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; this.g.add(o); return o; };
    this.armor = { head: [], torso: [], legs: [] };
    this.helm = null;
    if (A.head) {
      const grp = new THREE.Group(); const m = A.head, shape = ins.helm;
      // Every shell is a lathe whose profile stays outside the head ellipsoid (0.108 x 0.125 x 0.12) at every
      // height, so no helmet can be clipped through by the head it sits on. x is narrowed to the head's width.
      m.side = THREE.DoubleSide;
      const HX = 0.108 / 0.12, HZ = 0.12, HY = 0.125;
      const headR = (y) => HZ * Math.sqrt(Math.max(0, 1 - (y / HY) ** 2));
      const skull = (k) => (y) => HZ * k * Math.sqrt(Math.max(0, 1 - (y / (HY * k)) ** 2));
      const shell = (rf, y0, y1, mm = m, n = 18) => {
        const pts = [];
        for (let i = 0; i <= n; i++) { const y = y0 + (y1 - y0) * (i / n); pts.push(new THREE.Vector2(Math.max(rf(y), headR(y) * 1.1, 0.0005), y)); }
        pts.push(new THREE.Vector2(0.0005, y1));
        const g = new THREE.LatheGeometry(pts, 24); g.scale(HX, 1, 1); return new THREE.Mesh(g, mm);
      };
      const ogive = (k, tip) => (y) => Math.max(skull(k)(y), y > 0 ? HZ * k * (1 - y / tip) * 1.02 : 0);
      const dark = this.mats.dark, box = (w, h, d, x, y, z, mm = m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mm); b.position.set(x, y, z); return b; };
      const front = (y, k = 1.12) => Math.max(skull(k)(y), headR(y) * 1.1) + 0.004;   // z of the shell's face at height y
      const aventail = () => {   // mail hanging from the rim round the back and sides, open at the face
        const a = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.15, 0.15, 20, 1, true, 0.95, Math.PI * 2 - 1.9), this.mats.mail ?? mat('#55595e', { metal: 0.7, rough: 0.6 }));
        a.material.side = THREE.DoubleSide; a.scale.x = HX * 1.05; a.position.y = -0.045; return a;
      };
      const crest = (r, col, arc = Math.PI * 0.92, w = 0.55) => { const c = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 6, 20, arc), mat(col, { rough: 0.95 })); c.rotation.y = Math.PI / 2; c.scale.z = w; return c; };
      const parts = [];
      let closed = false;
      // Full-coverage pieces, so every helm wraps the whole head down to the chin (great helms, close helms,
      // bascinets), not a cap perched on top. The jaw shell closes the face below the brow; the visor bits sit on it.
      const JAW = 0.138;
      const jaw = (top = 0.045, r = JAW, mm = m) => parts.push(shell((y) => r * (0.9 + 0.1 * Math.min(1, (y + 0.17) / 0.08)), -0.17, top, mm));
      const slit = (y = 0.018, w = 0.16, h = 0.016, z = JAW + 0.003) => parts.push(box(w * HX, h, 0.01, 0, y, z, dark));
      const breaths = (sx = 1, rows = 3, cols = 3, y0 = -0.035) => {   // a cluster of breathing holes on one cheek
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const a = sx * (0.22 + c * 0.17), y = y0 - r * 0.024;
          const hole = box(0.008, 0.012, 0.01, Math.sin(a) * JAW * HX, y, Math.cos(a) * JAW + 0.002, dark); hole.rotation.y = a; parts.push(hole);
        }
      };
      const vents = (sx = 1, n = 4, y0 = -0.03) => {   // vertical breath slots, like a close helm's visor
        for (let k = 0; k < n; k++) { const a = sx * (0.18 + k * 0.13), v2 = box(0.007, 0.04, 0.01, Math.sin(a) * JAW * HX, y0, Math.cos(a) * JAW + 0.002, dark); v2.rotation.y = a; parts.push(v2); }
      };
      const comb = (h = 0.03, mm = m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.008, 24, 1, false, -Math.PI * 0.55, Math.PI * 1.1), mm); c.rotation.z = Math.PI / 2; c.scale.set(1, 1, 1); c.position.y = h - 0.15 + 0.13; parts.push(c); };
      const rivets = (y, n = 12, r = JAW + 0.004, mm = this.mats.trim ?? m) => { for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2, d = new THREE.Mesh(new THREE.SphereGeometry(0.006, 5, 4), mm); d.position.set(Math.sin(a) * r * HX, y, Math.cos(a) * r); parts.push(d); } };
      const brass = mat('#c9a03a', { metal: 0.85, rough: 0.3 });
      const modeledStyle = ['pot', 'nasal', 'galea'].includes(shape) ? shape : null;
      const modeledHelm = modeledStyle && hasHelm(modeledStyle)
        ? helmMesh(modeledStyle, { metal: m, inner: dark, trim: this.mats.trim }) : null;
      if (modeledHelm) {
        closed = true; parts.push(modeledHelm);
      } else switch (shape) {
        case 'pot': {   // great helm: a flat-topped drum from crown to chin, eye slits and breaths
          closed = true;
          parts.push(shell((y) => (y < 0.09 ? 0.137 : 0.137 * Math.sqrt(Math.max(0, 1 - ((y - 0.09) / 0.055) ** 2))), -0.155, 0.145));
          for (const sy of [1, -1]) parts.push(box(0.085, 0.014, 0.012, sy * 0.05 * HX, 0.022, 0.134, dark));
          parts.push(box(0.024, 0.27, 0.012, 0, -0.01, 0.14, brass)); parts.push(box(0.2 * HX, 0.022, 0.012, 0, 0.05, 0.139, brass));   // the cross
          for (const y of [0.09, -0.15]) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.139, 0.007, 6, 28), brass); band.rotation.x = Math.PI / 2; band.scale.x = HX; band.position.y = y; parts.push(band); }
          breaths(1, 4, 3, -0.03); breaths(-1, 4, 3, -0.03);
          break;
        }
        case 'nasal': {   // Smooth enclosed visor, with no protruding nose.
          closed = true;
          parts.push(shell(ogive(1.14, 0.22), 0.0, 0.22)); jaw(0.045);
          slit(0.018, 0.145, 0.012); breaths(1, 2, 3, -0.045); breaths(-1, 2, 3, -0.045);
          parts.push(aventail());
          break;
        }
        case 'spectacle': {   // Viking shell and mail, with a single visor slit.
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          closed = true; jaw(0.045);
          slit(0.018, 0.16, 0.013); vents(1, 3, -0.06); vents(-1, 3, -0.06);
          parts.push(aventail());
          break;
        }
        case 'galea': {
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          closed = true; jaw(0.0); slit(0.02, 0.17, 0.02); parts.push(box(0.012, 0.1, 0.01, 0, -0.06, JAW + 0.003, dark));   // a Y-shaped face opening
          const nk = box(0.2, 0.012, 0.07, 0, -0.035, -0.135); nk.rotation.x = -0.45; parts.push(nk);
          parts.push(box(0.2, 0.014, 0.02, 0, 0.045, JAW + 0.01));   // brow ridge
          parts.push(crest(0.16, '#9b2020', Math.PI * 0.8));
          break;
        }
        case 'corinthian': {   // covers the face down to the chin, with a T-shaped opening
          closed = true;
          parts.push(shell((y) => (y >= 0 ? skull(1.15)(y) : 0.138 * (1 - 0.3 * (y / 0.15) ** 2)), -0.15, HY * 1.15));
          parts.push(box(0.11, 0.024, 0.014, 0, 0.018, 0.139, dark)); parts.push(box(0.026, 0.1, 0.014, 0, -0.045, 0.137, dark));
          parts.push(crest(0.17, '#8c2b1f'));
          break;
        }
        case 'khepresh': {
          closed = true; parts.push(compactHelmet('khepresh', m, dark, brass));
          break;
        }
        case 'chichak': {
          parts.push(shell(ogive(1.12, 0.21), 0.03, 0.21));
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.11, 8), m); sp.position.y = 0.25; parts.push(sp);
          const peak = box(0.15, 0.008, 0.06, 0, 0.035, front(0.035) + 0.02); peak.rotation.x = 0.2; parts.push(peak);
          closed = true; jaw(0.0); slit(0.02, 0.15, 0.018);
          vents(1, 3, -0.06); vents(-1, 3, -0.06); parts.push(aventail());
          break;
        }
        case 'shishak': { closed = true; parts.push(shell(ogive(1.12, 0.3), 0.0, 0.3)); jaw(0.0); slit(0.02, 0.16, 0.018); breaths(1, 3, 2, -0.04); breaths(-1, 3, 2, -0.04); parts.push(aventail()); break; }
        case 'feathered': {   // padded cap with a fan of feathers standing up behind
          closed = true; parts.push(shell(skull(1.12), 0.0, HY * 1.12)); jaw(0.0); slit(0.02, 0.17, 0.02); vents(1, 3, -0.055); vents(-1, 3, -0.055);
          const cols = ['#1b8a7a', '#d9472b', '#f0d36b'];
          for (let k = -4; k <= 4; k++) {
            const f = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.2, 6), mat(cols[(k + 4) % 3], { rough: 0.9 }));
            f.scale.z = 0.35; f.position.set(Math.sin(k * 0.26) * 0.11, 0.05 + Math.cos(k * 0.26) * 0.11, -0.12); f.rotation.set(-0.35, 0, -k * 0.26); parts.push(f);
          }
          break;
        }
        case 'roach': {
          closed = true; parts.push(compactHelmet('roach', m, dark, brass));
          break;
        }
        default: {   // 'round': a close helm (armet): round skull with a raised comb, a visor with an eye slit
          closed = true;
          // the modelled armet (models/helms.glb) when it has loaded; the primitives below stand in until then
          const modelled = () => helmMesh('round', { metal: m, inner: dark, trim: this.mats.trim });
          if (hasHelm('round')) { parts.push(modelled()); break; }
          onHelms(() => { const h = modelled(); if (!h) return; for (const c of [...grp.children]) grp.remove(c); h.traverse((o) => { o.castShadow = true; }); grp.add(h); });
          parts.push(shell(skull(1.13), 0.0, HY * 1.13)); jaw(0.045);
          const vz = new THREE.Mesh(new THREE.CylinderGeometry(JAW + 0.012, JAW + 0.012, 0.075, 24, 1, true, -1.25, 2.5), m); vz.material.side = THREE.DoubleSide; vz.scale.x = HX; vz.position.y = -0.03; parts.push(vz);   // the visor plate
          slit(0.03, 0.17, 0.016, JAW + 0.006); vents(1, 4, -0.03); vents(-1, 2, -0.03);
          const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.143, 0.009, 6, 24, Math.PI), m); ridge.rotation.y = Math.PI / 2; ridge.scale.set(1, 1, 1); parts.push(ridge);   // the comb, front to back
          rivets(-0.12, 14);
        }
      }
      // closed helms hide whatever of the face would poke through them; any helm hides a head crest
      // (remembered, so a broken helm gives the face back)
      this.helmHides = closed ? [...this.ears.filter(() => this.anc.look.ears === 'long' || ['khepresh','roach'].includes(shape)), this.snout].filter(Boolean) : [];
      if (this.crest) this.helmHides.push(this.crest);
      for (const o of this.helmHides) o.visible = false;
      this.helmClosed = closed;
      for (const p of parts) { p.castShadow = true; grp.add(p); }
      this.helm = grp; this.g.add(grp); this.armor.head.push(grp);
      if (modeledStyle && !modeledHelm) onHelms(() => {
        const model = helmMesh(modeledStyle, { metal: m, inner: dark, trim: this.mats.trim });
        if (model) { grp.clear(); grp.add(model); }   // keep the same breakable armour group and its visibility
      });
    }
    if (A.torso) {
      this.cuirass = add(plateG, A.torso); this.armor.torso.push(this.cuirass);
      this.pauldron = [add(shoulderPlate, A.torso), add(shoulderPlate, A.torso)]; this.armor.torso.push(...this.pauldron);
      this.lame = [add(shoulderPlate, A.torso), add(shoulderPlate, A.torso)];
      this.armor.torso.push(...this.lame);
      const cloth = new THREE.PlaneGeometry(1, 1, 16, 12);
      cloth.attributes.position.setUsage(THREE.DynamicDrawUsage);
      this.cape = add(cloth, this.mats.cloak);
      this.cape.name = 'moving-cloak';
      this.cape.frustumCulled = false;
      this.capeDrag = this.capeSide = this.capeTime = 0;
      this.cloak = [{ m: this.cape }];
    }
    if (A.legs) {
      this.cuisse = [add(thighG, A.legs), add(thighG, A.legs)]; this.greave = [add(greaveG, A.legs), add(greaveG, A.legs)]; this.cop = [add(sph, A.legs), add(sph, A.legs)];
      this.armor.legs.push(...this.cuisse, ...this.greave, ...this.cop);
    }
  }

  // a blade's material: steel is the plain default; obsidian is near-black glass; metals and gems use the armour look
  bladeMat(id) {
    this.bladeMats ??= {};
    if (!this.bladeMats[id]) {
      const L = id === 'obsidian' ? { color: '#1d1822', metal: 0.25, rough: 0.1 } : MATERIAL_LOOK[id];
      this.bladeMats[id] = shiny(L.color, { metal: L.metal, rough: L.rough });
    }
    return this.bladeMats[id];
  }
  buildWeapon(w, blade = 'steel', element = 'none') {
    const grp = new THREE.Group(), M = this.mats, tot = w.butt + w.length;
    let B = blade === 'steel' || !blade ? M.steel : this.bladeMat(blade);   // every metal part of the weapon takes the blade material
    const EL = ELEMENT_LOOK[element];
    if (EL && w.look !== 'fist') { B = B.clone(); B.emissive = new THREE.Color(EL.glow); B.emissiveIntensity = EL.base; this.elemMat = B; this.elemLook = EL; }
    const bk = w.gripSpan ? -(w.gripSpan + 0.1) : -0.09;           // back of the handle, in the a-based frame shifted by butt below
    const mk = (geo, m, p, s, r) => { const o = new THREE.Mesh(geo, m); o.position.set(...p); o.scale.set(...s); if (r) o.rotation.set(...r); o.castShadow = true; grp.add(o); return o; };
    const yG = w.butt;                                              // grip sits `butt` above the a end
    const haft = (y0, y1, r = 0.017, m = M.wood) => mk(cyl, m, [0, (y0 + y1) / 2, 0], [r * 1.3, y1 - y0, r * 1.3]);
    // ornate trim for the chunky weapons: a glowing set stone and a hot line along an edge, in the enchant's colour
    // (or a banked ember when the weapon has none)
    const runeCol = EL ? EL.glow : '#000000';
    const glowM = this.runeMat ??= new THREE.MeshStandardMaterial({ color: '#55483a', emissive: new THREE.Color(runeCol), emissiveIntensity: EL ? (EL.rune ?? 0.8) : 0, roughness: 0.55, metalness: 0.45 });
    const gem = (y, z = 0.0, r = 0.018) => mk(sph, glowM, [0, y, z], [r, r, r * 0.7]);
    const edgeLine = (y0, y1, z, wd = 0.004) => mk(box, glowM, [0, (y0 + y1) / 2, z], [wd, y1 - y0, wd * 1.6]);
    const band = (y, r) => { const t = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.22, 6, 16), M.trim); t.position.y = y; t.rotation.x = Math.PI / 2; t.castShadow = true; grp.add(t); return t; };
    const spike = (p, dir, len = 0.05, r = 0.012, m = B) => { const o = mk(cone, m, p, [r, len, r]); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize()); return o; };
    const swept = (pts, depth = 0.016, m = B, y = 0, flip = false) => {   // a flat outline extruded, facing +z (the striking side)
      const sh = new THREE.Shape(); sh.moveTo(...pts[0]); for (const q of pts.slice(1)) sh.lineTo(...q); sh.lineTo(...pts[0]);
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }); g.translate(0, 0, -depth / 2);
      const o = new THREE.Mesh(g, m); o.position.y = y; o.rotation.y = flip ? Math.PI / 2 : -Math.PI / 2; o.castShadow = true; grp.add(o); return o;
    };
    // Stylised, chunky shapes: thick bevelled outlines, a coloured body inside a bright edge, big set stones.
    // fat(pts, depth, m, y, flip, bev): like swept, but a heavy rounded bevel, so a blade reads as a slab with an edge
    const fat = (pts, depth, m, y = 0, flip = false, bev = 0.008) => {
      const sh = new THREE.Shape(); sh.moveTo(...pts[0]); for (const q of pts.slice(1)) sh.lineTo(...q); sh.lineTo(...pts[0]);
      const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: bev, bevelThickness: bev * 0.9, bevelSegments: 2 }); g.translate(0, 0, -depth / 2);
      const o = new THREE.Mesh(g, m); o.position.y = y; o.rotation.y = flip ? Math.PI / 2 : -Math.PI / 2; o.castShadow = true; grp.add(o); return o;
    };
    const sideOf = (pts) => pts.map(([x, y]) => [-x, y]);
    const bodyM = this.weaponBody ??= weather(mat(new THREE.Color(this.team).lerp(new THREE.Color('#5a1410'), 0.4), { rough: 0.55, metal: 0.3 }));
    const goldM = this.weaponGold ??= weather(mat('#b8862e', { metal: 0.85, rough: 0.35 }), true);
    // a broad stylised sword: the blade flares toward a long point, a glowing fuller, wing guard, claw pommel and stones
    const greatBlade = (y0, L, wB, big) => {
      const wM = wB * (big ? 1.5 : 1.35), pts = [[-wB, 0], [wB, 0], [wB * 0.85, L * 0.28], [wM, L * 0.72], [wM * 0.55, L * 0.9], [0, L + 0.03], [-wM * 0.55, L * 0.9], [-wM, L * 0.72], [-wB * 0.85, L * 0.28]];
      fat(pts, big ? 0.016 : 0.012, B, y0, true, big ? 0.009 : 0.007);
      // a raised spine plate and a hot fuller line down the middle
      fat([[-wB * 0.38, 0.02], [wB * 0.38, 0.02], [wB * 0.3, L * 0.7], [0, L * 0.8], [-wB * 0.3, L * 0.7]], (big ? 0.016 : 0.012) + 0.012, bodyM, y0, true, 0.003);
      edgeLine(y0 + 0.03, y0 + L * 0.72, 0, 0.005).position.z = 0;
      const ln = grp.children[grp.children.length - 1]; ln.scale.z = (big ? 0.016 : 0.012) + 0.03;
      // swept wing guard rising toward the blade, a boss and a big stone
      const gw = big ? 0.2 : 0.15;
      fat([[0, -0.03], [gw * 0.55, -0.02], [gw, 0.07], [gw * 0.95, 0.1], [gw * 0.5, 0.03], [0, 0.04]], 0.03, goldM, y0 - 0.02, true, 0.006);
      fat(sideOf([[0, -0.03], [gw * 0.55, -0.02], [gw, 0.07], [gw * 0.95, 0.1], [gw * 0.5, 0.03], [0, 0.04]]), 0.03, goldM, y0 - 0.02, true, 0.006);
      mk(sph, B, [0, y0, 0], [0.042, 0.05, 0.03]); gem(y0, 0.028, big ? 0.026 : 0.02); gem(y0, -0.028, big ? 0.026 : 0.02);
      // grip wrapped in bands, a claw pommel holding a stone
      for (let k = 1; k < 4; k++) band(yG + bk + (y0 - yG - bk) * (k / 4), 0.02);
      const pY = yG + bk - 0.03; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; spike([Math.cos(a) * 0.02, pY + 0.01, Math.sin(a) * 0.02], [Math.cos(a) * 0.5, -1, Math.sin(a) * 0.5], 0.05, 0.009, goldM); }
      gem(pY - 0.01, 0, 0.024).scale.set(0.024, 0.03, 0.024);
    };
    // a big stylised axe head: coloured body, a bright steel crescent edge round it, studs and a spike
    const bigAxe = (y, hl, dbl) => {
      const body = [[0, 0.05], [hl * 0.25, 0.07], [hl * 0.55, hl * 0.42], [hl * 0.68, hl * 0.1], [hl * 0.6, -hl * 0.4], [hl * 0.3, -0.06], [0, -0.05]];
      const edge = [[hl * 0.48, hl * 0.52], [hl * 0.74, hl * 0.62], [hl * 0.86, hl * 0.1], [hl * 0.78, -hl * 0.55], [hl * 0.48, -hl * 0.6], [hl * 0.62, -hl * 0.35], [hl * 0.7, hl * 0.1], [hl * 0.58, hl * 0.4]];
      const one = (flip) => { fat(body, 0.03, bodyM, y, flip, 0.008); fat(edge, 0.016, B, y, flip, 0.007); const st = mk(sph, goldM, [0, y + hl * 0.05, 0], [0.012, 0.012, 0.012]); st.position.z = (flip ? -1 : 1) * hl * 0.32; };
      one(false); if (dbl) one(true);
      else fat([[0, 0.035], [-hl * 0.35, 0.005], [-hl * 0.42, -0.02], [0, -0.035]], 0.02, B, y, false, 0.005);   // back spike
      mk(box, goldM, [0, y, 0], [0.055, 0.15, 0.06]); band(y + 0.08, 0.034); band(y - 0.08, 0.034);
      gem(y, 0.036, 0.018); gem(y, -0.036, 0.018); spike([0, y + 0.1, 0], [0, 1, 0], 0.1, 0.02, B);
    };
    let lashSpec = null;
    // pieces that hang off a live chain end: built in their own group (lash.js turns it along the last span)
    const spikedBall = (R, nS, glow) => { const g = new THREE.Group(), add = (o) => { o.castShadow = true; g.add(o); return o; };
      add(new THREE.Mesh(sph, B)).scale.setScalar(R); add(new THREE.Mesh(sph, B)).scale.set(R * 0.45, R * 0.5, R * 0.45);
      g.children[1].position.y = -R * 0.9;   // the ring where the chain bites
      for (let k = 0; k < nS; k++) { const yv = 1 - 2 * (k + 0.5) / nS, rr = Math.sqrt(1 - yv * yv), a = k * 2.399, dir = new THREE.Vector3(Math.cos(a) * rr, yv, Math.sin(a) * rr);
        const c = add(new THREE.Mesh(cone, B)); c.scale.set(R * 0.18, R * 0.85, R * 0.18); c.position.copy(dir).multiplyScalar(R * 1.25); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); }
      if (glow) for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4, gm = add(new THREE.Mesh(sph, glowM)); gm.scale.setScalar(R * 0.17); gm.position.set(Math.cos(a) * R * 0.98, 0, Math.sin(a) * R * 0.98); }
      g.children.forEach((o) => { o.position.y += R; }); return g; };
    const popper = () => { const g = new THREE.Group(), c = new THREE.Mesh(cone, B); c.scale.set(0.011, 0.06, 0.005); c.position.y = 0.03; c.castShadow = true; g.add(c);
      for (const sx of [-1, 1]) { const b = new THREE.Mesh(cone, B); b.scale.set(0.004, 0.025, 0.004); b.position.set(sx * 0.008, 0.012, 0); b.rotation.z = sx * 2.5; g.add(b); } return g; };
    switch (w.look) {
      case 'fist': break;  // both wraps are worn on the independently moving hand rigs
      case 'curved': case 'falchion': {
        // a single-edged blade that sweeps back: cutlass and sabre are slim, the falchion widens toward a clipped point
        const y0 = yG + 0.16, L = tot - y0, fal = w.look === 'falchion', sab = w.id === 'sabre';
        const wB = fal ? 0.035 : 0.026, wT = fal ? 0.062 : 0.02, bow = sab ? 0.07 : fal ? 0.03 : 0.055;
        const sh = new THREE.Shape(), N = 10, edge = [], back = [];
        for (let i = 0; i <= N; i++) { const t = i / N, x = bow * t * t, wd = wB + (wT - wB) * t; edge.push([x + wd * (1 - 0.15 * t), t * L]); back.push([x - wd * 0.6, t * L]); }
        sh.moveTo(...back[0]); for (const p of edge) sh.lineTo(...p);
        sh.lineTo(bow + (fal ? -0.03 : -0.012), L + (fal ? 0.02 : 0.06));
        for (let i = N; i >= 0; i--) sh.lineTo(...back[i]);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.01, bevelEnabled: true, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }); g.translate(0, 0, -0.005);
        const bl = new THREE.Mesh(g, B); bl.position.set(0, y0, 0); bl.castShadow = true; grp.add(bl);
        haft(yG + bk, y0, 0.016, M.grip); mk(sph, B, [0, yG + bk, 0], [0.026, 0.026, 0.026]);
        mk(box, B, [0, y0, 0], [0.13, 0.022, 0.03]);
        if (w.id === 'cutlass') { const hilt = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 14, Math.PI), B); hilt.position.set(0.0, yG + 0.04, 0); hilt.rotation.z = -Math.PI / 2; hilt.scale.set(1, 1.6, 1); grp.add(hilt); }
        if (sab) { const kn = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.006, 6, 12, Math.PI), B); kn.position.set(-0.035, yG + 0.03, 0); kn.rotation.z = Math.PI / 2; kn.scale.set(1, 1.8, 1); grp.add(kn); }
        break; }
      case 'rapier': {
        // a long narrow thrusting blade, a cup guard and swept quillons
        const y0 = yG + 0.14;
        haft(yG + bk, y0, 0.014, M.grip); mk(sph, B, [0, yG + bk, 0], [0.028, 0.03, 0.028]);
        mk(box, B, [0, y0 + (tot - y0) / 2, 0], [0.018, tot - y0, 0.008]); mk(cone, B, [0, tot + 0.02, 0], [0.009, 0.04, 0.004]);
        const cup = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), B); cup.position.set(0, y0 + 0.012, 0); cup.rotation.x = Math.PI; cup.castShadow = true; grp.add(cup);
        mk(cyl, B, [0, y0 + 0.02, 0], [0.006, 0.24, 0.006], [0, 0, Math.PI / 2]);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.005, 6, 14, Math.PI * 1.2), B); ring.position.set(0, yG + 0.06, 0); ring.rotation.y = Math.PI / 2; grp.add(ring);
        break; }
      case 'blade': { const y0 = yG + 0.16; haft(yG + bk, y0, 0.018, M.grip); greatBlade(y0, tot - y0 - 0.03, w.id === 'dagger' ? 0.032 : w.hands === 2 ? 0.05 : 0.042, w.hands === 2); break; }
      case 'axe': {
        const big = w.hands === 2;
        haft(yG + bk, tot, big ? 0.022 : 0.019); band(yG + 0.06, 0.024); if (big) band(yG + bk + 0.04, 0.024);
        const hl = big ? 0.42 : w.id === 'hatchet' ? 0.24 : 0.32;
        bigAxe(tot - (big ? 0.2 : 0.13), hl, big);
        break; }
      case 'mace': {
        const big = w.hands === 2;
        haft(yG + bk, tot, big ? 0.021 : 0.018);
        if (big) mk(cyl, B, [0, tot - 0.1, 0], [0.085, 0.3, 0.085], [Math.PI / 2, 0, 0]);
        else { mk(sph, B, [0, tot - 0.05, 0], [0.065, 0.075, 0.065]); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; mk(box, B, [Math.cos(a) * 0.07, tot - 0.05, Math.sin(a) * 0.07], [0.04, 0.09, 0.012], [0, -a, 0]); } }
        break; }
      case 'staff': haft(0, tot, 0.022, M.wood); mk(cyl, B, [0, 0.04, 0], [0.032, 0.08, 0.032]); mk(cyl, B, [0, tot - 0.04, 0], [0.032, 0.08, 0.032]); mk(cyl, M.trim, [0, yG + 0.2, 0], [0.026, 0.06, 0.026]); break;
      case 'spear': { haft(yG + bk - 0.1 + -0.3, tot - 0.18); mk(cone, B, [0, tot - 0.1, 0], [0.034, 0.24, 0.011]); mk(box, M.trim, [0, tot - 0.22, 0], [0.038, 0.05, 0.038]); break; }
      case 'halberd': {
        haft(-0.0, tot - 0.12, 0.021);
        mk(cone, B, [0, tot + 0.0, 0], [0.026, 0.3, 0.012]);
        bigAxe(tot - 0.26, 0.3, false);
        break; }
      case 'club': case 'greatclub': {
        // a root-knotted cudgel thickening to its end; the greatclub is a whole bough bound in iron and nails
        const big = w.look === 'greatclub', rT = big ? 0.075 : 0.045, y0 = yG + bk;
        const g = new THREE.CylinderGeometry(rT, big ? 0.026 : 0.02, tot - y0, 9, 4); const pa = g.attributes.position;
        for (let i = 0; i < pa.count; i++) { const k = 1 + 0.12 * Math.sin(pa.getY(i) * 31 + pa.getX(i) * 40); pa.setX(i, pa.getX(i) * k); pa.setZ(i, pa.getZ(i) * k); }
        g.computeVertexNormals(); const log = new THREE.Mesh(g, M.wood); log.position.y = (tot + y0) / 2; log.castShadow = true; grp.add(log);
        for (let i = 0; i < (big ? 9 : 4); i++) mk(sph, M.wood, [Math.cos(i * 2.4) * rT * 0.8, tot - 0.05 - i * (big ? 0.07 : 0.06), Math.sin(i * 2.4) * rT * 0.8], [rT * 0.35, rT * 0.45, rT * 0.35]);
        if (big) { band(tot - 0.32, 0.068); band(tot - 0.08, 0.08); for (let i = 0; i < 10; i++) { const a = i * 1.9, yy = tot - 0.04 - (i % 5) * 0.06; spike([Math.cos(a) * 0.075, yy, Math.sin(a) * 0.075], [Math.cos(a), 0.15, Math.sin(a)], 0.06, 0.009, M.steel); } }
        else for (let i = 0; i < 6; i++) { const a = i * 2.2; spike([Math.cos(a) * 0.045, tot - 0.05 - (i % 3) * 0.05, Math.sin(a) * 0.045], [Math.cos(a), 0, Math.sin(a)], 0.035, 0.007, M.steel); }
        break; }
      case 'hammer': {
        // a squared head on an iron-strapped haft; the war hammer has a rune-cut face, a back spike and a top spike
        const war = w.id === 'warhammer', hs = war ? 0.075 : 0.05;
        haft(yG + bk, tot, war ? 0.018 : 0.015); band(yG + 0.06, 0.02);
        mk(box, B, [0, tot - hs * 0.6, 0], [hs * 1.1, hs * 1.2, hs * 2.8]);
        mk(box, B, [0, tot - hs * 0.6, hs * 1.5], [hs * 1.35, hs * 1.4, hs * 0.35]);
        if (war) { gem(tot - hs * 0.6, hs * 1.7, 0.016); spike([0, tot - hs * 0.6, -hs * 1.4], [0, 0, -1], 0.1, 0.018); spike([0, tot + 0.01, 0], [0, 1, 0], 0.07, 0.016); edgeLine(tot - hs * 1.2, tot, hs * 1.72, 0.003); }
        else spike([0, tot - hs * 0.6, -hs * 1.4], [0.0, 0.3, -1], 0.05, 0.02, B);
        break; }
      case 'pick': {
        // a long down-curved crow's beak on one side of the head, a hammer stub on the other
        haft(yG + bk, tot + 0.02, 0.017); band(tot - 0.1, 0.022);
        mk(box, B, [0, tot - 0.03, 0], [0.04, 0.07, 0.07]);
        swept([[0, 0.025], [0.2, -0.01], [0.26, -0.07], [0.19, -0.03], [0, -0.025]], 0.02, B, tot - 0.03);
        mk(box, B, [0, tot - 0.03, -0.06], [0.045, 0.05, 0.06]); gem(tot - 0.03, 0.04, 0.012);
        break; }
      case 'morningstar': {
        // a spiked iron ball on a banded haft, a ring of glowing studs round its waist
        haft(yG + bk, tot - 0.06, 0.019); band(tot - 0.13, 0.026); band(yG + 0.05, 0.022);
        const R = 0.07; mk(sph, B, [0, tot - 0.04, 0], [R, R, R]);
        const n = 14; for (let i = 0; i < n; i++) { const yv = 1 - 2 * (i + 0.5) / n, rr = Math.sqrt(1 - yv * yv), a = i * 2.399; spike([Math.cos(a) * rr * R, tot - 0.04 + yv * R, Math.sin(a) * rr * R], [Math.cos(a) * rr, yv, Math.sin(a) * rr], 0.06, 0.013); }
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; mk(sph, glowM, [Math.cos(a) * R * 0.98, tot - 0.04, Math.sin(a) * R * 0.98], [0.012, 0.012, 0.012]); }
        break; }
      case 'flail': {
        // short banded haft; the chain and the spiked ball are a live chain (lash.js) that swings, hangs and drags
        const hEnd = yG + 0.32; haft(yG + bk, hEnd, 0.018); band(hEnd, 0.022); mk(sph, B, [0, hEnd + 0.02, 0], [0.025, 0.025, 0.025]);
        lashSpec = { from: hEnd + 0.03, chain: true, n: 9, heavy: 1.4, end: spikedBall(0.065, 12, true) };
        break; }
      case 'sickle': {
        // a hooked crescent turning toward the striking side, edge on the inside of the curve
        haft(yG + bk, yG + 0.14, 0.017, M.grip); band(yG + 0.15, 0.019);
        const arc = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 5, 22, Math.PI * 1.1), B);
        arc.scale.set(1, 1, 0.35); arc.position.set(0, yG + 0.16, 0.15); arc.rotation.y = Math.PI / 2; arc.rotation.x = 0; arc.rotation.z = -0.1; arc.castShadow = true; grp.add(arc);
        const ed = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.003, 4, 22, Math.PI * 1.05), glowM); ed.position.copy(arc.position); ed.rotation.copy(arc.rotation); grp.add(ed);
        break; }
      case 'greatsword': {
        // a broad two-hand blade with a dark fuller, a hot rune line down the edge, a swept horned guard and a set stone
        const y0 = yG + 0.22, L = tot - y0;
        haft(yG + bk, y0, 0.019, M.grip); mk(sph, B, [0, yG + bk - 0.02, 0], [0.04, 0.05, 0.04]); gem(yG + bk - 0.02, 0.034, 0.015);
        greatBlade(y0, L - 0.03, 0.06, true);
        break; }
      case 'scimitar': {
        // a deep crescent blade that widens toward the tip, a curled guard and a hot line on the edge
        const y0 = yG + 0.15, L = tot - y0, N = 12, edge = [], back = [];
        for (let i = 0; i <= N; i++) { const t = i / N, x = 0.13 * t * t, wd = 0.026 + 0.03 * Math.sin(t * Math.PI * 0.85); edge.push([x + wd, t * L]); back.push([x - wd * 0.4, t * L]); }
        const pts = [back[0], ...edge, [0.13 + 0.01, L + 0.03], ...back.slice().reverse()];
        const bl = swept(pts.map(([a, b]) => [b * 0 + a, b]), 0.009, B, y0, true); bl.rotation.y = 0;
        haft(yG + bk, y0, 0.016, M.grip); mk(sph, B, [0, yG + bk, 0], [0.028, 0.028, 0.028]);
        mk(box, B, [0, y0, 0], [0.16, 0.022, 0.03]); spike([0.08, y0, 0], [0.3, -1, 0], 0.05, 0.01); spike([-0.08, y0, 0], [-0.3, 1, 0], 0.05, 0.01);
        gem(y0, 0.02, 0.013);
        break; }
      case 'scythe': {
        // a long snath with a second hand-grip, and a great hooked blade set square across its head, sweeping forward
        // (toward the striking side) and down to a point: the edge runs along the inside of the curve
        haft(0, tot - 0.02, 0.02); band(tot - 0.06, 0.026); band(0.04, 0.023);
        mk(cyl, M.grip ?? M.wood, [0, yG + 0.42, 0.05], [0.014, 0.12, 0.014]).rotation.x = Math.PI / 2;   // the snath's second handle
        mk(sph, B, [0, tot - 0.01, 0], [0.03, 0.03, 0.03]);
        const bl = swept([[-0.02, 0.05], [0.18, 0.1], [0.38, 0.1], [0.56, 0.05], [0.7, -0.07], [0.74, -0.16], [0.6, -0.04], [0.4, 0.0], [0.2, 0.0], [-0.02, -0.03]], 0.012, B, tot - 0.08);
        const ed = swept([[0.2, 0.0], [0.4, 0.0], [0.6, -0.04], [0.74, -0.16], [0.6, -0.025], [0.4, 0.014], [0.2, 0.014]], 0.004, glowM, tot - 0.08);
        ed.scale.z = 1.2; spike([0, tot - 0.06, -0.04], [0, 0.2, -1], 0.07, 0.012);
        break; }
      case 'glaive': {
        // a long haft under a great single-edged crescent blade, a back hook and a gem where blade meets socket
        haft(0, tot - 0.38, 0.021); band(tot - 0.4, 0.028); band(0.05, 0.024);
        swept([[-0.02, 0], [0.06, 0.04], [0.12, 0.2], [0.09, 0.38], [0.0, 0.46], [0.02, 0.28], [-0.03, 0.1]], 0.016, B, tot - 0.44);
        spike([0, tot - 0.38, -0.04], [0, -0.5, -1], 0.1, 0.014);
        gem(tot - 0.4, 0.035, 0.018); edgeLine(tot - 0.36, tot - 0.08, 0.1, 0.0035);
        break; }
      case 'battleaxe': {
        // a one-hand double bit with ridged cheeks, a top spike and a rune stone in the socket
        haft(yG + bk, tot, 0.018); band(yG + 0.05, 0.021);
        bigAxe(tot - 0.16, 0.34, true);
        break; }
      case 'trident': {
        // three barbed prongs off a crossbar, the middle one longest
        haft(yG + bk - 0.4, tot - 0.24, 0.018); band(tot - 0.26, 0.024);
        mk(box, B, [0, tot - 0.22, 0], [0.16, 0.026, 0.03]);
        for (const [x, l] of [[-0.07, 0.17], [0, 0.24], [0.07, 0.17]]) { mk(cyl, B, [x, tot - 0.22 + l / 2, 0], [0.008, l, 0.008]); mk(cone, B, [x, tot - 0.22 + l + 0.025, 0], [0.016, 0.05, 0.008]); spike([x + (x < 0 ? -0.01 : 0.01), tot - 0.22 + l - 0.03, 0], [x < 0 ? -0.5 : 0.5, -1, 0], 0.03, 0.006); }
        gem(tot - 0.22, 0.02, 0.014);
        break; }
      case 'whip': case 'chainwhip': {
        // a wrapped grip with a weighted pommel; the lash is a live rope (lash.js) from the grip to the sim's tip:
        // braided hide with iron-studded bands and a barbed popper, or (chainwhip) iron links ending in a spiked weight
        const chain = w.look === 'chainwhip';
        haft(yG + bk, yG + 0.16, chain ? 0.02 : 0.018, M.grip); band(yG + 0.17, 0.021); band(yG + bk + 0.02, 0.02);
        mk(sph, B, [0, yG + bk - 0.012, 0], [0.027, 0.03, 0.027]);
        if (chain) { gem(yG + bk - 0.012, 0.024, 0.011); mk(box, B, [0, yG + 0.165, 0], [0.09, 0.016, 0.026]); spike([0.05, yG + 0.165, 0], [1, 0.6, 0], 0.03, 0.007); spike([-0.05, yG + 0.165, 0], [-1, 0.6, 0], 0.03, 0.007); }
        lashSpec = chain ? { from: yG + 0.19, chain: true, n: 24, heavy: 0.5, end: spikedBall(0.042, 10, false) }
          : { from: yG + 0.19, chain: false, n: 26, heavy: 0, end: popper() };
        break; }
      case 'pike': case 'handlance': {
        // a long ash pole (the pike) or a shorter one-hand lance, a leaf head, steel langets and a rondel
        const pk = w.look === 'pike', hl = pk ? 0.2 : 0.26;
        haft(yG + bk - (pk ? 0.2 : 0.3), tot - hl, pk ? 0.019 : 0.017);
        swept([[0, 0], [0.034, hl * 0.35], [0, hl + 0.02], [-0.034, hl * 0.35]], 0.012, B, tot - hl, true);
        mk(box, B, [0, tot - hl - 0.12, 0], [0.012, 0.24, 0.042]); band(tot - hl - 0.02, 0.024);
        if (!pk) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 16), B); r.position.y = yG + 0.12; grp.add(r); gem(tot - hl * 0.6, 0.008, 0.01); }
        else edgeLine(tot - hl * 0.8, tot - 0.04, 0.0, 0.003);
        break; }
      default: haft(0, tot);
    }
    this.lash?.dispose(); this.lash = null;
    if (lashSpec) {
      this.lashGrp ??= (() => { const g = new THREE.Group(); g.name = 'lash'; this.g.add(g); return g; })();
      const len = tot - lashSpec.from, chain = lashSpec.chain;
      const linkGeo = Lash.linkGeo ??= new THREE.TorusGeometry(0.42, 0.13, 5, 10);
      const seg = (i, n) => {
        const t = i / (n - 1);
        if (chain) { const m = new THREE.Mesh(linkGeo, B); m.scale.set(0.034, 1, 0.034); m.userData = { twist: true, over: 1.5 }; return m; }
        const r = 0.0125 * (1 - t * 0.72), stud = i % 5 === 4 && t < 0.8, m = new THREE.Mesh(cyl, B);
        m.scale.set(stud ? r * 1.35 : r, 1, stud ? r * 1.35 : r); m.userData = { over: 1.08 }; return m;
      };
      this.lash = new Lash({ parent: this.lashGrp, n: lashSpec.n, length: len, seg, end: lashSpec.end, heavy: lashSpec.heavy });
      this.lashFrom = lashSpec.from;
    }
    if (EL && w.look !== 'fist') {
      // embers or frost motes ride the striking end of the weapon
      const n = 26, y0 = ['blade', 'curved', 'falchion', 'rapier', 'greatsword', 'scimitar', 'whip'].includes(w.look) ? yG + 0.18 : Math.max(yG, tot - 0.35);
      const pos = new Float32Array(n * 3), seed = new Float32Array(n);
      for (let i = 0; i < n; i++) seed[i] = Math.random();
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pm = new THREE.PointsMaterial({ color: EL.mote, size: EL.size, map: SPARK, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
      this.motes = new THREE.Points(geo, pm); this.motes.frustumCulled = false; (this.lash ? this.lashGrp : grp).add(this.motes);
      this.moteSpan = [y0, tot]; this.moteSeed = seed;
    }
    this.weaponGrp = grp; this.g.add(grp);
    // the swing trail: a ribbon between the striking end and the tip, over the last few frames, fading behind
    if (!this.trail && w.look !== 'fist') {
      const N = this.TRAIL_N = 12, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      const idx = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } geo.setIndex(idx);
      this.trail = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      this.trail.frustumCulled = false; this.g.add(this.trail);
      this.trailHist = []; this.trailCol = new THREE.Color(EL ? EL.mote : '#ffe6c8');
    }
  }

  buildShield(sh, ins, facing = 'wood') {
    if (!sh || sh.radius === 0) { this.shieldGrp = null; return; }
    const R = sh.radius, grp = new THREE.Group();
    const materialId = facing === 'wood' || facing === 'steel' || (facing !== 'leather' && MATERIAL_LOOK[facing]) ? facing : 'wood';
    const timber = materialId === 'wood' || materialId === 'briar';
    const L = materialId === 'wood' ? { color:'#a07245', rough:.84, metal:0 }
      : materialId === 'steel' ? { color:'#b6c2ce', rough:.25, metal:.9 } : MATERIAL_LOOK[materialId];
    const color = new THREE.Color(L.color);
    if (SOULS) color.lerp(new THREE.Color(timber ? '#564632' : '#66635e'), timber ? .36 : .47);
    const faceMat = new THREE.MeshPhysicalMaterial({
      map: shieldTexture(ins.id, sh.look === 'tower' || sh.look === 'heater' ? 'heater' : 'round', materialId),
      color, roughness: SOULS ? Math.max(.43, L.rough) : L.rough, metalness: L.metal, clearcoat: timber ? 0 : SOULS ? .12 : .58,
      emissive: L.emissive ?? '#000000', envMapIntensity: timber ? .55 : 1.3,
    });
    faceMat.userData.shieldMaterial = materialId;
    if (timber) { faceMat.bumpMap = faceMat.map; faceMat.bumpScale = .009; }
    // Wood gets separate iron hardware; a metal or gem shield keeps its own facing on the edges.
    const rimMat = timber ? this.mats.steel.clone() : materialId === 'steel' ? new THREE.MeshPhysicalMaterial({
      color: L.color, roughness: L.rough, metalness: L.metal,
    }) : this.classicArmorMaterial(materialId);
    this.shieldPaint = [faceMat, rimMat].map(m=>[m,m.color.clone()]);
    let body;
    if (sh.look === 'tower') {
      // knee to crown: a tall rounded-top body shield, centred on the pose
      // drawn from just above the knee to the crown: a little narrower and shorter than its collider disc
      // (the hitbox stays the full radius R; only the look is trimmed)
      // a plain iron rectangle with small rounded corners: square top, reinforced edges
      const W = R * 0.46, lo = -R * 0.78, hi = R * 0.96, mid = (hi + lo) / 2, c = 0.04, s = new THREE.Shape();
      if(sh.id==='pavise'){
        s.moveTo(0,lo-.04);s.quadraticCurveTo(W*.73,lo+.02,W,lo+.17);s.lineTo(W,hi-.12);
        s.quadraticCurveTo(W*.46,hi-.005,0,hi+.055);s.quadraticCurveTo(-W*.46,hi-.005,-W,hi-.12);
        s.lineTo(-W,lo+.17);s.quadraticCurveTo(-W*.73,lo+.02,0,lo-.04);
      }else{
        s.moveTo(-W+c,lo);s.lineTo(W-c,lo);s.quadraticCurveTo(W,lo,W,lo+c);s.lineTo(W,hi-c);s.quadraticCurveTo(W,hi,W-c,hi);
        s.lineTo(-W+c,hi);s.quadraticCurveTo(-W,hi,-W,hi-c);s.lineTo(-W,lo+c);s.quadraticCurveTo(-W,lo,-W+c,lo);
      }
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
      // Fit the material texture to the tall shield face.
      const t = faceMat.map; t.repeat.set(1 / (2 * W), 1 / (hi - lo)); t.offset.set(0.5, -lo / (hi - lo)); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      body = new THREE.Mesh(g, [faceMat, rimMat]); body.position.set(0, mid, -0.025);
      const outline = s.getPoints(12);
      outline.pop();
      const binding = new THREE.CatmullRomCurve3(outline.map(p => new THREE.Vector3(p.x, p.y + mid, .028)), true);
      const edging = new THREE.Mesh(new THREE.TubeGeometry(binding, 120, .009, 6, true), rimMat);
      edging.castShadow = true;
      grp.add(edging);
      // Bind both faces so the shield reads from either corner of the spectator camera.
      const braces = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), rimMat, 4);
      const rivets = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 5), rimMat, 12);
      const fitting = new THREE.Object3D();
      let band = 0, stud = 0;
      for (const side of [-1, 1]) {
        for (const y of [lo + .18, hi - .18]) {
          fitting.position.set(0, y + mid, side * .037);
          fitting.scale.set(W * 1.91, .034, .016);
          fitting.updateMatrix();
          braces.setMatrixAt(band++, fitting.matrix);
          for (const x of [-.85, 0, .85]) {
            fitting.position.set(x * W, y + mid, side * .048);
            fitting.scale.set(.012, .012, .008);
            fitting.updateMatrix();
            rivets.setMatrixAt(stud++, fitting.matrix);
          }
        }
      }
      braces.castShadow = true;
      grp.add(braces, rivets);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), rimMat);
      boss.position.set(0, mid, .035);
      boss.scale.set(W * .28, W * .39, .056);
      grp.add(boss);
      // The forearm brace and handgrip stand away from the boards on their own leather loops.
      for (const x of [-W * .46, W * .29]) {
        const path = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x, mid - .077, -.037),
          new THREE.Vector3(x, mid - .044, -.091),
          new THREE.Vector3(x, mid + .044, -.091),
          new THREE.Vector3(x, mid + .077, -.037),
        ]);
        const strap = new THREE.Mesh(new THREE.TubeGeometry(path, 10, .014, 6), this.mats.grip);
        strap.scale.set(1, 1, .9);
        grp.add(strap);
      }
    } else if (sh.look === 'heater') {
      const s = new THREE.Shape();
      if(sh.id==='kite'){
        s.moveTo(0,R*1.08);s.quadraticCurveTo(R*.9,R*1.01,R*.83,R*.43);
        s.quadraticCurveTo(R*.67,-R*.56,0,-R*1.42);s.quadraticCurveTo(-R*.67,-R*.56,-R*.83,R*.43);
        s.quadraticCurveTo(-R*.9,R*1.01,0,R*1.08);
      }else{
        s.moveTo(-R,R*.85);s.lineTo(R,R*.85);s.lineTo(R,0);s.quadraticCurveTo(R*.9,-R*.95,0,-R*1.25);s.quadraticCurveTo(-R*.9,-R*.95,-R,0);s.lineTo(-R,R*.85);
      }
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1 });
      const t = faceMat.map; t.repeat.set(1 / (2 * R), 1 / (2 * R)); t.offset.set(0.5, 0.5); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      body = new THREE.Mesh(g, [faceMat, rimMat]); body.position.z = -0.02;
    } else {
      const g = new THREE.CylinderGeometry(R, R, 0.045, 40, 1); g.rotateX(Math.PI / 2);
      body = new THREE.Mesh(g, [rimMat, faceMat, rimMat]);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.016, 8, 40), rimMat); rim.position.z = 0.0; grp.add(rim);
      const boss = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.045, R * 0.2), 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), rimMat); boss.rotation.x = Math.PI / 2; boss.position.z = 0.022; grp.add(boss);
    }
    body.castShadow = true; grp.add(body); this.shieldBody = body; this.shieldGrp = grp; this.g.add(grp);
    this.shieldFlash = new THREE.Mesh(new THREE.CircleGeometry(R * 1.05, 32), new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.shieldFlash.position.z = 0.04; grp.add(this.shieldFlash);
  }

  flash(color, dur = 0.2) { this.flashT = dur; this.flashDur = dur; this.flashColor.set(color); }
  pulseShield() { this.pulse = 1; }

  drapeCape(J, fwd, down, snap, dt) {
    const position = this.cape.geometry.attributes.position;
    const uv = this.cape.geometry.attributes.uv;
    const left = J.shoulderL, right = J.shoulderR;
    const span = right.map((x, i) => x - left[i]);
    const cross = new THREE.Vector3().fromArray(span).normalize();
    const spine = new THREE.Vector3().fromArray(J.pelvis).sub(new THREE.Vector3().fromArray(J.neck)).normalize();
    if (!down) spine.multiplyScalar(.42).addScaledVector(Y, -.58).normalize();
    const [vx, , vz] = snap.vel ?? [0, 0, 0];
    const release = snap.action?.phase === 'active';
    const carry = Math.max(0, vx * fwd.x + vz * fwd.z);
    const slip = vx * cross.x + vz * cross.z;
    this.capeDrag = THREE.MathUtils.damp(this.capeDrag, Math.min(.30, carry * .07 + (release ? .11 : 0)), 9, dt);
    this.capeSide = THREE.MathUtils.damp(this.capeSide, THREE.MathUtils.clamp(-slip * .06, -.15, .15), 8, dt);
    this.capeTime += dt * (2.2 + Math.min(2.3, carry * .8 + (release ? 1.7 : 0)));
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i), v = 1 - uv.getY(i);
      const arch = .5 - Math.cos(Math.PI * u) * .45;
      const length = .62 + .054 * Math.sin(u * 8.6) + .026 * Math.sin(u * 25);
      const side = (u - .5) * .14 * v + this.capeSide * v * v;
      const fold = Math.sin(u * 24 + v * 4.6 + this.capeTime) * (.012 + v * .021);
      const back = .103 + .065 * v + this.capeDrag * v * v + fold * v;
      position.setXYZ(i, left[0] + span[0] * arch + spine.x * length * v - fwd.x * back + cross.x * side,
        Math.max(.035, left[1] + span[1] * arch + .007 + spine.y * length * v),
        left[2] + span[2] * arch + spine.z * length * v - fwd.z * back + cross.z * side);
    }
    position.needsUpdate = true;
    this.cape.geometry.computeVertexNormals();
  }

  // pose: { joints, weapon, shield } already interpolated, world space. snap: sim snapshot of this fighter. t: seconds.
  apply(pose, snap, time, dt, motionDt = dt) {
    RW = this.anc?.body?.w ?? 1;
    // A ragdoll pose (pose.rag) brings its own trunk and head frames; otherwise both follow the sim's yaw.
    const J = pose.joints, fwd = pose.fwd ? _f.fromArray(pose.fwd).clone() : _f.set(Math.sin(snap.yaw), 0, Math.cos(snap.yaw)).clone();
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const fallen = snap.state === 'down' || snap.state === 'dead', down = fallen && !pose.rag;
    const hq = new THREE.Quaternion();
    if (pose.headUp) {
      const up = new THREE.Vector3().fromArray(pose.headUp), f = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize();
      _m.makeBasis(new THREE.Vector3().crossVectors(up, f), up, f); hq.setFromRotationMatrix(_m);
    } else hq.setFromAxisAngle(Y, snap.yaw);
    if (SOULS && !fallen && !pose.rag) {
      const action = snap.action;
      const preparing = action?.phase === 'windup';
      const phase = preparing ? THREE.MathUtils.clamp(action.t / action.dur, 0, 1) : 0;
      const dip = action?.kind === 'shoot' ? -.12 : preparing ? .09 : 0;
      this.headTilt = THREE.MathUtils.damp(this.headTilt, dip * phase, 17, dt);
      hq.multiply(new THREE.Quaternion().setFromAxisAngle(HEAD_RIGHT, this.headTilt));
    } else this.headTilt = 0;
    // torso
    const wBase = J.pelvis, wTop = lerp(J.pelvis, J.neck, 0.5), cTop = lerp(J.neck, J.chest, 0.3);
    place(this.waist, [wBase[0], wBase[1] - 0.04, wBase[2]], wTop, 0.155, 0.12, fwd);
    place(this.chest, wTop, [cTop[0], cTop[1] + 0.02, cTop[2]], 0.195, 0.135, fwd);
    place(this.neck, J.neck, J.head, 0.05);
    dot3(this.head, J.head, 0.113); this.head.scale.set(0.108, 0.125, 0.12); this.head.quaternion.copy(hq);
    const bp = lerp(J.pelvis, J.neck, 0.12); place(this.belt, [bp[0], bp[1], bp[2]], [bp[0], bp[1] + 0.07, bp[2]], 0.175, 0.14, fwd);
    for (const [fl, k] of [[this.flapF, 1], [this.flapB, -1]]) {
      const o = (0.135 * RW) * k, top = [bp[0] + fwd.x * o, bp[1] + 0.02, bp[2] + fwd.z * o];
      // hangs along the trunk (pelvis away from neck), so it lies right on a fallen body too
      const dn = [J.pelvis[0] - J.neck[0], J.pelvis[1] - J.neck[1], J.pelvis[2] - J.neck[2]], dl = Math.hypot(...dn) || 1;
      place(fl, top, [top[0] + dn[0] / dl * 0.24 + fwd.x * 0.03 * k, top[1] + dn[1] / dl * 0.24, top[2] + dn[2] / dl * 0.24 + fwd.z * 0.03 * k], 0.15, 0.012, fwd);
    }
    const weapon = WEAPONS[this.loadout.weapon], armAction = snap.action?.kind;
    const armed = weapon && !['unarmed', 'knuckles'].includes(weapon.id) && !pose.rag;
    const shaft = armed ? pose.weapon.b.map((v, k) => v - pose.weapon.a[k]) : null;
    const gripL = armed && !pose.flask && (weapon.hands === 2 || snap.shieldBroken) &&
      !['grapple', 'shove', 'punch', 'shoot', 'drink'].includes(armAction) && snap.state !== 'clinch';
    for (const s of ['L', 'R']) {
      place(this[`uarm${s}`], J[`shoulder${s}`], J[`elbow${s}`], 0.06); place(this[`farm${s}`], J[`elbow${s}`], J[`hand${s}`], 0.047);
      const holdsWeapon = !!shaft && (s === 'R' || gripL);
      const open = armAction === 'grapple' || armAction === 'shove';
      const wrapped = ['unarmed','knuckles'].includes(this.loadout.weapon);
      const curled = pose.rag ? .32 : holdsWeapon ? .93 : open ? .22 : wrapped ? .87 : s === 'L' && (pose.flask || pose.shield) ? .82 : .66;
      poseHand(this[`hand${s}`], J[`hand${s}`], J[`elbow${s}`], fwd, holdsWeapon ? shaft : null, curled, dt);
      dot3(this[`shoulder${s}`], J[`shoulder${s}`], 0.07);
      place(this[`thigh${s}`], J[`hip${s}`], J[`knee${s}`], 0.085); place(this[`shin${s}`], J[`knee${s}`], J[`ankle${s}`], 0.06);
      dot3(this[`knee${s}`], J[`knee${s}`], 0.068);
      const an = J[`ankle${s}`], toe = [an[0] + fwd.x * 0.2, 0.04, an[2] + fwd.z * 0.2];
      place(this[`foot${s}`], [an[0] - fwd.x * 0.04, 0.045, an[2] - fwd.z * 0.04], toe, 0.085, 0.07, new THREE.Vector3(0, 1, 0).cross(fwd).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(-1).add(new THREE.Vector3(0.0001, 0, 0)));
      this[`foot${s}`].scale.set(0.108, 0.25, 0.078); this[`foot${s}`].quaternion.setFromAxisAngle(Y, snap.yaw); this[`foot${s}`].quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
      this[`foot${s}`].position.set(an[0] + fwd.x * 0.07, Math.max(an[1], 0.04), an[2] + fwd.z * 0.07);
      if (pose.rag) {
        // limp foot: square to the shin, toes the way the body faces
        const shin = new THREE.Vector3().fromArray(an).sub(new THREE.Vector3().fromArray(J[`knee${s}`])).normalize(), up = shin.clone().negate();
        const toe = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize();
        _m.makeBasis(new THREE.Vector3().crossVectors(up, toe), toe, up.clone().negate()); this[`foot${s}`].quaternion.setFromRotationMatrix(_m);
        this[`foot${s}`].position.set(an[0] + toe.x * 0.07, Math.max(an[1] + toe.y * 0.07, 0.04), an[2] + toe.z * 0.07);
      }
    }
    // hair or helm
    // a broken helm is gone: the bare head, hair and face show again
    // the sculpted head is smaller than the old ellipsoid: hair, helm and face bits shrink to fit it
    const hf = this.human?.ready ? HEAD_FIT.map((v) => v * headScale(RW)) : null;
    if (this.human) {
      const on = this.human.ready; this.human.group.visible = on;
      if (on) { for (const o of this.humanHides) o.visible = false; this.human.apply(J, fwd, hq, RW, !!pose.rag); }
      // once the body is in, its fitted shells take over from the capsule cuirass and leg plates
      if (modernArmor && on && !this._shells) {
        this._shells = true;
        const swap = (slot, old) => {
          const m = this.armorMats[slot]; if (!m) return; const sh = this.human.shell(slot, m); if (!sh) return;
          m.side = THREE.DoubleSide;
          for (const o of old) o.visible = false;
          this.armor[slot] = [...this.armor[slot].filter((o) => !old.includes(o)), sh];
        };
        if (this.cuirass) swap('torso', [this.cuirass]);
        if (this.cuisse) swap('legs', [...this.cuisse, ...this.greave]);
        // look=souls: the arms are plated too, in the cuirass's metal, and leave with it when the torso armour breaks
        if (SOULS && this.cuirass && this.armorMats.torso) {
          const sh = this.human.shell('arms', this.armorMats.torso); if (sh) this.armor.torso.push(sh);
          // and the hands go into dark leather gauntlets
          for (const h of [this.handL, this.handR]) if (h?.isMesh) h.material = this.mats.boot;
        }
      }
    }
    const helmOn = !!this.helm && !this.helmetShattered && (snap.armorCondition?.head ?? 1) > 0.001;
    if (this.helm && helmOn !== this._helmOn) { this._helmOn = helmOn; for (const o of this.helmHides ?? []) o.visible = !helmOn; }
    const enclosed = helmOn && this.helmClosed;
    this.human?.coverHead(enclosed);
    this.head.visible = !enclosed && !this.human?.ready;
    const bare = !helmOn;
    const hqv = (x, y, z) => (hf ? new THREE.Vector3(x * hf[0], y * hf[1], z * hf[2]) : new THREE.Vector3(x, y, z)).applyQuaternion(hq).add(new THREE.Vector3().fromArray(J.head));
    const placeParts = (list, on) => { for (const q of list ?? []) { q.m.visible = on; if (!on) continue; q.m.position.copy(hqv(...q.pos)); q.m.scale.set(...q.sc); if (hf) q.m.scale.multiply(new THREE.Vector3(...hf)); q.m.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...q.rot))); } };
    placeParts(this.hairParts, bare && this.hairStyle !== 'bald'); placeParts(this.faceHairParts, !(helmOn && this.helmClosed)); placeParts(this.markParts, !(helmOn && this.helmClosed));
    if (this.hairStyle === 'bald') { this.hair.visible = false; } else
    this.hair.visible = bare; if (bare) { this.hair.position.set(J.head[0], J.head[1] + 0.006, J.head[2]); this.hair.scale.set(0.126, 0.141, 0.137); if (hf) this.hair.scale.multiply(new THREE.Vector3(...hf)); this.hair.quaternion.copy(hq); }
    if (this.helm) this.helm.visible = helmOn;
    if (helmOn) { this.helm.position.fromArray(J.head); this.helm.quaternion.copy(hq); this.helm.position.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(hq), 0.004); if (hf) this.helm.scale.set(...hf); }
    // face + ancestry bits, in the head's local frame
    const loc = hqv;
    this.ears.forEach((e, i) => {
      e.visible = !enclosed && !(hf && this.anc.look.ears === 'round');
      if (!e.visible) return;
      const s = i ? 1 : -1, long = this.anc.look.ears === 'long', round = this.anc.look.ears === 'round';
      e.position.copy(loc(s * 0.112, 0.02, -0.005)); e.quaternion.copy(hq);
      if (round) e.scale.set(0.018, 0.034, 0.024);
      else {
        e.scale.set(.027, long ? .164 : .088, .023);
        e.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.09, s * .24, s * (long ? -1.18 : -.94))));
      }
    });
    this.face.apply(J.head, hq, hf, enclosed, snap, time, dt);
    if (this.beard) { this.beard.position.copy(loc(0, -0.15, 0.05)); this.beard.scale.set(0.085, 0.2, 0.06); this.beard.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)); }
    if (this.crest) { this.crest.position.copy(loc(0, 0.12, -0.03)); this.crest.scale.set(0.02, 0.05, 0.16); this.crest.quaternion.copy(hq); }
    if (this.tail.length) {
      let p = new THREE.Vector3().fromArray(J.pelvis).add(new THREE.Vector3(0, -0.06, 0)).addScaledVector(fwd, -0.1);
      let dir = fwd.clone().multiplyScalar(-1); const sway = Math.sin(time * 2 + (snap.walkPhase ?? 0)) * 0.25 * (0.4 + (snap.stepAmp ?? 0));
      const side = new THREE.Vector3().crossVectors(Y, fwd);
      for (let i = 0; i < this.tail.length; i++) {
        const nd = dir.clone().addScaledVector(side, sway * 0.18).add(new THREE.Vector3(0, down ? 0 : -0.04 + i * 0.012, 0)).normalize(); const np = p.clone().addScaledVector(nd, 0.13);
        const gy = Math.max(np.y, 0.03); np.y = gy; place(this.tail[i], p.toArray(), np.toArray(), 0.045 * (1 - i / 8)); p = np; dir = nd;
      }
    }
    // armor
    if (this.cuirass) { place(this.cuirass, [wBase[0], wBase[1] - 0.02, wBase[2]], [cTop[0], cTop[1] + 0.03, cTop[2]], 0.23, 0.17, fwd); for (const [i, p] of [J.shoulderL, J.shoulderR].entries()) {
        const sx = i ? 1 : -1, side = new THREE.Vector3().crossVectors(Y, fwd).multiplyScalar(sx);
        const pauldron = this.pauldron[i], lame = this.lame[i];
        if (this.cape) {
          const el = J[i ? 'elbowR' : 'elbowL'], bend = THREE.MathUtils.clamp(el[1] - p[1] + .22, -.18, .28);
          pauldron.position.set(p[0] + side.x * .009, p[1] + .035, p[2] + side.z * .009);
          pauldron.scale.set(.113 * RW, .074, .105 * RW);
          pauldron.rotation.set(-bend * .66, snap.yaw, sx * (.23 - bend));
          lame.position.set(p[0] + side.x * .032, p[1] - .006 + bend * .1, p[2] + side.z * .032);
          lame.scale.set(.093 * RW, .059, .093 * RW);
          lame.rotation.set(-bend * .74, snap.yaw, sx * (.34 - bend));
        } else {
          pauldron.position.set(p[0] + sx * .025, p[1] + .025, p[2]); pauldron.scale.set(.1, .06, .1); pauldron.rotation.set(0, snap.yaw, 0);
          lame.position.set(p[0] - side.x * .045, p[1] - .02, p[2] - side.z * .045); lame.scale.set(.085, .04, .09); lame.rotation.set(0, snap.yaw, sx * .5);
        }
      }
      // the cloak: hangs down the back along the trunk, swings with the stride and drags behind a lunge
      const dn = [J.pelvis[0] - J.neck[0], J.pelvis[1] - J.neck[1], J.pelvis[2] - J.neck[2]], dl = Math.hypot(...dn) || 1;
      const sw = (snap.stepAmp ?? 0) * 0.6 + 0.08;
      if (this.cape && this.garb?.kit !== 'duelist') this.drapeCape(J, fwd, fallen || !!pose.rag, snap, motionDt);
      else if (!this.cape) this.cloak.forEach((c, i) => {
        const t = (i + 0.5) / this.cloak.length, sh = lerp(J.shoulderL, J.shoulderR, 0.12 + t * 0.76);
        const top = [sh[0] - fwd.x * 0.1, sh[1] + 0.01, sh[2] - fwd.z * 0.1], flutter = Math.sin(time * 3.1 + c.ph + (snap.walkPhase ?? 0)) * sw;
        const out = 0.08 + flutter * 0.1, L = c.len;
        const bot = [top[0] + dn[0] / dl * L - fwd.x * out, Math.max(0.02, top[1] + dn[1] / dl * L), top[2] + dn[2] / dl * L - fwd.z * out];
        place(c.m, top, bot, 0.085, 0.008, fwd);
      }); }
    if (this.cuisse) for (const [i, s] of ['L', 'R'].entries()) {
      place(this.cuisse[i], J[`hip${s}`], lerp(J[`hip${s}`], J[`knee${s}`], 0.95), 0.105); place(this.greave[i], lerp(J[`knee${s}`], J[`ankle${s}`], 0.05), lerp(J[`knee${s}`], J[`ankle${s}`], 0.95), 0.075); dot3(this.cop[i], J[`knee${s}`], 0.082);
    }
    // weapon
    const W = pose.weapon;
    _a.fromArray(W.a); _b.fromArray(W.b); _d.subVectors(_b, _a).normalize();
    this.weaponGrp.position.copy(_a);
    _z.copy(fwd).addScaledVector(_d, -fwd.dot(_d)); if (_z.lengthSq() < 1e-4) _z.set(0, 0, 1); _z.normalize(); _x.crossVectors(_d, _z).normalize();
    _m.makeBasis(_x, _d, _z); this.weaponGrp.quaternion.setFromRotationMatrix(_m);
    if (this.lash) {
      // the arm's intent drives the rope: slack at rest, trailing the hand in the windup, rolling out to the sim's tip
      // in the strike (pinned there, so contact is drawn where it lands), easing back to slack in the recovery
      const a = snap.action, ph = a && (a.kind === 'attack' || a.kind === 'counter') ? a.phase : null, f = a?.dur ? Math.min(1, a.t / a.dur) : 0;
      const drive = pose.rag ? 0 : ph === 'active' ? 1 : ph === 'windup' ? 0.1 + 0.3 * f : ph === 'recovery' ? 0.25 * (1 - f) : 0.03;
      _lv.copy(_a).addScaledVector(_d, this.lashFrom);
      // Flails have a short, weighted head. Only the two flexible lashes use the authored curve.
      let activePath = !pose.rag && ph && weapon?.category === 'whip'
        ? a.arc && W.grip
          ? lashPath(W.grip, W.b, ph, f, this.lash.n - 1, a, .19)
          : lashPath(_lv.toArray(), _b.toArray(), ph, f, this.lash.n - 1)
        : null;
      if (activePath && ph === 'recovery') {
        // Let gravity take the cord as the hand returns to guard. The chain settles later.
        const slack = Math.max(0, (f - (weapon.id === 'chainwhip' ? .32 : .15)) / (weapon.id === 'chainwhip' ? .68 : .85));
        const sag = slack * slack;
        const anchor = activePath[0], length = this.lash.L * (this.lash.n - 1);
        activePath = activePath.map((point, i) => lerp(point,
          [anchor[0], Math.max(.025, anchor[1] - length * i / (this.lash.n - 1)), anchor[2]], sag));
      }
      if (activePath) this.lash.setPath(activePath);
      else this.lash.update(_lv, _b, drive, dt);
    }
    if (this.trail) {
      const swing = snap.action;
      const releasing = !pose.rag && swing?.phase === 'active' && ['attack', 'counter'].includes(swing.kind);
      if (!releasing || this.trailSequence !== swing.seq) this.trailHist.length = 0;
      this.trailSequence = releasing ? swing.seq : null;
      // keep the last frames of the blade's sweep; brighter while it moves fast, gone when it rests
      const H = this.trailHist, tip = [W.b[0], W.b[1], W.b[2]], mid = [W.a[0] + (W.b[0] - W.a[0]) * 0.45, W.a[1] + (W.b[1] - W.a[1]) * 0.45, W.a[2] + (W.b[2] - W.a[2]) * 0.45];
      if (this.lash) {
        this.lash.tipPos().toArray(tip);
        this.lash.p[Math.floor((this.lash.n - 1) * .82)].toArray(mid);
      }
      const prev = H[0], sp = prev && dt > 0 ? Math.hypot(tip[0] - prev.t[0], tip[1] - prev.t[1], tip[2] - prev.t[2]) / Math.max(dt, 1 / 120) : 0;
      if (releasing && dt > 0) { H.unshift({ t: tip, m: mid, k: Math.min(1, Math.max(0, (sp - 3.5) / 6)) }); if (H.length > this.TRAIL_N) H.pop(); }
      const P = this.trail.geometry.attributes.position.array, C = this.trail.geometry.attributes.color.array, c = this.trailCol;
      let any = false;
      for (let i = 0; i < this.TRAIL_N; i++) {
        const h = H[Math.min(i, H.length - 1)]; if (!h) break;
        const f = h.k * (1 - i / this.TRAIL_N) ** 1.6 * 0.8; if (f > 0.02) any = true;
        P.set(h.t, i * 6); P.set(h.m, i * 6 + 3);
        C[i * 6] = c.r * f; C[i * 6 + 1] = c.g * f; C[i * 6 + 2] = c.b * f; C[i * 6 + 3] = 0; C[i * 6 + 4] = 0; C[i * 6 + 5] = 0;
      }
      this.trail.geometry.setDrawRange(0, Math.max(0, H.length - 1) * 6);
      this.trail.visible = any && H.length > 2;
      this.trail.geometry.attributes.position.needsUpdate = true; this.trail.geometry.attributes.color.needsUpdate = true;
    }
    // shield
    if (this.shieldGrp) {
      const S = pose.shield;
      this.shieldGrp.visible = !!S;
      if (S) {
        this.shieldGrp.position.fromArray(S.center);
        const n = _d.fromArray(S.normal).normalize();
        this.shieldGrp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        // keep the heater's point down
        if (SHIELDS[this.loadout.shield].look === 'heater') { _x.crossVectors(Y, n).normalize(); _z.crossVectors(n, _x).normalize(); _m.makeBasis(_x, _z, n); this.shieldGrp.quaternion.setFromRotationMatrix(_m); }
        this.pulse = Math.max(0, this.pulse - dt * 4);
        this.shieldFlash.material.opacity = this.pulse * 0.8; const sc = 1 + (1 - this.pulse) * 0.0; this.shieldFlash.scale.setScalar(sc);
        const cond = snap.shieldCondition ?? 1;
        for (const [m,base] of this.shieldPaint ?? []) m.color.copy(base).multiplyScalar(0.45+0.55*cond);
      }
    }
    // the flask: a small clay-and-glass bottle in the drinking hand, tipped up as it reaches the lips
    const F = pose.flask;
    if (F && !this.flaskGrp) {
      const g = new THREE.Group();
      const glass = new THREE.MeshStandardMaterial({ color: '#b8483a', roughness: 0.25, metalness: 0.1, emissive: '#000000' });
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 10), glass); body.scale.set(1, 1.15, 1); body.position.y = 0.02; body.castShadow = true;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.06, 10), new THREE.MeshStandardMaterial({ color: '#8a6a44', roughness: 0.8 })); neck.position.y = 0.085;
      g.add(body, neck); this.flaskGrp = g; this.flaskGlass = glass; this.g.add(g);
    }
    if (this.flaskGrp) {
      this.flaskGrp.visible = !!F;
      if (F) {
        this.flaskGrp.position.fromArray(F.at);
        const col = POTIONS[snap.potion?.id]?.color; if (col) { this.flaskGlass.color.set(col); this.flaskGlass.emissive.set(col).multiplyScalar(0.25); }
        // upright in the hand at rest; tipped toward the face (about 110°) at the lips
        const tip = F.tilt * 1.9;
        this.flaskGrp.quaternion.setFromAxisAngle(_x.set(Math.cos(snap.yaw), 0, -Math.sin(snap.yaw)), -tip);
      }
    }
    // Keep segmented pieces for the existing separated-limb finisher renderer.
    if (this.bodyRig) {
      this.bodyRig.group.visible = !pose.rag;
      for (const mesh of this.classicBody) mesh.visible = !!pose.rag;
      if (!pose.rag) this.bodyRig.apply(J, fwd, RW);
    }
    // name tag floats above the head
    this.label.position.set(J.head[0], J.head[1] + 0.62, J.head[2]);
    // armor wear: darkens and dulls as condition falls; gone at zero
    for (const slot of ['head', 'torso', 'legs']) {
      const c = snap.armorCondition?.[slot] ?? 1;
      // broken armour is hidden whether or not the slot has a wear material (a helm without one used to stay
      // visible, frozen at the spot where it broke)
      const vis = c > 0.001 && (slot !== 'head' || !this.helmetShattered), useArt = !pose.rag && this.workshopArmor?.use(slot);
      this.workshopArmor?.update(slot, !!(vis && useArt));
      for (const o of this.armor[slot]) o.visible = vis && !useArt;
      if(slot==='torso') for(const c of this.cloak??[]) c.m.visible=vis&&!useArt&&(!this.cape||this.garb?.kit!=='duelist');
      const m = this.armorMats[slot]; if (!m) continue;
      const b = m.userData.base; m.color.copy(b).multiplyScalar(0.35 + 0.65 * c).lerp(new THREE.Color('#5a3a22'), (1 - c) * 0.35);
      m.metalness = m.userData.metal * (0.4 + 0.6 * c); m.roughness = Math.min(1, m.userData.rough + (1 - c) * 0.45);
    }
    // blood on the body: skin and cloth darken toward dried red as the wounds add up (stain 0..1, set by main.js)
    const stain = this.stain ?? 0;
    if (stain !== this._stainShown) {
      this._stainShown = stain;
      for (const m of [this.mats.skin, this.mats.chestSkin, this.mats.bellySkin, this.mats.trouser, ...(this.human?.materials.slice(0, 2) ?? [])]) { m.userData.base0 ??= m.color.clone(); m.color.copy(m.userData.base0).lerp(BLOOD_STAIN, stain * 0.42); }
    }
    // hit flash decays
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    const k = this.flashT > 0 ? this.flashT / (this.flashDur || 0.2) : 0;
    // a burning fighter flickers orange, a chilled one glows a cold blue, under any hit flash
    const st = snap.burning ? STATUS_BURN : snap.shocked ? STATUS_SHOCK : snap.chilled ? STATUS_CHILL : snap.poisoned ? STATUS_POISON : null;
    const sk = st ? (snap.burning ? 0.22 + 0.16 * Math.sin(time * 23) * Math.sin(time * 7.3) : snap.shocked ? 0.15 + 0.2 * (Math.sin(time * 61) > 0 ? 1 : 0) : 0.2) : 0;
    for (const m of [this.mats.skin, this.mats.chestSkin, this.mats.bellySkin, this.mats.cloth, this.mats.trouser, ...Object.values(this.armorMats), ...(this.human?.materials ?? [])]) {
      if (!m.emissive) continue;
      m.emissive.copy(this.flashColor).multiplyScalar(k * 0.9);
      if (st) m.emissive.r += st.r * sk, m.emissive.g += st.g * sk, m.emissive.b += st.b * sk;
    }
    // the enchanted weapon pulses and its motes drift
    if (this.elemMat) this.elemMat.emissiveIntensity = this.elemLook.base + this.elemLook.pulse * (0.5 + 0.5 * Math.sin(time * this.elemLook.rate));
    if (this.motes) {
      const a = this.motes.geometry.attributes.position, [y0, y1] = this.moteSpan, fire = this.elemLook.rise;
      for (let i = 0; i < this.moteSeed.length; i++) {
        const s = this.moteSeed[i], ph = (time * (fire ? 0.9 : 0.25) + s * 7.3) % 1;
        const y = y0 + (y1 - y0) * ((s * 3.7) % 1) + (fire ? ph * 0.12 : 0);
        const sw = fire ? 0.03 + ph * 0.05 : 0.045;
        const dx=Math.sin(s*40+time*(fire?6:1.3))*sw, dz=Math.cos(s*31+time*(fire?5:1.1))*sw*.8;
        if (this.lash) {
          const points=this.lash.p, k=(.25+ph*.75)*(points.length-1), j=Math.min(points.length-2,Math.floor(k));
          const v=points[j], w=points[j+1], t=k-j;
          if(v&&w) a.setXYZ(i,v.x+(w.x-v.x)*t+dx,v.y+(w.y-v.y)*t,v.z+(w.z-v.z)*t+dz);
        } else a.setXYZ(i,dx,y,dz);
      }
      a.needsUpdate = true;
      this.motes.material.opacity = fire ? 0.95 - 0.4 * Math.abs(Math.sin(time * 9)) : 0.75;
    }
  }

  armorPieces(slot) {
    const p=this.workshopArmor?.pieces(slot);
    if (p?.length) return p;
    // fitted shells ride the skeleton: what flies off is a still copy, the shell itself just goes
    return (this.armor[slot] ?? []).map((o) => (o.isSkinnedMesh && this.human ? this.human.bake(o) : o));
  }

  dispose() {
    this.disposed = true;
    this.face.dispose();
    this.cape?.geometry.dispose();
    this.bodyRig?.dispose();
    this.human?.dispose();
    for (const material of Object.values(this.garb?.materials ?? {})) material.dispose();
    this.g.removeFromParent();
  }
}

export function lerpPose(p0, p1, t) {
  if (!p0 || t >= 1) return p1;
  const L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const joints = {}; for (const k in p1.joints) joints[k] = L(p0.joints[k] ?? p1.joints[k], p1.joints[k]);
  const weapon = { a: L(p0.weapon.a, p1.weapon.a), b: L(p0.weapon.b, p1.weapon.b) };
  if (p1.weapon.grip) weapon.grip = L(p0.weapon.grip ?? p1.weapon.grip, p1.weapon.grip);
  let shield = null;
  if (p1.shield) { const s0 = p0.shield ?? p1.shield; shield = { ...p1.shield, center: L(s0.center, p1.shield.center), normal: L(s0.normal, p1.shield.normal) }; }
  const flask = p1.flask ? { ...p1.flask, at: L(p0.flask?.at ?? p1.flask.at, p1.flask.at) } : null;
  return { joints, weapon, shield, flask };
}
