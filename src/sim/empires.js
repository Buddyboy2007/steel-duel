// Historic empire cosmetics. Each AI's flag (its own pick, or the stand-in) maps to one empire that
// once held land in that modern country; the HUD shows it under the AI's name, and the fighter wears its
// colours on the belt sash. Cosmetic only: it never touches the fight. Emblems are plain geometric
// motifs drawn at run time (sun disc, stepped pyramid, Greek key...), not copies of any artwork.
//   empireFor(flag)                     → empire entry or null
//   drawEmblem(ctx, id, x, y, size)     any CanvasRenderingContext2D
// One empire per country, the one most tied to that land. Countries with no clear pick have none.

export const EMPIRES = {
  inca:     { name: 'Inca Empire',         era: 'Tawantinsuyu, 1438–1533',      motif: 'sun',      field: '#8a2b1d', ink: '#e8b53a', sash: ['#b5301f', '#e8b53a', '#1c1a17'] },
  aztec:    { name: 'Aztec Empire',        era: 'Triple Alliance, 1428–1521',   motif: 'pyramid',  field: '#1f6b62', ink: '#d9b26a', sash: ['#1f8a7a', '#b23a2a', '#d9b26a'] },
  greek:    { name: 'Ancient Greece',      era: 'Hellenic world, c. 800–146 BC', motif: 'meander', field: '#24456e', ink: '#f1ead8', sash: ['#24456e', '#f1ead8', '#24456e'] },
  roman:    { name: 'Roman Empire',        era: '27 BC – AD 476',               motif: 'laurel',   field: '#7d1a1f', ink: '#d8b04a', sash: ['#8e1c22', '#d8b04a', '#8e1c22'] },
  ottoman:  { name: 'Ottoman Empire',      era: '1299–1922',                    motif: 'crescent', field: '#8f1d1d', ink: '#f2ead6', sash: ['#8f1d1d', '#2f6b3a', '#f2ead6'] },
  han:      { name: 'Han Empire',          era: '202 BC – AD 220',              motif: 'ring',     field: '#1d1a17', ink: '#7fb08a', sash: ['#9e2a22', '#1d1a17', '#7fb08a'] },
  maurya:   { name: 'Maurya Empire',       era: 'c. 322–185 BC',                motif: 'wheel',    field: '#b08a5a', ink: '#2b3f7a', sash: ['#c9772b', '#f0e6d0', '#2b3f7a'] },
  holyroman:{ name: 'Holy Roman Empire',   era: '800/962–1806',                 motif: 'orb',      field: '#d4a72c', ink: '#1a1a1a', sash: ['#1a1a1a', '#d4a72c', '#1a1a1a'] },
  frankish: { name: 'Frankish Empire',     era: 'Carolingian, 800–888',         motif: 'crown',    field: '#2a3b78', ink: '#e2c25a', sash: ['#2a3b78', '#e2c25a', '#2a3b78'] },
  norse:    { name: 'North Sea Empire',    era: 'Norse, 1016–1035',             motif: 'ship',     field: '#3a4650', ink: '#e7dfcf', sash: ['#3a4650', '#a8322a', '#e7dfcf'] },
  majapahit:{ name: 'Majapahit Empire',    era: '1293–c. 1527',                 motif: 'sun8',     field: '#9b1f1f', ink: '#e6c14a', sash: ['#9b1f1f', '#f2ece0', '#e6c14a'] },
  oyo:      { name: 'Oyo Empire',          era: 'c. 1600–1836',                 motif: 'ring',     field: '#2f5a2a', ink: '#e0b84a', sash: ['#2f5a2a', '#e0b84a', '#6b2a1d'] },
  rus:      { name: 'Kievan Rus’',    era: '879–1240',                     motif: 'trident',  field: '#2a4f8f', ink: '#e8c23a', sash: ['#2a4f8f', '#e8c23a', '#2a4f8f'] },
};

// modern country (flag code) → the empire that held land there
export const EMPIRE_BY_FLAG = {
  PE: 'inca', CL: 'inca', EC: 'inca',
  MX: 'aztec',
  GR: 'greek',
  IT: 'roman',
  TR: 'ottoman',
  CN: 'han',
  IN: 'maurya', BD: 'maurya',
  DE: 'holyroman', AT: 'holyroman', CZ: 'holyroman', CH: 'holyroman',
  FR: 'frankish', BE: 'frankish', NL: 'frankish',
  DK: 'norse', NO: 'norse', SE: 'norse', IS: 'norse',
  ID: 'majapahit',
  NG: 'oyo',
  UA: 'rus',
};

export function empireFor(flag) {
  const id = EMPIRE_BY_FLAG[flag];
  return id ? { id, ...EMPIRES[id] } : null;
}

// A small square badge: the empire's field colour with its motif in the ink colour.
export function empireForIdentity(identity) {
  if (!identity) return null;
  if (identity.empire == null) return empireFor(identity.flag);
  return Object.hasOwn(EMPIRES, identity.empire) ? { id: identity.empire, ...EMPIRES[identity.empire] } : null;
}

export function drawEmblem(g, id, x, y, s) {
  const E = EMPIRES[id]; if (!E) return;
  const cx = x + s / 2, cy = y + s / 2, u = s / 20;
  g.save();
  g.fillStyle = E.field; g.fillRect(x, y, s, s);
  g.strokeStyle = E.ink; g.fillStyle = E.ink; g.lineWidth = Math.max(1, u * 1.2); g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeRect(x + u, y + u, s - 2 * u, s - 2 * u);
  const circle = (r, fill = true) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); fill ? g.fill() : g.stroke(); };
  switch (E.motif) {
    case 'sun': case 'sun8': {
      const n = E.motif === 'sun' ? 16 : 8;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, r0 = 4.6 * u, r1 = (i % 2 || n === 8 ? 7.6 : 6.4) * u;
        g.beginPath(); g.moveTo(cx + Math.cos(a - 0.12) * r0, cy + Math.sin(a - 0.12) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.lineTo(cx + Math.cos(a + 0.12) * r0, cy + Math.sin(a + 0.12) * r0); g.fill();
      }
      circle(4.2 * u);
      g.fillStyle = E.field; g.fillRect(cx - 2 * u, cy - 1.2 * u, 1.2 * u, 0.9 * u); g.fillRect(cx + 0.8 * u, cy - 1.2 * u, 1.2 * u, 0.9 * u); g.fillRect(cx - 1.4 * u, cy + 1.4 * u, 2.8 * u, 0.7 * u);
      break;
    }
    case 'pyramid': {
      for (let i = 0; i < 4; i++) { const w = (12 - i * 2.6) * u, h = 2.4 * u; g.fillRect(cx - w / 2, y + 15.5 * u - (i + 1) * h, w, h - 0.5 * u); }
      g.fillRect(cx - 1.6 * u, y + 3.4 * u, 3.2 * u, 2.4 * u);
      g.fillStyle = E.field; g.fillRect(cx - 0.6 * u, y + 7 * u, 1.2 * u, 8.5 * u);
      break;
    }
    case 'meander': {
      // a Greek key band across the middle
      g.beginPath();
      let px = x + 2.5 * u; const top = cy - 3 * u, bot = cy + 3 * u;
      g.moveTo(px, bot);
      for (let k = 0; k < 3; k++) { g.lineTo(px, top); g.lineTo(px + 4 * u, top); g.lineTo(px + 4 * u, cy + 1 * u); g.lineTo(px + 2 * u, cy + 1 * u); g.lineTo(px + 2 * u, cy - 1 * u); px += 5 * u; g.moveTo(px - 3 * u, bot); g.lineTo(px, bot); }
      g.stroke();
      g.fillRect(x + 2 * u, y + 3 * u, 16 * u, 0.9 * u); g.fillRect(x + 2 * u, y + 16 * u, 16 * u, 0.9 * u);
      break;
    }
    case 'laurel': {
      for (const side of [-1, 1]) {
        g.beginPath(); g.arc(cx, cy + 1 * u, 6 * u, side < 0 ? Math.PI * 0.55 : Math.PI * 0.45, side < 0 ? Math.PI * 1.35 : -Math.PI * 0.35, side > 0); g.stroke();
        for (let i = 0; i < 5; i++) {
          const a = side < 0 ? Math.PI * (0.65 + i * 0.16) : Math.PI * (0.35 - i * 0.16);
          const lx = cx + Math.cos(a) * 6 * u, ly = cy + 1 * u + Math.sin(a) * 6 * u;
          g.beginPath(); g.ellipse(lx, ly, 1.7 * u, 0.8 * u, a + Math.PI / 2 + side * 0.6, 0, Math.PI * 2); g.fill();
        }
      }
      break;
    }
    case 'crescent': {
      circle(5.5 * u); g.fillStyle = E.field; g.beginPath(); g.arc(cx + 1.6 * u, cy, 4.6 * u, 0, Math.PI * 2); g.fill();
      g.fillStyle = E.ink; g.beginPath();
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 0.8 * u : 2 * u; g.lineTo(cx + 4.2 * u + Math.cos(a) * r, cy + Math.sin(a) * r); }
      g.fill();
      break;
    }
    case 'ring': {
      g.lineWidth = 2.6 * u; circle(5 * u, false); g.lineWidth = 0.9 * u; circle(2 * u, false); circle(7.4 * u, false);
      break;
    }
    case 'wheel': {
      g.lineWidth = 1.1 * u; circle(6.5 * u, false);
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * 6.5 * u, cy + Math.sin(a) * 6.5 * u); g.lineWidth = 0.5 * u; g.stroke(); }
      circle(1.4 * u);
      break;
    }
    case 'orb': {
      circle(4.8 * u); g.fillStyle = E.field; g.fillRect(cx - 4.8 * u, cy - 0.5 * u, 9.6 * u, 1 * u); g.fillRect(cx - 0.5 * u, cy - 4.8 * u, 1 * u, 4.8 * u);
      g.fillStyle = E.ink; g.fillRect(cx - 0.7 * u, cy - 9 * u, 1.4 * u, 4.4 * u); g.fillRect(cx - 2 * u, cy - 7.8 * u, 4 * u, 1.2 * u);
      break;
    }
    case 'crown': {
      g.beginPath(); g.moveTo(cx - 6 * u, cy + 4 * u); g.lineTo(cx - 6 * u, cy - 3 * u); g.lineTo(cx - 3 * u, cy); g.lineTo(cx, cy - 5 * u); g.lineTo(cx + 3 * u, cy); g.lineTo(cx + 6 * u, cy - 3 * u); g.lineTo(cx + 6 * u, cy + 4 * u); g.closePath(); g.fill();
      g.fillRect(cx - 6 * u, cy + 5 * u, 12 * u, 1.4 * u);
      break;
    }
    case 'ship': {
      g.beginPath(); g.moveTo(cx - 7 * u, cy + 1 * u); g.quadraticCurveTo(cx, cy + 7 * u, cx + 7 * u, cy + 1 * u); g.lineTo(cx + 5.5 * u, cy + 1 * u); g.quadraticCurveTo(cx, cy + 4 * u, cx - 5.5 * u, cy + 1 * u); g.closePath(); g.fill();
      g.fillRect(cx - 0.5 * u, cy - 7 * u, 1 * u, 8.5 * u);
      g.beginPath(); g.moveTo(cx - 5 * u, cy - 6 * u); g.lineTo(cx + 5 * u, cy - 6 * u); g.lineTo(cx + 4 * u, cy - 0.5 * u); g.lineTo(cx - 4 * u, cy - 0.5 * u); g.closePath(); g.fill();
      g.strokeStyle = E.field; g.lineWidth = 0.8 * u; for (const k of [-2, 0, 2]) { g.beginPath(); g.moveTo(cx + k * u, cy - 6 * u); g.lineTo(cx + k * u, cy - 0.5 * u); g.stroke(); }
      break;
    }
    case 'trident': {
      g.lineWidth = 1.4 * u;
      g.beginPath(); g.moveTo(cx, cy - 7 * u); g.lineTo(cx, cy + 6 * u); g.stroke();
      g.beginPath(); g.moveTo(cx - 5 * u, cy - 6 * u); g.lineTo(cx - 5 * u, cy + 2 * u); g.quadraticCurveTo(cx - 5 * u, cy + 4.5 * u, cx, cy + 4.5 * u); g.quadraticCurveTo(cx + 5 * u, cy + 4.5 * u, cx + 5 * u, cy + 2 * u); g.lineTo(cx + 5 * u, cy - 6 * u); g.stroke();
      break;
    }
  }
  g.restore();
}
