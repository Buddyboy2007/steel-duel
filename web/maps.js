// Arena maps: the same 7 m duelling circle, dressed for different places. View only: the sim, its rules and its
// hash never see the map, so any fight can be watched on any map and a replay is the same fight on all of them.
// Everything is drawn from these numbers in web/arena.js (canvas textures and plain geometry). The one exception: a setting of 'glb' (ashlar) loads an original coliseum built by tools/blender/build_coliseum.py.
// Gritty and earthy on purpose: lava is a dull ember glow, ice is grey-blue, nothing glows like neon.
//
//   floor:  base colour, grain hue/sat/light ranges, rake-stroke colours, boundary paint colour
//   stone:  wall + stand tints [hue, sat, light]; cap / column colours
//   sky:    gradient stops top → horizon → ground; fog colour + density
//   light:  hemisphere sky/ground/intensity, sun colour/intensity/position, torch light strength
//   peaks:  distant landforms { n, r:[min,max], h:[min,max], w, color, cap (snow), glow (crater) }
//   tiers / colonnade / wood / ground: the stand (7 tiers + colonnade by default; outdoor maps drop it to a low stand
//           on open ground so the landscape shows); wood = [hue, sat] makes the wall and stand a timber palisade
//   setting: 'bowl' (coliseum: wall, stands, 900 spectators) or an open edge: rocks, henge, fence, pit, stakes;
//           onlookers = how many stand on the ground (or the quarry rim at height rim); torches = how many braziers
//   dunes:  open rust-red sand that rolls away in dunes; moon = a pale disc in the sky; wreck / castle = far
//           silhouettes; graveyard = how many lost blades, bones and shields lie half buried around the ring;
//           storm = slow red lightning flickers in the far cloud; grim = the random pick favours it (half the episodes)
//   ruins:  flat = how much of the dune swell survives (a plateau); floor.flags = cracked flagstones; grass, trees,
//           pillars, rubble = how many golden tufts, autumn trees, broken columns and fallen blocks; peaks.tilt leans the crags
//   wet / bare / grassHSL / hidden: floor roughness (a wet sheen), leafless trees, grass colour, out of the random pick
//   motes:  floating particles { n, color, size, opacity, vy:[min,max], drift, top, fall }
export const MAPS = {
  coliseum: {
    name: 'Dust Coliseum', blurb: 'The old sand bowl at dusk', ring: true,
    floor: { base: '#a58f6a', hue: [34, 8], sat: [24, 14], light: [40, 35], rake: ['70,52,30', '230,208,160'], paint: '226,214,186' },
    stone: { wall: [28, 10, 47], stand: [28, 10, 45], cap: '#8a8173', column: '#7d7567' },
    sky: ['#1d1a2b', '#6b4a3e', '#d49a5a', '#6b4a3e', '#241c18'], bg: '#2a211c', fog: ['#3b2f26', 0.022],
    light: { hemi: ['#8e8a9c', '#4a3a2a', 0.85], sun: ['#ffd7a0', 2.1, [-8, 11, 6]], torch: 1 },
    peaks: null,
    motes: [{ n: 260, color: '#e7c98f', size: 0.045, opacity: 0.45, vy: [0.01, 0.05], drift: 0.08, top: 4.5 }],
    crowd: { hue: [0.06, 0.06], sat: [0.18, 0.25], light: [0.14, 0.12] },
  },
  volcanic: {
    setting: 'rocks', onlookers: 0, torches: 4,
    tiers: 3, colonnade: false, ground: '#2a2420',
    name: 'Ashen Caldera', blurb: 'Falling ash and lava flows around the basalt ring',
    floor: { base: '#3b3430', hue: [14, 16], sat: [8, 14], light: [14, 22], rake: ['20,14,12', '150,90,60'], paint: '196,150,112', cracks: '#a8461c' },
    stone: { wall: [12, 8, 24], stand: [10, 6, 22], cap: '#3a3230', column: '#2e2826' },
    sky: ['#120c0c', '#3a1e16', '#7a3418', '#2a1612', '#140e0c'], bg: '#1a1210', fog: ['#2c1a14', 0.026],
    light: { hemi: ['#8a5a48', '#2a1410', 0.7], sun: ['#ff9a5a', 1.6, [7, 9, -5]], torch: 1.1 },
    peaks: { n: 11, r: [42, 66], h: [10, 22], w: 0.75, color: '#2a2220', cap: null, glow: null,
      hero: { a: 0.6, r: 58, h: 38, w: 30, color: '#241c1a', glow: '#b8461c' } },
    motes: [{ n: 820, color: '#9a918a', size: 0.063, opacity: 0.66, vy: [-1.05, -0.45], drift: 0.7, top: 8, fall: true },
            { n: 90, color: '#d46a2a', size: 0.035, opacity: 0.8, vy: [0.25, 0.6], drift: 0.15, top: 5 }],
    crowd: { hue: [0.02, 0.05], sat: [0.12, 0.2], light: [0.1, 0.1] },
  },
  arctic: {
    setting: 'henge', onlookers: 40, torches: 4,
    tiers: 3, colonnade: false, ground: '#d4d8dc',
    name: 'Rimefast Hold', blurb: 'Steady snowfall in a frozen ring of grey stone',
    floor: { base: '#c9ccd0', hue: [205, 20], sat: [6, 12], light: [70, 22], rake: ['120,130,140', '250,252,255'], paint: '120,90,70' },
    stone: { wall: [210, 8, 46], stand: [210, 6, 58], cap: '#c8ced4', column: '#8c949c' },
    sky: ['#3a4656', '#7d8b9a', '#b8c2cc', '#7d8590', '#3a4048'], bg: '#5a6470', fog: ['#9aa4ae', 0.03],
    light: { hemi: ['#c8d4e0', '#5a6068', 1.0], sun: ['#e6ecf4', 1.7, [-6, 7, 9]], torch: 1.2 },
    // under ?light=hdr: snow is near-white, so the fill and sun come right down and the floor greys a touch,
    // or the whole ring clips to white and the fighters wash out against it
    hdr: { hemi: 0.6, sun: 1.45, env: 0.8, exposure: 1.06, floor: { base: '#b4b9be', light: [60, 20] }, fog: ['#8e99a4', 0.026] },
    peaks: { n: 14, r: [40, 64], h: [12, 30], w: 0.6, color: '#7a8590', cap: '#e8ecf0', capFrac: 0.42 },
    motes: [{ n: 920, color: '#f4f6f8', size: 0.073, opacity: 0.85, vy: [-0.9, -0.45], drift: 0.35, top: 7, fall: true }],
    crowd: { hue: [0.55, 0.08], sat: [0.08, 0.15], light: [0.2, 0.16] },
  },
  plains: {
    setting: 'fence', onlookers: 110, torches: 2,
    tiers: 2, colonnade: false, wood: [28, 30], ground: '#5f6a3a',
    name: 'Grassmere Ring', blurb: 'Open grassland with two armies skirmishing beyond the fence',
    floor: { base: '#7a6a4c', hue: [38, 22], sat: [20, 18], light: [28, 26], rake: ['50,44,26', '170,160,110'], paint: '232,226,204', tufts: '#5d6b34' },
    stone: { wall: [34, 18, 40], stand: [30, 20, 36], cap: '#6c5e48', column: '#6a5c46' },
    sky: ['#4f6c8c', '#8ea6bc', '#d6d2b4', '#7a8058', '#3c4228'], bg: '#6b7a62', fog: ['#a2a68c', 0.016],
    light: { hemi: ['#c4d0dc', '#5a5432', 1.05], sun: ['#fff0d2', 2.6, [-6, 14, 4]], torch: 0.45 },
    peaks: { n: 18, r: [38, 70], h: [3, 7], w: 2.6, color: '#5d6a3c', cap: null, round: true },
    motes: [{ n: 160, color: '#e8e0b0', size: 0.03, opacity: 0.5, vy: [-0.02, 0.03], drift: 0.25, top: 4 }],
    crowd: { hue: [0.08, 0.2], sat: [0.18, 0.25], light: [0.18, 0.14] },
  },
  mountains: {
    setting: 'rocks', onlookers: 24, torches: 3,
    tiers: 3, colonnade: false, ground: '#5a5650',
    name: 'High Pass', blurb: 'A granite shelf with windblown mountain flurries',
    floor: { base: '#6e6a64', hue: [30, 20], sat: [4, 8], light: [30, 30], rake: ['40,38,36', '190,186,180'], paint: '214,206,190', pebbles: true },
    stone: { wall: [30, 4, 42], stand: [24, 4, 40], cap: '#7c7872', column: '#6a6660' },
    sky: ['#26344a', '#5e7290', '#aab4bc', '#6a6c6e', '#2e3034'], bg: '#4a525c', fog: ['#7e8892', 0.014],
    light: { hemi: ['#b8c4d4', '#4a4642', 0.95], sun: ['#fff4e0', 2.3, [8, 12, -3]], torch: 0.8 },
    peaks: { n: 16, r: [34, 62], h: [22, 46], w: 0.5, color: '#4c4a48', cap: '#dfe4e8', capFrac: 0.28 },
    motes: [{ n: 300, color: '#d8dce0', size: 0.048, opacity: 0.55, vy: [-0.52, -0.22], drift: 2.2, top: 7, fall: true }],
    crowd: { hue: [0.05, 0.12], sat: [0.12, 0.18], light: [0.14, 0.12] },
  },
  desert: {
    setting: 'pit', rim: 6, onlookers: 140, torches: 2,
    tiers: 4, colonnade: false, ground: '#b89a6c',
    name: 'Sunken Quarry', blurb: 'Windblown sand in a cut sandstone pit',
    floor: { base: '#c8ac7e', hue: [36, 8], sat: [34, 16], light: [56, 24], rake: ['120,90,50', '245,228,190'], paint: '120,70,40' },
    stone: { wall: [30, 34, 52], stand: [28, 30, 48], cap: '#b89a70', column: '#a88c64' },
    sky: ['#5a7a9a', '#b8b8a0', '#e8d2a4', '#b89468', '#6a5034'], bg: '#9a8668', fog: ['#c8b08a', 0.02],
    light: { hemi: ['#e0dcd0', '#7a5e3a', 1.0], sun: ['#fff2d8', 3.0, [-3, 15, 2]], torch: 0.35 },
    peaks: { n: 12, r: [40, 66], h: [5, 12], w: 1.6, color: '#a88458', cap: null, mesa: true },
    motes: [{ n: 420, color: '#e6cc9a', size: 0.054, opacity: 0.50, vy: [-0.12, 0.19], drift: 3.4, top: 4 }],
    crowd: { hue: [0.07, 0.06], sat: [0.2, 0.25], light: [0.2, 0.16] },
  },
  marsh: {
    setting: 'stakes', onlookers: 30, torches: 4,
    tiers: 2, colonnade: false, wood: [40, 18], ground: '#3a3c28',
    wet: 0.38,
    name: 'Fenward Mire', blurb: 'Heavy rain and forked lightning beyond the reeds',
    floor: { base: '#4a4232', hue: [40, 14], sat: [14, 14], light: [16, 18], rake: ['28,24,16', '120,112,84'], paint: '206,200,176', tufts: '#4a5228' },
    stone: { wall: [60, 8, 30], stand: [50, 8, 32], cap: '#4c4a3e', column: '#46443a' },
    sky: ['#2a302c', '#4e5850', '#7c8478', '#4a4e40', '#22261e'], bg: '#3a4038', fog: ['#5a6256', 0.034],
    light: { hemi: ['#9aa69a', '#3a3a2a', 0.9], sun: ['#d8dcc8', 1.3, [-5, 10, 7]], torch: 1.1 },
    peaks: { n: 20, r: [36, 60], h: [5, 11], w: 0.35, color: '#2c3228', cap: null },
    motes: [{ n: 420, color: '#b8c0b8', size: 0.025, opacity: 0.55, vy: [-1.6, -1.0], drift: 0.08, top: 7, fall: true }],
    crowd: { hue: [0.12, 0.12], sat: [0.1, 0.18], light: [0.12, 0.1] },
  },
  wastes: {
    setting: 'dunes', onlookers: 0, torches: 0, tiers: 0, colonnade: false, ground: '#a8582e', grim: true,
    name: 'Moonwreck Dunes', blurb: 'Rust-red dunes under a pale daylight moon, a wreck half drowned in sand',
    floor: { base: '#9a5530', hue: [14, 14], sat: [38, 20], light: [26, 26], rake: ['70,30,14', '214,150,104'], paint: '60,20,10', grit: true },
    stone: { wall: [16, 24, 22], stand: [16, 20, 20], cap: '#4a2a1c', column: '#3a2418' },
    sky: ['#5c7894', '#a9b8c2', '#e2c6a0', '#b86c40', '#5a2c18'], bg: '#9a8a80', fog: ['#c49a7c', 0.018],
    light: { hemi: ['#b8c8d8', '#6a2e14', 0.8], sun: ['#ffc890', 3.1, [-10, 6.5, -7]], torch: 0 },
    moon: { color: '#eef0ec', size: 15, at: [0.6, 0.34], glow: 'rgba(220,232,240,0.45)' },
    peaks: { n: 9, r: [46, 70], h: [16, 34], w: 0.28, color: '#3a2a26', cap: null, crag: true },
    wreck: true, castle: true, graveyard: 70,
    motes: [{ n: 420, color: '#d89a6a', size: 0.035, opacity: 0.55, vy: [-0.02, 0.05], drift: 1.4, top: 3.5 },
            { n: 90, color: '#fff0d8', size: 0.02, opacity: 0.7, vy: [0.02, 0.08], drift: 0.3, top: 5 }],
    crowd: { hue: [0.05, 0.03], sat: [0.2, 0.2], light: [0.1, 0.1] },
  },
  scarlet: {
    setting: 'dunes', onlookers: 0, torches: 2, tiers: 0, colonnade: false, ground: '#8a3a2a', grim: true,
    name: 'Bloodsky Barrens', blurb: 'A field of the fallen under red rain and distant lightning',
    floor: { base: '#94584a', hue: [6, 12], sat: [26, 16], light: [26, 24], rake: ['60,22,18', '210,140,120'], paint: '40,10,8', grit: true },
    stone: { wall: [6, 14, 18], stand: [6, 12, 16], cap: '#3a1a16', column: '#2e1612' },
    sky: ['#3a0c10', '#8a1c1c', '#d8504a', '#9a3a30', '#3a1210'], bg: '#7a2a24', fog: ['#b04a40', 0.026],
    light: { hemi: ['#ff9a8a', '#3a1010', 0.85], sun: ['#ffb8a0', 2.4, [8, 9, 6]], torch: 1.1 },
    moon: null,
    peaks: { n: 7, r: [48, 70], h: [8, 18], w: 0.35, color: '#2a1210', cap: null, crag: true },
    wreck: false, castle: true, graveyard: 180, storm: true,
    motes: [{ n: 500, color: '#e8a090', size: 0.03, opacity: 0.5, vy: [-0.04, 0.03], drift: 1.8, top: 3.5 },
            { n: 120, color: '#ff6a40', size: 0.03, opacity: 0.85, vy: [0.2, 0.5], drift: 0.4, top: 5 }],
    crowd: { hue: [0.0, 0.03], sat: [0.2, 0.2], light: [0.1, 0.1] },
  },
  // look=souls only (hidden: never in the random pick, so the default show is unchanged). A cold, wet churchyard of
  // black flagstones under low cloud: dead trees, leaning stones, a far keep, sleet. Original dressing on the ruins kit.
  barrow: {
    setting: 'dunes', onlookers: 0, torches: 2, tiers: 0, colonnade: false, ground: '#2a2c2e', grim: true, hidden: true, flat: 0.2,
    name: 'Hollowmere Barrow', blurb: 'Wet black flagstones in a drowned churchyard, sleet out of a low grey sky',
    floor: { base: '#45484c', hue: [210, 10], sat: [4, 6], light: [16, 18], rake: ['18,20,22', '118,122,128'], paint: '28,28,30', flags: true, tint: '#9aa0a8' },
    stone: { wall: [210, 4, 30], stand: [210, 4, 28], cap: '#4a4c50', column: '#55595e' },
    sky: ['#262c34', '#47505b', '#747d87', '#474b50', '#1c1e22'], bg: '#3a4148', fog: ['#565f68', 0.032],
    light: { hemi: ['#9aa6b4', '#2a2c2e', 0.9], sun: ['#ccd6e2', 1.5, [-6, 14, 4]], torch: 0.9 },
    hdr: { hemi: 0.9, sun: 1.4, env: 0.85, exposure: 1.12 },
    wet: 0.4, bare: true, grassHSL: [0.2, 0.12, 0.12],
    moon: null,
    peaks: { n: 10, r: [46, 70], h: [16, 34], w: 0.35, color: '#262a2e', cap: '#8a929a', capFrac: 0.28, crag: true, tilt: 0.3 },
    wreck: false, castle: true, graveyard: 46,
    grass: 900, trees: 12, pillars: 9, rubble: 60,
    motes: [{ n: 700, color: '#e4e8ee', size: 0.028, opacity: 0.55, vy: [-1.1, -0.6], drift: 0.35, top: 7, fall: true }],
    crowd: { hue: [0.55, 0.05], sat: [0.05, 0.08], light: [0.12, 0.1] },
  },
  ruins: {
    setting: 'dunes', onlookers: 0, torches: 0, tiers: 0, colonnade: false, ground: '#7a7466', grim: true, flat: 0.4,
    name: 'Fallen Causeway', blurb: 'A broken flagstone plateau under grey cloud, gold grass in the cracks and a leaning ridge beyond',
    floor: { base: '#7c776c', hue: [40, 14], sat: [6, 10], light: [34, 24], rake: ['48,44,36', '190,182,160'], paint: '40,36,30', flags: true, tint: '#d8d4c8' },
    stone: { wall: [40, 6, 40], stand: [40, 6, 36], cap: '#6a665c', column: '#8a857a' },
    sky: ['#3e4c5a', '#6e7c8a', '#a8aeb0', '#7e7e72', '#3a3a32'], bg: '#6e7880', fog: ['#7e8a92', 0.011],
    light: { hemi: ['#aab8c8', '#4a4232', 0.8], sun: ['#ffe8c8', 2.0, [-9, 12, 5]], torch: 0 },
    moon: null,
    peaks: { n: 8, r: [50, 70], h: [22, 40], w: 0.3, color: '#3e4448', cap: null, crag: true, tilt: 0.55 },
    wreck: false, castle: false, graveyard: 18,
    grass: 2600, trees: 14, pillars: 7, rubble: 40,
    motes: [{ n: 260, color: '#e8e0c8', size: 0.025, opacity: 0.45, vy: [-0.02, 0.04], drift: 0.9, top: 3.5 },
            { n: 60, color: '#e8a040', size: 0.05, opacity: 0.8, vy: [-0.25, -0.1], drift: 1.2, top: 5, fall: true }],
    crowd: { hue: [0.1, 0.05], sat: [0.1, 0.1], light: [0.12, 0.1] },
  },
  // ?map=ashlar only (hidden). A walled flagstone coliseum built in Blender (tools/blender/build_coliseum.py →
  // web/models/coliseum-ashlar.glb): brick tiers with arched windows, an arcade open to the sky, tall ochre banners,
  // two portcullis gates. Overcast daylight: a soft, high sun and a bright grey sky fill.
  ashlar: {
    setting: 'glb', glb: 'models/coliseum-ashlar.glb', glbTurn: 0.6, hidden: true,
    onlookers: 0, torches: 0, tiers: 0, colonnade: false,
    name: 'Ashlar Coliseum', blurb: 'Worn flagstones, carved wardens and ochre banners under a broken sky',
    floor: { base: '#bdb4a2', hue: [40, 8], sat: [8, 6], light: [62, 14], rake: ['96,88,74', '220,214,198'], paint: '90,84,72' },
    stone: { wall: [30, 6, 40], stand: [30, 6, 38], cap: '#8a8478', column: '#8a8478' },
    sky: ['#636f83', '#8794a0', '#c2c1b5', '#9f9683', '#504e45'], bg: '#8b929c', fog: ['#929598', 0.019],
    light: {
      hemi: ['#d4dfed', '#63503d', 1.19],
      sun: ['#ffdfaf', 1.45, [-7, 13, 5]],
      rim: ['#a8c1df', .68, [5, 6, -7]],
      torch: 0,
    },
    hdr: { hemi: .72, sun: 1.95, exposure: 1.04, env: .78 },
    peaks: null,
    motes: [{ n: 160, color: '#e8e4da', size: 0.02, opacity: 0.35, vy: [-0.01, 0.03], drift: 0.25, top: 4 }],
    crowd: { hue: [0.1, 0.05], sat: [0.1, 0.1], light: [0.12, 0.1] },
  },
};
export const MAP_IDS = Object.keys(MAPS);

// Which map an episode uses: ?map=<id> wins; 'random' (or nothing) picks one from the episode seed, so the same
// seed always lands on the same map. Uses its own hash, never the sim's random stream.
import { SOULS } from './look.js';

// Under the souls look (default in browsers), a random pick of the Dust Coliseum becomes the Blender-built Ashlar
// Coliseum: stone tiers and arches, no pill crowd, as the low wide camera shows the stands. ?map=coliseum still
// names the old bowl; ?look=plain / ?classic=1 keep it in the rotation.
const SOULS_SWAP = { coliseum: 'ashlar' };

export function mapFor(param, seed) {
  if (param && MAPS[param]) return param;
  const id = pickMap(seed);
  return SOULS && SOULS_SWAP[id] ? SOULS_SWAP[id] : id;
}
function pickMap(seed) {
  let h = (seed >>> 0) ^ 0x6d2b79f5; h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
  const pool = MAP_IDS.filter((id) => !MAPS[id].hidden);   // hidden maps only by name (?map= or look=souls)
  const u = h >>> 0, grim = pool.filter((id) => MAPS[id].grim), rest = pool.filter((id) => !MAPS[id].grim);
  return u % 2 ? grim[(u >>> 1) % grim.length] : rest[(u >>> 1) % rest.length];   // the grim wastes take half the episodes
}
