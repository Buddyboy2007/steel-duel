// Country flags, drawn from simple geometric specs at run time. No image files: national flags are
// public designs and these are plain re-drawings (some emblems simplified or left off, noted below).
//   drawFlag(ctx, code, x, y, w, h)   any CanvasRenderingContext2D (page canvas, OffscreenCanvas)
//   FLAGS[code].name                  English short name
const V = (...c) => ({ t: 'v', c });          // vertical bands, equal widths
const H = (...c) => ({ t: 'h', c });          // horizontal bands, equal heights
const HW = (bands) => ({ t: 'hw', bands });   // horizontal bands with weights [[colour, weight], ..]
const NORDIC = (bg, cross, inner = null) => ({ t: 'nordic', bg, cross, inner });
const DISC = (bg, disc, dx = 0.5) => ({ t: 'disc', bg, disc, dx });

export const FLAGS = {
  US: { name: 'United States', t: 'us' },
  GB: { name: 'United Kingdom', t: 'gb' },
  CA: { name: 'Canada', t: 'ca' },
  IE: { name: 'Ireland', ...V('#169b62', '#ffffff', '#ff883e') },
  FR: { name: 'France', ...V('#002654', '#ffffff', '#ce1126') },
  IT: { name: 'Italy', ...V('#008c45', '#f4f5f0', '#cd212a') },
  BE: { name: 'Belgium', ...V('#000000', '#fdda24', '#ef3340') },
  NG: { name: 'Nigeria', ...V('#008751', '#ffffff', '#008751') },
  PE: { name: 'Peru', ...V('#d91023', '#ffffff', '#d91023') },
  MX: { name: 'Mexico (emblem left off)', ...V('#006847', '#ffffff', '#ce1126') },
  DE: { name: 'Germany', ...H('#000000', '#dd0000', '#ffce00') },
  NL: { name: 'Netherlands', ...H('#ae1c28', '#ffffff', '#21468b') },
  AT: { name: 'Austria', ...H('#c8102e', '#ffffff', '#c8102e') },
  HU: { name: 'Hungary', ...H('#ce2939', '#ffffff', '#477050') },
  EE: { name: 'Estonia', ...H('#0072ce', '#000000', '#ffffff') },
  LT: { name: 'Lithuania', ...H('#fdb913', '#006a44', '#c1272d') },
  UA: { name: 'Ukraine', ...H('#0057b7', '#ffd700') },
  PL: { name: 'Poland', ...H('#ffffff', '#dc143c') },
  ID: { name: 'Indonesia', ...H('#ce1126', '#ffffff') },
  ES: { name: 'Spain (arms left off)', ...HW([['#aa151b', 1], ['#f1bf00', 2], ['#aa151b', 1]]) },
  CO: { name: 'Colombia', ...HW([['#fcd116', 2], ['#003893', 1], ['#ce1126', 1]]) },
  EC: { name: 'Ecuador (arms left off)', ...HW([['#ffdd00', 2], ['#034ea2', 1], ['#ed1c24', 1]]) },
  TH: { name: 'Thailand', ...HW([['#a51931', 1], ['#f4f5f8', 1], ['#2d2a4a', 2], ['#f4f5f8', 1], ['#a51931', 1]]) },
  SE: { name: 'Sweden', ...NORDIC('#006aa7', '#fecc02') },
  NO: { name: 'Norway', ...NORDIC('#ba0c2f', '#ffffff', '#00205b') },
  FI: { name: 'Finland', ...NORDIC('#ffffff', '#002f6c') },
  DK: { name: 'Denmark', ...NORDIC('#c8102e', '#ffffff') },
  IS: { name: 'Iceland', ...NORDIC('#02529c', '#ffffff', '#dc1e35') },
  JP: { name: 'Japan', ...DISC('#ffffff', '#bc002d') },
  BD: { name: 'Bangladesh', ...DISC('#006a4e', '#f42a41', 0.45) },
  CL: { name: 'Chile', t: 'cl' },
  CH: { name: 'Switzerland', t: 'ch' },
  CN: { name: 'China', t: 'cn' },
  IN: { name: 'India', t: 'in' },
  BR: { name: 'Brazil (motto left off)', t: 'br' },
  KR: { name: 'South Korea', t: 'kr' },
  VN: { name: 'Vietnam', t: 'vn' },
  TR: { name: 'Türkiye', t: 'tr' },
  IL: { name: 'Israel', t: 'il' },
  GR: { name: 'Greece', t: 'gr' },
  CZ: { name: 'Czechia', t: 'cz' },
  PT: { name: 'Portugal (arms simplified)', t: 'pt' },
  AR: { name: 'Argentina (sun simplified)', t: 'ar' },
  AU: { name: 'Australia', t: 'au' },
  NZ: { name: 'New Zealand', t: 'nz' },
};

function star(g, cx, cy, r, rot = -Math.PI / 2, points = 5, inner = 0.382) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i * Math.PI) / points, rr = i % 2 ? r * inner : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath(); g.fill();
}

function union(g, x, y, w, h) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = '#012169'; g.fillRect(x, y, w, h);
  const d = Math.hypot(w, h), t = h / 5;
  const diag = (col, width) => { g.strokeStyle = col; g.lineWidth = width; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + h); g.moveTo(x + w, y); g.lineTo(x, y + h); g.stroke(); };
  diag('#ffffff', t * 1.0); diag('#c8102e', t * 0.4);
  g.fillStyle = '#ffffff'; g.fillRect(x + w / 2 - t * 0.85, y, t * 1.7, h); g.fillRect(x, y + h / 2 - t * 0.85, w, t * 1.7);
  g.fillStyle = '#c8102e'; g.fillRect(x + w / 2 - t / 2, y, t, h); g.fillRect(x, y + h / 2 - t / 2, w, t);
  void d; g.restore();
}

function trigram(g, cx, cy, ang, bits, s) {
  // bits: top to bottom (seen from the centre outward), true = solid
  g.save(); g.translate(cx, cy); g.rotate(ang);
  const bw = s * 0.5, bh = s * 0.085, gap = s * 0.04;
  bits.forEach((solid, i) => {
    const yy = (i - 1) * (bh + gap * 1.4) - bh / 2;
    if (solid) g.fillRect(-bw / 2, yy, bw, bh);
    else { g.fillRect(-bw / 2, yy, bw / 2 - gap / 2, bh); g.fillRect(gap / 2, yy, bw / 2 - gap / 2, bh); }
  });
  g.restore();
}

export function drawFlag(g, code, x, y, w, h) {
  const f = FLAGS[code];
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (!f) { g.fillStyle = '#5a4b3a'; g.fillRect(x, y, w, h); g.fillStyle = '#d8c7a0'; g.font = `700 ${h * 0.6}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', x + w / 2, y + h / 2); g.restore(); return; }
  switch (f.t) {
    case 'v': f.c.forEach((c, i) => { g.fillStyle = c; g.fillRect(x + (w * i) / f.c.length, y, w / f.c.length + 1, h); }); break;
    case 'h': f.c.forEach((c, i) => { g.fillStyle = c; g.fillRect(x, y + (h * i) / f.c.length, w, h / f.c.length + 1); }); break;
    case 'hw': { const tot = f.bands.reduce((s, b) => s + b[1], 0); let yy = y; for (const [c, k] of f.bands) { g.fillStyle = c; g.fillRect(x, yy, w, (h * k) / tot + 1); yy += (h * k) / tot; } break; }
    case 'nordic': {
      g.fillStyle = f.bg; g.fillRect(x, y, w, h);
      const cx = x + w * 0.36, t = h * 0.22;
      g.fillStyle = f.cross; g.fillRect(cx - t / 2, y, t, h); g.fillRect(x, y + h / 2 - t / 2, w, t);
      if (f.inner) { const ti = t * 0.5; g.fillStyle = f.inner; g.fillRect(cx - ti / 2, y, ti, h); g.fillRect(x, y + h / 2 - ti / 2, w, ti); }
      break;
    }
    case 'disc': g.fillStyle = f.bg; g.fillRect(x, y, w, h); g.fillStyle = f.disc; g.beginPath(); g.arc(x + w * f.dx, y + h / 2, h * 0.3, 0, Math.PI * 2); g.fill(); break;
    case 'us': {
      for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#b22234'; g.fillRect(x, y + (h * i) / 13, w, h / 13 + 1); }
      const cw = w * 0.4, ch = (h * 7) / 13;
      g.fillStyle = '#3c3b6e'; g.fillRect(x, y, cw, ch);
      g.fillStyle = '#ffffff';
      for (let r = 0; r < 9; r++) { const n = r % 2 ? 5 : 6; for (let k = 0; k < n; k++) star(g, x + cw * ((k * 2 + (r % 2 ? 2 : 1)) / 12), y + ch * ((r + 1) / 10), ch * 0.045); }
      break;
    }
    case 'gb': union(g, x, y, w, h); break;
    case 'ca': {
      g.fillStyle = '#d80621'; g.fillRect(x, y, w, h); g.fillStyle = '#ffffff'; g.fillRect(x + w / 4, y, w / 2, h);
      // a stylised eleven-point maple leaf
      const cx = x + w / 2, cy = y + h * 0.5, s = h * 0.42;
      const P = [[0, -1], [0.12, -0.72], [0.28, -0.8], [0.22, -0.4], [0.5, -0.62], [0.44, -0.46], [0.66, -0.5], [0.58, -0.3], [0.78, -0.2], [0.42, 0.06], [0.48, 0.22], [0.06, 0.16], [0.06, 0.58], [-0.06, 0.58], [-0.06, 0.16], [-0.48, 0.22], [-0.42, 0.06], [-0.78, -0.2], [-0.58, -0.3], [-0.66, -0.5], [-0.44, -0.46], [-0.5, -0.62], [-0.22, -0.4], [-0.28, -0.8], [-0.12, -0.72]];
      g.fillStyle = '#d80621'; g.beginPath(); for (const [px, py] of P) g.lineTo(cx + px * s, cy + py * s); g.closePath(); g.fill();
      break;
    }
    case 'cl': {
      g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h / 2 + 1); g.fillStyle = '#d52b1e'; g.fillRect(x, y + h / 2, w, h / 2);
      g.fillStyle = '#0039a6'; g.fillRect(x, y, h / 2, h / 2 + 0.5); g.fillStyle = '#ffffff'; star(g, x + h / 4, y + h / 4, h * 0.13);
      break;
    }
    case 'ch': { g.fillStyle = '#da291c'; g.fillRect(x, y, w, h); g.fillStyle = '#ffffff'; const s = Math.min(w, h), cx = x + w / 2, cy = y + h / 2; g.fillRect(cx - s * 0.1, cy - s * 0.3, s * 0.2, s * 0.6); g.fillRect(cx - s * 0.3, cy - s * 0.1, s * 0.6, s * 0.2); break; }
    case 'cn': {
      g.fillStyle = '#ee1c25'; g.fillRect(x, y, w, h); g.fillStyle = '#ffff00';
      const u = h / 20, bx = x + 5 * u, by = y + 5 * u;
      star(g, bx, by, 3 * u);
      for (const [sx, sy] of [[10, 2], [12, 4], [12, 7], [10, 9]]) { const px = x + sx * u, py = y + sy * u; star(g, px, py, u, Math.atan2(by - py, bx - px)); }
      break;
    }
    case 'in': {
      g.fillStyle = '#ff9933'; g.fillRect(x, y, w, h / 3 + 1); g.fillStyle = '#ffffff'; g.fillRect(x, y + h / 3, w, h / 3 + 1); g.fillStyle = '#138808'; g.fillRect(x, y + (2 * h) / 3, w, h / 3 + 1);
      const cx = x + w / 2, cy = y + h / 2, r = h * 0.14;
      g.strokeStyle = '#000080'; g.lineWidth = Math.max(1, h * 0.018); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
      g.beginPath(); for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12; g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.lineWidth = Math.max(0.6, h * 0.008); g.stroke();
      break;
    }
    case 'br': {
      g.fillStyle = '#009c3b'; g.fillRect(x, y, w, h);
      g.fillStyle = '#ffdf00'; g.beginPath(); g.moveTo(x + w * 0.5, y + h * 0.08); g.lineTo(x + w * 0.92, y + h / 2); g.lineTo(x + w * 0.5, y + h * 0.92); g.lineTo(x + w * 0.08, y + h / 2); g.closePath(); g.fill();
      g.fillStyle = '#002776'; g.beginPath(); g.arc(x + w / 2, y + h / 2, h * 0.25, 0, Math.PI * 2); g.fill();
      g.save(); g.beginPath(); g.arc(x + w / 2, y + h / 2, h * 0.25, 0, Math.PI * 2); g.clip();
      g.strokeStyle = '#ffffff'; g.lineWidth = h * 0.04; g.beginPath(); g.arc(x + w * 0.42, y + h * 1.05, h * 0.62, -Math.PI * 0.62, -Math.PI * 0.25); g.stroke(); g.restore();
      break;
    }
    case 'kr': {
      g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h);
      const cx = x + w / 2, cy = y + h / 2, r = h / 4, tilt = Math.atan2(2, 3);
      g.save(); g.translate(cx, cy); g.rotate(tilt);
      g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(0, 0, r, Math.PI, 0); g.fill();
      g.fillStyle = '#0047a0'; g.beginPath(); g.arc(0, 0, r, 0, Math.PI); g.fill();
      g.fillStyle = '#cd2e3a'; g.beginPath(); g.arc(-r / 2, 0, r / 2, 0, Math.PI); g.fill();
      g.fillStyle = '#0047a0'; g.beginPath(); g.arc(r / 2, 0, r / 2, Math.PI, Math.PI * 2); g.fill();
      g.restore();
      g.fillStyle = '#000000';
      const d = h * 0.36, s = h * 0.5;
      const at = (ang) => [cx + Math.cos(ang) * d * 1.15, cy + Math.sin(ang) * d];
      const a1 = Math.PI + tilt, a2 = -tilt, a3 = tilt, a4 = Math.PI - tilt;
      trigram(g, ...at(a1), a1 + Math.PI / 2, [true, true, true], s);        // heaven, upper left
      trigram(g, ...at(a2), a2 + Math.PI / 2, [false, true, false], s);      // water, upper right
      trigram(g, ...at(a3), a3 + Math.PI / 2, [false, false, false], s);     // earth, lower right
      trigram(g, ...at(a4), a4 + Math.PI / 2, [true, false, true], s);       // fire, lower left
      break;
    }
    case 'vn': g.fillStyle = '#da251d'; g.fillRect(x, y, w, h); g.fillStyle = '#ffff00'; star(g, x + w / 2, y + h / 2, h * 0.3); break;
    case 'tr': {
      g.fillStyle = '#e30a17'; g.fillRect(x, y, w, h);
      const cx = x + w * 0.36, cy = y + h / 2;
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(cx, cy, h * 0.25, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e30a17'; g.beginPath(); g.arc(cx + h * 0.0625, cy, h * 0.2, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; star(g, cx + h * 0.33, cy, h * 0.125, Math.PI);
      break;
    }
    case 'il': {
      g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h); g.fillStyle = '#0038b8';
      g.fillRect(x, y + h * 0.1, w, h * 0.15); g.fillRect(x, y + h * 0.75, w, h * 0.15);
      const cx = x + w / 2, cy = y + h / 2, r = h * 0.2;
      g.strokeStyle = '#0038b8'; g.lineWidth = Math.max(1, h * 0.03);
      for (const off of [-Math.PI / 2, Math.PI / 2]) { g.beginPath(); for (let i = 0; i < 3; i++) { const a = off + (i * 2 * Math.PI) / 3; g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); } g.closePath(); g.stroke(); }
      break;
    }
    case 'gr': {
      for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#0d5eaf'; g.fillRect(x, y + (h * i) / 9, w, h / 9 + 1); }
      const c = (h * 5) / 9; g.fillStyle = '#0d5eaf'; g.fillRect(x, y, c, c);
      g.fillStyle = '#ffffff'; g.fillRect(x + c * 0.4, y, c * 0.2, c); g.fillRect(x, y + c * 0.4, c, c * 0.2);
      break;
    }
    case 'cz': {
      g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h / 2 + 1); g.fillStyle = '#d7141a'; g.fillRect(x, y + h / 2, w, h / 2);
      g.fillStyle = '#11457e'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y + h / 2); g.lineTo(x, y + h); g.closePath(); g.fill();
      break;
    }
    case 'pt': {
      g.fillStyle = '#006600'; g.fillRect(x, y, w * 0.4, h); g.fillStyle = '#ff0000'; g.fillRect(x + w * 0.4, y, w * 0.6, h);
      g.fillStyle = '#ffcc00'; g.beginPath(); g.arc(x + w * 0.4, y + h / 2, h * 0.22, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.fillRect(x + w * 0.4 - h * 0.09, y + h / 2 - h * 0.12, h * 0.18, h * 0.22);
      g.fillStyle = '#ff0000'; g.fillRect(x + w * 0.4 - h * 0.07, y + h / 2 - h * 0.1, h * 0.14, h * 0.18);
      break;
    }
    case 'ar': {
      g.fillStyle = '#74acdf'; g.fillRect(x, y, w, h); g.fillStyle = '#ffffff'; g.fillRect(x, y + h / 3, w, h / 3);
      g.fillStyle = '#f6b40e'; star(g, x + w / 2, y + h / 2, h * 0.13, 0, 16, 0.6);
      break;
    }
    case 'au': case 'nz': {
      g.fillStyle = '#012169'; g.fillRect(x, y, w, h);
      union(g, x, y, w / 2, h / 2);
      if (f.t === 'au') {
        g.fillStyle = '#ffffff'; star(g, x + w * 0.25, y + h * 0.75, h * 0.15, -Math.PI / 2, 7, 0.47);
        for (const [sx, sy, r] of [[0.75, 0.83, 0.07], [0.62, 0.45, 0.07], [0.75, 0.2, 0.07], [0.87, 0.4, 0.07], [0.81, 0.55, 0.04]]) star(g, x + w * sx, y + h * sy, h * r, -Math.PI / 2, sx === 0.81 ? 5 : 7, 0.47);
      } else {
        for (const [sx, sy, r] of [[0.75, 0.82, 0.075], [0.66, 0.45, 0.065], [0.84, 0.39, 0.06], [0.75, 0.2, 0.065]]) { g.fillStyle = '#ffffff'; star(g, x + w * sx, y + h * sy, h * r * 1.25); g.fillStyle = '#c8102e'; star(g, x + w * sx, y + h * sy, h * r); }
      }
      break;
    }
    default: g.fillStyle = '#5a4b3a'; g.fillRect(x, y, w, h);
  }
  g.restore();
}
