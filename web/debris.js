// Armour debris (view only): when a slot's armour gives way, each of its pieces tears off whole and bursts
// into shards of the same metal. Everything flies out from the wearer, tumbles, bounces on the sand, settles
// and fades. Purely cosmetic, so it uses Math.random and never touches the sim.
import * as THREE from 'three';

const GRAV = 9.8, FLOOR = 0.02, LIFE = 4.5, FADE = 1.2, MAX = 160;
const SHARD_GEOS = [
  new THREE.BoxGeometry(1, 0.25, 0.8),          // a flat plate fragment
  new THREE.TetrahedronGeometry(0.6),           // a jagged splinter
  new THREE.BoxGeometry(0.7, 0.18, 0.45),
  new THREE.OctahedronGeometry(0.5),
];
const BOX = new THREE.Box3();
const rnd = (a, b) => a + Math.random() * (b - a);

export class ArmorDebris {
  constructor(scene) { this.scene = scene; this.bits = []; }

  // meshes: the slot's armour objects (still in their last pose); centre: the wearer's chest [x,y,z]
  shatter(meshes, centre, { shards = 10, min = 4, whole: keepWhole = true } = {}) {
    const C = new THREE.Vector3(...centre), box = new THREE.Box3(), size = new THREE.Vector3(), mid = new THREE.Vector3();
    for (const src of meshes) {
      src.updateWorldMatrix(true, true);
      box.setFromObject(src); if (box.isEmpty()) continue;
      box.getSize(size); box.getCenter(mid);
      const span = Math.max(size.x, size.y, size.z);
      const out = mid.clone().sub(C); out.y = 0; if (out.lengthSq() < 1e-4) out.set(rnd(-1, 1), 0, rnd(-1, 1)); out.normalize();
      const baseMat = firstMaterial(src);
      // the piece itself, torn off whole
      if (keepWhole) {
        const whole = src.clone(true);
        whole.traverse((o) => { if (o.isMesh) { o.material = fadeable(o.material); o.castShadow = true; } });
        src.matrixWorld.decompose(whole.position, whole.quaternion, whole.scale);
        whole.matrixAutoUpdate = true;
        whole.visible = true;
        this.add(whole, out, rnd(3.2, 5.5), rnd(2.5, 4.5), 9, true);
      }
      // and a spray of shards from it
      const n = Math.max(min, Math.min(shards, Math.round(span * 22)));
      for (let i = 0; i < n && baseMat; i++) {
        const m = new THREE.Mesh(SHARD_GEOS[i % SHARD_GEOS.length], fadeable(baseMat));
        m.castShadow = true;
        m.position.set(rnd(box.min.x, box.max.x), rnd(box.min.y, box.max.y), rnd(box.min.z, box.max.z));
        m.scale.setScalar(span * rnd(0.18, 0.38));
        m.rotation.set(rnd(0, 6.3), rnd(0, 6.3), rnd(0, 6.3));
        const dir = out.clone().add(new THREE.Vector3(rnd(-0.9, 0.9), 0, rnd(-0.9, 0.9))).normalize();
        this.add(m, dir, rnd(2.5, 7), rnd(1.5, 5.5), 16);
      }
    }
    while (this.bits.length > MAX) this.drop(this.bits[0]);
  }

  // A broken helmet drops from the head instead of being thrown almost straight back up
  // like generic armor. Its detached mesh never follows the body after the break.
  releaseHelmet(src, head, away = [0, 0, 0]) {
    if (!src || !head) return false;
    src.updateWorldMatrix(true, true);
    const obj = src.clone(true);
    src.matrixWorld.decompose(obj.position, obj.quaternion, obj.scale);
    if (obj.position.distanceTo(new THREE.Vector3(...head)) > .40) obj.position.fromArray(head);
    obj.traverse(o => {
      o.layers.set(0);
      if (o.isMesh) { o.material = fadeable(o.material); o.castShadow = true; }
    });
    obj.visible = true;
    const dir = new THREE.Vector3(away[0], 0, away[2]);
    if (dir.lengthSq() < .0001) dir.set(.8,0,.6);
    this.add(obj, dir.normalize(), 1.65, .22, 5, true);
    this.bits.at(-1).helmet = true;
    this.shatter([src], head, { shards: 6, min: 2, whole: false });
    src.visible = false;
    return true;
  }

  shatterHelmet(src, head, away = [0, 0, 0]) {
    if(!src||!head)return 0;
    src.visible=false;
    const base=firstMaterial(src);
    if(!base)return 0;
    const start=this.bits.length;
    const C=new THREE.Vector3(...head), bias=new THREE.Vector3(away[0],0,away[2]).normalize();
    for(let i=0;i<9;i++){
      const bit=new THREE.Mesh(SHARD_GEOS[i%SHARD_GEOS.length],fadeable(base));
      const theta=i/9*2*Math.PI;
      const dir=new THREE.Vector3(Math.cos(theta),0,Math.sin(theta)).addScaledVector(bias,.42).normalize();
      bit.position.copy(C).addScaledVector(dir,.058);bit.position.y+=rnd(-.03,.046);
      bit.scale.setScalar(i<2?.10:rnd(.024,.061));bit.rotation.set(rnd(0,6),rnd(0,6),rnd(0,6));
      bit.castShadow=true;
      this.add(bit,dir,i<2?1.55:rnd(1.45,3.5),rnd(-.4,.54),i<2?7:13);
      this.bits.at(-1).helmet=true;
    }
    return this.bits.length-start;
  }

  add(obj, dir, speed, up, spin, whole = false) {
    this.scene.add(obj);
    this.bits.push({ obj, whole, v: new THREE.Vector3(dir.x * speed, up, dir.z * speed), w: new THREE.Vector3(rnd(-spin, spin), rnd(-spin, spin), rnd(-spin, spin)), age: 0, rest: false, lift: 0 });
  }

  drop(b) {
    this.scene.remove(b.obj);
    b.obj.traverse((o) => { if (o.isMesh) o.material.dispose(); });
    this.bits.splice(this.bits.indexOf(b), 1);
  }

  update(dt, helmetDt = dt) {
    if (!(dt > 0 || helmetDt > 0)) return;
    for (const b of [...this.bits]) {
      const step = b.helmet ? Math.min(.035, helmetDt) : dt;
      if (!(step > 0)) continue;
      b.age += step;
      if (b.age > LIFE) { this.drop(b); continue; }
      const o = b.obj;
      if (!b.rest) {
        b.v.y -= GRAV * step;
        o.position.addScaledVector(b.v, step);
        o.rotation.x += b.w.x * step; o.rotation.y += b.w.y * step; o.rotation.z += b.w.z * step;
        // a whole piece (a helm, a breastplate) lands on its lowest point, not its middle: no floating, no sinking
        const bottom = b.whole ? (o.updateWorldMatrix(true, true), BOX.setFromObject(o).min.y) : o.position.y;
        if (bottom < FLOOR) {
          o.position.y += FLOOR - bottom;
          if (Math.abs(b.v.y) < 1.2) { b.rest = true; b.v.set(0, 0, 0); }
          else { b.v.y = -b.v.y * 0.35; b.v.x *= 0.55; b.v.z *= 0.55; b.w.multiplyScalar(0.5); }
        }
      }
      const fade = Math.min(1, (LIFE - b.age) / FADE);
      if (fade < 1) o.traverse((m) => { if (m.isMesh) m.material.opacity = m.material.userData.o0 * fade; });
    }
  }

  clear() { for (const b of [...this.bits]) this.drop(b); }
}

function firstMaterial(o) { let m = null; o.traverse((x) => { if (!m && x.isMesh) m = x.userData.srcMat ?? x.material; }); return Array.isArray(m) ? m[0] : m; }
function fadeable(m) { const c = (Array.isArray(m) ? m[0] : m).clone(); c.userData.o0 = c.opacity; c.clippingPlanes = null; c.clipShadows = false; c.transparent = true; c.depthWrite = false; return c; }
