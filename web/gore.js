// Severing finishers (view only). When the killing blow is any weapon, the body comes apart where it landed: a head hit takes the head, a torso hit cuts the body in half at the waist, an arm or leg hit takes that
// limb. Nothing here touches the sim. The choice depends only on the finishing event and the weapon, so a replay of
// the kill cuts the same way.
//
// How it is drawn: main.js runs two copies of the ragdoll (see Ragdoll.sever), and this module gives the piece its
// own FighterView. Each mesh is sorted by the bone nearest to it: wholly on the far side means hidden (moved to a
// layer the camera never renders), and crossing the cut means clipped by a plane that rides the cut. A flesh-and-bone
// cap closes each wound, and the stumps pump blood for a few seconds.
import * as THREE from 'three';
import { WEAPONS } from '../src/sim/catalog.js';

const HIDDEN = 7;
const UPPER = ['chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR'];
export const CUTS = {
  head:  { piece: ['head'], a: 'neck', b: 'head', t: 0.4, r: 0.06 },
  waist: { piece: UPPER, a: 'pelvis', b: 'chest', t: 0.45, r: 0.15 },
  armL:  { piece: ['elbowL', 'handL'], a: 'shoulderL', b: 'elbowL', t: 0.55, r: 0.05 },
  armR:  { piece: ['elbowR', 'handR'], a: 'shoulderR', b: 'elbowR', t: 0.55, r: 0.05 },
  legL:  { piece: ['kneeL', 'ankleL'], a: 'hipL', b: 'kneeL', t: 0.6, r: 0.075 },
  legR:  { piece: ['kneeR', 'ankleR'], a: 'hipR', b: 'kneeR', t: 0.6, r: 0.075 },
};
const ALL = ['pelvis', 'chest', 'neck', 'head', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'handL', 'handR', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'];
export const restOf = (piece) => ALL.filter((j) => !piece.includes(j));
const BONES = [['pelvis', 'chest'], ['chest', 'neck'], ['neck', 'head'], ['chest', 'shoulderL'], ['chest', 'shoulderR'],
  ['shoulderL', 'elbowL'], ['elbowL', 'handL'], ['shoulderR', 'elbowR'], ['elbowR', 'handR'],
  ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR']];

// Which cut, if any, for a finishing blow. Uncensored (user's call): every armed killing blow takes the body apart
// where it landed. A blade cuts, a hammer or club bursts, a point tears; the drawing is the same, the zone decides.
// Only bare fists leave the body whole.
export function cutFor(blow, weaponId, tick = 0) {
  const w = WEAPONS[weaponId]; if (!w || !blow || weaponId === 'unarmed') return null;
  const side = tick % 2 ? 'L' : 'R';
  return { head: 'head', torso: 'waist', arms: `arm${side}`, legs: `leg${side}` }[blow.zone] ?? 'waist';
}

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
function segDist(p, a, b) {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}

const capMats = {
  flesh: new THREE.MeshStandardMaterial({ color: '#6e0a0a', roughness: 0.35, metalness: 0.1, emissive: '#2a0000', side: THREE.DoubleSide }),
  rim: new THREE.MeshStandardMaterial({ color: '#a3201c', roughness: 0.5, side: THREE.DoubleSide }),
  bone: new THREE.MeshStandardMaterial({ color: '#e8dfc8', roughness: 0.6, side: THREE.DoubleSide }),
};
function makeCap(r) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 20), capMats.flesh);
  const rim = new THREE.Mesh(new THREE.RingGeometry(r * 0.8, r * 1.04, 20), capMats.rim); rim.position.z = 0.001;
  const bone = new THREE.Mesh(new THREE.CircleGeometry(r * 0.28, 12), capMats.bone); bone.position.z = 0.002;
  g.add(disc, rim, bone);
  return g;
}

export class Gore {
  // makeView(c): a fresh FighterView for corner c (same gear and look), not yet in the scene
  constructor(scene, makeView, blood) { this.scene = scene; this.makeView = makeView; this.blood = blood; this.on = {}; }

  // src: { key, rag } from main.js (the piece's ragdoll), or null. Call each frame before drawing.
  sync(c, src, mainView) {
    const s = this.on[c];
    if (s?.src === src) return s;
    if (s) this.end(c);
    if (!src) return null;
    const cut = CUTS[src.key];
    const pv = this.makeView(c); this.scene.add(pv.g);
    const st = { src, cut, main: mainView, pv, saved: [], ready: false, t: 0, pump: 0,
      planeB: new THREE.Plane(), planeP: new THREE.Plane(), capB: makeCap(cut.r), capP: makeCap(cut.r) };
    this.scene.add(st.capB, st.capP);
    this.on[c] = st;
    return st;
  }

  // after both views have had this frame's pose: sort meshes once, then move the planes, caps and blood
  frame(c, bodyPose, piecePose, dt) {
    const s = this.on[c]; if (!s) return;
    const { cut } = s;
    const at = (pose) => { const A = V(pose.joints[cut.a]), B = V(pose.joints[cut.b]); return { P: A.clone().lerp(B, cut.t), n: A.clone().sub(B).normalize() }; };
    const b = at(bodyPose), p = at(piecePose);
    if (!s.ready) {
      s.ready = true;
      this.sort(s, s.main, bodyPose, 'body', s.planeB);
      this.sort(s, s.pv, piecePose, 'piece', s.planeP);
      // the blow itself: a burst from the wound
      const out = p.P.clone().sub(b.P); out.y += 0.6; out.normalize();
      this.blood.spray(b.P.toArray(), 70, out.toArray(), 4.2);
      this.blood.spray(b.P.toArray(), 30, [0, 1, 0], 3.0);
    }
    s.planeB.setFromNormalAndCoplanarPoint(b.n, b.P);
    s.planeP.setFromNormalAndCoplanarPoint(p.n.clone().negate(), p.P);
    s.capB.position.copy(b.P).addScaledVector(b.n, -0.004); s.capB.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.n.clone().negate());
    s.capP.position.copy(p.P).addScaledVector(p.n, 0.004); s.capP.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.n);
    // the stumps pump: strong at first, in beats, fading over four seconds
    if (dt > 0) {
      s.t += dt;
      const beat = 0.55 + 0.45 * Math.max(0, Math.sin(s.t * 9)), k = Math.max(0, 1 - s.t / 4) * beat;
      s.pump += dt * 90 * k;
      const n = Math.floor(s.pump); s.pump -= n;
      if (n > 0) {
        const nb = Math.ceil(n * 0.7), np = n - nb;
        this.blood.spray(b.P.toArray(), nb, b.n.clone().negate().toArray(), 1.6 + 2.2 * k);
        if (np > 0) this.blood.spray(p.P.toArray(), np, p.n.toArray(), 1.2 + 1.2 * k);
      }
    }
  }

  // sort one view's meshes by the bone nearest each: keep, hide, or clip at the cut
  sort(s, view, pose, keep, plane) {
    const { cut } = s, J = Object.fromEntries(ALL.map((j) => [j, V(pose.joints[j])]));
    const sideOf = (j) => (cut.piece.includes(j) ? 'piece' : 'body');
    const skip = new Set();
    if (view.bodyRig) view.bodyRig.group.traverse((o) => skip.add(o));
    for (const grp of [view.weaponGrp, view.shieldGrp, view.trail, view.lashGrp]) if (grp) grp.traverse((o) => skip.add(o));
    view.g.updateMatrixWorld(true);
    const box = new THREE.Box3(), mid = new THREE.Vector3();
    const hide = (o) => { s.saved.push({ o, layers: o.layers.mask }); o.layers.set(HIDDEN); };
    view.g.traverse((o) => {
      if (o === view.g || o.isGroup) return;
      if (skip.has(o)) { if (keep === 'piece' && !o.isBone) hide(o); return; }
      // the one-piece skinned body spans both sides of any cut: each view clips it at the cut plane
      if (view.human?.skinned.has(o)) {
        s.saved.push({ o, material: o.material });
        const clip = (m) => { const x = m.clone(); x.clippingPlanes = [plane]; x.clipShadows = true; return x; };
        o.material = Array.isArray(o.material) ? o.material.map(clip) : clip(o.material);   // armour shells carry one material, the body an array
        return;
      }
      if (!o.isMesh || o.isSprite) { if (keep === 'piece') hide(o); return; }
      box.setFromObject(o); box.getCenter(mid);
      // a mesh with no usable bounds (empty, or NaN from a degenerate geometry): fall back to its own origin; if even
      // that is bad, it belongs to no side, so the piece view drops it rather than the whole sort throwing every frame
      if (box.isEmpty() || !Number.isFinite(mid.x + mid.y + mid.z)) o.getWorldPosition(mid);
      let best = null, bd = Infinity;
      for (const [a, b] of BONES) { const d = segDist(mid, J[a], J[b]); if (d < bd) { bd = d; best = [a, b]; } }
      if (!best) { if (keep === 'piece') hide(o); return; }
      const sa = sideOf(best[0]), sb = sideOf(best[1]);
      if (sa !== sb) {
        s.saved.push({ o, material: o.material });
        const clip = (m) => { const x = m.clone(); x.clippingPlanes = [plane]; x.clipShadows = true; return x; };
        o.material = Array.isArray(o.material) ? o.material.map(clip) : clip(o.material);
      } else if (sa !== keep) hide(o);
    });
  }

  end(c) {
    const s = this.on[c]; if (!s) return;
    for (const r of s.saved) {
      if (r.material) { const m = r.o.material; (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose?.()); r.o.material = r.material; }
      if (r.layers != null) r.o.layers.mask = r.layers;
    }
    this.scene.remove(s.pv.g, s.capB, s.capP);
    s.pv.dispose?.();
    delete this.on[c];
  }

  clear() { for (const c of Object.keys(this.on)) this.end(c); }
}
