// Round sprites for THREE.Points. A PointsMaterial without a map draws every particle as a flat square, which
// is what the white squares around enchanted weapons and hits were. View only.
import * as THREE from 'three';

function tex(stops) {
  const s = 64, c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (!c) return null;
  c.width = c.height = s; const g = c.getContext('2d');
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  for (const [o, a] of stops) r.addColorStop(o, `rgba(255,255,255,${a})`);
  g.fillStyle = r; g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// a hot spark: bright core, quick soft falloff (additive embers, motes, hit sparks)
export const SPARK = tex([[0, 1], [0.18, 0.9], [0.45, 0.25], [1, 0]]);
// a solid droplet with a soft rim (blood, grit)
export const DROP = tex([[0, 1], [0.6, 1], [0.85, 0.5], [1, 0]]);
