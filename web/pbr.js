// Scanned CC0 materials (Poly Haven, see web/assets/cc0/CREDITS.md) and real photographed skies. Textures load
// async; a material gets its maps the moment they arrive, so nothing waits on them and a missing file only means
// the old canvas look stays.
//   arm.jpg packs AO (R), roughness (G), metalness (B): three reads roughnessMap from G and metalnessMap from B,
//   so one texture feeds all three slots.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const BASE = new URL('./assets/cc0/', import.meta.url).href;
const TL = new THREE.TextureLoader();
const raw = new Map(), waiting = new Map();   // waiting: texture -> its copies made before the image arrived
function load(path, srgb) {
  if (!raw.has(path)) {
    const t = TL.load(BASE + path, () => { for (const c of waiting.get(t) ?? []) c.needsUpdate = true; waiting.delete(t); }, undefined, () => {});
    waiting.set(t, []);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    raw.set(path, t);
  }
  return raw.get(path);
}
// a per-use copy sharing the image (one GPU upload), so each surface can pick its own repeat
// (a copy made before the image arrives is flagged for upload when it does, not before: no empty uploads)
function rep(t, r) { const c = t.clone(); c.repeat.set(r[0], r[1]); if (waiting.has(t)) waiting.get(t).push(c); else c.needsUpdate = true; return c; }

// m: an existing standard/physical material. Options:
//   repeat   texture repeats over the surface's UVs
//   map      true: take the scanned colour (times m.color); false: keep m.map (grime, paint) and take only relief
//   normal   normal strength;  rough  multiplier on the scanned roughness;  metal  use the scanned metalness
export function applyPBR(m, id, { repeat = [1, 1], map = true, normal = 1, rough = 1, metal = false, ao = 1 } = {}) {
  const dir = `tex/${id}/`;
  if (map) m.map = rep(load(dir + 'diff.jpg', true), repeat);
  m.normalMap = rep(load(dir + 'nor.jpg', false), repeat); m.normalScale = new THREE.Vector2(normal, normal);
  const arm = rep(load(dir + 'arm.jpg', false), repeat);
  m.roughnessMap = arm; m.roughness = rough;
  if (metal) m.metalnessMap = arm;
  if (ao) { m.aoMap = arm; m.aoMapIntensity = ao; }
  m.bumpMap = null;
  m.needsUpdate = true;
  return m;
}

// The ground each map stands on, and the photographed sky over it. `tint` pulls the scan toward the map's palette.
export const MAP_SURFACE = {
  coliseum:  { floor: 'coast_sand_01',        wall: 'castle_brick_broken_06', stand: 'old_stone_wall',  sky: 'belfast_sunset_puresky',           skyTint: '#ffd9b8' },
  volcanic:  { floor: 'dirt',                 wall: 'castle_wall_slates',     stand: 'castle_wall_slates', sky: 'belfast_sunset_puresky',        skyTint: '#ff7a50', skyGain: 0.45 },
  arctic:    { floor: null,                   wall: 'old_stone_wall',         stand: 'old_stone_wall',  sky: 'kloofendal_misty_morning_puresky',  skyTint: '#e4ecf4' },
  plains:    { floor: 'dirt',                 wall: 'old_stone_wall',         stand: 'old_stone_wall',  sky: 'overcast_soil_puresky',            skyTint: '#f4f0e4' },
  mountains: { floor: 'dirt',                 wall: 'castle_wall_slates',     stand: 'old_stone_wall',  sky: 'kloofendal_28d_misty_puresky',     skyTint: '#e6ecf2' },
  desert:    { floor: 'coast_sand_01',        wall: 'old_stone_wall',         stand: 'old_stone_wall',  sky: 'overcast_soil_puresky',            skyTint: '#fff0d4' },
  marsh:     { floor: 'brown_mud_rocks_01',   wall: 'old_stone_wall',         stand: 'old_stone_wall',  sky: 'kloofendal_overcast_puresky',      skyTint: '#c8d0c0', skyGain: 0.7 },
  wastes:    { floor: 'coast_sand_01',        wall: 'old_stone_wall',         stand: 'old_stone_wall',  sky: 'belfast_sunset_puresky',           skyTint: '#ffd0a8' },
  scarlet:   { floor: 'dirt',                 wall: 'castle_wall_slates',     stand: 'castle_wall_slates', sky: 'belfast_sunset_puresky',        skyTint: '#ff8070', skyGain: 0.6 },
  barrow:    { floor: 'brown_mud_rocks_01',   wall: 'castle_wall_slates',     stand: 'old_stone_wall',  sky: 'kloofendal_overcast_puresky',      skyTint: '#c4ccd8', skyGain: 0.65 },
  ruins:     { floor: 'cobblestone_floor_04', wall: 'castle_brick_broken_06', stand: 'old_stone_wall',  sky: 'kloofendal_misty_morning_puresky',  skyTint: '#dce2e8' },
};

// the photographed sky: put on the sky dome (keeping the dome so fog-free distance and the moon still work) and
// prefiltered into the scene's environment, so plate reflects real cloud instead of a painted gradient
export function photoSky(renderer, scene, map, dome, { env = 0.9 } = {}) {
  const S = MAP_SURFACE[map] ?? MAP_SURFACE.coliseum;
  new RGBELoader().load(BASE + `hdri/${S.sky}_2k.hdr`, (hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    if (dome) {
      dome.material.map = hdr; dome.material.color = new THREE.Color(S.skyTint).multiplyScalar(S.skyGain ?? 0.85);
      dome.material.needsUpdate = true;
    }
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromEquirectangular(hdr); pm.dispose();
    scene.environment = rt.texture; scene.environmentIntensity = env * (S.skyGain ?? 0.85);
  }, undefined, () => {});
}
