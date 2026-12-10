// A fighter on screen: a posable humanoid built from primitives. The shape of the body, the
// weapon and the shield all come straight from the sim's pose (computePose), so what you see is
// where the colliders are. Ancestry sets the frame (pose.js scales height and breadth) and adds ears, tusks,
// a beard, a snout or a tail. Inspiration only recolours cloth, helm and shield art.
import * as THREE from 'three';
const BLOOD_STAIN = new THREE.Color('#4a0a07');
import { POTIONS } from '../src/sim/potions.js';
import { WEAPONS, SHIELDS, ANCESTRIES, INSPIRATIONS } from '../src/sim/catalog.js';
import { shieldTexture } from './arena.js';
import { drawFlag } from '../src/sim/flags.js';
import { empireFor } from '../src/sim/empires.js';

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
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
// enchantment looks: weapon glow, its motes, and the status tint a struck fighter carries
const ELEMENT_LOOK = {
  fire:  { glow: '#ff5a10', mote: '#ffb347', size: 0.035, base: 0.55, pulse: 0.5, rate: 11, rise: true },
  frost: { glow: '#7fd4ff', mote: '#e8f8ff', size: 0.028, base: 0.45, pulse: 0.25, rate: 2.4, rise: false },
  storm: { glow: '#a898ff', mote: '#f0ecff', size: 0.022, base: 0.5, pulse: 0.9, rate: 8, rise: false },
  thorns:{ glow: '#6fae3a', mote: '#b8e070', size: 0.02, base: 0.3, pulse: 0.2, rate: 3, rise: false },
  venom: { glow: '#8fd14a', mote: '#d0ff80', size: 0.03, base: 0.45, pulse: 0.35, rate: 4, rise: true },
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
const upperArmG = lathe((t) => 0.7 + 0.15 * (t + 0.5) + bump(t, 0.12, 0.3, 0.2));
const foreArmG = lathe((t) => 0.58 + 0.2 * (t + 0.5) + bump(t, 0.2, 0.25, 0.14));
const thighG = lathe((t) => 0.66 + 0.34 * (t + 0.5) + bump(t, 0.2, 0.3, 0.12));
const calfG = lathe((t) => 0.6 + 0.12 * (t + 0.5) + bump(t, 0.12, 0.2, 0.3));
const greaveG = lathe((t) => calfR(t) + bump(t, -0.45, 0.06, 0.04));
function calfR(t) { return 0.6 + 0.12 * (t + 0.5) + bump(t, 0.12, 0.2, 0.3); }
const torsoG = lathe(torsoR), plateG = lathe(plateR), beltG = lathe(() => 1, 2, 24);   // unit cylinder for the sash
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
  constructor({ side, name, kind, fallbackFor, loadout, identity = null, shades = null }) {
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
    this.armorMats = {};
    for (const [slot, m] of Object.entries(loadout.armor ?? {})) if (m) this.armorMats[slot] = this.armorMaterial(m);
    this.flashT = 0; this.flashColor = new THREE.Color(); this.cond = {}; this.pulse = 0;

    const add = (geo, m, name) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = false; if (name) this[name] = o; this.g.add(o); return o; };
    // body
    // bare-chested: the torso is skin with muscle relief; armour, when worn, goes over it
    add(bareTorsoG, this.mats.bellySkin, 'waist'); add(bareTorsoG, this.mats.chestSkin, 'chest'); add(cyl, this.mats.skin, 'neck'); add(sph, this.mats.skin, 'head');
    // the belt is a sash in the colours of the historic empire tied to the AI's flag (cosmetic only)
    const emp = identity ? empireFor(identity.flag) : null;
    add(beltG, emp ? sashMaterial(emp.sash) : this.mats.trim, 'belt');   // a sash wrapped round the waist, not a box
    add(box, this.mats.cloth, 'flapF'); add(box, this.mats.cloth, 'flapB');   // a cloth hanging fore and aft from the sash
    for (const s of ['L', 'R']) {
      add(upperArmG, this.mats.skin, `uarm${s}`); add(foreArmG, this.mats.skin, `farm${s}`); add(sph, this.mats.skin, `hand${s}`); add(sph, this.mats.skin, `shoulder${s}`);
      add(thighG, this.mats.trouser, `thigh${s}`); add(calfG, this.mats.trouser, `shin${s}`); add(box, this.mats.boot, `foot${s}`); add(sph, this.mats.trouser, `knee${s}`);
    }
    // no chest tabard: the flat plane stuck out of the torso, so the team colour and flag live on the sash and name tag
    // hair/cap when the head is bare
    this.hair = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), this.mats.hair); this.hair.castShadow = true; this.g.add(this.hair);
    this.buildHair(anc, `${name ?? side}|${loadout.weapon}|${loadout.ancestry}|${loadout.inspiration}`);
    this.buildFace(anc); this.buildArmor(loadout, ins); this.buildWeapon(WEAPONS[loadout.weapon], loadout.blade ?? 'steel', loadout.element ?? 'none');
    this.buildShield(SHIELDS[loadout.shield ?? 'none'], ins);
    // a name tag; no ring on the sand: bodies collide limb against limb, so a circle round the feet would lie
    const lab = kind === 'model' ? 'MODEL' : kind === 'fallback' ? `FALLBACK for ${fallbackFor ?? '?'}` : identity ? identity.maker : '';
    this.label = labelSprite(name, lab, team, identity?.flag); this.g.add(this.label);
    this.world = new THREE.Group(); // parent for tail etc. in world space
    this.g.matrixAutoUpdate = true;
  }

  armorMaterial(id) {
    const L = MATERIAL_LOOK[id] ?? MATERIAL_LOOK.iron;
    const m = id === 'leather' ? mat(L.color, { metal: L.metal, rough: L.rough, emissive: L.emissive ?? '#000000' }) : shiny(L.color, { metal: L.metal, rough: L.rough, emissive: L.emissive ?? '#000000' });
    m.userData = { base: new THREE.Color(L.color), metal: L.metal, rough: L.rough };
    return m;
  }

  // Hair and facial hair, chosen deterministically per fighter. Each part is [geometry, [x,y,z] in head space,
  // [sx,sy,sz], [rx,ry,rz] euler]; hair parts show only on a bare head, facial hair unless a closed helm covers the face.
  buildHair(anc, seed) {
    let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const pick = (arr, shift) => arr[(h >>> shift) % arr.length];
    const L = anc.look;
    this.hairStyle = anc.id === 'orc' ? pick(['mohawk', 'short', 'bald'], 2) : pick(['short', 'long', 'topknot', 'mohawk', 'long', 'shaggy'], 2);
    this.faceHairStyle = L.beard ? 'none' : anc.id === 'orc' ? pick(['none', 'goatee', 'none'], 9) : pick(['none', 'mustache', 'goatee', 'full', 'braided', 'none', 'mustache'], 9);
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
    const F = this.mats.hair, fp = [];
    switch (this.faceHairStyle) {
      case 'mustache': fp.push(part(sph, F, [-0.03, -0.045, 0.108], [0.04, 0.012, 0.02], [0, 0, 0.25]), part(sph, F, [0.03, -0.045, 0.108], [0.04, 0.012, 0.02], [0, 0, -0.25])); break;
      case 'goatee': fp.push(part(sph, F, [-0.03, -0.045, 0.108], [0.035, 0.011, 0.02], [0, 0, 0.25]), part(sph, F, [0.03, -0.045, 0.108], [0.035, 0.011, 0.02], [0, 0, -0.25]), part(cone, F, [0, -0.13, 0.08], [0.03, 0.1, 0.03], [Math.PI, 0, 0])); break;
      case 'full': fp.push(part(sph, F, [0, -0.085, 0.085], [0.085, 0.07, 0.05]), part(sph, F, [-0.098, -0.05, 0.02], [0.022, 0.06, 0.055]), part(sph, F, [0.098, -0.05, 0.02], [0.022, 0.06, 0.055]), part(sph, F, [0, -0.045, 0.112], [0.06, 0.012, 0.02])); break;
      case 'braided': fp.push(part(sph, F, [-0.03, -0.045, 0.108], [0.035, 0.011, 0.02], [0, 0, 0.25]), part(sph, F, [0.03, -0.045, 0.108], [0.035, 0.011, 0.02], [0, 0, -0.25]), part(cone, F, [0, -0.2, 0.06], [0.025, 0.2, 0.025], [Math.PI, 0, 0]), part(sph, this.mats.steel, [0, -0.3, 0.06], [0.014, 0.014, 0.014])); break;
      default: break;
    }
    this.faceHairParts = fp;
  }

  buildFace(anc) {
    const L = anc.look, add = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; this.g.add(o); return o; };
    this.eyes = [add(sph, this.mats.dark), add(sph, this.mats.dark)];
    this.ears = L.ears === 'none' ? [] : [add(L.ears === 'round' ? sph : cone, this.mats.skin), add(L.ears === 'round' ? sph : cone, this.mats.skin)];
    this.tusks = L.tusks ? [add(cone, this.mats.bone), add(cone, this.mats.bone)] : [];
    this.beard = L.beard ? add(cone, this.mats.hair) : null;
    this.snout = L.snout ? add(box, this.mats.skin) : null;
    this.tail = L.tail ? Array.from({ length: 7 }, () => add(taper, this.mats.skin)) : [];
    this.crest = L.snout ? add(box, mat(new THREE.Color(L.skin).multiplyScalar(0.7))) : null;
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
      switch (shape) {
        case 'pot': {   // great helm: a flat-topped drum from crown to chin, eye slits and breaths
          closed = true;
          parts.push(shell((y) => (y < 0.09 ? 0.137 : 0.137 * Math.sqrt(Math.max(0, 1 - ((y - 0.09) / 0.055) ** 2))), -0.155, 0.145));
          for (const sy of [1, -1]) parts.push(box(0.085, 0.014, 0.012, sy * 0.05 * HX, 0.022, 0.134, dark));
          parts.push(box(0.022, 0.17, 0.012, 0, -0.04, 0.139));
          for (let k = 0; k < 6; k++) parts.push(box(0.008, 0.008, 0.01, (k % 3 - 1) * 0.025 + 0.045, -0.05 - Math.floor(k / 3) * 0.022, 0.135, dark));
          break;
        }
        case 'nasal': { parts.push(shell(ogive(1.1, 0.205), 0.03, 0.205)); parts.push(box(0.022, 0.1, 0.012, 0, -0.01, front(-0.01))); break; }
        case 'spectacle': {
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 14), m); e.position.set(sx * 0.044, 0.01, front(0.01) + 0.004); parts.push(e); }
          parts.push(box(0.016, 0.07, 0.012, 0, -0.005, front(-0.005) + 0.004)); parts.push(aventail());
          break;
        }
        case 'galea': {
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          for (const sx of [-1, 1]) { const ck = box(0.012, 0.11, 0.08, sx * 0.122, -0.035, 0.035); ck.rotation.z = sx * 0.12; parts.push(ck); }
          const nk = box(0.2, 0.012, 0.07, 0, -0.035, -0.135); nk.rotation.x = -0.45; parts.push(nk);
          parts.push(box(0.2, 0.012, 0.02, 0, 0.045, front(0.045)));   // brow ridge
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
        case 'khepresh': {   // the tall rounded crown, swept back
          parts.push(shell(skull(1.12), 0.035, HY * 1.12));
          const b = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), m); b.scale.set(0.12, 0.13, 0.15); b.position.set(0, 0.105, -0.04); parts.push(b);
          for (let k = 0; k < 14; k++) { const d = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 4), mat('#d9b44a', { metal: 0.8, rough: 0.3 })); const a = (k / 14) * Math.PI * 2; d.position.set(Math.sin(a) * 0.1, 0.14 + Math.cos(a * 2) * 0.05, -0.045 + Math.cos(a) * 0.12); parts.push(d); }
          break;
        }
        case 'chichak': {
          parts.push(shell(ogive(1.12, 0.21), 0.03, 0.21));
          const sp = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.11, 8), m); sp.position.y = 0.25; parts.push(sp);
          const peak = box(0.15, 0.008, 0.06, 0, 0.035, front(0.035) + 0.02); peak.rotation.x = 0.2; parts.push(peak);
          parts.push(box(0.016, 0.09, 0.01, 0, -0.005, front(-0.005) + 0.02)); parts.push(aventail());
          break;
        }
        case 'shishak': { parts.push(shell(ogive(1.12, 0.3), 0.03, 0.3)); parts.push(aventail()); break; }
        case 'feathered': {   // padded cap with a fan of feathers standing up behind
          parts.push(shell(skull(1.1), 0.04, HY * 1.1));
          const cols = ['#1b8a7a', '#d9472b', '#f0d36b'];
          for (let k = -4; k <= 4; k++) {
            const f = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.2, 6), mat(cols[(k + 4) % 3], { rough: 0.9 }));
            f.scale.z = 0.35; f.position.set(Math.sin(k * 0.26) * 0.11, 0.05 + Math.cos(k * 0.26) * 0.11, -0.12); f.rotation.set(-0.35, 0, -k * 0.26); parts.push(f);
          }
          break;
        }
        case 'roach': {   // close leather cap with a short bristle crest front to back
          parts.push(shell(skull(1.08), 0.05, HY * 1.08));
          for (let k = 0; k < 9; k++) { const a = -0.9 + k * 0.225, b = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.08, 5), mat(k % 2 ? '#8c3a22' : '#2a1d14', { rough: 0.95 })); b.position.set(0, Math.cos(a) * 0.15, Math.sin(a) * 0.15); b.rotation.x = a; parts.push(b); }
          break;
        }
        default: {   // 'round': a rounded cap with a raised rim band
          parts.push(shell(skull(1.12), 0.03, HY * 1.12));
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.133, 0.01, 6, 24), m); band.rotation.x = Math.PI / 2; band.scale.x = HX; band.position.y = 0.035; parts.push(band);
        }
      }
      // closed helms hide whatever of the face would poke through them; any helm hides a head crest
      if (closed) { for (const e of this.ears) if (this.anc.look.ears === 'long') e.visible = false; if (this.snout) this.snout.visible = false; for (const t of this.tusks) t.visible = false; }
      if (this.crest) this.crest.visible = false;
      this.helmClosed = closed;
      for (const p of parts) { p.castShadow = true; grp.add(p); }
      this.helm = grp; this.g.add(grp); this.armor.head.push(grp);
    }
    if (A.torso) {
      this.cuirass = add(plateG, A.torso); this.armor.torso.push(this.cuirass);
      this.pauldron = [add(sph, A.torso), add(sph, A.torso)]; this.armor.torso.push(...this.pauldron);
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
    const haft = (y0, y1, r = 0.017, m = M.wood) => mk(cyl, m, [0, (y0 + y1) / 2, 0], [r, y1 - y0, r]);
    switch (w.look) {
      case 'fist': mk(sph, M.skin, [0, yG, 0.03], [0.058, 0.058, 0.058]); mk(box, blade === 'steel' ? M.trim : B, [0, yG - 0.02, 0.02], [0.115, 0.03, 0.07]); break;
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
      case 'blade': { haft(yG + bk, yG + 0.16, 0.016, M.grip); mk(sph, B, [0, yG + bk, 0], [0.026, 0.026, 0.026]); mk(box, B, [0, yG + 0.16, 0], [w.hands === 2 ? 0.26 : 0.2, 0.026, 0.03]); mk(box, B, [0, yG + 0.16 + (tot - yG - 0.16) / 2, 0], [0.05, tot - yG - 0.16, 0.012]); mk(cone, B, [0, tot + 0.015, 0], [0.025, 0.05, 0.007]); break; }
      case 'axe': {
        const big = w.hands === 2;
        haft(yG + bk, tot, big ? 0.02 : 0.017);
        const hl = big ? 0.3 : w.id === 'hatchet' ? 0.16 : 0.22, y0 = tot - (big ? 0.34 : 0.2);
        const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.03, hl * 0.2); sh.quadraticCurveTo(hl * 0.55, hl * 0.28, hl * 0.62, -hl * 0.35); sh.quadraticCurveTo(hl * 0.35, -hl * 0.05, 0.03, -hl * 0.18); sh.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: false }); g.translate(0, hl * 0.04, -0.011);
        const head = new THREE.Mesh(g, B); head.position.set(0, y0 + hl * 0.2, 0); head.rotation.y = -Math.PI / 2; head.castShadow = true; grp.add(head);
        mk(box, B, [0, y0 + hl * 0.2, 0], [0.04, 0.07, 0.04]);
        if (big) { const g2 = g.clone(); const h2 = new THREE.Mesh(g2, B); h2.position.copy(head.position); h2.rotation.y = Math.PI / 2; h2.castShadow = true; grp.add(h2); }
        else mk(cone, B, [0, tot + 0.01, 0], [0.014, 0.04, 0.014]);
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
        const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(0.17, 0.02, 0.2, -0.14); sh.lineTo(0.2, -0.2); sh.quadraticCurveTo(0.12, -0.12, 0, -0.14); sh.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.02, bevelEnabled: false }); g.translate(0, 0, -0.01);
        const blade = new THREE.Mesh(g, B); blade.position.set(0, tot - 0.2, 0); blade.rotation.y = -Math.PI / 2; blade.castShadow = true; grp.add(blade);
        mk(cone, B, [0, tot - 0.28, -0.1], [0.012, 0.16, 0.012], [-Math.PI / 2, 0, 0]);
        mk(box, M.trim, [0, tot - 0.4, 0], [0.045, 0.06, 0.045]);
        break; }
      default: haft(0, tot);
    }
    if (EL && w.look !== 'fist') {
      // embers or frost motes ride the striking end of the weapon
      const n = 26, y0 = ['blade', 'curved', 'falchion', 'rapier'].includes(w.look) ? yG + 0.18 : Math.max(yG, tot - 0.35);
      const pos = new Float32Array(n * 3), seed = new Float32Array(n);
      for (let i = 0; i < n; i++) seed[i] = Math.random();
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const pm = new THREE.PointsMaterial({ color: EL.mote, size: EL.size, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
      this.motes = new THREE.Points(geo, pm); this.motes.frustumCulled = false; grp.add(this.motes);
      this.moteSpan = [y0, tot]; this.moteSeed = seed;
    }
    this.weaponGrp = grp; this.g.add(grp);
  }

  buildShield(sh, ins) {
    if (!sh || sh.radius === 0) { this.shieldGrp = null; return; }
    const R = sh.radius, grp = new THREE.Group();
    const faceMat = new THREE.MeshStandardMaterial({ map: shieldTexture(ins.id, sh.look === 'tower' || sh.id === 'heater' ? 'heater' : 'round'), roughness: 0.8 });
    const rimMat = this.mats.steel;
    let body;
    if (sh.look === 'tower') {
      // knee to crown: a tall rounded-top body shield, centred on the pose
      // drawn from just above the knee to the crown: a little narrower and shorter than its collider disc
      // (the hitbox stays the full radius R; only the look is trimmed)
      // a plain iron rectangle with small rounded corners: square top, reinforced edges
      const W = R * 0.46, lo = -R * 0.78, hi = R * 0.96, mid = (hi + lo) / 2, c = 0.04, s = new THREE.Shape();
      s.moveTo(-W + c, lo); s.lineTo(W - c, lo); s.quadraticCurveTo(W, lo, W, lo + c); s.lineTo(W, hi - c); s.quadraticCurveTo(W, hi, W - c, hi);
      s.lineTo(-W + c, hi); s.quadraticCurveTo(-W, hi, -W, hi - c); s.lineTo(-W, lo + c); s.quadraticCurveTo(-W, lo, -W + c, lo); s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1 });
      // the face carries the fighter's colours like the other shields; the iron shows on the reinforced edges
      const t = faceMat.map; t.repeat.set(1 / (2 * W), 1 / (hi - lo)); t.offset.set(0.5, -lo / (hi - lo)); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      body = new THREE.Mesh(g, [faceMat, rimMat]); body.position.set(0, mid, -0.025);
    } else if (sh.look === 'heater') {
      const s = new THREE.Shape(); s.moveTo(-R, R * 0.85); s.lineTo(R, R * 0.85); s.lineTo(R, 0); s.quadraticCurveTo(R * 0.9, -R * 0.95, 0, -R * 1.25); s.quadraticCurveTo(-R * 0.9, -R * 0.95, -R, 0); s.lineTo(-R, R * 0.85);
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

  // pose: { joints, weapon, shield } already interpolated, world space. snap: sim snapshot of this fighter. t: seconds.
  apply(pose, snap, time, dt) {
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
    for (const s of ['L', 'R']) {
      place(this[`uarm${s}`], J[`shoulder${s}`], J[`elbow${s}`], 0.06); place(this[`farm${s}`], J[`elbow${s}`], J[`hand${s}`], 0.047);
      dot3(this[`hand${s}`], J[`hand${s}`], this.loadout.weapon === 'unarmed' ? 0.058 : 0.05); dot3(this[`shoulder${s}`], J[`shoulder${s}`], 0.07);
      place(this[`thigh${s}`], J[`hip${s}`], J[`knee${s}`], 0.085); place(this[`shin${s}`], J[`knee${s}`], J[`ankle${s}`], 0.06);
      dot3(this[`knee${s}`], J[`knee${s}`], 0.068);
      const an = J[`ankle${s}`], toe = [an[0] + fwd.x * 0.2, 0.04, an[2] + fwd.z * 0.2];
      place(this[`foot${s}`], [an[0] - fwd.x * 0.04, 0.045, an[2] - fwd.z * 0.04], toe, 0.085, 0.07, new THREE.Vector3(0, 1, 0).cross(fwd).cross(new THREE.Vector3(0, 1, 0)).multiplyScalar(-1).add(new THREE.Vector3(0.0001, 0, 0)));
      this[`foot${s}`].scale.set(0.085, 0.24, 0.06); this[`foot${s}`].quaternion.setFromAxisAngle(Y, snap.yaw); this[`foot${s}`].quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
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
    const bare = !this.helm;
    const hqv = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(hq).add(new THREE.Vector3().fromArray(J.head));
    const placeParts = (list, on) => { for (const q of list ?? []) { q.m.visible = on; if (!on) continue; q.m.position.copy(hqv(...q.pos)); q.m.scale.set(...q.sc); q.m.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...q.rot))); } };
    placeParts(this.hairParts, bare && this.hairStyle !== 'bald'); placeParts(this.faceHairParts, !this.helmClosed);
    if (this.hairStyle === 'bald') { this.hair.visible = false; } else
    this.hair.visible = bare; if (bare) { this.hair.position.set(J.head[0], J.head[1] + 0.006, J.head[2]); this.hair.scale.set(0.118, 0.13, 0.126); this.hair.quaternion.copy(hq); }
    if (this.helm) { this.helm.position.fromArray(J.head); this.helm.quaternion.copy(hq); this.helm.position.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(hq), 0.004); }
    // face + ancestry bits, in the head's local frame
    const loc = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(hq).add(new THREE.Vector3().fromArray(J.head));
    this.eyes[0].position.copy(loc(-0.042, 0.015, 0.108)); this.eyes[1].position.copy(loc(0.042, 0.015, 0.108)); this.eyes.forEach((e) => e.scale.setScalar(0.014));
    this.ears.forEach((e, i) => {
      const s = i ? 1 : -1, long = this.anc.look.ears === 'long', round = this.anc.look.ears === 'round';
      e.position.copy(loc(s * 0.112, 0.02, -0.005)); e.quaternion.copy(hq);
      if (round) e.scale.set(0.018, 0.034, 0.024);
      else { e.scale.set(0.028, long ? 0.18 : 0.085, 0.012); e.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0, s * (long ? -1.35 : -1.1)))); e.position.add(new THREE.Vector3(0, 0, 0)); }
    });
    this.tusks.forEach((t, i) => { const s = i ? 1 : -1; t.position.copy(loc(s * 0.04, -0.045, 0.108)); t.scale.set(0.014, 0.06, 0.014); t.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0, 0))); });
    if (this.beard) { this.beard.position.copy(loc(0, -0.15, 0.05)); this.beard.scale.set(0.085, 0.2, 0.06); this.beard.quaternion.copy(hq).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)); }
    if (this.snout) { this.snout.position.copy(loc(0, -0.035, 0.145)); this.snout.scale.set(0.08, 0.06, 0.1); this.snout.quaternion.copy(hq); this.crest.position.copy(loc(0, 0.12, -0.03)); this.crest.scale.set(0.02, 0.05, 0.16); this.crest.quaternion.copy(hq); }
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
    if (this.cuirass) { place(this.cuirass, [wBase[0], wBase[1] - 0.02, wBase[2]], [cTop[0], cTop[1] + 0.03, cTop[2]], 0.23, 0.17, fwd); for (const [i, p] of [J.shoulderL, J.shoulderR].entries()) { this.pauldron[i].position.set(p[0] + (i ? 0.025 : -0.025), p[1] + 0.025, p[2]); this.pauldron[i].scale.set(0.085, 0.052, 0.085); this.pauldron[i].rotation.set(0, snap.yaw, 0); } }
    if (this.cuisse) for (const [i, s] of ['L', 'R'].entries()) {
      place(this.cuisse[i], J[`hip${s}`], lerp(J[`hip${s}`], J[`knee${s}`], 0.95), 0.105); place(this.greave[i], lerp(J[`knee${s}`], J[`ankle${s}`], 0.05), lerp(J[`knee${s}`], J[`ankle${s}`], 0.95), 0.075); dot3(this.cop[i], J[`knee${s}`], 0.082);
    }
    // weapon
    const W = pose.weapon;
    _a.fromArray(W.a); _b.fromArray(W.b); _d.subVectors(_b, _a).normalize();
    this.weaponGrp.position.copy(_a);
    _z.copy(fwd).addScaledVector(_d, -fwd.dot(_d)); if (_z.lengthSq() < 1e-4) _z.set(0, 0, 1); _z.normalize(); _x.crossVectors(_d, _z).normalize();
    _m.makeBasis(_x, _d, _z); this.weaponGrp.quaternion.setFromRotationMatrix(_m);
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
        const cond = snap.shieldCondition ?? 1; this.shieldBody.material.forEach?.((m) => { if (m.color) m.color.setScalar(0.45 + 0.55 * cond); });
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
    // name tag floats above the head
    this.label.position.set(J.head[0], J.head[1] + 0.62, J.head[2]);
    // armor wear: darkens and dulls as condition falls; gone at zero
    for (const slot of ['head', 'torso', 'legs']) {
      const m = this.armorMats[slot]; if (!m) continue;
      const c = snap.armorCondition?.[slot] ?? 1;
      const b = m.userData.base; m.color.copy(b).multiplyScalar(0.35 + 0.65 * c).lerp(new THREE.Color('#5a3a22'), (1 - c) * 0.35);
      m.metalness = m.userData.metal * (0.4 + 0.6 * c); m.roughness = Math.min(1, m.userData.rough + (1 - c) * 0.45);
      const vis = c > 0.001; for (const o of this.armor[slot]) o.visible = vis;
    }
    // blood on the body: skin and cloth darken toward dried red as the wounds add up (stain 0..1, set by main.js)
    const stain = this.stain ?? 0;
    if (stain !== this._stainShown) {
      this._stainShown = stain;
      for (const m of [this.mats.skin, this.mats.chestSkin, this.mats.bellySkin, this.mats.trouser]) { m.userData.base0 ??= m.color.clone(); m.color.copy(m.userData.base0).lerp(BLOOD_STAIN, stain * 0.42); }
    }
    // hit flash decays
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    const k = this.flashT > 0 ? this.flashT / (this.flashDur || 0.2) : 0;
    // a burning fighter flickers orange, a chilled one glows a cold blue, under any hit flash
    const st = snap.burning ? STATUS_BURN : snap.shocked ? STATUS_SHOCK : snap.chilled ? STATUS_CHILL : snap.poisoned ? STATUS_POISON : null;
    const sk = st ? (snap.burning ? 0.22 + 0.16 * Math.sin(time * 23) * Math.sin(time * 7.3) : snap.shocked ? 0.15 + 0.2 * (Math.sin(time * 61) > 0 ? 1 : 0) : 0.2) : 0;
    for (const m of [this.mats.skin, this.mats.chestSkin, this.mats.bellySkin, this.mats.cloth, this.mats.trouser, ...Object.values(this.armorMats)]) {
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
        a.setXYZ(i, Math.sin(s * 40 + time * (fire ? 6 : 1.3)) * sw, y, Math.cos(s * 31 + time * (fire ? 5 : 1.1)) * sw * 0.8);
      }
      a.needsUpdate = true;
      this.motes.material.opacity = fire ? 0.95 - 0.4 * Math.abs(Math.sin(time * 9)) : 0.75;
    }
  }

  dispose() { this.g.removeFromParent(); }
}

export function lerpPose(p0, p1, t) {
  if (!p0 || t >= 1) return p1;
  const L = (a, b) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const joints = {}; for (const k in p1.joints) joints[k] = L(p0.joints[k] ?? p1.joints[k], p1.joints[k]);
  const weapon = { a: L(p0.weapon.a, p1.weapon.a), b: L(p0.weapon.b, p1.weapon.b) };
  let shield = null;
  if (p1.shield) { const s0 = p0.shield ?? p1.shield; shield = { ...p1.shield, center: L(s0.center, p1.shield.center), normal: L(s0.normal, p1.shield.normal) }; }
  const flask = p1.flask ? { ...p1.flask, at: L(p0.flask?.at ?? p1.flask.at, p1.flask.at) } : null;
  return { joints, weapon, shield, flask };
}
