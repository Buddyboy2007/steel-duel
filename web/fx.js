// Combat effects, view only (the sim never sees any of this):
//   slash trails  — a fading ribbon behind the striking part of a weapon while a swing is live
//   hit           — a flash and a slash mark where the blade met the body; metal sparks instead when armour held
//   block / parry — a shockwave ring off the shield or blade; a parry adds a bright star
//   clash         — weapon meets weapon: a star, a ring and a shower of sparks (the caller adds the sparks)
// Everything is pooled and additive, so a busy exchange costs no allocations.
import * as THREE from 'three';

const TAU = Math.PI * 2;

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// soft round glow
export const GLOW = canvasTex(128, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
});
// four-point star with a hot core (parries and clashes)
export const STAR = canvasTex(128, (g, s) => {
  const c = s / 2;
  for (const [w, a] of [[0.05, 1], [0.022, 1]]) {
    for (let k = 0; k < 4; k++) {
      g.save(); g.translate(c, c); g.rotate(k * Math.PI / 4 + (a === 1 && w < 0.03 ? Math.PI / 8 : 0));
      const L = w < 0.03 ? c * 0.6 : c;
      const gr = g.createLinearGradient(-L, 0, L, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(-L, 0); g.lineTo(0, -s * w); g.lineTo(L, 0); g.lineTo(0, s * w); g.closePath(); g.fill(); g.restore();
    }
  }
  const r = g.createRadialGradient(c, c, 0, c, c, c * 0.3); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, s, s);
});
// a thin crescent cut (the slash mark left on a hit)
const CUT = canvasTex(128, (g, s) => {
  const c = s / 2;
  g.save(); g.translate(c, c);
  const gr = g.createLinearGradient(-c, 0, c, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.beginPath();
  g.ellipse(0, s * 0.12, c * 0.95, s * 0.3, 0, Math.PI * 1.08, Math.PI * 1.92);
  g.ellipse(0, s * 0.2, c * 0.8, s * 0.3, 0, Math.PI * 1.9, Math.PI * 1.1, true);
  g.fill(); g.restore();
});

const RING_GEO = new THREE.RingGeometry(0.82, 1, 40);

export class CombatFX {
  constructor(scene) {
    this.scene = scene;
    this.sprites = Array.from({ length: 24 }, () => {
      const m = new THREE.SpriteMaterial({ map: GLOW, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const o = new THREE.Sprite(m); o.visible = false; o.renderOrder = 5; scene.add(o);
      return { o, life: 0, dur: 1, s0: 0, s1: 0, a: 1 };
    });
    this.rings = Array.from({ length: 10 }, () => {
      const m = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0 });
      const o = new THREE.Mesh(RING_GEO, m); o.visible = false; o.renderOrder = 5; scene.add(o);
      return { o, life: 0, dur: 1, s0: 0, s1: 0, a: 1, face: null };
    });
    this.si = 0; this.ri = 0;
    this.trails = {};
  }

  sprite(at, tex, color, { size = 0.3, grow = 1.6, dur = 0.18, alpha = 1, rot = 0 } = {}) {
    const s = this.sprites[this.si]; this.si = (this.si + 1) % this.sprites.length;
    s.o.material.map = tex; s.o.material.color.set(color); s.o.material.rotation = rot; s.o.material.needsUpdate = true;
    s.o.position.set(...at); s.life = s.dur = dur; s.s0 = size; s.s1 = size * grow; s.a = alpha; s.o.visible = true;
  }
  // an expanding ring; `normal` faces it like a shield face, otherwise it turns to the camera
  ring(at, color, { size = 0.1, grow = 5, dur = 0.28, alpha = 0.9, normal = null } = {}) {
    const r = this.rings[this.ri]; this.ri = (this.ri + 1) % this.rings.length;
    r.o.material.color.set(color); r.o.position.set(...at); r.life = r.dur = dur; r.s0 = size; r.s1 = size * grow; r.a = alpha;
    r.face = normal ? new THREE.Vector3(...normal) : null; r.o.visible = true;
  }

  // ---- the moments ----
  hit(at, { held = false, element = 'none', heavy = 1, form = 'edge' } = {}) {
    const rot = Math.random() * TAU;
    if (held) {
      // the armour took it: a hard white-gold flash, a ring off the plate, no cut
      this.sprite(at, GLOW, '#fff0c8', { size: 0.22 * heavy, grow: 1.8, dur: 0.14 });
      this.ring(at, '#ffd98a', { size: 0.06, grow: 4, dur: 0.2, alpha: 0.7 });
    } else {
      this.sprite(at, GLOW, '#ff6040', { size: 0.21 * heavy, grow: 1.7, dur: 0.12, alpha: 0.84 });
      if (form === 'edge' || form === 'lash') {
        this.sprite(at, CUT, '#ffe6d8', { size: 0.34 * heavy, grow: 1.25, dur: 0.14, rot });
      } else if (form === 'blunt' && heavy > 1.15) {
        this.ring(at, '#e6ba88', { size: .13, grow: 3.2, dur: .19, alpha: .48 });
      }
    }
    if (element === 'fire') this.sprite(at, GLOW, '#ff7a1a', { size: 0.4, grow: 2.2, dur: 0.35, alpha: 0.8 });
    if (element === 'frost') { this.sprite(at, STAR, '#bfefff', { size: 0.35, grow: 1.4, dur: 0.3, alpha: 0.9, rot }); this.ring(at, '#9fe3ff', { size: 0.08, grow: 4, dur: 0.35, alpha: 0.6 }); }
  }
  block(at, { shieldNormal = null, parry = false, weapon = false, timber = false, power = .45 } = {}) {
    if (weapon) return this.clash(at, parry);
    this.sprite(at, GLOW, timber ? '#dfb77d' : '#ffd27a', { size: .12 + power * .24, grow: 1.8, dur: .13, alpha: timber ? .64 : .94 });
    if (!timber || parry) this.ring(at, parry ? '#fff6d8' : '#ffc860', { size: 0.10, grow: parry ? 5 : 3.5, dur: parry ? 0.26 : 0.18, normal: shieldNormal, alpha: parry ? .92 : .58 });
    if (parry) this.sprite(at, STAR, '#ffffff', { size: 0.55, grow: 1.3, dur: 0.22, rot: Math.random() * TAU });
  }
  glint(at) { this.sprite(at, GLOW, '#ffd27a', { size: 0.16, grow: 1.5, dur: 0.12 }); }
  clash(at, parry = false) {
    const rot = Math.random() * TAU;
    this.sprite(at, STAR, parry ? '#ffffff' : '#fff1c0', { size: parry ? 0.7 : 0.5, grow: 1.35, dur: parry ? 0.26 : 0.2, rot });
    this.sprite(at, GLOW, '#ffcf6a', { size: 0.3, grow: 2, dur: 0.18 });
    this.ring(at, '#ffe3a0', { size: 0.08, grow: parry ? 7 : 5, dur: 0.3, alpha: 0.85 });
  }

  // ---- slash trails: called every frame with the fighter's pose and snapshot ----
  trail(key, pose, snap, strike, color, lashNodes, dt) {
    let T = this.trails[key];
    if (!T) {
      const N = 18, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
      const idx = []; for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      mesh.frustumCulled = false; mesh.renderOrder = 4; this.scene.add(mesh);
      T = this.trails[key] = { N, mesh, base: Array.from({ length: N }, () => [0, -50, 0]), tip: Array.from({ length: N }, () => [0, -50, 0]), age: new Array(N).fill(9), col: new THREE.Color() };
    }
    if (!(dt > 0)) return;
    T.col.set(color);
    const a = snap?.action, live = a && (a.kind === 'attack' || a.kind === 'counter') && a.phase === 'active';
    if (live && (!T.active || T.seq !== a.seq)) {
      T.age.fill(9);
      T.count = 0;
      T.seq = a.seq;
    }
    T.active = live;
    // Draw only samples belonging to this swing. A fresh ribbon starts at the weapon.
    for (let i = T.N - 1; i > 0; i--) { T.base[i] = T.base[i - 1]; T.tip[i] = T.tip[i - 1]; T.age[i] = T.age[i - 1] + dt; }
    if (live && pose?.weapon) {
      const wa = pose.weapon.a, wb = pose.weapon.b;
      const thrust = a.style === 'thrust';
      const f = Math.max(thrust ? .83 : .35, strike?.[0] ?? .4);
      T.duration = thrust ? .075 : lashNodes?.length ? .105 : a.style === 'overhead' ? .16 : .125;
      T.base[0] = [wa[0] + (wb[0] - wa[0]) * f, wa[1] + (wb[1] - wa[1]) * f, wa[2] + (wb[2] - wa[2]) * f];
      T.tip[0] = [...wb];
      if (lashNodes?.length > 2) {
        T.base[0] = lashNodes[Math.floor((lashNodes.length - 1) * .82)].toArray();
        T.tip[0] = lashNodes.at(-1).toArray();
      }
      T.age[0] = 0;
      T.count = Math.min(T.N, (T.count ?? 0) + 1);
    } else { T.base[0] = T.base[1]; T.tip[0] = T.tip[1]; T.age[0] = 9; }
    if (!live && T.count) T.count = Math.min(T.N, T.count + 1);
    T.mesh.geometry.setDrawRange(0, Math.max(0, (T.count ?? 0) - 1) * 6);
    const P = T.mesh.geometry.attributes.position.array, C = T.mesh.geometry.attributes.color.array;
    for (let i = 0; i < T.N; i++) {
      const fade = Math.max(0, 1 - T.age[i] / (T.duration ?? .13)) ** 1.6;
      P.set(T.base[i], i * 6); P.set(T.tip[i], i * 6 + 3);
      C[i * 6] = T.col.r * fade * 0.25; C[i * 6 + 1] = T.col.g * fade * 0.25; C[i * 6 + 2] = T.col.b * fade * 0.25;   // dim at the inner edge
      C[i * 6 + 3] = T.col.r * fade; C[i * 6 + 4] = T.col.g * fade; C[i * 6 + 5] = T.col.b * fade;                   // bright at the tip
    }
    T.mesh.geometry.attributes.position.needsUpdate = true; T.mesh.geometry.attributes.color.needsUpdate = true;
  }

  update(dt, camera) {
    for (const s of this.sprites) {
      if (!s.o.visible) continue;
      s.life -= dt; if (s.life <= 0) { s.o.visible = false; continue; }
      const k = 1 - s.life / s.dur, sc = s.s0 + (s.s1 - s.s0) * (1 - (1 - k) ** 2);
      s.o.scale.set(sc, sc, 1); s.o.material.opacity = s.a * (1 - k) ** 1.3;
    }
    for (const r of this.rings) {
      if (!r.o.visible) continue;
      r.life -= dt; if (r.life <= 0) { r.o.visible = false; continue; }
      const k = 1 - r.life / r.dur, sc = r.s0 + (r.s1 - r.s0) * (1 - (1 - k) ** 3);
      r.o.scale.set(sc, sc, sc); r.o.material.opacity = r.a * (1 - k);
      if (r.face) r.o.lookAt(r.o.position.x + r.face.x, r.o.position.y + r.face.y, r.o.position.z + r.face.z);
      else r.o.quaternion.copy(camera.quaternion);
    }
  }

  clearTrails() { for (const T of Object.values(this.trails)) T.age.fill(9); }
}
