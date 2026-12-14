// Spell effects, heavier cut (view only, ?spells=er). Drawn on top of the stock effects in main.js/spectacle.js,
// never instead of them, and fed only by sim events, so the fight is the same with or without them.
//
//   ice    — a ring of crystal spikes bursts out of the floor where an ice spell lands, holds, then sinks away
//   fire   — a billowing fireball: flame puffs thrown up and out, cooling from white-yellow to soot, with a flash
//   sky    — a lightning bolt drawn all the way down from the clouds, and a scorch left on the floor where it struck
//
// Every piece comes from a fixed pool, so a long storm never allocates. Randomness is the view's own stream.
import * as THREE from 'three';

const ICE = new Set(['iceball', 'hail']);
const FIRE = new Set(['fireball', 'meteor']);
const flameTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const scorchTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const FIRE_RAMP = [new THREE.Color('#fff3c4'), new THREE.Color('#ffb02e'), new THREE.Color('#e2420f'), new THREE.Color('#3a1a10')];

export class SpellFX {
  constructor(scene, rng = Math.random) {
    this.rng = rng; this.root = new THREE.Group(); this.root.name = 'spellfx'; scene.add(this.root);
    // ice: five-sided shards, base at the origin so a scale in y grows them out of the floor
    const shardGeo = new THREE.ConeGeometry(0.075, 1, 5, 1); shardGeo.translate(0, 0.5, 0);
    const iceMat = new THREE.MeshStandardMaterial({ color: '#d4f1ff', roughness: 0.12, metalness: 0.05, emissive: '#2f6f96', emissiveIntensity: 0.45, flatShading: true, transparent: true, opacity: 0.9 });
    this.shards = Array.from({ length: 72 }, () => { const m = new THREE.Mesh(shardGeo, iceMat); m.visible = false; m.castShadow = true; m.userData = { life: 0 }; this.root.add(m); return m; });
    this.shardAt = 0;
    // fire: additive puffs, each with its own material so it can cool on its own
    this.puffs = Array.from({ length: 96 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.visible = false; s.userData = { life: 0, v: new THREE.Vector3() }; this.root.add(s); return s; });
    this.puffAt = 0;
    this.flash = new THREE.PointLight('#ff9a3c', 0, 9, 1.6); this.root.add(this.flash); this.flashLife = 0;
    // sky: one tall core per strike from the cloud base down to the top of the stock bolt, and a scorch on the floor
    const colGeo = new THREE.CylinderGeometry(0.045, 0.06, 1, 6, 1, true); colGeo.translate(0, 0.5, 0);
    this.cols = Array.from({ length: 6 }, () => { const m = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ color: '#efe8ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); m.visible = false; m.userData = { life: 0 }; this.root.add(m); return m; });
    this.colAt = 0;
    const scGeo = new THREE.CircleGeometry(0.6, 20); scGeo.rotateX(-Math.PI / 2);
    this.scorch = Array.from({ length: 24 }, () => { const m = new THREE.Mesh(scGeo, new THREE.MeshBasicMaterial({ color: '#120c09', alphaMap: scorchTex, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })); m.visible = false; m.renderOrder = 2; m.userData = { life: 0 }; this.root.add(m); return m; });
    this.scAt = 0;
    this.charges = ['red', 'blue'].map(() => {
      const group = new THREE.Group();
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: flameTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      }));
      group.add(glow);
      const arcs = Array.from({ length: 3 }, (_, index) => {
        const mesh = new THREE.Mesh(new THREE.TorusGeometry(1, .022, 4, 32, Math.PI * 1.25),
          new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        mesh.rotation.x = .45 + index * .9;
        group.add(mesh);
        return mesh;
      });
      group.visible = false;
      this.root.add(group);
      return { group, glow, arcs };
    });
  }

  charge(side, point, tint, progress, time) {
    const { group, glow, arcs } = this.charges[side === 'red' ? 0 : 1];
    group.visible = !!point && progress > 0;
    if (!group.visible) return;
    const strength = Math.min(1, progress * 1.3);
    group.position.fromArray(point);
    glow.material.color.set(tint);
    glow.material.opacity = .15 + .65 * strength;
    glow.scale.setScalar(.12 + .46 * strength);
    arcs.forEach((arc, index) => {
      arc.material.color.set(tint);
      arc.material.opacity = strength * (.45 - index * .08);
      arc.scale.setScalar((.09 + strength * .16) * (1 + index * .25));
      arc.rotation.y = (index % 2 ? -1 : 1) * time * (2.1 + index * .6) + index * 2;
      arc.rotation.z = time * 1.6 + index * 2;
    });
  }

  event(e, at) {
    if (!at) return;
    if (e.type === 'bolt') return this.sky(at);
    if (e.type === 'erupt') return this.fire([at[0], 0.3, at[2]], 1.4);
    if (e.type === 'zone_hit' && e.area === 'blizzard') return this.ice(at, 3, 0.5);
    if (e.type !== 'shot_hit' && e.type !== 'shot_block' && e.type !== 'shot_spent') return;
    if (ICE.has(e.ranged)) this.ice(at, e.type === 'shot_hit' ? 9 : 6, e.ranged === 'hail' ? 1.1 : 0.85);
    else if (FIRE.has(e.ranged)) this.fire(at, e.ranged === 'meteor' ? 1.5 : e.type === 'shot_hit' ? 1 : 0.7);
  }

  ice(at, n, size) {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const m = this.shards[this.shardAt++ % this.shards.length], a = r() * Math.PI * 2, d = i === 0 ? 0 : 0.12 + r() * 0.5 * size;
      m.position.set(at[0] + Math.cos(a) * d, -0.02, at[2] + Math.sin(a) * d);
      const lean = i === 0 ? r() * 0.15 : 0.25 + r() * 0.5;   // the outer ones splay outward
      m.rotation.set(0, 0, 0); m.rotateOnWorldAxis(new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)), lean); m.rotateY(r() * 6.28);
      const h = (i === 0 ? 1.0 : 0.35 + r() * 0.55) * size, w = 0.8 + r() * 0.9;
      Object.assign(m.userData, { life: 1.9 + r() * 0.5, t: 0, h, w });
      m.scale.set(w, 0.001, w); m.visible = true;
    }
  }

  fire(at, big = 1) {
    const r = this.rng, n = Math.round(16 * big);
    for (let i = 0; i < n; i++) {
      const s = this.puffs[this.puffAt++ % this.puffs.length], a = r() * Math.PI * 2, u = r();
      s.position.set(at[0] + (r() - 0.5) * 0.2, Math.max(0.05, at[1] + (r() - 0.5) * 0.2), at[2] + (r() - 0.5) * 0.2);
      s.userData.v.set(Math.cos(a) * (0.6 + u * 1.6) * big, (0.8 + r() * 2.2) * big, Math.sin(a) * (0.6 + u * 1.6) * big);
      Object.assign(s.userData, { life: 0.55 + r() * 0.45, t: 0, s0: (0.35 + r() * 0.35) * big });
      s.visible = true;
    }
    this.flash.position.set(at[0], Math.max(0.6, at[1]), at[2]); this.flash.intensity = 30 * big; this.flashLife = 0.35;
  }

  sky(at) {
    const c = this.cols[this.colAt++ % this.cols.length];
    c.position.set(at[0], 6.8, at[2]); c.scale.set(1, 9, 1); c.rotation.set((this.rng() - 0.5) * 0.06, 0, (this.rng() - 0.5) * 0.06);
    Object.assign(c.userData, { life: 0.22, t: 0 }); c.visible = true;
    const s = this.scorch[this.scAt++ % this.scorch.length];
    s.position.set(at[0], 0.008 + (this.scAt % 5) * 0.0005, at[2]); s.rotation.y = this.rng() * 6.28; s.scale.setScalar(0.7 + this.rng() * 0.5);
    Object.assign(s.userData, { life: 9, t: 0 }); s.visible = true;
  }

  update(dt) {
    if (dt <= 0) return;
    for (const m of this.shards) {
      const U = m.userData; if (!m.visible) continue;
      U.t += dt; if (U.t >= U.life) { m.visible = false; continue; }
      const grow = Math.min(1, U.t / 0.09), out = Math.max(0, (U.t - (U.life - 0.45)) / 0.45);
      const k = 1 - (1 - grow) ** 3;
      m.scale.set(U.w * (1 - out * 0.4), Math.max(0.001, U.h * k * (1 - out)), U.w * (1 - out * 0.4));
    }
    for (const s of this.puffs) {
      const U = s.userData; if (!s.visible) continue;
      U.t += dt; const f = U.t / U.life; if (f >= 1) { s.visible = false; continue; }
      U.v.multiplyScalar(Math.exp(-dt * 2.4)); U.v.y += dt * 1.2;   // drag, and the heat lifts it
      s.position.addScaledVector(U.v, dt);
      s.scale.setScalar(U.s0 * (1 + f * 2.2));
      const x = f * 3, i = Math.min(2, Math.floor(x)); s.material.color.copy(FIRE_RAMP[i]).lerp(FIRE_RAMP[i + 1], x - i);
      s.material.opacity = (f < 0.1 ? f / 0.1 : 1) * (1 - f) * 0.9;
      s.material.blending = f > 0.72 ? THREE.NormalBlending : THREE.AdditiveBlending;   // the tail is smoke, not light
    }
    if (this.flashLife > 0) { this.flashLife -= dt; this.flash.intensity *= Math.exp(-dt * 10); if (this.flashLife <= 0) this.flash.intensity = 0; }
    for (const c of this.cols) {
      const U = c.userData; if (!c.visible) continue;
      U.t += dt; if (U.t >= U.life) { c.visible = false; continue; }
      c.material.opacity = (Math.sin(U.t * 90) > -0.3 ? 1 : 0.35) * (1 - U.t / U.life);   // flicker as it fades
    }
    for (const s of this.scorch) {
      const U = s.userData; if (!s.visible) continue;
      U.t += dt; if (U.t >= U.life) { s.visible = false; continue; }
      s.material.opacity = 0.6 * Math.min(1, U.t / 0.1) * Math.min(1, (U.life - U.t) / 2);
    }
  }

  clear() { for (const o of [...this.shards, ...this.puffs, ...this.cols, ...this.scorch]) o.visible = false; this.flash.intensity = 0; }
}
