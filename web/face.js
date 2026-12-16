// Head-local eyes and orc dental work. The Blender body supplies the nose and sockets
// when loaded. A shaped nose covers the same role on the simpler fallback head.
import * as THREE from 'three';

const oval = new THREE.SphereGeometry(1, 16, 12);
const material = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness });
const tusk = new THREE.CylinderGeometry(.0008, .005, .037, 10, 10);
tusk.translate(0, .0185, 0);
const points = tusk.getAttribute('position');
for (let i = 0; i < points.count; i++) {
  const t = points.getY(i) / .037;
  points.setZ(i, points.getZ(i) - .010 * t * t);
}
tusk.computeVertexNormals();

function ellipsoid(parent, mat, position, size) {
  const mesh = new THREE.Mesh(oval, mat);
  mesh.position.set(...position);
  mesh.scale.set(...size);
  parent.add(mesh);
  return mesh;
}

export class FighterFace {
  constructor(skin, orc, side) {
    this.root = new THREE.Group();
    this.root.name = 'face';
    this.root.visible = false;
    this.phase = side === 'blue' ? 1.8 : .55;
    this.look = 0;
    this.mouthOpen = 0;
    const shade = tone => material(skin.color.clone().lerp(new THREE.Color(tone), .36), .86);
    const socket = shade('#221a15'), lip = shade(orc ? '#342722' : '#69352e');
    const sclera = material(orc ? '#b3a379' : '#d0c6b5', .55);
    const iris = material(orc ? '#795121' : '#4b5342', .45);
    const pupil = material('#130f0e', .34);
    this.eyes = [-1, 1].map(sign => {
      const orbit = new THREE.Group();
      orbit.rotation.y = sign * .16;
      this.root.add(orbit);
      ellipsoid(orbit, socket, [0, 0, -.002], [.023, .010, .008]);
      const lids = new THREE.Group(), gaze = new THREE.Group();
      orbit.add(lids);
      lids.add(gaze);
      ellipsoid(gaze, sclera, [0, 0, 0], [.0165, .0065, .0083]);
      ellipsoid(gaze, iris, [0, 0, .0071], [.0052, .0057, .0022]);
      ellipsoid(gaze, pupil, [0, 0, .0088], [.0023, .0041, .001]);
      const brow = ellipsoid(orbit, skin, [sign * .001, .009, 0], [orc ? .019 : .017, orc ? .004 : .003, .005]);
      brow.rotation.z = sign * (orc ? .17 : .085);
      return { sign, orbit, lids, gaze };
    });

    this.fallbackNose = new THREE.Group();
    this.root.add(this.fallbackNose);
    ellipsoid(this.fallbackNose, skin, [0, .001, .117], [.012, .029, .017]);
    ellipsoid(this.fallbackNose, skin, [0, -.023, .126], [.018, .013, .021]);
    for (const sign of [-1, 1]) {
      ellipsoid(this.fallbackNose, skin, [sign * .014, -.028, .122], [.010, .008, .013]);
      ellipsoid(this.fallbackNose, socket, [sign * .010, -.033, .133], [.0038, .002, .004]);
    }

    this.mouth = new THREE.Group();
    this.root.add(this.mouth);
    ellipsoid(this.mouth, lip, [0, -.059, 0], [orc ? .036 : .023, orc ? .009 : .0027, .006]);
    this.teeth = new THREE.Group();
    this.mouth.add(this.teeth);
    if (orc) {
      const enamel = material('#c6b695', .61);
      for (const sign of [-1, 1]) {
        const tooth = new THREE.Mesh(tusk, enamel);
        tooth.position.set(sign * .024, -.071, .005);
        tooth.rotation.z = -sign * .14;
        tooth.castShadow = true;
        this.teeth.add(tooth);
        for (let i = 0; i < 2; i++) {
          ellipsoid(this.teeth, enamel, [sign * (.005 + i * .009), -.061, .005], [.0038, .0047, .0031]);
        }
      }
    }
  }

  apply(head, rotation, fit, covered, snap, time, dt) {
    this.root.visible = !covered;
    if (covered) return;
    const sculpt = !!fit;
    this.root.position.fromArray(head);
    this.root.quaternion.copy(rotation);
    this.root.scale.setScalar(sculpt ? fit[1] / .99 : 1);
    this.fallbackNose.visible = !sculpt;
    this.mouth.position.z = sculpt ? .098 : .105;
    const effort = snap.action?.phase === 'active' || snap.state === 'stagger' ? .004 : 0;
    const ease = 1 - Math.exp(-Math.max(0, dt) * 18);
    this.mouthOpen += (effort - this.mouthOpen) * ease;
    this.teeth.position.y = -this.mouthOpen;
    const glance = snap.action?.aim?.[0] ?? 0;
    this.look += (Math.max(-.003, Math.min(.003, glance * .008)) - this.look) * ease;
    const blinkTime = (time + this.phase) % 4.17;
    const blink = blinkTime < .13 ? .11 + .89 * Math.abs(2 * blinkTime / .13 - 1) : 1;
    for (const { sign, orbit, lids, gaze } of this.eyes) {
      orbit.position.set(sign * (sculpt ? .036 : .042), .020, sculpt ? .088 : .11);
      lids.scale.y = blink;
      gaze.position.x = this.look;
    }
  }

  dispose() {
    const materials = new Set();
    this.root.traverse(object => { if (object.isMesh) materials.add(object.material); });
    for (const mat of materials) mat.dispose();
  }
}
