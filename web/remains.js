// Remains (view only, ?remains=1): the fallen and their blood stay on the floor for the rest of the match.
//
// At the end of each round, before its replay, the downed fighter is frozen where it lies: every visible mesh of its
// view (and of a severed piece) is baked to world-space geometry from the pose on screen, so the copy owes nothing to
// the live skeleton, which the next round re-poses. The blood blots on the floor are copied the same way. Both are
// held back until the replay is done and the next round begins (commit), so a replay never shows its own corpse
// twice. Nothing here reads or writes the sim; the fight hash cannot change. A new episode reloads the page.
import * as THREE from 'three';

const KEEP_SPLATS = 1600;

// Bake one object tree into plain meshes in world space. Skinned meshes are skinned on the CPU, once.
function freeze(root) {
  root.updateMatrixWorld(true);
  const out = new THREE.Group(), v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || o.isSprite || o.isInstancedMesh) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    if (!(o.layers.mask & 1)) return;                                     // moved off the camera's layer (a severed part)
    const src = o.geometry, pos = src.attributes.position; if (!pos || pos.count === 0) return;
    const g = new THREE.BufferGeometry(), P = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    for (const k of ['uv', 'uv1', 'color']) if (src.attributes[k]) g.setAttribute(k, src.attributes[k]);
    if (src.index) g.setIndex(src.index);
    for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, o.material); m.castShadow = o.castShadow; m.receiveShadow = true; m.renderOrder = o.renderOrder;
    out.add(m);
  });
  return out;
}

export class Remains {
  constructor(scene, blood) {
    this.scene = scene; this.blood = blood;
    this.group = new THREE.Group(); this.group.name = 'remains'; scene.add(this.group);
    const S = blood.splats;
    this.splats = new THREE.InstancedMesh(S.geometry, S.material, KEEP_SPLATS);
    this.splats.count = 0; this.splats.frustumCulled = false; this.splats.receiveShadow = true; this.splats.renderOrder = S.renderOrder;
    this.group.add(this.splats);
    this.next = 0; this.pending = null;
  }
  // roots: the Object3Ds of whoever lies on the floor now (fighter view group, severed piece group)
  capture(roots) {
    const bodies = roots.filter(Boolean).map(freeze);
    const S = this.blood.splats, m = new THREE.Matrix4(), blots = [];
    for (let i = 0; i < S.count; i++) { S.getMatrixAt(i, m); blots.push(m.clone()); }
    this.pending = { bodies, blots };
  }
  commit() {
    const P = this.pending; if (!P) return; this.pending = null;
    for (const b of P.bodies) this.group.add(b);
    for (const m of P.blots) {
      this.splats.setMatrixAt(this.next, m); this.next = (this.next + 1) % KEEP_SPLATS;
      this.splats.count = Math.min(KEEP_SPLATS, Math.max(this.splats.count, this.next || KEEP_SPLATS));
    }
    this.splats.instanceMatrix.needsUpdate = true;
  }
}
