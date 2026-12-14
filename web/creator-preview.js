import * as THREE from 'three';
import rules from '../src/rules/index.js';
import { World, DT } from '../src/sim/world.js';
import { computePose } from '../src/sim/pose.js';
import { kitCard } from '../src/sim/kit-guards.js';
import { FighterView } from './fighter.js';
import { blendKenshi, loadKenshi } from './kenshi-motion.js';
import { SpellFX } from './spellfx.js';
import { RANGED } from '../src/sim/catalog.js';
import { loadHelms } from './helms.js';

export function createPreview(canvas, angle) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#201911');
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 20);
  scene.add(new THREE.HemisphereLight('#e1deda', '#514135', 2));
  const key = new THREE.DirectionalLight('#ffdfaa', 3);
  key.position.set(2, 5, 4);
  key.castShadow = true;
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
      const distance = Math.max(4, 3.1 / Math.max(.66, camera.aspect));
      camera.position.set(Math.sin(radians) * distance, 1.5, Math.cos(radians) * distance);
      camera.lookAt(0, .95, 0);
      renderer.render(scene, camera);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return {
    setFighter(loadout, identity) {
      view?.dispose();
      loadout = { ...loadout, stance: kitCard(loadout)?.template ?? null };
      world = new World({ seed: 7, rules, red: loadout, blue: { ...loadout, weapon: 'unarmed', shield: 'none' } });
      world.red.pos = [0, 0, 0];
      world.blue.pos = [0, 0, 4.5];
      const fighter = world.snapshot()[0];
      view = new FighterView({ side: 'red', name: 'Preview', kind: 'custom', loadout: fighter.loadout, identity });
      view.label.visible = false;
      scene.add(view.g);
    },
    cast(spell) {
      if (!world || world.red.action || !RANGED[spell]?.magic) return;
      world.red.spells = [spell];
      world.red.spellReadyAt = 0;
      world.tryStart(world.red, { kind: 'shoot', magic: true, spell });
    },
    attack() {
      if (world && !world.red.action) {
        const { weapon } = world.red.loadout;
        const style = ['spear', 'handlance', 'pike'].includes(weapon) ? 'thrust' : 'diag_r';
        world.tryStart(world.red, { kind: 'attack', style, height: 'mid' });
      }
    },
  };
}
