import * as THREE from 'three';
import rules from '../src/rules/index.js';
import { World, DT } from '../src/sim/world.js';
import { computePose } from '../src/sim/pose.js';
import { kitCard } from '../src/sim/kit-guards.js';
import { FighterView } from './fighter.js';
import { blendKenshi, loadKenshi } from './kenshi-motion.js';
import { SpellFX } from './spellfx.js';
import { RANGED, WEAPONS } from '../src/sim/catalog.js';
import { loadHelms } from './helms.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function createPreview(canvas, angle, focus) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#201911');
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, .04).texture;
  scene.environmentIntensity = .48;
  room.dispose();
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 20);
  scene.add(new THREE.HemisphereLight('#e1deda', '#514135', 1.4));
  const key = new THREE.DirectionalLight('#ffdfaa', 2.3);
  key.position.set(2, 5, 4);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: .1, far: 12 });
  key.shadow.normalBias = .018;
  scene.add(key);
  const rim = new THREE.DirectionalLight('#b9caff', 1.5);
  rim.position.set(-2, 3, -4);
  scene.add(rim);
  const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.42, .14, 64),
    new THREE.MeshStandardMaterial({ color: '#514337', roughness: .95 }));
  stage.position.y = -.07;
  stage.receiveShadow = true;
  scene.add(stage);
  const effects = new SpellFX(scene);
  const target = new THREE.Vector3(0, .95, 0), aim = target.clone(), desiredPosition = target.clone();
  let pack, view, world, last = 0, acc = 0, time = 0;
  void loadKenshi(new URL('./models/er-moves.json', import.meta.url).href).then(value => { pack = value; });
  void loadHelms().catch(() => {}); // FighterView keeps its built-in helmet if the asset is missing.

  function frame(now) {
    const dt = Math.min(.08, (now - (last || now)) / 1000);
    last = now;
    if (view && canvas.getBoundingClientRect().width > 0) {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const pixelRatio = renderer.getPixelRatio();
      if (width && height && (canvas.width !== Math.floor(width * pixelRatio) || canvas.height !== Math.floor(height * pixelRatio))) {
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      }
      if (world.red.action) {
        acc += dt;
        while (acc >= DT) { world.step([{}, {}]); acc -= DT; }
      } else acc = 0;
      time += dt;
      const snap = world.snapshot()[0];
      const sim = computePose(snap);
      const pose = pack ? blendKenshi(pack, sim, snap, { clock: time }) : sim;
      const action = snap.action;
      const spell = action?.kind === 'shoot' && action.phase === 'windup' ? RANGED[action.ranged] : null;
      effects.charge('red', spell ? pose.joints.handL : null, spell?.color ?? '#aacfff',
        spell ? action.t / action.dur : 0, time);
      view.apply(pose, snap, time, dt);
      const radians = Number(angle.value) * Math.PI / 180;
      const close = focus.value === 'head', framing = Math.max(.66, camera.aspect);
      const distance = close ? Math.max(.75, .62 / framing) : Math.max(4, 3.1 / framing);
      if (close) target.fromArray(pose.joints.head);
      else target.set(0, .95, 0);
      desiredPosition.set(Math.sin(radians) * distance, close ? .025 : .55, Math.cos(radians) * distance).add(target);
      if (!camera.position.lengthSq()) camera.position.copy(desiredPosition);
      const settle = 1 - Math.exp(-dt * 14);
      camera.position.lerp(desiredPosition, settle);
      aim.lerp(target, settle);
      camera.lookAt(aim);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    setFighter(loadout, identity) {
      view?.dispose();
      loadout = { ...loadout, stance: kitCard(loadout)?.template ?? null };
      world = new World({ seed: 7, rules, options: { weaponArcs: 'lash' }, red: loadout, blue: { ...loadout, weapon: 'unarmed', shield: 'none' } });
      world.red.pos = [0, 0, 0];
      world.blue.pos = [0, 0, 4.5];
      const fighter = world.snapshot()[0];
      view = new FighterView({ side: 'red', name: 'Preview', kind: 'custom', loadout: fighter.loadout, identity, garments: true });
      view.label.visible = false;
      scene.add(view.g);
    },
    cast(spell) {
      if (!world || world.red.action || !RANGED[spell]?.magic) return;
      world.red.spells = [spell];
      world.red.spellReadyAt = 0;
      world.tryStart(world.red, { kind: 'shoot', magic: true, spell });
    },
    attack(selectedStyle, range) {
      if (world && !world.red.action) {
        const { weapon } = world.red.loadout;
        const category = WEAPONS[weapon].category;
        const style = selectedStyle === 'default' ? (category === 'polearm' ? 'thrust' : 'diag_r') : selectedStyle;
        // Aim at the requested range, then move the hidden target out of contact so the full motion plays.
        world.blue.pos = [0, 0, category === 'whip' ? range : 1.45];
        world.red.stamina = 100;
        world.tryStart(world.red, { kind: 'attack', style, height: 'mid' });
        world.blue.pos = [0, 0, 4.5];
      }
    },
  };
}
