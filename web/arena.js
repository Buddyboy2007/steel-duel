// The coliseum: dusty sand, worn stone tiers, torches, banners, a dim crowd. All textures are
// painted procedurally on canvases, so there are no external assets and nothing licensed to track.
import * as THREE from 'three';
import { MAPS } from './maps.js';
import { drawFlag } from '../src/sim/flags.js';
import { INSPIRATIONS } from '../src/sim/catalog.js';

const TAU = Math.PI * 2;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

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
    // raked arcs and old scuffs
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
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

export function shieldTexture(inspirationId, kind) {
  const ins = INSPIRATIONS[inspirationId] ?? INSPIRATIONS.rome;
  const [a, b, c] = ins.palette;
  return canvasTex(256, 256, (g, w, h) => {
    const r = mulberry(inspirationId.length * 31 + 9);
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    g.fillStyle = b;
    if (kind === 'round') { for (let i = 0; i < 8; i += 2) { g.beginPath(); g.moveTo(w / 2, h / 2); g.arc(w / 2, h / 2, w * 0.72, (i * TAU) / 8, ((i + 1) * TAU) / 8); g.fill(); } }
    else { g.fillRect(0, h * 0.44, w, h * 0.12); g.fillRect(w * 0.44, 0, w * 0.12, h); }
    motif(g, ins.motif, w / 2, h / 2, w * 0.2, c);
    for (let i = 0; i < 1800; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,240,210'},${r() * 0.07})`; g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 2); }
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

export function buildArena(scene, { radius = 7.0, map = 'coliseum' } = {}) {
  const M = MAPS[map] ?? MAPS.coliseum;
  const arena = new THREE.Group(); scene.add(arena);
  const rnd = mulberry(2024);

  scene.background = new THREE.Color(M.bg);
  scene.fog = new THREE.FogExp2(M.fog[0], M.fog[1]);

  // lights: the map's sky, one sun for shadows, torches for the colour
  scene.add(new THREE.HemisphereLight(...M.light.hemi));
  const sun = new THREE.DirectionalLight(M.light.sun[0], M.light.sun[1]);
  sun.position.set(...M.light.sun[2]); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 30 });
  scene.add(sun);

  // sand floor
  const sandTex = sandTexture(M.floor);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(radius + 0.6, 96), new THREE.MeshStandardMaterial({ map: sandTex, roughness: 1, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; arena.add(floor);
  // worn circle and spawn marks
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(`rgb(${M.floor.rake[0]})`), transparent: true, opacity: 0.55 });
  if (M.ring) for (const r of [2.9]) { const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.04, r + 0.04, 96), ringMat); m.rotation.x = -Math.PI / 2; m.position.y = 0.004; arena.add(m); }

  // stepped bowl: wall, then tiers climbing outward
  const stoneA = M.wood ? plankTexture(M.wood) : stoneTexture('#6f685d', [96, 52], M.stone.wall); stoneA.repeat.set(M.wood ? 28 : 24, 1); stoneA.wrapS = stoneA.wrapT = THREE.RepeatWrapping;
  const stoneB = M.wood ? plankTexture(M.wood) : stoneTexture('#5f594f', [128, 48], M.stone.stand); stoneB.repeat.set(M.wood ? 60 : 40, M.wood ? 1 : 3); stoneB.wrapS = stoneB.wrapT = THREE.RepeatWrapping;
  const tiers = M.tiers ?? 7;   // outdoor maps keep a low stand so the landscape shows over it
  const prof = [[radius + 0.65, -0.05], [radius + 0.65, 2.1], [radius + 0.95, 2.1]];
  let rr = radius + 0.95, hh = 2.1;
  for (let i = 0; i < tiers; i++) { hh += 0.55; prof.push([rr, hh]); rr += 0.95; prof.push([rr, hh]); }
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 128),
    new THREE.MeshStandardMaterial({ map: stoneB, roughness: 0.95, side: THREE.DoubleSide }));
  bowl.receiveShadow = true; arena.add(bowl);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(radius + 0.64, radius + 0.64, 2.15, 128, 1, true),
    new THREE.MeshStandardMaterial({ map: stoneA, roughness: 0.95, side: THREE.BackSide }));
  wall.position.y = 1.02; wall.receiveShadow = true; arena.add(wall);
  const cap = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.8, 0.14, 8, 128), new THREE.MeshStandardMaterial({ color: M.stone.cap, roughness: 0.9 }));
  cap.rotation.x = Math.PI / 2; cap.position.y = 2.12; arena.add(cap);

  // outer colonnade with a lintel and a dusk sky behind it
  const colMat = new THREE.MeshStandardMaterial({ color: M.stone.column, roughness: 0.9 });
  const outerR = rr + 1.4, colH = 7.5;
  for (let i = 0; i < (M.colonnade === false ? 0 : 32); i++) {
    const a = (i / 32) * TAU;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, colH, 10), colMat);
    col.position.set(Math.cos(a) * outerR, hh + colH / 2 - 0.4, Math.sin(a) * outerR); col.castShadow = false; arena.add(col);
  }
  if (M.colonnade !== false) {
    const lintel = new THREE.Mesh(new THREE.TorusGeometry(outerR, 0.55, 8, 128), colMat);
    lintel.rotation.x = Math.PI / 2; lintel.position.y = hh + colH - 0.2; arena.add(lintel);
  }
  // open ground beyond the stand, tinted like the map's far floor, so outdoor maps have a horizon to stand on
  if (M.colonnade === false) {
    const ground = new THREE.Mesh(new THREE.RingGeometry(rr - 0.2, 90, 64, 1), new THREE.MeshStandardMaterial({ color: M.ground ?? M.floor.base, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = hh - 0.02 - (M.groundDrop ?? 0); arena.add(ground);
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
  const crowdN = 900;
  const bodyGeo = new THREE.CapsuleGeometry(0.2, 0.42, 3, 6), headGeo = new THREE.SphereGeometry(0.13, 8, 6);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), crowdN);
  const heads = new THREE.InstancedMesh(headGeo, new THREE.MeshStandardMaterial({ color: '#8a6a52', roughness: 1 }), crowdN);
  const col = new THREE.Color(); const crowd = [];
  for (let i = 0; i < crowdN; i++) {
    const tier = Math.floor(rnd() * tiers);
    const rad = radius + 1.25 + tier * 0.95 + rnd() * 0.5;
    const y = 2.1 + (tier + 1) * 0.55;
    const a = rnd() * TAU;
    crowd.push({ x: Math.cos(a) * rad, y, z: Math.sin(a) * rad, ph: rnd() * TAU, s: 0.85 + rnd() * 0.3, a });
    const C = M.crowd; col.setHSL(rnd() < 0.5 ? C.hue[0] + rnd() * C.hue[1] : rnd(), C.sat[0] + rnd() * C.sat[1], C.light[0] + rnd() * C.light[1]); bodies.setColorAt(i, col);
  }
  bodies.castShadow = false; arena.add(bodies, heads);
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
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + TAU / 16, r2 = radius + 0.52;   // against the wall face, outside the painted ring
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
    m.userData = { base: bannerGeo.attributes.position.array.slice(), ph: rnd() * TAU, ins: insId }; arena.add(m); banners.push(m); return m;
  };
  for (let i = 0; i < 22; i++) { if (i % 2 === 1) hang(ids[(i >> 1) % ids.length], (i / 22) * TAU + 0.1, 0.1, 0.62); }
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
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: D.color, size: D.size, transparent: true, opacity: D.opacity, depthWrite: false, sizeAttenuation: true }));
    arena.add(pts);
    return { D, pts, vel };
  });
  const dust = motes[0]?.pts ?? null;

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
        if (A[i * 3 + 1] > D.top) A[i * 3 + 1] = 0.15;
        else if (A[i * 3 + 1] < 0.02) A[i * 3 + 1] = D.top;
      }
      p.needsUpdate = true;
    }
    crowdAcc += dt; if (crowdAcc > 0.066) { crowdAcc = 0; placeCrowd(time); }
  }

  // crowd roar level 0..1 raises the bob (call from hits)
  return { group: arena, update, setHeroBanners, sun, radius, map: M.name ? map : 'coliseum', mapName: M.name, dust };
}
