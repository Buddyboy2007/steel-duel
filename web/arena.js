// The arena: dusty sand, then either the coliseum's stone tiers and crowd or an open map's own edge; torches, banners. All textures are
// painted procedurally on canvases, so there are no external assets and nothing licensed to track.
import * as THREE from 'three';
import { applyPBR, MAP_SURFACE } from './pbr.js';
import { SOULS } from './look.js';
import { mergeGeometries as mergeGeos } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAPS } from './maps.js';
import { buildArenaWeather } from './arena-weather.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { SPARK } from './dot.js';
import { drawFlag } from '../src/sim/flags.js';
import { INSPIRATIONS } from '../src/sim/catalog.js';

const TAU = Math.PI * 2;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// a colour to multiply a photographed scan by: the map's hue at full value, eased toward white so the scan's own
// light and dark survive (k = how much of the map's colour to keep)
function scanTint(c, k = 0.5, value = false) {
  const col = new THREE.Color(c), m = Math.max(col.r, col.g, col.b, 1e-3);
  const t = new THREE.Color(1, 1, 1).lerp(col.clone().multiplyScalar(1 / m), k);
  return value ? t.multiplyScalar(Math.min(1.3, Math.max(0.3, m / 0.55))) : t;   // dark maps keep dark stone
}
let SURF_NOW = null;   // the scan set of the map being built (buildWastes reads it)

function canvasTex(w, h, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

function sandTexture(F = MAPS.coliseum.floor) {
  return canvasTex(1024, 1024, (g, w, h) => {
    const r = mulberry(11);
    g.fillStyle = F.base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) {
      const x = r() * w, y = r() * h, s = 1 + r() * 3, l = F.light[0] + r() * F.light[1];
      g.fillStyle = `hsla(${F.hue[0] + r() * F.hue[1]},${F.sat[0] + r() * F.sat[1]}%,${l}%,${0.12 + r() * 0.2})`;
      g.fillRect(x, y, s, s);
    }
    // raked arcs and old scuffs (the wastes are never raked)
    g.lineCap = 'round';
    for (let i = 0; i < (F.grit ? 0 : 90); i++) {
      g.strokeStyle = `rgba(${r() < 0.5 ? F.rake[0] : F.rake[1]},${0.05 + r() * 0.09})`;
      g.lineWidth = 1 + r() * 4;
      g.beginPath(); g.arc(w / 2 + (r() - 0.5) * 120, h / 2 + (r() - 0.5) * 120, 80 + r() * 420, r() * TAU, r() * TAU); g.stroke();
    }
    if (F.cracks) {   // volcanic: thin ember seams in the basalt, dull rather than bright
      for (let i = 0; i < 40; i++) {
        let x = r() * w, y = r() * h; g.strokeStyle = F.cracks; g.globalAlpha = 0.25 + r() * 0.3; g.lineWidth = 1 + r() * 1.5; g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 60; y += (r() - 0.5) * 60; g.lineTo(x, y); } g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (F.tufts) {    // grass or reed tufts trodden flat toward the middle, thicker at the edge
      for (let i = 0; i < 1400; i++) {
        const a = r() * TAU, rr = Math.sqrt(0.25 + r() * 0.75) * w * 0.5, x = w / 2 + Math.cos(a) * rr, y = h / 2 + Math.sin(a) * rr;
        g.strokeStyle = F.tufts; g.globalAlpha = 0.25 + r() * 0.4 * (rr / (w / 2)); g.lineWidth = 1;
        for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 8, y - 3 - r() * 7); g.stroke(); }
      }
      g.globalAlpha = 1;
    }
    if (F.grit) {     // wind ripples, dark grit and a few dried stains: the wastes are not raked
      for (let i = 0; i < 260; i++) { const y = r() * h, x = r() * w, L = 40 + r() * 160; g.strokeStyle = `rgba(${r() < 0.6 ? F.rake[0] : F.rake[1]},${0.06 + r() * 0.1})`; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + L * 0.3, y - 6, x + L * 0.7, y + 6, x + L, y + (r() - 0.5) * 8); g.stroke(); }
      for (let i = 0; i < 5000; i++) { g.fillStyle = `rgba(20,8,4,${0.1 + r() * 0.3})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
      for (let i = 0; i < 14; i++) { const x = r() * w, y = r() * h, gr = g.createRadialGradient(x, y, 0, x, y, 20 + r() * 50); gr.addColorStop(0, 'rgba(60,10,6,0.28)'); gr.addColorStop(1, 'rgba(60,10,6,0)'); g.fillStyle = gr; g.fillRect(x - 80, y - 80, 160, 160); }
    }
    if (F.flags) {    // cracked flagstones: uneven slabs in rows, dark joints with gold grass and moss creeping out of them
      const rowH = 72;
      for (let y = 0; y < h; y += rowH) {
        let x = -r() * 60;
        while (x < w) {
          const sw = 70 + r() * 90, l = 33 + r() * 9;
          g.fillStyle = `hsl(${36 + r() * 16},${4 + r() * 8}%,${l}%)`; g.fillRect(x + 3, y + 3, sw - 6, rowH - 6);
          for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,18,14' : '235,228,210'},${r() * 0.12})`; g.fillRect(x + r() * sw, y + r() * rowH, 2 + r() * 10, 1 + r() * 4); }
          if (r() < 0.35) { g.strokeStyle = 'rgba(22,20,16,0.6)'; g.lineWidth = 1.5; g.beginPath(); let cx = x + r() * sw, cy = y + 4; g.moveTo(cx, cy); for (let k = 0; k < 5; k++) { cx += (r() - 0.5) * 30; cy += rowH / 5; g.lineTo(cx, cy); } g.stroke(); }
          if (r() < 0.25) { g.fillStyle = `rgba(${r() < 0.5 ? '70,80,40' : '120,96,40'},0.3)`; g.beginPath(); g.ellipse(x + r() * sw, y + r() * rowH, 6 + r() * 20, 4 + r() * 10, r() * TAU, 0, TAU); g.fill(); }
          x += sw;
        }
      }
      for (let i = 0; i < 2600; i++) { const y = Math.round(r() * h / rowH) * rowH + (r() - 0.5) * 6, x = r() * w; g.strokeStyle = r() < 0.5 ? 'rgba(196,160,64,0.55)' : 'rgba(110,104,52,0.5)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y - 4 - r() * 8); g.stroke(); }
    }
    if (F.pebbles) {  // mountain gravel
      for (let i = 0; i < 1600; i++) { const l = 20 + r() * 45; g.fillStyle = `hsla(30,${3 + r() * 6}%,${l}%,0.7)`; g.beginPath(); g.ellipse(r() * w, r() * h, 1.5 + r() * 3.5, 1 + r() * 2.5, r() * TAU, 0, TAU); g.fill(); }
    }
  }, { repeat: [1, 1] });
}

function stoneTexture(tint = '#7b746a', block = [96, 52], hsl = [28, 10, 47]) {
  return canvasTex(512, 512, (g, w, h) => {
    const r = mulberry(5);
    g.fillStyle = tint; g.fillRect(0, 0, w, h);
    const [bw, bh] = block;
    for (let y = 0, row = 0; y < h; y += bh, row++) {
      for (let x = -(row % 2) * bw / 2; x < w; x += bw) {
        const l = hsl[2] - 9 + r() * 18;
        g.fillStyle = `hsl(${hsl[0] + r() * 10},${Math.max(0, hsl[1] - 4) + r() * 10}%,${l}%)`;
        g.fillRect(x + 1, y + 1, bw - 2, bh - 2);
        for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,240,220'},${r() * 0.07})`; g.fillRect(x + r() * bw, y + r() * bh, 2 + r() * 8, 1 + r() * 3); }
      }
    }
    g.strokeStyle = 'rgba(20,16,12,0.65)'; g.lineWidth = 2;
    for (let y = 0, row = 0; y <= h; y += bh, row++) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      for (let x = -(row % 2) * bw / 2; x < w; x += bw) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + bh); g.stroke(); }
    }
  });
}

// ---- banner motifs: simple geometric marks, one per inspiration ------------------------------
function motif(g, name, cx, cy, s, col) {
  g.save(); g.translate(cx, cy); g.strokeStyle = col; g.fillStyle = col; g.lineWidth = s * 0.09; g.lineCap = 'round'; g.lineJoin = 'round';
  const poly = (pts, fill) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s))); g.closePath(); fill ? g.fill() : g.stroke(); };
  switch (name) {
    case 'tocapu checks': for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) if ((i + j) % 2 === 0) g.fillRect((i - 0.5) * s * 0.36, (j - 0.5) * s * 0.36, s * 0.34, s * 0.34); break;
    case 'black eagle': poly([[0, -0.9], [0.25, -0.5], [0.95, -0.7], [0.55, 0], [0.2, 0.2], [0.3, 0.9], [0, 0.6], [-0.3, 0.9], [-0.2, 0.2], [-0.55, 0], [-0.95, -0.7], [-0.25, -0.5]], true); break;
    case 'interlace': for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(0, (k - 1) * s * 0.55, s * 0.6, s * 0.34, 0, 0, TAU); g.stroke(); } break;
    case 'knotwork': g.beginPath(); for (let a = 0; a <= TAU + 0.05; a += 0.05) { const r = s * (0.55 + 0.3 * Math.cos(3 * a)); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); break;
    case 'laurel': for (const d of [-1, 1]) for (let i = 0; i < 6; i++) { g.save(); g.rotate(d * (0.35 + i * 0.28) + (d < 0 ? 0 : 0)); g.translate(d * s * 0.5, -s * 0.5 + i * s * 0.2); g.rotate(d * -0.6); g.beginPath(); g.ellipse(0, 0, s * 0.2, s * 0.09, 0, 0, TAU); g.fill(); g.restore(); } break;
    case 'meander': g.beginPath(); g.moveTo(-s, s * 0.6); for (let i = 0; i < 4; i++) { const x = -s + i * s * 0.5; g.lineTo(x, -s * 0.3); g.lineTo(x + s * 0.4, -s * 0.3); g.lineTo(x + s * 0.4, s * 0.3); g.lineTo(x + s * 0.2, s * 0.3); g.lineTo(x + s * 0.2, 0); } g.stroke(); break;
    case 'lotus': for (let i = -2; i <= 2; i++) { g.save(); g.rotate(i * 0.38); g.beginPath(); g.ellipse(0, -s * 0.5, s * 0.16, s * 0.5, 0, 0, TAU); g.fill(); g.restore(); } break;
    case 'tughra scroll': for (const y of [-0.5, 0, 0.5]) { g.beginPath(); g.moveTo(-s * 0.8, y * s); g.bezierCurveTo(-s * 0.3, (y - 0.4) * s, s * 0.3, (y + 0.4) * s, s * 0.8, y * s); g.stroke(); } break;
    case 'falcon': poly([[0, -0.8], [0.9, 0.3], [0.2, 0.05], [0, 0.8], [-0.2, 0.05], [-0.9, 0.3]], true); break;
    case 'step fret': for (let i = 0; i < 4; i++) g.fillRect(-s * (0.9 - i * 0.22), s * (0.5 - i * 0.3), s * (1.8 - i * 0.44), s * 0.26); break;
    case 'wampum bands': for (let j = -2; j <= 2; j++) for (let i = -3; i <= 3; i++) { if ((i + j + 8) % 2) continue; g.fillRect(i * s * 0.28 - s * 0.1, j * s * 0.3 - s * 0.1, s * 0.2, s * 0.2); } break;
    default: g.beginPath(); g.arc(0, 0, s * 0.6, 0, TAU); g.stroke();
  }
  g.restore();
}

// A fighter's tabard in its AI's colour: the inspiration's motif stays, the field takes the team
// colour, a small flag patch sits at the chest, and the same weave and grime keep it dusty.
export function teamTabard(inspirationId, team, flag, w = 256, h = 512) {
  const ins = INSPIRATIONS[inspirationId] ?? INSPIRATIONS.rome;
  const [, b, c] = ins.palette;
  return canvasTex(w, h, (g) => {
    g.fillStyle = team; g.fillRect(0, 0, w, h);
    const r = mulberry(inspirationId.length * 131 + 7);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.06})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 4 + r() * 18); }
    g.fillStyle = 'rgba(20,14,9,0.55)'; g.fillRect(0, 0, w, h * 0.06); g.fillRect(0, h * 0.94, w, h * 0.06);
    g.strokeStyle = 'rgba(232,214,176,0.55)'; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = b; motif(g, ins.motif, w / 2, h * 0.5, w * 0.3, b);
    if (flag) { const fw = w * 0.42, fh = fw * 2 / 3, fx = (w - fw) / 2, fy = h * 0.12; drawFlag(g, flag, fx, fy, fw, fh); g.strokeStyle = 'rgba(0,0,0,0.55)'; g.lineWidth = 3; g.strokeRect(fx, fy, fw, fh); g.fillStyle = 'rgba(70,52,30,0.18)'; g.fillRect(fx, fy, fw, fh); }
    g.fillStyle = c; g.beginPath(); g.moveTo(0, h); g.lineTo(w / 2, h * 0.88); g.lineTo(w, h); g.fill();
    const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, 'rgba(0,0,0,0.35)'); grad.addColorStop(0.35, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
}

export function bannerTexture(inspirationId, w = 256, h = 512) {
  const ins = INSPIRATIONS[inspirationId] ?? INSPIRATIONS.rome;
  const [a, b, c] = ins.palette;
  return canvasTex(w, h, (g) => {
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    // cloth weave + age
    const r = mulberry(inspirationId.length * 97 + 3);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.05})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 4 + r() * 18); }
    g.fillStyle = b; g.fillRect(0, 0, w, h * 0.06); g.fillRect(0, h * 0.94, w, h * 0.06);
    g.strokeStyle = c; g.lineWidth = 6; g.strokeRect(14, 14, w - 28, h - 28);
    g.fillStyle = b; motif(g, ins.motif, w / 2, h * 0.42, w * 0.34, b);
    g.fillStyle = c; g.beginPath(); g.moveTo(0, h); g.lineTo(w / 2, h * 0.88); g.lineTo(w, h); g.fill(); // swallow tail fray
    const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, 'rgba(0,0,0,0.35)'); grad.addColorStop(0.35, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.3)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
}

export function shieldTexture(inspirationId, kind, facing = 'wood') {
  const ins = INSPIRATIONS[inspirationId] ?? INSPIRATIONS.rome;
  const timber = facing === 'wood' || facing === 'briar';
  const gem = ['emerald', 'sapphire', 'ruby', 'diamond'].includes(facing);
  const forged = facing === 'netherite' || facing === 'stormsteel';
  return canvasTex(256, 256, (g, w, h) => {
    const r = mulberry(190 + facing.length * 31);
    // Paint the surface in neutral values; its physical material supplies the actual color.
    g.fillStyle = '#e5e5e5'; g.fillRect(0, 0, w, h);
    if (timber) {
      for (let x = 0; x < w; x += 42) {
        const v = 163 + Math.floor(r() * 65);
        g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 42, h);
        g.fillStyle = '#5a5a5a'; g.fillRect(x, 0, 2, h);
        for (let i = 0; i < 17; i++) {
          const u = x + 3 + r()*36, y = r()*h;
          g.strokeStyle = 'rgba(35,35,35,.25)'; g.lineWidth = 1;
          g.beginPath(); g.moveTo(u, y); g.quadraticCurveTo(u+5, y+25, u, y+60+r()*50); g.stroke();
        }
      }
    } else if (gem || forged) {
      // Broad facets on gem plates; large, darker ridges on the fantasy forge alloys.
      const step = forged ? 64 : 52;
      for (let y = -step; y < h; y += step) for (let x = -step; x < w; x += step) {
        const v = Math.round((forged ? 115 : 155) + r()*96);
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.beginPath(); g.moveTo(x,y); g.lineTo(x+step,y); g.lineTo(x+step*.64,y+step*.65); g.lineTo(x,y+step); g.closePath(); g.fill();
      }
    } else {
      // Brushed metal: horizontal mill marks and little hammered highlights.
      for (let i = 0; i < 700; i++) {
        g.fillStyle = r() < .55 ? 'rgba(28,28,28,.15)' : 'rgba(255,255,255,.26)';
        g.fillRect(r()*w, r()*h, 3+r()*38, 1+r()*2);
      }
    }
    // Keep the heritage motif as a small stamp, not a coat of paint.
    g.save(); g.globalAlpha = .32;
    motif(g, ins.motif, w/2, h*(kind === 'round' ? .31 : .39), w*.11, '#333333');
    g.restore();
  });
}

// ---- the arena --------------------------------------------------------------------------------
// rough split-timber planks for the palisade maps: vertical boards, knots, dark gaps
function plankTexture(tint) {
  return canvasTex(256, 128, (g, w, h) => {
    const r = mulberry(5); g.fillStyle = '#1e160e'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 16) {
      const l = 22 + r() * 14; g.fillStyle = `hsl(${tint[0] + r() * 8},${tint[1] + r() * 8}%,${l}%)`; g.fillRect(x + 1, 0, 14, h);
      for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(20,14,8,${0.15 + r() * 0.2})`; g.fillRect(x + 2 + r() * 11, 0, 1, h); }
      if (r() < 0.5) { g.fillStyle = 'rgba(30,20,12,0.6)'; g.beginPath(); g.ellipse(x + 8, r() * h, 2.5, 4, 0, 0, TAU); g.fill(); }
      g.fillStyle = `hsl(${tint[0]},${tint[1]}%,${18 + r() * 6}%)`; g.beginPath(); g.moveTo(x + 1, 0); g.lineTo(x + 8, -6 + r() * 3); g.lineTo(x + 15, 0); g.fill();
    }
  }, { repeat: [1, 1] });
}

// The edge of an open map: what stands where a coliseum would have its wall. Plain geometry, seeded, view only.
//   rocks  — a loose ring of boulders (basalt, granite)       henge  — standing stones, some with lintels, snow drifts
//   fence  — post-and-rail timber fence                         pit    — the sheer cut face of a quarry, rubble at its foot
//   stakes — leaning wooden stakes and reed beds, still pools
function buildEdge(arena, M, radius, rnd, setting, { stoneA }) {
  const [sh, ss, sl] = M.stone.wall;
  const rockMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${sh},${ss}%,${sl}%)`), roughness: 1, flatShading: true });
  const rockMat2 = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${sh},${ss}%,${Math.max(8, sl - 9)}%)`), roughness: 1, flatShading: true });
  if (SURF_NOW) for (const r of [rockMat, rockMat2]) applyPBR(r, 'castle_wall_slates', { repeat: [2, 2], map: false, normal: 1.6 });
  const wood = M.wood ?? [28, 30];
  const timber = new THREE.MeshStandardMaterial({ color: new THREE.Color(`hsl(${wood[0]},${wood[1]}%,24%)`), roughness: 0.95 });
  const put = (mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; arena.add(mesh); return mesh; };
  const boulder = (a, r, size, mat) => {
    const g = new THREE.DodecahedronGeometry(size, 1), v = g.attributes.position;
    for (let i = 0; i < v.count; i++) { const k = 0.78 + rnd() * 0.4; v.setXYZ(i, v.getX(i) * k, v.getY(i) * k * 0.72, v.getZ(i) * k); }
    g.computeVertexNormals();
    const m = put(new THREE.Mesh(g, mat), Math.cos(a) * r, size * 0.32, Math.sin(a) * r); m.rotation.set(rnd() * 0.4, rnd() * TAU, rnd() * 0.4); return m;
  };
  const snow = M.peaks?.cap ? new THREE.MeshStandardMaterial({ color: M.peaks.cap, roughness: 0.9 }) : null;

  if (setting === 'rocks') {
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * TAU + (rnd() - 0.5) * 0.12, big = rnd() < 0.3;
      boulder(a, radius + 1.0 + rnd() * 0.7 + (big ? 0.5 : 0), big ? 0.75 + rnd() * 0.45 : 0.3 + rnd() * 0.35, rnd() < 0.5 ? rockMat : rockMat2);
    }
    for (let i = 0; i < 40; i++) { const a = rnd() * TAU; boulder(a, radius + 3 + rnd() * 14, 0.2 + rnd() * 0.6, rockMat2); }   // scree beyond
  } else if (setting === 'henge') {
    const n = 14;
    const top = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + TAU / (2 * n), r = radius + 1.35, h = 2.4 + rnd() * 0.7;
      const st = put(new THREE.Mesh(new THREE.BoxGeometry(0.75, h, 0.45), rnd() < 0.5 ? rockMat : rockMat2), Math.cos(a) * r, h / 2 - 0.1, Math.sin(a) * r);
      st.lookAt(0, st.position.y, 0); st.rotateZ((rnd() - 0.5) * 0.08); top.push([a, h]);
      if (snow) { const c = put(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.5), snow), st.position.x, h - 0.06, st.position.z); c.rotation.copy(st.rotation); }
    }
    for (let i = 0; i < n; i += 2) {   // lintels across every other pair
      const [a0, h0] = top[i], [a1, h1] = top[(i + 1) % n], am = (a0 + a1) / 2 + (i + 1 === n ? Math.PI : 0), r = radius + 1.35;
      const span = 2 * r * Math.sin(Math.PI / n) + 0.75, y = Math.min(h0, h1) + 0.12;
      const l = put(new THREE.Mesh(new THREE.BoxGeometry(span, 0.32, 0.5), rockMat2), Math.cos(am) * r * Math.cos(Math.PI / n), y, Math.sin(am) * r * Math.cos(Math.PI / n));
      l.lookAt(0, y, 0);
      if (snow) { const c = put(new THREE.Mesh(new THREE.BoxGeometry(span, 0.07, 0.52), snow), l.position.x, y + 0.19, l.position.z); c.rotation.copy(l.rotation); }
    }
    if (snow) for (let i = 0; i < 26; i++) {   // drifts banked against the edge
      const a = rnd() * TAU, d = put(new THREE.Mesh(new THREE.SphereGeometry(0.9 + rnd() * 1.1, 12, 6, 0, TAU, 0, Math.PI / 2), snow), 0, -0.05, 0);
      const r = radius + 1.2 + rnd() * 4; d.position.set(Math.cos(a) * r, -0.05, Math.sin(a) * r); d.scale.y = 0.28 + rnd() * 0.2; d.castShadow = false;
    }
  } else if (setting === 'fence') {
    const n = 44, r = radius + 0.95;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU; if (i % 11 === 5) continue;   // a few gaps where gates would be
      const p = put(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 1.25, 7), timber), Math.cos(a) * r, 0.6, Math.sin(a) * r); p.rotation.z = (rnd() - 0.5) * 0.07;
      for (const y of [0.45, 0.95]) {   // rails to the next post
        if ((i + 1) % 11 === 5) continue;
        const a1 = ((i + 1) / n) * TAU, len = 2 * r * Math.sin(Math.PI / n), am = (a + a1) / 2, rm = r * Math.cos(Math.PI / n);
        const rail = put(new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.07, 0.05), timber), Math.cos(am) * rm, y + (rnd() - 0.5) * 0.04, Math.sin(am) * rm);
        rail.lookAt(0, rail.position.y, 0); rail.rotateZ((rnd() - 0.5) * 0.05);
      }
    }
    const tuft = new THREE.MeshStandardMaterial({ color: M.floor.tufts ?? '#5d6b34', roughness: 1, flatShading: true });
    for (let i = 0; i < 70; i++) { const a = rnd() * TAU, rr = radius + 1.2 + rnd() * 10; const t = put(new THREE.Mesh(new THREE.ConeGeometry(0.18 + rnd() * 0.15, 0.3 + rnd() * 0.3, 5), tuft), Math.cos(a) * rr, 0.12, Math.sin(a) * rr); t.castShadow = false; }
  } else if (setting === 'pit') {
    const R = radius + 2.6, H = M.rim ?? 6;
    const face = stoneA.clone(); face.repeat.set(18, 3); face.needsUpdate = true;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.6, H, 40, 3, true), new THREE.MeshStandardMaterial({ map: face, roughness: 1, side: THREE.BackSide, flatShading: true }));
    const v = wall.geometry.attributes.position;   // chisel the face so it reads as cut rock, not a pipe
    for (let i = 0; i < v.count; i++) { const k = 1 + (rnd() - 0.5) * 0.06; v.setX(i, v.getX(i) * k); v.setZ(i, v.getZ(i) * k); }
    wall.geometry.computeVertexNormals(); wall.position.y = H / 2 - 0.02; wall.receiveShadow = true; arena.add(wall);
    const top = new THREE.Mesh(new THREE.RingGeometry(R + 0.3, 90, 64, 1), new THREE.MeshStandardMaterial({ color: M.ground ?? M.floor.base, roughness: 1 }));
    top.rotation.x = -Math.PI / 2; top.position.y = H; arena.add(top);
    for (let i = 0; i < 30; i++) { const a = rnd() * TAU; boulder(a, R - 0.4 - rnd() * 0.9, 0.25 + rnd() * 0.55, rnd() < 0.5 ? rockMat : rockMat2); }   // rubble at the foot
    for (let i = 0; i < 8; i++) {   // squared blocks the cutters left
      const a = rnd() * TAU, rr = R - 0.9 - rnd() * 0.5, b = put(new THREE.Mesh(new THREE.BoxGeometry(0.9 + rnd() * 0.6, 0.6 + rnd() * 0.4, 0.6 + rnd() * 0.4), rockMat), Math.cos(a) * rr, 0.35, Math.sin(a) * rr);
      b.rotation.y = rnd() * TAU;
    }
  } else if (setting === 'stakes') {
    const n = 52, r = radius + 0.95;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + (rnd() - 0.5) * 0.04, h = 1.0 + rnd() * 0.7;
      const st = put(new THREE.Mesh(new THREE.ConeGeometry(0.07, h, 6), timber), Math.cos(a) * r, h / 2 - 0.15, Math.sin(a) * r);
      st.lookAt(0, st.position.y, 0); st.rotateX(-Math.PI / 2 + 0.35 + (rnd() - 0.5) * 0.15);   // leaning out, points away from the fight
      st.rotateX(Math.PI);
    }
    const reedM = new THREE.MeshStandardMaterial({ color: M.floor.tufts ?? '#4a5228', roughness: 1 });
    for (let c = 0; c < 26; c++) {
      const a = rnd() * TAU, rr = radius + 1.6 + rnd() * 9;
      for (let k = 0; k < 9; k++) { const h = 0.8 + rnd() * 0.9, x = Math.cos(a) * rr + (rnd() - 0.5) * 0.8, z = Math.sin(a) * rr + (rnd() - 0.5) * 0.8; const reed = put(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.018, h, 4), reedM), x, h / 2, z); reed.rotation.set((rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3); reed.castShadow = false; }
    }
    const pool = new THREE.MeshStandardMaterial({ color: '#23271f', roughness: 0.15, metalness: 0.2 });
    for (let i = 0; i < 9; i++) { const a = rnd() * TAU, rr = radius + 2 + rnd() * 8; const w = put(new THREE.Mesh(new THREE.CircleGeometry(0.8 + rnd() * 1.4, 20), pool), Math.cos(a) * rr, 0.0, Math.sin(a) * rr); w.rotation.x = -Math.PI / 2; w.scale.y = 0.6 + rnd() * 0.4; w.castShadow = false; }
  }
}

// ---- the wastes: dunes, a pale moon, far crags, a wreck, a ruined keep and a field of the fallen ----------------
// All original, plain geometry: nothing here is modelled on any game's place or props.
function buildWastes(arena, scene, M, radius, rnd) {
  const put = (mesh, x, y, z, shadow = true) => { mesh.position.set(x, y, z); mesh.castShadow = shadow; mesh.receiveShadow = true; arena.add(mesh); return mesh; };
  // rolling dunes: a big displaced plane, flat where the fight is and swelling away from it
  const sandTex = sandTexture(M.floor); sandTex.repeat.set(26, 26);
  const g = new THREE.PlaneGeometry(200, 200, 160, 160); g.rotateX(-Math.PI / 2);
  const v = g.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const x = v.getX(i), z = v.getZ(i), d = Math.hypot(x, z), k = Math.min(1, Math.max(0, (d - radius - 1.2) / 14));
    const dune = Math.sin(x * 0.11 + Math.sin(z * 0.05) * 2) * 1.6 + Math.sin(z * 0.07 + x * 0.03) * 2.2 + Math.sin((x + z) * 0.21) * 0.35;
    v.setY(i, -0.02 + k * k * (dune * 0.7 * (M.flat ?? 1) + 0.9 + d * 0.012));
  }
  g.computeVertexNormals();
  const dunes = put(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: sandTex, color: M.floor.tint ?? '#e8c8b0', roughness: M.wet ? Math.min(1, M.wet + 0.25) : 1 })), 0, 0, 0, false);
  if (SURF_NOW?.floor) { applyPBR(dunes.material, SURF_NOW.floor, { repeat: [26, 26], normal: 1.2, rough: M.wet ? 0.8 : 1 }); dunes.material.color = scanTint(M.floor.tint ?? M.floor.base); }
  dunes.name = 'dunes';
  const groundAt = (x, z) => { const d = Math.hypot(x, z), k = Math.min(1, Math.max(0, (d - radius - 1.2) / 14)); return -0.02 + k * k * ((Math.sin(x * 0.11 + Math.sin(z * 0.05) * 2) * 1.6 + Math.sin(z * 0.07 + x * 0.03) * 2.2 + Math.sin((x + z) * 0.21) * 0.35) * 0.7 * (M.flat ?? 1) + 0.9 + d * 0.012); };

  const iron = new THREE.MeshStandardMaterial({ color: '#4a4440', roughness: 0.55, metalness: 0.75 });
  const rust = new THREE.MeshStandardMaterial({ color: '#5a3020', roughness: 0.85, metalness: 0.35 });
  const bone = new THREE.MeshStandardMaterial({ color: '#cdbfa4', roughness: 0.9 });
  const darkWood = new THREE.MeshStandardMaterial({ color: '#2e1e16', roughness: 1 });
  const cloth = new THREE.MeshStandardMaterial({ color: '#4a1a14', roughness: 1, side: THREE.DoubleSide });

  // the field of the fallen: blades stuck point-down, spears leaning, shields, skulls and ribs half buried
  const N = M.graveyard ?? 60;
  for (let i = 0; i < N; i++) {
    const a = rnd() * TAU, rr = radius + 1.0 + Math.pow(rnd(), 0.7) * 26, x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = groundAt(x, z), t = rnd();
    const grp = new THREE.Group(); grp.position.set(x, y, z); grp.rotation.y = rnd() * TAU; arena.add(grp);
    const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.castShadow = rr < 16; grp.add(m); return m; };
    if (t < 0.38) {        // a sword thrust into the sand, tilted
      const L = 0.7 + rnd() * 0.6; grp.rotation.x = (rnd() - 0.5) * 0.7; grp.rotation.z = (rnd() - 0.5) * 0.7;
      add(new THREE.BoxGeometry(0.06, L, 0.012), rnd() < 0.5 ? iron : rust, 0, L / 2 - 0.25, 0);
      add(new THREE.BoxGeometry(0.24, 0.035, 0.04), rust, 0, L - 0.25, 0); add(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6), darkWood, 0, L - 0.13, 0);
      if (rnd() < 0.3) { const rag = add(new THREE.PlaneGeometry(0.12, 0.4), cloth, 0.03, L - 0.42, 0); rag.rotation.z = 0.2; }
    } else if (t < 0.58) { // a spear or polearm, leaning hard
      const L = 1.6 + rnd() * 1.2; grp.rotation.z = 0.5 + rnd() * 0.6;
      add(new THREE.CylinderGeometry(0.02, 0.022, L, 6), darkWood, 0, L / 2 - 0.3, 0); add(new THREE.ConeGeometry(0.04, 0.24, 4), rust, 0, L - 0.18, 0);
      if (rnd() < 0.5) { const f = add(new THREE.PlaneGeometry(0.3, 0.5, 3, 3), cloth, 0.16, L - 0.55, 0); f.rotation.y = 0.3; }
    } else if (t < 0.7) {  // a round shield face-down, half swallowed
      const s = add(new THREE.CylinderGeometry(0.32 + rnd() * 0.12, 0.32, 0.05, 14), rnd() < 0.5 ? darkWood : rust, 0, 0.02, 0); s.rotation.set(0.4 + rnd() * 0.6, 0, (rnd() - 0.5) * 0.6);
      add(new THREE.SphereGeometry(0.06, 8, 6), iron, 0, 0.12, 0);
    } else if (t < 0.86) { // a skull and a scatter of long bones
      const sk = add(new THREE.SphereGeometry(0.1, 10, 8), bone, 0, 0.04, 0); sk.scale.set(1, 0.85, 1.2);
      add(new THREE.BoxGeometry(0.1, 0.05, 0.08), bone, 0, -0.02, 0.08);
      for (let k = 0; k < 3; k++) { const b = add(new THREE.CylinderGeometry(0.02, 0.025, 0.4, 6), bone, (rnd() - 0.5) * 0.6, 0.02, (rnd() - 0.5) * 0.6); b.rotation.set(Math.PI / 2, 0, rnd() * TAU); }
    } else {               // a ribcage arching out of the sand
      for (let k = 0; k < 6; k++) { const rib = add(new THREE.TorusGeometry(0.22 - k * 0.012, 0.016, 5, 12, Math.PI), bone, 0, 0, -0.25 + k * 0.1); rib.rotation.y = 0; }
      const sp = add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), bone, 0, 0.02, 0); sp.rotation.x = Math.PI / 2;
      grp.rotation.z = (rnd() - 0.5) * 0.4; grp.scale.setScalar(1 + rnd() * 1.4);
    }
  }
  // a few huge bones far out: something enormous died here once
  for (let i = 0; i < 4; i++) {
    const a = rnd() * TAU, rr = 24 + rnd() * 16, x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const grp = new THREE.Group(); grp.position.set(x, groundAt(x, z) - 0.5, z); grp.rotation.y = rnd() * TAU; arena.add(grp);
    for (let k = 0; k < 7; k++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(3.2 - k * 0.2, 0.18, 6, 16, Math.PI * 0.9), bone); rib.position.z = -3 + k * 1.0; rib.rotation.z = 0.15; rib.castShadow = true; grp.add(rib); }
  }

  // the wreck: a great broken hull on its side in the dunes, ribs showing where the planks have gone
  if (M.wreck) {
    const a = 2.3, rr = 46, wx = Math.cos(a) * rr, wz = Math.sin(a) * rr, hull = new THREE.Group();
    hull.position.set(wx, groundAt(wx, wz) - 1.5, wz); hull.rotation.set(0.12, a + 0.6, 0.38); arena.add(hull);
    const hm = new THREE.MeshStandardMaterial({ color: '#2a1a14', roughness: 1, side: THREE.DoubleSide, flatShading: true });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(6, 18, 10, 0, Math.PI * 1.25, Math.PI / 2, Math.PI / 2), hm); shell.scale.set(3.2, 1.2, 1); shell.rotation.y = -Math.PI * 0.12; hull.add(shell);
    for (let k = 0; k < 9; k++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.22, 5, 14, Math.PI * 0.9), hm); rib.position.x = 8 + k * 1.7; rib.rotation.set(0, Math.PI / 2, Math.PI * 1.05); rib.scale.y = 1.2; hull.add(rib); }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.5, 22, 7), hm); mast.position.set(2, 8, 0); mast.rotation.z = -0.5; hull.add(mast);
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 12, 6), hm); yard.position.set(-2, 14, 0); yard.rotation.set(0.3, 0, 1.2); hull.add(yard);
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(7, 6, 6, 6), cloth); sail.position.set(-1, 11, 0.6); sail.rotation.set(0.3, 0.2, 0.5);
    const sv = sail.geometry.attributes.position; for (let i = 0; i < sv.count; i++) sv.setZ(i, Math.sin(sv.getX(i) * 0.9) * 0.6 + (rnd() - 0.5) * 0.4); hull.add(sail);
  }

  // a ruined keep on the far ridge: broken towers and a curtain wall, read only as a silhouette through the haze
  if (M.castle) {
    const a = M.storm ? 0.9 : -0.9, rr = 72, keep = new THREE.Group(), km = new THREE.MeshStandardMaterial({ color: M.stone.column, roughness: 1, flatShading: true });
    keep.position.set(Math.cos(a) * rr, 6, Math.sin(a) * rr); keep.lookAt(0, 6, 0); arena.add(keep);
    const crag = new THREE.Mesh(new THREE.ConeGeometry(16, 18, 7), km); crag.position.y = -6; keep.add(crag);
    const tower = (x, h, w) => { const t = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.85, w, h, 8), km); t.position.set(x, 2 + h / 2, 0); keep.add(t); const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 1.1, h * 0.35, 8), km); roof.position.set(x, 2 + h + h * 0.17, 0); if (rnd() < 0.6) keep.add(roof); };
    tower(0, 22, 2.2); tower(-6, 14, 1.6); tower(6.5, 11, 1.5); tower(-11, 8, 1.2); tower(10, 16, 1.3);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(26, 6, 2), km); wall.position.y = 4; keep.add(wall);
    for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1, 2), km); m.position.set(-12 + i * 2.2, 7.5, 0); if (rnd() < 0.75) keep.add(m); }
  }

  // tall wind-cut crags ringing the far edge
  const P = M.peaks;
  if (P?.crag) {
    const cm = new THREE.MeshStandardMaterial({ color: P.color, roughness: 1, flatShading: true }), prng = mulberry(91);
    for (let i = 0; i < P.n; i++) {
      const a = (i / P.n) * TAU + (prng() - 0.5) * 0.5, rr = P.r[0] + prng() * (P.r[1] - P.r[0]), h = P.h[0] + prng() * (P.h[1] - P.h[0]);
      const geo = new THREE.CylinderGeometry(h * P.w * 0.45, h * P.w, h, 7, 6); const gv = geo.attributes.position;
      for (let k = 0; k < gv.count; k++) { const kk = 0.75 + prng() * 0.5; gv.setX(k, gv.getX(k) * kk); gv.setZ(k, gv.getZ(k) * kk); }
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, cm); m.position.set(Math.cos(a) * rr, h / 2 - 2, Math.sin(a) * rr); m.rotation.set((prng() - 0.5) * 0.15, P.tilt ? -a : prng() * TAU, P.tilt ? P.tilt * (0.7 + prng() * 0.6) : (prng() - 0.5) * 0.15); arena.add(m);
    }
  }

  // the ruined causeway: golden grass in clumps, autumn trees, broken columns and fallen blocks
  if (M.grass) {
    const blade = new THREE.ConeGeometry(0.025, 1, 3, 1, true); blade.translate(0, 0.5, 0);
    const parts = []; for (let k = 0; k < 7; k++) { const b = blade.clone(); b.scale(1, 0.6 + (k % 3) * 0.25, 1); b.rotateZ((k / 7 - 0.5) * 0.9); b.rotateY(k * 2.4); b.translate((k % 3 - 1) * 0.05, 0, ((k * 5) % 3 - 1) * 0.05); parts.push(b); }
    const tuftGeo = mergeGeos(parts);
    const tufts = new THREE.InstancedMesh(tuftGeo, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide }), M.grass);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < M.grass; i++) {
      const a = rnd() * TAU, rr = i < 160 ? radius * (0.55 + rnd() * 0.5) : radius + 0.4 + Math.pow(rnd(), 1.3) * 40, x = Math.cos(a) * rr, z = Math.sin(a) * rr;
      const big = rr > radius ? 0.35 + rnd() * 0.5 : 0.12 + rnd() * 0.12;
      ps.set(x, groundAt(x, z) - 0.02, z); q.setFromAxisAngle(up, rnd() * TAU); sc.set(big * 1.6, big, big * 1.6);
      m4.compose(ps, q, sc); tufts.setMatrixAt(i, m4);
      const gh = M.grassHSL ?? [0.1, 0.6, 0.22]; col.setHSL(gh[0] + rnd() * 0.04, gh[1] + rnd() * 0.25 * gh[1] / 0.6, gh[2] + rnd() * 0.14); tufts.setColorAt(i, col);
    }
    tufts.receiveShadow = true; arena.add(tufts);
  }
  if (M.trees) {
    const bark = new THREE.MeshStandardMaterial({ color: '#3a3026', roughness: 1 });
    const leaves = [new THREE.MeshStandardMaterial({ color: '#d87a1e', roughness: 0.9, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#e8a030', roughness: 0.9, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#b85a1a', roughness: 0.9, flatShading: true })];
    for (let i = 0; i < M.trees; i++) {
      const a = rnd() * TAU, rr = 15 + rnd() * 32, x = Math.cos(a) * rr, z = Math.sin(a) * rr, t = new THREE.Group(), H = 2.4 + rnd() * 1.6;
      t.position.set(x, groundAt(x, z) - 0.1, z); arena.add(t);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, H, 6), bark); trunk.position.y = H / 2; trunk.rotation.z = (rnd() - 0.5) * 0.25; trunk.castShadow = true; t.add(trunk);
      const L = leaves[i % 3];
      if (M.bare) {   // dead trees: a few crooked limbs and no leaf at all
        for (let k = 0; k < 5; k++) {
          const len = 0.8 + rnd() * 1.1, b = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.08, len, 5), bark);
          b.position.set(0, H * (0.55 + rnd() * 0.4), 0); b.rotation.set((rnd() - 0.5) * 1.6, rnd() * TAU, 0.6 + rnd() * 0.7);
          b.translateY(len / 2); b.castShadow = true; t.add(b);
        }
        continue;
      }
      for (let k = 0; k < 11; k++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7 + rnd() * 0.7, 1), L); b.position.set((rnd() - 0.5) * 2.6, H - 0.6 + rnd() * 1.8, (rnd() - 0.5) * 2.6); b.scale.y = 0.75; b.castShadow = true; t.add(b); }
    }
  }
  if (M.pillars) {
    const ptex = stoneTexture('#8a857a', [64, 40], [40, 6, 44]); ptex.wrapS = ptex.wrapT = THREE.RepeatWrapping; ptex.repeat.set(2, 3);
    const pm = new THREE.MeshStandardMaterial({ map: ptex, color: '#d8d2c4', roughness: 0.95 });
    for (let i = 0; i < M.pillars; i++) {
      const a = (i / M.pillars) * TAU + rnd() * 0.6, rr = i === 0 ? radius + 4.5 : 11 + rnd() * 22, x = Math.cos(a) * rr, z = Math.sin(a) * rr, y = groundAt(x, z);
      const whole = i < 2 || rnd() < 0.35, H = whole ? 8 + rnd() * 3 : 1.5 + rnd() * 3.5, p = new THREE.Group(); p.position.set(x, y, z); p.rotation.y = rnd() * TAU; arena.add(p);
      const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 1.5), pm); base.position.y = 0.2; p.add(base);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, H, 16), pm); shaft.position.y = 0.45 + H / 2; p.add(shaft);
      for (const r2 of [0.8, 0.35]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 6, 16), pm); ring.rotation.x = Math.PI / 2; ring.position.y = 0.45 + H * r2; p.add(ring); }
      if (whole) {
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.45, 1.3), pm); cap.position.y = 0.45 + H + 0.22; p.add(cap);
        const fig = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 1.4, 7), pm); fig.position.y = 0.45 + H + 1.1; p.add(fig);   // a weathered statue, worn faceless
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), pm); head.position.y = 0.45 + H + 1.95; p.add(head);
      } else {
        const chunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.2, 16), pm); chunk.position.set(1.4, 0.4, 0.3); chunk.rotation.set(0.2, 0, Math.PI / 2); p.add(chunk);
      }
      p.traverse((o) => { if (o.isMesh) { o.castShadow = rr < 20; o.receiveShadow = true; } });
    }
  }
  if (M.rubble) {
    const rm = new THREE.MeshStandardMaterial({ color: '#77736a', roughness: 1, flatShading: true });
    for (let i = 0; i < M.rubble; i++) {
      const a = rnd() * TAU, rr = radius + 1 + rnd() * 30, x = Math.cos(a) * rr, z = Math.sin(a) * rr, s2 = 0.3 + rnd() * 1.1;
      const b = new THREE.Mesh(rnd() < 0.6 ? new THREE.BoxGeometry(s2 * 1.6, s2 * 0.5, s2) : new THREE.DodecahedronGeometry(s2 * 0.6, 0), rm);
      b.position.set(x, groundAt(x, z) + s2 * 0.15, z); b.rotation.set((rnd() - 0.5) * 0.5, rnd() * TAU, (rnd() - 0.5) * 0.5); b.castShadow = rr < 18; b.receiveShadow = true; arena.add(b);
    }
    // a low broken wall line off to one side, the old causeway's parapet
    for (let k = 0; k < 9; k++) { if (rnd() < 0.3) continue; const a = 3.6 + k * 0.07, rr = 16, b = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.6 + rnd() * 1.4, 0.6), rm); b.position.set(Math.cos(a) * rr, groundAt(Math.cos(a) * rr, Math.sin(a) * rr) + 0.4, Math.sin(a) * rr); b.rotation.y = -a + Math.PI / 2; b.castShadow = true; arena.add(b); }
  }

  // the moon: a pale disc with soft craters and a halo, hung low in the daylight sky (no fog, so the haze can't eat it)
  if (M.moon) {
    const Mo = M.moon;
    const tex = canvasTex(256, 256, (c, w, h) => {
      const halo = c.createRadialGradient(128, 128, 40, 128, 128, 128); halo.addColorStop(0, Mo.glow); halo.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = halo; c.fillRect(0, 0, w, h);
      const disc = c.createRadialGradient(110, 108, 10, 128, 128, 56); disc.addColorStop(0, '#ffffff'); disc.addColorStop(1, Mo.color);
      c.fillStyle = disc; c.beginPath(); c.arc(128, 128, 56, 0, TAU); c.fill();
      const r2 = mulberry(5); for (let i = 0; i < 26; i++) { const a = r2() * TAU, d = r2() * 46; c.fillStyle = `rgba(150,160,170,${0.12 + r2() * 0.2})`; c.beginPath(); c.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 2 + r2() * 9, 0, TAU); c.fill(); }
    });
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, fog: false, depthWrite: false }));
    const az = Mo.at[0] * TAU, el = Mo.at[1];
    moon.position.set(Math.cos(az) * 70 * Math.cos(el), 70 * Math.sin(el), Math.sin(az) * 70 * Math.cos(el)); moon.scale.setScalar(Mo.size * 2.2); moon.renderOrder = -1; arena.add(moon);
  }

  // low drifting haze banks: big soft sprites on the dunes that slowly slide with the wind
  const hazeTex = canvasTex(128, 64, (c, w, h) => { const gr = c.createRadialGradient(64, 32, 0, 64, 32, 64); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = gr; c.fillRect(0, 0, w, h); });
  const haze = [];
  for (let i = 0; i < 26; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: hazeTex, color: M.fog[0], transparent: true, opacity: 0.18 + rnd() * 0.18, depthWrite: false, fog: false }));
    const a = rnd() * TAU, rr = 14 + rnd() * 40; s.position.set(Math.cos(a) * rr, 0.8 + rnd() * 2.5, Math.sin(a) * rr); s.scale.set(18 + rnd() * 22, 3 + rnd() * 4, 1);
    arena.add(s); haze.push({ s, v: 0.4 + rnd() * 0.8 });
  }

  // storm: a far flicker of red lightning lighting the cloud deck now and then
  let flash = null, flashT = 0, nextFlash = 3;
  if (M.storm) { flash = new THREE.DirectionalLight('#ff8a7a', 0); flash.position.set(-20, 40, -30); scene.add(flash); }
  return (time, dt) => {
    for (const h of haze) { h.s.position.x += h.v * dt; if (h.s.position.x > 60) h.s.position.x = -60; }
    if (flash) {
      nextFlash -= dt;
      if (nextFlash <= 0) { flashT = 0.35; nextFlash = 4 + Math.random() * 9; }
      if (flashT > 0) { flashT -= dt; flash.intensity = flashT > 0 ? (Math.random() < 0.5 ? 3.5 : 0.6) * (flashT / 0.35) : 0; }
    }
  };
}

// ?light=hdr: the map's own sky, sun and ground baked into a prefiltered environment, so armour reflects the
// sky it stands under and the shade side of a fighter picks up its colour, instead of a grey studio room.
export function skyEnvironment(renderer, scene, map) {
  const M = MAPS[map] ?? MAPS.coliseum, env = new THREE.Scene();
  const tex = canvasTex(8, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); [0, 0.45, 0.62, 0.7, 1].forEach((at, i) => gr.addColorStop(at, M.sky[i])); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide })));
  // the ground bounce: the arena floor's colour, darkened
  const ground = new THREE.Mesh(new THREE.CircleGeometry(48, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(M.ground ?? M.floor.base).multiplyScalar(0.55) }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -2; env.add(ground);
  // the sun as a hot disc, so polished plate shows a highlight from the same place the shadows fall from
  const sd = new THREE.Vector3(...M.light.sun[2]).normalize();
  const sun = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(M.light.sun[0]).multiplyScalar(6 * M.light.sun[1]) }));
  sun.position.copy(sd.multiplyScalar(44)); env.add(sun);
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture; pm.dispose();
  scene.environmentIntensity = M.hdr?.env ?? 0.95;
}

// A map built offline in Blender (maps.js setting 'glb'): walls, floor, banners and gates come in one GLB. The sand
// floor stays until the model is in, so the fight never stands on nothing; then the model's own flagstones take over.
// The lower enclosure receives shadows; only the projecting masonry and parapet cast them.
function loadArenaModel(arena, M, floor) {
  new GLTFLoader().loadAsync(new URL('./' + M.glb, import.meta.url).href).then((g) => {
    const root = g.scene; root.rotation.y = M.glbTurn ?? 0; root.name = 'arena-model';
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = true;
      o.castShadow = /^ashlar_(masonry|merlons|cornice)/.test(o.name);
      for (const m of [o.material].flat()) {
        if (m.name === 'banner_cloth') { m.transparent = false; m.alphaTest = 0.5; m.depthWrite = true; }   // cut-out, never sorted
        if (m.map) m.map.anisotropy = 8;
      }
    });
    arena.add(root); floor.visible = false;
  }).catch((e) => console.warn('arena model failed; keeping the sand', e));
}

export function buildArena(scene, { radius = 7.0, map = 'coliseum', hdr = false, reducedWeather = false } = {}) {
  const M0 = MAPS[map] ?? MAPS.coliseum;
  // under ?light=hdr the sky does the fill, so the flat hemisphere fill drops back and a map can retune its sun
  const M = hdr ? { ...M0, ...(M0.hdr?.fog ? { fog: M0.hdr.fog } : {}), ...(M0.hdr?.floor ? { floor: { ...M0.floor, ...M0.hdr.floor } } : {}),
    light: { ...M0.light, hemi: [M0.light.hemi[0], M0.light.hemi[1], M0.light.hemi[2] * (M0.hdr?.hemi ?? 0.8)], sun: [M0.light.sun[0], M0.hdr?.sun ?? M0.light.sun[1], M0.light.sun[2]] } } : M0;
  const arena = new THREE.Group(); scene.add(arena);
  const rnd = mulberry(2024);
  let wastesTick = null;

  scene.background = new THREE.Color(M.bg);
  scene.fog = new THREE.FogExp2(M.fog[0], M.fog[1]);

  // lights: the map's sky, one sun for shadows, torches for the colour
  scene.add(new THREE.HemisphereLight(...M.light.hemi));
  const sun = new THREE.DirectionalLight(M.light.sun[0], M.light.sun[1]);
  sun.position.set(...M.light.sun[2]); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  // hdr: a 4k map over a tighter box, twice the texels on the fighters, so a blade or a finger throws a crisp shadow
  if (hdr) { sun.shadow.mapSize.set(4096, 4096); Object.assign(sun.shadow.camera, { left: -7.6, right: 7.6, top: 7.6, bottom: -7.6 }); sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; }
  scene.add(sun);
  if (M.light.rim) {
    const [color, intensity, position] = M.light.rim;
    const rim = new THREE.DirectionalLight(color, intensity);
    rim.position.set(...position);
    scene.add(rim);
  }

  // sand floor
  const sandTex = sandTexture(M.floor);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(radius + 0.6, 96), new THREE.MeshStandardMaterial({ map: sandTex, roughness: M.wet ?? 1, metalness: M.wet ? 0.08 : 0, transparent: !!M.grim,
    alphaMap: M.grim ? canvasTex(256, 256, (g, w, h) => { const gr = g.createRadialGradient(128, 128, 90, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, { srgb: false }) : null }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.renderOrder = -2; arena.add(floor);
  // souls look: the painted sand gives way to a photographed ground scan, pulled toward the map's own palette
  const SURF = SOULS ? (MAP_SURFACE[map] ?? MAP_SURFACE.coliseum) : null; SURF_NOW = SURF;
  if (SURF?.floor) { applyPBR(floor.material, SURF.floor, { repeat: [5, 5], normal: 1.3, rough: M.wet ? 0.7 : 1 }); floor.material.color = scanTint(M.floor.tint ?? M.floor.base); }
  // worn circle and spawn marks
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(`rgb(${M.floor.rake[0]})`), transparent: true, opacity: 0.55 });
  if (M.ring) for (const r of [2.9]) { const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r + 0.04, 96), ringMat); m.rotation.x = -Math.PI / 2; m.position.y = 0.004; arena.add(m); }

  // Setting: only the coliseum is a walled bowl with stands. Every other map is open ground with its own edge
  // (boulders, standing stones, a fence, stakes, a quarry face) and a few onlookers on foot, or none.
  const setting = M.setting ?? 'bowl', bowlMap = setting === 'bowl';
  // stepped bowl: wall, then tiers climbing outward
  const stoneA = M.wood ? plankTexture(M.wood) : stoneTexture('#6f685d', [96, 52], M.stone.wall); stoneA.repeat.set(M.wood ? 28 : 24, 1); stoneA.wrapS = stoneA.wrapT = THREE.RepeatWrapping;
  const stoneB = M.wood ? plankTexture(M.wood) : stoneTexture('#5f594f', [128, 48], M.stone.stand); stoneB.repeat.set(M.wood ? 60 : 40, M.wood ? 1 : 3); stoneB.wrapS = stoneB.wrapT = THREE.RepeatWrapping;
  const tiers = M.tiers ?? 7;   // outdoor maps keep a low stand so the landscape shows over it
  const prof = [[radius + 0.65, -0.05], [radius + 0.65, 2.1], [radius + 0.95, 2.1]];
  let rr = radius + 0.95, hh = 2.1;
  for (let i = 0; i < tiers; i++) { hh += 0.55; prof.push([rr, hh]); rr += 0.95; prof.push([rr, hh]); }
  if (bowlMap) {
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 128),
      new THREE.MeshStandardMaterial({ map: stoneB, roughness: 0.95, side: THREE.DoubleSide }));
    bowl.receiveShadow = true; arena.add(bowl);
    if (SURF && !M.wood) { applyPBR(bowl.material, SURF.stand, { repeat: [40, 6], normal: 1.2 }); bowl.material.color = scanTint(`hsl(${M.stone.stand[0]},${M.stone.stand[1]}%,${M.stone.stand[2]}%)`, 0.6, true); }
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.64, radius + 0.64, 2.15, 128, 1, true),
      new THREE.MeshStandardMaterial({ map: stoneA, roughness: 0.95, side: THREE.BackSide }));
    wall.position.y = 1.02; wall.receiveShadow = true; arena.add(wall);
    if (SURF && !M.wood) { applyPBR(wall.material, SURF.wall, { repeat: [22, 1], normal: 1.4 }); wall.material.color = scanTint(`hsl(${M.stone.wall[0]},${M.stone.wall[1]}%,${M.stone.wall[2]}%)`, 0.55, true); }
    const cap = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.8, 0.14, 8, 128), new THREE.MeshStandardMaterial({ color: M.stone.cap, roughness: 0.9 }));
    cap.rotation.x = Math.PI / 2; cap.position.y = 2.12; arena.add(cap);
  } else if (setting === 'dunes') wastesTick = buildWastes(arena, scene, M, radius, rnd);
  else if (setting === 'glb') loadArenaModel(arena, M, floor);
  else buildEdge(arena, M, radius, rnd, setting, { stoneA, stoneB });

  // outer colonnade with a lintel and a dusk sky behind it
  const colMat = new THREE.MeshStandardMaterial({ color: M.stone.column, roughness: 0.9 });
  const outerR = rr + 1.4, colH = 7.5;
  for (let i = 0; i < (M.colonnade === false || !bowlMap ? 0 : 32); i++) {
    const a = (i / 32) * TAU;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, colH, 10), colMat);
    col.position.set(Math.cos(a) * outerR, hh + colH / 2 - 0.4, Math.sin(a) * outerR); col.castShadow = false; arena.add(col);
  }
  if (M.colonnade !== false && bowlMap) {
    const lintel = new THREE.Mesh(new THREE.TorusGeometry(outerR, 0.55, 8, 128), colMat);
    lintel.rotation.x = Math.PI / 2; lintel.position.y = hh + colH - 0.2; arena.add(lintel);
  }
  // open ground beyond the stand, tinted like the map's far floor, so outdoor maps have a horizon to stand on
  if ((M.colonnade === false || !bowlMap) && setting !== 'dunes' && setting !== 'glb') {
    const gIn = bowlMap ? rr - 0.2 : radius + 0.55, gY = bowlMap ? hh - 0.02 - (M.groundDrop ?? 0) : -0.01;
    const ground = new THREE.Mesh(new THREE.RingGeometry(gIn, 90, 96, 1), new THREE.MeshStandardMaterial({ color: M.ground ?? M.floor.base, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = gY; ground.receiveShadow = true; arena.add(ground);
    if (SURF_NOW?.floor) { applyPBR(ground.material, SURF_NOW.floor, { repeat: [60, 60], normal: 1 }); ground.material.color = scanTint(M.ground ?? M.floor.base, 0.7, true); }
  }
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), new THREE.MeshBasicMaterial({
    side: THREE.BackSide, fog: false,
    map: canvasTex(8, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); [0, 0.45, 0.62, 0.7, 1].forEach((at, i) => gr.addColorStop(at, M.sky[i])); g.fillStyle = gr; g.fillRect(0, 0, w, h); }),
  }));
  scene.add(sky);

  // distant landforms beyond the colonnade: volcano cones, snow peaks, rolling hills, mesas, marsh hummocks
  const P = M.peaks;
  if (P) {
    const pm = new THREE.MeshStandardMaterial({ color: P.color, roughness: 1, flatShading: true });
    const capM = P.cap ? new THREE.MeshStandardMaterial({ color: P.cap, roughness: 0.9, flatShading: true }) : null;
    const prng = mulberry(77);
    const peak = (a, r, h, w, mat = pm) => {
      const g = new THREE.Group(); g.position.set(Math.cos(a) * r, -1, Math.sin(a) * r); arena.add(g);
      let m;
      if (P.round) { m = new THREE.Mesh(new THREE.SphereGeometry(h * w, 12, 6, 0, TAU, 0, Math.PI / 2), mat); m.scale.y = 1 / w; }
      else if (P.mesa) { m = new THREE.Mesh(new THREE.CylinderGeometry(h * w * 0.75, h * w, h, 7), mat); m.position.y = h / 2; }
      else { m = new THREE.Mesh(new THREE.ConeGeometry(h * w, h, 7 + ((prng() * 4) | 0)), mat); m.position.y = h / 2; m.rotation.y = prng() * TAU; }
      g.add(m);
      if (capM && !P.round && !P.mesa) { const ch = h * (P.capFrac ?? 0.3); const c = new THREE.Mesh(new THREE.ConeGeometry(h * w * (ch / h) * 1.03, ch, m.geometry.parameters.radialSegments), capM); c.position.y = h - ch / 2 + 0.02; c.rotation.y = m.rotation.y; g.add(c); }
      return g;
    };
    for (let i = 0; i < P.n; i++) peak((i / P.n) * TAU + (prng() - 0.5) * 0.4, P.r[0] + prng() * (P.r[1] - P.r[0]), P.h[0] + prng() * (P.h[1] - P.h[0]), P.w * (0.8 + prng() * 0.4));
    if (P.hero) {   // the volcano: a broad cone with a dull glow in the crater and a smoke smudge above it
      const H = P.hero, g = peak(H.a, H.r, H.h, H.w / H.h, new THREE.MeshStandardMaterial({ color: H.color, roughness: 1, flatShading: true }));
      if (H.glow) {
        const tex = canvasTex(64, 64, (c) => { const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, H.glow); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); });
        const s1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
        s1.scale.set(16, 8, 1); s1.position.y = H.h - 1; g.add(s1);
        const smoke = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(64, 64, (c) => { const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(40,32,30,0.7)'); gr.addColorStop(1, 'rgba(40,32,30,0)'); c.fillStyle = gr; c.fillRect(0, 0, 64, 64); }), transparent: true, depthWrite: false }));
        smoke.scale.set(30, 22, 1); smoke.position.y = H.h + 12; g.add(smoke);
      }
    }
  }

  // crowd: dim, mostly still, a slow shimmer
  const crowdN = bowlMap ? 900 : (M.onlookers ?? 0);
  const crowdPart = (top, bottom, height, x, y) => {
    const g = new THREE.CylinderGeometry(top, bottom, height, 6);
    g.translate(x, y, 0); return g;
  };
  const bodyGeo = SOULS ? mergeGeos([
    crowdPart(.20, .15, .48, 0, .15),
    crowdPart(.075, .06, .40, -.24, .08), crowdPart(.075, .06, .40, .24, .08),
    crowdPart(.085, .065, .35, -.09, -.25), crowdPart(.085, .065, .35, .09, -.25),
  ]) : new THREE.CapsuleGeometry(0.2, 0.42, 3, 6);
  const headGeo = new THREE.SphereGeometry(SOULS ? 0.11 : 0.13, 8, 6);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), crowdN);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: '#8a6a52', roughness: 1 }), crowdN);
  const col = new THREE.Color(); const crowd = [];
  for (let i = 0; i < crowdN; i++) {
    const tier = Math.floor(rnd() * tiers);
    // open maps: onlookers stand on the ground in a loose band beyond the edge (or on the quarry rim), in clumps
    const rim = M.rim ?? 0;
    const rad = bowlMap ? radius + 1.25 + tier * 0.95 + rnd() * 0.5 : (rim ? radius + 2.2 + rnd() * 1.4 : radius + 2.4 + rnd() * 2.2);
    const y = bowlMap ? 2.1 + (tier + 1) * 0.55 : rim;
    const a = bowlMap ? rnd() * TAU : ((Math.floor(rnd() * 9) + 0.5) / 9) * TAU + (rnd() - 0.5) * 0.45;
    crowd.push({ x: Math.cos(a) * rad, y, z: Math.sin(a) * rad, ph: rnd() * TAU, s: 0.85 + rnd() * 0.3, a });
    const C = M.crowd; col.setHSL(rnd() < 0.5 ? C.hue[0] + rnd() * C.hue[1] : rnd(), C.sat[0] + rnd() * C.sat[1], C.light[0] + rnd() * C.light[1]);
    if (SOULS) col.lerp(new THREE.Color('#302b27'), 0.58);
    bodies.setColorAt(i, col);
  }
  bodies.castShadow = false; if (crowdN) arena.add(bodies, heads);
  const dummy = new THREE.Object3D();
  const placeCrowd = (time) => {
    for (let i = 0; i < crowdN; i++) {
      const c = crowd[i]; const bob = Math.max(0, Math.sin(time * 2.2 + c.ph)) * 0.04;
      dummy.position.set(c.x, c.y + 0.4 * c.s + bob, c.z); dummy.rotation.set(0, -c.a - Math.PI / 2, 0); dummy.scale.setScalar(c.s); dummy.updateMatrix(); bodies.setMatrixAt(i, dummy.matrix);
      dummy.position.set(c.x, c.y + 0.98 * c.s + bob, c.z); dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
    }
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true;
  };
  placeCrowd(0);

  // The boundary is not a fence: a lime-wash ring painted on the sand. The sim holds every fighter's centre inside
  // radius - wallMargin (6.65 m); the paint sits where their feet reach, so it reads as the edge without a rail.
  const woodMat = new THREE.MeshStandardMaterial({ color: '#5a4430', roughness: 0.9 }), ironMat = new THREE.MeshStandardMaterial({ color: '#3a3836', roughness: 0.5, metalness: 0.7 });
  if (M.ring) {   // only maps that set ring: true paint the boundary circle on the sand
    const half = radius + 0.3, N = 2048, px = N / (2 * half);
    const paint = canvasTex(N, N, (g) => {
      g.clearRect(0, 0, N, N); g.lineCap = 'round';
      const cx = N / 2, R = (radius - 0.08) * px;
      for (let i = 0; i < 900; i++) {           // overlapping brush strokes, uneven and scuffed
        const a0 = rnd() * TAU, len = 0.02 + rnd() * 0.05;
        g.strokeStyle = `rgba(${M.floor.paint},${0.25 + rnd() * 0.45})`; g.lineWidth = (0.05 + rnd() * 0.06) * px;
        g.beginPath(); g.arc(cx, cx, R + (rnd() - 0.5) * 0.035 * px, a0, a0 + len); g.stroke();
      }
      g.globalCompositeOperation = 'destination-out';  // scuffs where feet have dragged through it
      for (let i = 0; i < 160; i++) { const a = rnd() * TAU, r = R + (rnd() - 0.5) * 0.12 * px; g.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.6})`; g.beginPath(); g.ellipse(cx + Math.cos(a) * r, cx + Math.sin(a) * r, (0.03 + rnd() * 0.08) * px, (0.015 + rnd() * 0.03) * px, a, 0, TAU); g.fill(); }
    });
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(2 * half, 2 * half), new THREE.MeshStandardMaterial({ map: paint, transparent: true, depthWrite: false, roughness: 1 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.006; ring.receiveShadow = true; ring.name = 'boundary-paint'; arena.add(ring);
  }

  // torches outside the painted ring; real point lights for four of them
  const torches = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: '#ffb347', fog: false });
  const glowTex = canvasTex(64, 64, (g, w, h) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,200,110,0.95)'); gr.addColorStop(0.35, 'rgba(255,140,50,0.35)'); gr.addColorStop(1, 'rgba(255,100,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  for (let i = 0; i < (bowlMap ? 8 : (M.torches ?? 4) * 2); i += bowlMap ? 1 : 2) {
    const a = (i / 8) * TAU + TAU / 16, r2 = radius + (bowlMap ? 0.52 : 0.85);   // against the wall face, outside the painted ring
    const g = new THREE.Group(); g.position.set(Math.cos(a) * r2, 0, Math.sin(a) * r2); arena.add(g);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.9, 8), woodMat); pole.position.y = 0.95; pole.castShadow = true; g.add(pole);
    const bowlM = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.09, 0.2, 10, 1, true), ironMat); bowlM.position.y = 1.95; g.add(bowlM);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.34, 8), flameMat); flame.position.y = 2.14; g.add(flame);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); glow.scale.set(1.5, 1.5, 1); glow.position.y = 2.15; g.add(glow);
    let light = null;
    if (i % 2 === 0) { light = new THREE.PointLight('#ff9a42', 14 * M.light.torch, 13, 1.6); light.position.y = 2.2; g.add(light); }
    torches.push({ flame, glow, light, ph: rnd() * TAU });
  }

  // banners hung on the wall: one neutral run of all eleven, plus two hero slots that follow the fighters
  const bannerGeo = new THREE.PlaneGeometry(1.15, 2.1, 6, 8);
  const banners = [];
  const ids = Object.keys(INSPIRATIONS);
  const hang = (insId, a, y = 2.0, scale = 1) => {
    const m = new THREE.Mesh(bannerGeo, new THREE.MeshStandardMaterial({ map: bannerTexture(insId), roughness: 0.95, side: THREE.DoubleSide }));
    m.position.set(Math.cos(a) * (radius + 0.58), y + 2.1 * scale / 2, Math.sin(a) * (radius + 0.58)); m.lookAt(0, m.position.y, 0); m.scale.setScalar(scale); m.castShadow = false;
    m.userData = { base: bannerGeo.attributes.position.array.slice(), ph: rnd() * TAU, ins: insId }; arena.add(m); banners.push(m);
    if (setting === 'glb') m.visible = false;   // the model hangs its own banners
    else if (!bowlMap) {   // no wall to hang from: a standard on a pole, pushed out past the edge
      const out = radius + 1.0, top = y + 2.1 * scale + 0.25;
      m.position.set(Math.cos(a) * out, m.position.y, Math.sin(a) * out);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, top, 8), woodMat);
      pole.position.set(Math.cos(a) * (out + 0.05), top / 2, Math.sin(a) * (out + 0.05)); pole.castShadow = true; arena.add(pole);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3 * scale, 6), woodMat);
      bar.position.set(m.position.x, top - 0.12, m.position.z); bar.lookAt(0, bar.position.y, 0); bar.rotateX(Math.PI / 2); bar.rotateZ(Math.PI / 2); arena.add(bar);
    }
    return m;
  };
  for (let i = 0; i < (bowlMap ? 22 : 0); i++) { if (i % 2 === 1) hang(ids[(i >> 1) % ids.length], (i / 22) * TAU + 0.1, 0.1, 0.62); }
  const hero = { red: hang('rome', -Math.PI / 2 - 0.34, 0.55, 1.35), blue: hang('rome', Math.PI / 2 + 0.34, 0.55, 1.35) };
  hero.red2 = hang('rome', -Math.PI / 2 + 0.34, 0.55, 1.35); hero.blue2 = hang('rome', Math.PI / 2 - 0.34, 0.55, 1.35);
  // Fighters start at z = -2.2 (red) and z = +2.2 (blue); three.js z maps to the sim's z, x to x.
  const setHeroBanners = (redIns, blueIns) => {
    for (const [m, ins] of [[hero.red, redIns], [hero.red2, redIns], [hero.blue, blueIns], [hero.blue2, blueIns]]) {
      m.material.map = bannerTexture(ins); m.material.needsUpdate = true; m.userData.ins = ins;
    }
  };

  // floating particles: dust, ash and embers, snow, pollen, drizzle; each wraps inside the bowl
  const motes = (M.motes ?? []).map((D) => {
    const n = D.n, pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, r = rnd() * (radius + 1);
      pos.set([Math.cos(a) * r, 0.15 + rnd() * D.top, Math.sin(a) * r], i * 3);
      vel.push([(rnd() - 0.5) * D.drift, D.vy[0] + rnd() * (D.vy[1] - D.vy[0]), (rnd() - 0.5) * D.drift]);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: D.color, size: D.size, map: SPARK, transparent: true, opacity: D.opacity, depthWrite: false, sizeAttenuation: true }));
    arena.add(pts);
    return { D, pts, vel };
  });
  const dust = motes[0]?.pts ?? null;

  const weather = buildArenaWeather(arena, map, radius, { reduced: reducedWeather });
  let crowdAcc = 0;
  function update(time, dt) {
    for (const t of torches) {
      const f = 0.82 + 0.18 * Math.sin(time * 11 + t.ph) * Math.sin(time * 7.3 + t.ph * 2) + (Math.random() - 0.5) * 0.06;
      t.flame.scale.set(0.9 + 0.2 * f, 0.8 + 0.5 * f, 0.9 + 0.2 * f); t.glow.material.opacity = 0.7 + 0.3 * f;
      if (t.light) t.light.intensity = (11 + 6 * f) * M.light.torch;
    }
    for (const b of banners) {
      const pos = b.geometry.attributes.position, base = b.userData.base;
      // shared geometry: animate per-mesh by writing then reading would clash, so sway the mesh instead
      b.rotation.z = Math.sin(time * 0.9 + b.userData.ph) * 0.012; b.rotation.x = Math.sin(time * 0.7 + b.userData.ph * 1.7) * 0.012;
    }
    for (const { D, pts, vel } of motes) {
      const p = pts.geometry.attributes.position, A = p.array, n = vel.length;
      for (let i = 0; i < n; i++) {
        const sway = D.fall ? Math.sin(time * 0.8 + i) * 0.04 : 0;
        A[i * 3] += (vel[i][0] + sway) * dt; A[i * 3 + 1] += vel[i][1] * dt; A[i * 3 + 2] += vel[i][2] * dt;
        const reach=radius+2;
        if(A[i*3]>reach) A[i*3]-=reach*2;
        else if(A[i*3]<-reach) A[i*3]+=reach*2;
        if(A[i*3+2]>reach) A[i*3+2]-=reach*2;
        else if(A[i*3+2]<-reach) A[i*3+2]+=reach*2;
        if (A[i * 3 + 1] > D.top) A[i * 3 + 1] = 0.15;
        else if (A[i * 3 + 1] < 0.02) A[i * 3 + 1] = D.top;
      }
      p.needsUpdate = true;
    }
    wastesTick?.(time, dt);
    weather.update(time);
    crowdAcc += dt; if (crowdAcc > 0.066) { crowdAcc = 0; placeCrowd(time); }
  }

  // crowd roar level 0..1 raises the bob (call from hits)
  return { group: arena, update, setHeroBanners, sun, radius, sky, map: M.name ? map : 'coliseum', mapName: M.name, dust };
}
