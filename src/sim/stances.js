// Stances: how a fighter carries its weapon and sets its feet while it is not swinging.
// A stance is picked like any other part of the loadout (by the fighter, or by the AI the corner
// belongs to: see roster.js) and it is GAMEPLAY, not look: pose.js reads it, and pose.js is what
// the hits are tested against. A low guard really does leave the head open; a trailing guard
// really does hide the blade behind the body.
//
//   hand/dir   where the weapon hand sits and where the blade points, at the stance's rest guard
//              (local space: +x = the fighter's right, +y up, +z forward)
//   rest       the guard [h, s] the stance lives at; the closer the live guard is to it, the more
//              of the stance shows. Moving the guard to block a line blends back to the plain guard.
//   width      foot spacing (1 = the default), stagger = lead (left) foot forward in metres,
//   crouch     metres the hips drop, lean = extra forward lean of the upper body (radians)
//   shield     offset for the shield while the stance holds (local), or null
//   fits       which loadouts may take it
import { v, norm } from './math.js';
import { WEAPONS, SHIELDS } from './catalog.js';

const FIST = new Set(['unarmed', 'knuckles']);
const POLE = new Set(['spear', 'halberd', 'staff', 'glaive', 'trident', 'pike', 'handlance', 'scythe']);

export const STANCES = {
  ox:      { name: 'High horn', blurb: 'hilt by the temple, point straight at the face',
             hand: v(0.24, 1.56, 0.20), dir: norm(v(-0.12, 0.10, 1)), rest: [0.7, 0.2], width: 1.0, stagger: 0.14, crouch: 0.03, lean: 0.06, shield: null,
             fits: (w) => !FIST.has(w.id) },
  plow:    { name: 'Low plow', blurb: 'hands at the belt, point rising toward the throat',
             hand: v(0.10, 1.02, 0.32), dir: norm(v(-0.08, 0.50, 1)), rest: [-0.15, 0], width: 1.05, stagger: 0.18, crouch: 0.06, lean: 0.10, shield: null,
             fits: (w) => !FIST.has(w.id) },
  gate:    { name: 'Open gate', blurb: 'point down at the sand, inviting the first move',
             hand: v(0.16, 0.90, 0.30), dir: norm(v(-0.05, -0.75, 0.66)), rest: [-0.8, 0], width: 1.0, stagger: 0.12, crouch: 0.02, lean: 0.0, shield: null,
             fits: (w) => !FIST.has(w.id) },
  tail:    { name: 'Trailing tail', blurb: 'weapon dropped behind the hip so its reach is hidden',
             hand: v(0.30, 0.98, -0.02), dir: norm(v(0.35, -0.35, -0.87)), rest: [-0.4, 0.6], width: 1.25, stagger: 0.24, crouch: 0.07, lean: -0.02, shield: null,
             fits: (w) => !FIST.has(w.id) && w.id !== 'dagger' },
  roof:    { name: 'Roof', blurb: 'weapon cocked over the right shoulder, ready to fall',
             hand: v(0.30, 1.64, 0.06), dir: norm(v(0.12, 0.95, -0.30)), rest: [1, 0.4], width: 1.1, stagger: 0.16, crouch: 0.04, lean: 0.02, shield: null,
             fits: (w) => !FIST.has(w.id) && w.id !== 'dagger' },
  hanging: { name: 'Hanging guard', blurb: 'hilt high, point hanging down across the body',
             hand: v(0.16, 1.60, 0.30), dir: norm(v(-0.30, -0.70, 0.65)), rest: [0.6, -0.3], width: 1.0, stagger: 0.12, crouch: 0.03, lean: 0.05, shield: null,
             fits: (w, s) => !FIST.has(w.id) && w.id !== 'dagger' && s.radius < 0.3 },
  hip:     { name: 'Hip lantern', blurb: 'held low on the right hip, point level and forward',
             hand: v(0.34, 1.02, 0.16), dir: norm(v(0.08, 0.28, 1)), rest: [-0.1, 0.8], width: 1.15, stagger: 0.2, crouch: 0.06, lean: 0.06, shield: null,
             fits: (w) => !FIST.has(w.id) },
  longpoint: { name: 'Long point', blurb: 'pole levelled at the chest to keep the foe at the tip',
             hand: v(0.20, 1.12, 0.16), dir: norm(v(-0.10, 0.16, 1)), rest: [0.1, 0.1], width: 1.2, stagger: 0.26, crouch: 0.08, lean: 0.04, shield: null,
             fits: (w) => POLE.has(w.id) },
  wall:    { name: 'Shield wall', blurb: 'crouched behind a high shield, point over the rim',
             hand: v(0.16, 1.44, 0.20), dir: norm(v(-0.06, 0.08, 1)), rest: [0.35, -0.15], width: 1.15, stagger: 0.2, crouch: 0.08, lean: 0.12, shield: v(0.05, 0.06, -0.04),
             fits: (w, s) => s.radius >= 0.3 && !FIST.has(w.id) },
  highfists: { name: 'High fists', blurb: 'fists by the cheeks, elbows in',
             hand: v(0.12, 1.50, 0.26), dir: norm(v(0, 0.4, 1)), rest: [0.6, 0], width: 1.0, stagger: 0.16, crouch: 0.04, lean: 0.08, shield: null,
             fits: (w) => FIST.has(w.id) },
  brawler: { name: 'Low brawler', blurb: 'crouched, fists at the chest, chin tucked',
             hand: v(0.18, 1.28, 0.30), dir: norm(v(0, 0.3, 1)), rest: [0, 0.2], width: 1.2, stagger: 0.2, crouch: 0.09, lean: 0.16, shield: null,
             fits: (w) => FIST.has(w.id) },
};

export function stanceFits(id, loadout) {
  const st = STANCES[id], w = WEAPONS[loadout?.weapon], s = SHIELDS[loadout?.shield ?? 'none'];
  return !!(st && w && s && st.fits(w, s));
}

export function stancesFor(loadout) {
  return Object.keys(STANCES).filter((id) => stanceFits(id, loadout));
}

// The stance a loadout ends up with: the requested one when it fits, else the first that does.
export function resolveStance(id, loadout) {
  if (stanceFits(id, loadout)) return id;
  return stancesFor(loadout)[0] ?? null;
}

export function stanceCard(id) {
  const s = STANCES[id];
  return s ? { id, name: s.name, blurb: s.blurb } : null;
}
