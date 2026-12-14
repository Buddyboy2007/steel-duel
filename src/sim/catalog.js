// Everything an agent can pick before a fight. Melee only: there is deliberately no
// ranged, thrown or magic entry, and validateLoadout rejects anything not in these tables.
// Armor materials and their tradeoffs live in src/rules (Dot's side), not here.
//
// Weapon fields
//   hands: 1 or 2. length: front-hand-to-tip (m). reachArm: pivot-to-hand (m).
//   gripSpan: front hand to back hand on two-handers (m). butt: haft behind the back hand (cosmetic).
//   mass: kg. windup/recovery: seconds at actionSpeedMul 1. swingSpeed: rad/s through the arc.
//   damage: cut/blunt/pierce factors handed to rules.resolveImpact. armorBite: how well it beats armor.
//   cost: gear-budget points. look: which placeholder mesh the viewer builds.
//   category: how the catalog is organised (see WEAPON_CATEGORIES). Names, art and stats are our own.
import { STANCES, stanceFits, stancesFor, resolveStance } from './stances.js';

export const GEAR_BUDGET = null;   // no limit: fighters pick gear freely. cost is still shown; null = no budget

// How the catalog is organised. The first playable build only fills the entries the
// hatchet-and-shield vs polearm test needs, plus a few more to prove the structure; the
// rest can be marked planned: true until they have poses and tests.
// Melee only. There is deliberately no bow, crossbow, firearm, thrown or wand category.
export const WEAPON_CATEGORIES = {
  unarmed: { name: 'MMA',               one: 'MMA',          planned: false },
  dagger:  { name: 'Daggers',           one: 'dagger',       planned: false },
  fist:    { name: 'Fist weapons',      one: 'fist weapon',  planned: false },
  sword:   { name: 'Swords',            one: 'sword',        planned: false },
  axe:     { name: 'Axes & hatchets',   one: 'axe',          planned: false },
  mace:    { name: 'Maces & hammers',   one: 'mace',         planned: false },
  polearm: { name: 'Spears & polearms', one: 'polearm',      planned: false },
  staff:   { name: 'Staves (melee)',    one: 'staff',        planned: false },
  flail:   { name: 'Flails',            one: 'flail',        planned: false },
  whip:    { name: 'Lashes',            one: 'lash',         planned: false },
};

// Weapon masteries: the one trick a weapon does on a clean hit (world.js applyMastery).
export const MASTERIES = {
  slow:   { name: 'Slow',   blurb: 'a clean hit hobbles the foe', dur: 1.6, moveMul: 0.7 },
  push:   { name: 'Push',   blurb: 'a clean hit drives the foe back', shove: 3.2 },
  topple: { name: 'Topple', blurb: 'knocks a reeling or leg-struck foe flat', balance: 0.45 },
  sap:    { name: 'Sap',    blurb: "the struck foe's next hit lands weak", dur: 2.5, mul: 0.7 },
  vex:    { name: 'Vex',    blurb: 'a hit sets up a stronger follow-up', dur: 2.5, mul: 1.25 },
  graze:  { name: 'Graze',  blurb: 'even a blocked swing bites', chip: 1.5 },
  nick:   { name: 'Nick',   blurb: 'every cut opens a wound', bleed: 0.25 },
  cleave: { name: 'Cleave', blurb: 'bites armour harder', wear: 1.35 },
};

export const WEAPONS = {
  dagger:    { id: 'dagger',    name: 'Hearth dagger', category: 'dagger',  hands: 1, length: 0.34, reachArm: 0.46, gripSpan: 0,    butt: 0,    mass: 0.5, windup: 0.18, recovery: 0.20, swingSpeed: 14,  damage: { pierce: 1.0, cut: 0.6, blunt: 0.1 }, armorBite: 0.30, cost: 1, look: 'blade', mastery: 'nick', mastery: 'sap', mastery: 'cleave' },
  knuckles:  { id: 'knuckles',  name: 'Bound knuckles', category: 'fist',   hands: 1, length: 0.14, reachArm: 0.58, gripSpan: 0,    butt: 0,    mass: 0.5, windup: 0.20, recovery: 0.22, swingSpeed: 13,  damage: { blunt: 0.7, cut: 0.15 }, armorBite: 0.25, cost: 1, look: 'fist' },
  staff:     { id: 'staff',     name: 'Ash quarterstaff', category: 'staff', hands: 2, length: 1.55, reachArm: 0.40, gripSpan: 0.55, butt: 0.55, mass: 1.8, windup: 0.34, recovery: 0.34, swingSpeed: 11,  damage: { blunt: 0.9, pierce: 0.2 }, armorBite: 0.35, cost: 2, look: 'staff' },
  unarmed:   { id: 'unarmed',   name: 'MMA',   category: 'unarmed',          hands: 2, length: 0.10, reachArm: 0.58, gripSpan: 0,    butt: 0,    mass: 0.0, windup: 0.20, recovery: 0.22, swingSpeed: 13,  damage: { blunt: 0.35 }, armorBite: 0.0, cost: 0, look: 'fist' },
  hatchet:   { id: 'hatchet',   name: 'Hatchet', category: 'axe',        hands: 1, length: 0.50, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 0.9, windup: 0.36, recovery: 0.38, swingSpeed: 10.5, damage: { cut: 0.85, blunt: 0.3 }, armorBite: 0.4, cost: 1, look: 'axe', mastery: 'nick',
               parryEase: 3, parriedMul: 1.8 },   // short, telegraphed chop: easy to read and parry, and a parried hatchet is left hanging
  sword:     { id: 'sword',     name: 'Arming sword', category: 'sword',   hands: 1, length: 0.92, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.2, windup: 0.30, recovery: 0.30, swingSpeed: 12,  damage: { cut: 1.0, pierce: 1.0, blunt: 0.25 }, armorBite: 0.25, cost: 2, look: 'blade' },
  axe:       { id: 'axe',       name: 'Bearded axe', category: 'axe',    hands: 1, length: 0.75, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.4, windup: 0.34, recovery: 0.34, swingSpeed: 11,  damage: { cut: 1.2, blunt: 0.4 }, armorBite: 0.55, cost: 2, look: 'axe' },
  mace:      { id: 'mace',      name: 'Flanged mace', category: 'mace',   hands: 1, length: 0.70, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.7, windup: 0.38, recovery: 0.36, swingSpeed: 10,  damage: { blunt: 1.15 }, armorBite: 0.8, cost: 2, look: 'mace' },
  spear:     { id: 'spear',     name: 'Spear', category: 'polearm',          hands: 1, length: 1.45, reachArm: 0.40, gripSpan: 0,    butt: 0.45, mass: 1.5, windup: 0.30, recovery: 0.32, swingSpeed: 9,   damage: { pierce: 1.1, cut: 0.45, blunt: 0.3 }, armorBite: 0.5, cost: 2, look: 'spear', mastery: 'push' },
  longsword: { id: 'longsword', name: 'Longsword', category: 'sword',      hands: 2, length: 1.15, reachArm: 0.42, gripSpan: 0.16, butt: 0,    mass: 1.6, windup: 0.36, recovery: 0.34, swingSpeed: 11,  damage: { cut: 1.25, pierce: 1.2, blunt: 0.3 }, armorBite: 0.35, cost: 3, look: 'blade', mastery: 'vex' },
  greataxe:  { id: 'greataxe',  name: 'Dane axe', category: 'axe',       hands: 2, length: 1.15, reachArm: 0.42, gripSpan: 0.30, butt: 0.10, mass: 2.6, windup: 0.48, recovery: 0.46, swingSpeed: 9,   damage: { cut: 1.6, blunt: 0.5 }, armorBite: 0.7, cost: 3, look: 'axe', mastery: 'cleave' },
  maul:      { id: 'maul',      name: 'War maul', category: 'mace',       hands: 2, length: 1.05, reachArm: 0.42, gripSpan: 0.30, butt: 0.10, mass: 3.4, windup: 0.52, recovery: 0.50, swingSpeed: 8,   damage: { blunt: 1.7 }, armorBite: 1.0, cost: 3, look: 'mace', mastery: 'topple' },
  // more one-handed swords: curved cutters, a broad chopper, a long thruster and a short stabber
  cutlass:   { id: 'cutlass',   name: 'Cutlass', category: 'sword',        hands: 1, length: 0.74, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.1, windup: 0.27, recovery: 0.28, swingSpeed: 12.5, damage: { cut: 1.1, pierce: 0.55, blunt: 0.25 }, armorBite: 0.2, cost: 2, look: 'curved' },
  sabre:     { id: 'sabre',     name: 'Horseman\'s sabre', category: 'sword', hands: 1, length: 0.88, reachArm: 0.45, gripSpan: 0, butt: 0,    mass: 1.0, windup: 0.27, recovery: 0.27, swingSpeed: 13,  damage: { cut: 1.05, pierce: 0.75, blunt: 0.2 }, armorBite: 0.18, cost: 2, look: 'curved', mastery: 'vex' },
  falchion:  { id: 'falchion',  name: 'Falchion', category: 'sword',       hands: 1, length: 0.80, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.4, windup: 0.32, recovery: 0.32, swingSpeed: 11.5, damage: { cut: 1.2, pierce: 0.4, blunt: 0.4 }, armorBite: 0.3, cost: 2, look: 'falchion' },
  rapier:    { id: 'rapier',    name: 'Rapier', category: 'sword',         hands: 1, length: 1.02, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.0, windup: 0.25, recovery: 0.28, swingSpeed: 12.5, damage: { pierce: 1.2, cut: 0.45, blunt: 0.15 }, armorBite: 0.22, cost: 2, look: 'rapier', mastery: 'vex' },
  gladius:   { id: 'gladius',   name: 'Short sword', category: 'sword',    hands: 1, length: 0.60, reachArm: 0.45, gripSpan: 0,    butt: 0,    mass: 1.0, windup: 0.24, recovery: 0.26, swingSpeed: 13,  damage: { pierce: 1.1, cut: 0.85, blunt: 0.2 }, armorBite: 0.27, cost: 2, look: 'blade' },
  halberd:   { id: 'halberd',   name: 'Halberd', category: 'polearm',        hands: 2, length: 1.60, reachArm: 0.38, gripSpan: 0.50, butt: 0.30, mass: 3.0, windup: 0.44, recovery: 0.46, swingSpeed: 8.5, damage: { cut: 1.35, pierce: 1.2, blunt: 0.6 }, armorBite: 0.75, cost: 3, look: 'halberd', mastery: 'topple' },
  // the armoury of old tabletop weapon types, each with our own name, look and a mastery (see MASTERIES)
  club:       { id: 'club', name: "Knotted cudgel", category: 'mace', hands: 1, length: 0.62, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.0, windup: 0.28, recovery: 0.3, swingSpeed: 11.5, damage: { blunt: 0.85 }, armorBite: 0.45, cost: 1, look: 'club', mastery: 'slow' },
  greatclub:  { id: 'greatclub', name: "Ironbark greatclub", category: 'mace', hands: 2, length: 1.05, reachArm: 0.42, gripSpan: 0.3, butt: 0.08, mass: 3.0, windup: 0.5, recovery: 0.48, swingSpeed: 8.5, damage: { blunt: 1.5 }, armorBite: 0.85, cost: 2, look: 'greatclub', mastery: 'push' },
  lighthammer:{ id: 'lighthammer', name: "Tinker's hammer", category: 'mace', hands: 1, length: 0.44, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 0.8, windup: 0.22, recovery: 0.24, swingSpeed: 13, damage: { blunt: 0.8, pierce: 0.2 }, armorBite: 0.6, cost: 1, look: 'hammer', mastery: 'nick' },
  warhammer:  { id: 'warhammer', name: "Runeface warhammer", category: 'mace', hands: 1, length: 0.72, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.8, windup: 0.38, recovery: 0.36, swingSpeed: 10, damage: { blunt: 1.2, pierce: 0.4 }, armorBite: 0.9, cost: 2, look: 'hammer', mastery: 'push' },
  warpick:    { id: 'warpick', name: "Crowbeak pick", category: 'mace', hands: 1, length: 0.7, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.5, windup: 0.36, recovery: 0.36, swingSpeed: 10.5, damage: { pierce: 1.25, blunt: 0.3 }, armorBite: 1.0, cost: 2, look: 'pick', mastery: 'sap' },
  morningstar:{ id: 'morningstar', name: "Thornstar", category: 'mace', hands: 1, length: 0.74, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.7, windup: 0.38, recovery: 0.36, swingSpeed: 10, damage: { blunt: 1.0, pierce: 0.6 }, armorBite: 0.75, cost: 2, look: 'morningstar', mastery: 'sap' },
  flail:      { id: 'flail', name: "Chain flail", category: 'flail', hands: 1, length: 0.8, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.6, windup: 0.4, recovery: 0.4, swingSpeed: 10, damage: { blunt: 1.15 }, armorBite: 0.7, cost: 2, look: 'flail', mastery: 'graze' },
  sickle:     { id: 'sickle', name: "Reaping sickle", category: 'sword', hands: 1, length: 0.46, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 0.6, windup: 0.2, recovery: 0.22, swingSpeed: 13.5, damage: { cut: 0.9, pierce: 0.3 }, armorBite: 0.25, cost: 1, look: 'sickle', mastery: 'nick' },
  scimitar:   { id: 'scimitar', name: "Dune scimitar", category: 'sword', hands: 1, length: 0.82, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.1, windup: 0.25, recovery: 0.26, swingSpeed: 13, damage: { cut: 1.1, pierce: 0.4, blunt: 0.15 }, armorBite: 0.2, cost: 2, look: 'scimitar', mastery: 'nick' },
  greatsword: { id: 'greatsword', name: "Kingsbane greatblade", category: 'sword', hands: 2, length: 1.32, reachArm: 0.42, gripSpan: 0.2, butt: 0, mass: 2.6, windup: 0.44, recovery: 0.42, swingSpeed: 9.5, damage: { cut: 1.5, pierce: 1.1, blunt: 0.45 }, armorBite: 0.45, cost: 3, look: 'greatsword', mastery: 'graze' },
  glaive:     { id: 'glaive', name: "Moonreaver glaive", category: 'polearm', hands: 2, length: 1.62, reachArm: 0.38, gripSpan: 0.5, butt: 0.3, mass: 2.6, windup: 0.4, recovery: 0.42, swingSpeed: 9, damage: { cut: 1.45, pierce: 0.5, blunt: 0.4 }, armorBite: 0.5, cost: 3, look: 'glaive', mastery: 'graze' },
  battleaxe:  { id: 'battleaxe', name: "Ridgeback battleaxe", category: 'axe', hands: 1, length: 0.82, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.8, windup: 0.38, recovery: 0.38, swingSpeed: 10.5, damage: { cut: 1.3, blunt: 0.5 }, armorBite: 0.6, cost: 2, look: 'battleaxe', mastery: 'topple' },
  trident:    { id: 'trident', name: "Tidecaller trident", category: 'polearm', hands: 1, length: 1.4, reachArm: 0.4, gripSpan: 0, butt: 0.4, mass: 1.8, windup: 0.32, recovery: 0.34, swingSpeed: 9, damage: { pierce: 1.15, cut: 0.2, blunt: 0.3 }, armorBite: 0.45, cost: 2, look: 'trident', mastery: 'topple' },
  whip:       { id: 'whip', name: "Barbed lash", category: 'whip', hands: 1, length: 1.5, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 0.7, windup: 0.3, recovery: 0.3, swingSpeed: 15, damage: { cut: 0.6, blunt: 0.2 }, armorBite: 0.05, cost: 1, look: 'whip', mastery: 'slow' },
  scythe:     { id: 'scythe', name: "Gravefield scythe", category: 'polearm', hands: 2, length: 1.7, reachArm: 0.38, gripSpan: 0.55, butt: 0.25, mass: 2.4, windup: 0.45, recovery: 0.45, swingSpeed: 9, damage: { cut: 1.5, pierce: 0.4 }, armorBite: 0.35, cost: 3, look: 'scythe', mastery: 'graze' },
  chainwhip:  { id: 'chainwhip', name: "Gravewarden chain-lash", category: 'whip', hands: 1, length: 1.65, reachArm: 0.45, gripSpan: 0, butt: 0, mass: 1.2, windup: 0.34, recovery: 0.34, swingSpeed: 13, damage: { blunt: 0.7, cut: 0.3 }, armorBite: 0.2, cost: 2, look: 'chainwhip', mastery: 'slow' },
  pike:       { id: 'pike', name: "Wallbreaker pike", category: 'polearm', hands: 2, length: 1.95, reachArm: 0.36, gripSpan: 0.6, butt: 0.2, mass: 3.2, windup: 0.46, recovery: 0.48, swingSpeed: 8, damage: { pierce: 1.35, blunt: 0.3 }, armorBite: 0.6, cost: 3, look: 'pike', mastery: 'push' },
  handlance:  { id: 'handlance', name: "Hand-lance", category: 'polearm', hands: 1, length: 1.15, reachArm: 0.42, gripSpan: 0, butt: 0.3, mass: 1.0, windup: 0.24, recovery: 0.26, swingSpeed: 11, damage: { pierce: 1.0, cut: 0.3 }, armorBite: 0.4, cost: 1, look: 'handlance', mastery: 'slow' },
};

// The striking part of each weapon, as fractions of its length from the hand (0) to the tip (1).
// Contact inside this zone is a real hit; contact nearer the hand is the haft or the forte: it lands
// slow and blunt (see world.js checkWeaponContact). This is what makes spacing matter: an axe wants its
// head on the target, a spear its point, a sword the last two thirds of its blade.
export const STRIKE = {
  dagger: [0.2, 1], knuckles: [0, 1], unarmed: [0, 1], staff: [0.5, 1],
  hatchet: [0.72, 1], axe: [0.74, 1], greataxe: [0.76, 1], mace: [0.74, 1], maul: [0.78, 1],
  sword: [0.35, 1], longsword: [0.3, 1], spear: [0.82, 1], halberd: [0.7, 1],
  cutlass: [0.35, 1], sabre: [0.35, 1], falchion: [0.45, 1], rapier: [0.4, 1], gladius: [0.3, 1],
  club: [0.6, 1], greatclub: [0.65, 1], lighthammer: [0.78, 1], warhammer: [0.8, 1], warpick: [0.8, 1], morningstar: [0.78, 1],
  flail: [0.7, 1], sickle: [0.45, 1], scimitar: [0.35, 1], greatsword: [0.3, 1], glaive: [0.7, 1], battleaxe: [0.74, 1],
  trident: [0.82, 1], whip: [0.6, 1], pike: [0.86, 1], handlance: [0.8, 1],
  scythe: [0.76, 1], chainwhip: [0.6, 1],
};
for (const [id, z] of Object.entries(STRIKE)) WEAPONS[id].strike = z;

// Body centre to the middle of the striking zone: the distance a fighter wants to fight at.
export function sweetReach(id) {
  const w = WEAPONS[id], z = w.strike ?? [0, 1];
  return Math.round((0.12 + w.reachArm + w.length * (z[0] + z[1]) / 2 + 0.12) * 100) / 100;
}

// How a weapon copes with distance. Length decides the class:
//   short  (<= 0.55 m: dagger, knuckles, fists, hatchet)  quick everywhere, quicker still up close
//   medium (sword, axe, mace)                              a little cramped when chest to chest
//   long   (>= 1.0 m: spear, staff, longsword, greataxe, maul, halberd)
//          cramped inside `crowded` (slow, only the haft lands) and cannot swing at all inside `jammed`:
//          up close a long weapon has to kick, shove or bash its way back out to its range.
// Distances are body centre to body centre (m); bodies meet limb to limb, usually about 0.45-0.6 apart.
export function weaponRange(id, flexibleLashes = true) {
  const w = WEAPONS[id] ?? WEAPONS.unarmed, sweet = sweetReach(w.id);
  if (flexibleLashes && w.category === 'whip') {
    return { cls: 'flexible', sweet, crowded: 0, jammed: 0, quick: 1.4, close: 0.9 };
  }
  const cls = w.length <= 0.55 ? 'short' : w.length >= 1.0 ? 'long' : 'medium';
  const r2 = (x) => Math.round(x * 100) / 100;
  return {
    cls, sweet,
    crowded: cls === 'short' ? 0 : r2(sweet * (cls === 'long' ? 0.62 : 0.6)),
    jammed: cls === 'long' ? r2(Math.max(0.72, sweet * 0.42)) : 0,
    // windup/recovery multiplier on speed: short weapons are quicker, and quicker again inside `close`
    quick: cls === 'short' ? 1.2 : 1,
    close: cls === 'short' ? r2(sweet + 0.1) : 0,
  };
}

// Which damage type a given attack style deals with a weapon.
export function damageTypeFor(weapon, style) {
  const d = weapon.damage;
  if (style === 'thrust' && d.pierce) return 'pierce';
  if (d.cut) return 'cut';
  return 'blunt';
}

// durability: hits worth of wear before it splinters (rules decide the wear per hit).
export const SHIELDS = {
  none:    { id: 'none',    name: 'No shield',     radius: 0,    mass: 0,   cost: 0, look: 'none' },
  buckler: { id: 'buckler', name: 'Buckler',       radius: 0.17, mass: 1.0, cost: 1, look: 'round', durability: 0.7 },
  round:   { id: 'round',   name: 'Round shield',  radius: 0.40, mass: 4.0, cost: 2, look: 'round', durability: 1.0 },
  heater:  { id: 'heater',  name: 'Heater shield', radius: 0.30, mass: 3.2, cost: 2, look: 'heater', durability: 1.2 },
  kite:    { id: 'kite',    name: 'Kite shield',   radius: 0.46, mass: 5.8, cost: 3, look: 'heater', durability: 2.2 },
  pavise:  { id: 'pavise',  name: 'Pavise',        radius: 0.63, mass: 10.5, cost: 4, look: 'tower', durability: 4.0 },
  // knee to crown: always up (fixed), so it guards the legs and head without a raise. Heavy and slow to move with.
  tower:   { id: 'tower',   name: 'Tower shield',  radius: 0.72, mass: 12.0, cost: 4, look: 'tower', durability: 5.2, fixed: true, guardMul: 1.2 },   // guardMul: its bearer's guard moves 20% faster than the weight alone allows
};

// Fantasy ancestry. Same body size, colliders and base stats for everyone: the look is
// cosmetic, and any small tradeoff (regen, stagger resistance) is decided by the rules
// in src/rules, which publish it in describe(). Skill comes from the agent, not the pick.
// A weapon's blade material. Steel is the plain default; every armour metal except leather can be used
// on any weapon, and each one scales the weapon's own damage: cut, pierce and blunt multipliers, plus a
// bite (armour-beating) bonus. Obsidian is the exception: sharp and fragile, edged weapons only.
export const BLADES = {
  steel:    { id: 'steel',    name: 'Steel',     cut: 1,    pierce: 1,    blunt: 1,    bite: 0 },
  obsidian: { id: 'obsidian', name: 'Obsidian',  cut: 1.3,  pierce: 1.15, blunt: 1,    bite: 0.15, fragile: true, edgedOnly: true },
  bronze:   { id: 'bronze',   name: 'Bronze',    cut: 0.92, pierce: 0.92, blunt: 0.95, bite: 0 },
  iron:     { id: 'iron',     name: 'Iron',      cut: 1,    pierce: 1,    blunt: 1,    bite: 0 },
  gold:     { id: 'gold',     name: 'Gold',      cut: 0.8,  pierce: 0.8,  blunt: 0.85, bite: 0 },
  emerald:  { id: 'emerald',  name: 'Emerald',   cut: 1,    pierce: 1,    blunt: 1,    bite: 0 },
  sapphire: { id: 'sapphire', name: 'Sapphire',  cut: 1.05, pierce: 1.05, blunt: 1.05, bite: 0.05 },
  ruby:     { id: 'ruby',     name: 'Ruby',      cut: 1.1,  pierce: 1.1,  blunt: 1.05, bite: 0.08 },
  diamond:  { id: 'diamond',  name: 'Diamond',   cut: 1.22, pierce: 1.22, blunt: 1,    bite: 0.12, fragile: true },
  netherite:{ id: 'netherite',name: 'Netherite', cut: 1.15, pierce: 1.15, blunt: 1.2,  bite: 0.2 },
  mithril:  { id: 'mithril',  name: 'Mithril',   cut: 1.12, pierce: 1.15, blunt: 0.95, bite: 0.1 },
  briar:    { id: 'briar',    name: 'Briarwood', cut: 0.95, pierce: 1.0,  blunt: 1.0,  bite: 0.18 },   // barbed: bites armour
  stormsteel:{ id: 'stormsteel', name: 'Stormsteel', cut: 1.05, pierce: 1.05, blunt: 1.05, bite: 0.05 },
  bone:     { id: 'bone',     name: 'Bone',      cut: 0.88, pierce: 0.95, blunt: 0.9,  bite: 0 },
};
// A weapon's enchantment: none, fire or frost, on top of its material. It never changes the hit itself (the rules
// score that); a clean body hit leaves a status the sim runs: fire burns (health ticks away while it lasts),
// frost chills (slower feet and slower swings). A fresh hit refreshes the timer; it does not stack.
export const ELEMENTS = {
  none:  { id: 'none',  name: 'Plain' },
  fire:  { id: 'fire',  name: 'Flaming', status: 'burn',  dur: 2.5, burnPerSec: 1.2, glow: '#ff6a1a' },
  frost: { id: 'frost', name: 'Frost',   status: 'chill', dur: 2.0, moveMul: 0.8, actionMul: 0.88, glow: '#8fdcff' },
  // electric: any landed swing (armour or flesh) has a chance to stun the target outright for a moment
  storm: { id: 'storm', name: 'Storm',   status: 'shock', chance: 0.25, stun: 0.6, glow: '#b8a8ff' },
  // thorns: barbs that tear at armour directly, so a piece breaks (and the body opens up) much sooner
  thorns:{ id: 'thorns', name: 'Thorned', status: 'rend', rend: 0.7, glow: '#7fbf3a' },
  // venom: a blow that reaches flesh poisons; health ticks away for a while (armour first, like fire)
  venom: { id: 'venom', name: 'Venomous', status: 'poison', dur: 5, poisonPerSec: 0.9, glow: '#9be04a' },
  // acid: a blow that lands at all leaves the target corroded for a while: every hit wears their armour harder,
  // and whatever bare skin it reached smarts a little
  acid:  { id: 'acid',  name: 'Acidic',   status: 'corrode', dur: 4, wearMul: 1.6, perSec: 0.5, glow: '#d8f040' },
  // vine: a blow that reaches bare flesh (no armour on that part, or the piece broken) wraps it in vines: rooted,
  // the target cannot move a step (no walking, sidestep or roll) until they tear free
  vine:  { id: 'vine',  name: 'Vine',     status: 'root', dur: 1.6, glow: '#4f9a3a' },
  // dark flame: a black-violet fire that clings longer and burns hotter than the plain kind. Only a full set of
  // netherite armour wakes it (see NETHER), never an ordinary pick.
  darkflame: { id: 'darkflame', name: 'Dark flame', status: 'burn', dur: 3.2, burnPerSec: 2.0, glow: '#9b3dff', forgedOnly: true },
};
// A full set of netherite (every armour slot) enchants whatever weapon its wearer carries: the weapon is forced
// to one of these, chosen by the weapon itself so the same pick always wakes the same element.
export const NETHER = { elements: ['acid', 'darkflame', 'frost'] };
export const fullSet = (armor, mat) => { const v = Object.values(armor ?? {}); return v.length > 0 && v.every((m) => m === mat); };
export function netherElement(weapon) {
  let h = 0; for (const ch of String(weapon)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return NETHER.elements[h % NETHER.elements.length];
}
// A shield's facing. Plain wood is the default; a metal facing makes the shield last longer under blows
// (dur multiplies its durability). Engine-only, like a blade: the rules never see it.
export const SHIELD_MATS = {
  wood:      { id: 'wood',      name: 'Wood',      dur: 1.0 },
  bronze:    { id: 'bronze',    name: 'Bronze',    dur: 1.15 },
  iron:      { id: 'iron',      name: 'Iron',      dur: 1.3 },
  gold:      { id: 'gold',      name: 'Gold',      dur: 0.9 },
  emerald:   { id: 'emerald',   name: 'Emerald',   dur: 1.25 },
  sapphire:  { id: 'sapphire',  name: 'Sapphire',  dur: 1.3 },
  ruby:      { id: 'ruby',      name: 'Ruby',      dur: 1.4 },
  mithril:   { id: 'mithril',   name: 'Mithril',   dur: 1.55 },
  diamond:   { id: 'diamond',   name: 'Diamond',   dur: 1.7 },
  netherite: { id: 'netherite', name: 'Netherite', dur: 2.0 },
  steel:     { id: 'steel',     name: 'Steel',     dur: 1.0 },
  stormsteel:{ id: 'stormsteel',name: 'Stormsteel',dur: 1.0 },
  briar:     { id: 'briar',     name: 'Briarwood', dur: 1.0 },
};

// Versioned because replays from before the reforge need the original wear calculation.
export const SHIELD_WEAR_REFORGED = 3;
const REFORGED_DUR = { wood: 1, gold: 1.25, briar: 1.55, bronze: 1.8, iron: 2.3, emerald: 2.55,
  steel: 2.8, sapphire: 3.0, ruby: 3.5, stormsteel: 3.85, mithril: 4.5, diamond: 5.5, netherite: 8.0 };
export function shieldDurability(shape, material, version = SHIELD_WEAR_REFORGED) {
  if (version === 2 && shape === 'tower' && material === 'netherite') return Infinity;
  const factor = version >= 2 ? REFORGED_DUR[material] : SHIELD_MATS[material]?.dur;
  return (SHIELDS[shape]?.durability ?? 1) * (factor ?? 1);
}
// what a poisoned body loses (venom weapons and the bio spell share it)
export const POISON = { dur: 5, perSec: 0.9 };

// Ranged: beside the melee weapon a fighter picks EITHER a shield OR a ranged weapon (bow, crossbow or revolver),
// never both; the ranged pick works only at long range (RANGED_MIN apart). Magic shots (fireball, iceball, lightning, hail, aero, bio, quake, holy, meteor or drain)
// are each fighter's spell: a shield-bearer casts it only once the shield has broken, and rarely (SPELL.gap s apart). Projectiles fly as real objects: they can be dodged, slipped, rolled through,
// blocked (a shield takes no wear from them), parried off a blade, or reflected back by a strike swung into them.
//   speed m/s, drop m/s² (gravity on the shot), dmg per damage type (as a weapon's damage table), mass (heft),
//   windup / recovery seconds, effect: what a clean body hit does on top of the damage.
export const RANGED_MIN = 3.5;   // metres apart: well beyond the longest weapon's reach (~2.5 m)
export const RANGED = {
  fireball:  { id: 'fireball', magic: true,  name: 'Fireball',  speed: 12, drop: 0,   dmg: { blunt: 0.6 },  mass: 0.7, windup: 0.5,  recovery: 0.45, radius: 0.22, effect: 'burn',   color: '#ff7a1a', blurb: 'A medium ball of fire; whatever it hits catches fire, armour or not.' },
  iceball:   { id: 'iceball', magic: true,   name: 'Ice Shard', speed: 30, drop: 0,   dmg: { pierce: 0.45 }, mass: 0.3, windup: 0.35, recovery: 0.35, radius: 0.065, effect: 'freeze', color: '#9fe2ff', blurb: 'A small, fast shard of ice; freezes the target solid for a moment, then chills.' },
  // AREA spells (area: {...}) fly nothing: they land on the ground and hurt ANYONE inside, the caster included.
  lightning: { id: 'lightning', magic: true, name: 'Thunderstorm', area: { kind: 'storm', r: 2.6, dur: 3.2, every: 0.32, strike: 0.9, aim: 0.45, dmg: 5, stun: 0.35 }, speed: 0, drop: 0, dmg: { blunt: 0 }, mass: 0, windup: 0.7, recovery: 0.5, radius: 0, effect: 'shock', color: '#d8d0ff', blurb: 'A giant storm over the target: bolts rain down for 3 s, each bolt that connects deals damage and stuns.' },
  blizzard:  { id: 'blizzard', magic: true,  name: 'Blizzard',  area: { kind: 'blizzard', r: 2.4, dur: 4, perSec: 1.6 }, speed: 0, drop: 0, dmg: { blunt: 0 }, mass: 0, windup: 0.6, recovery: 0.5, radius: 0, effect: 'chill', color: '#e4f6ff', blurb: 'A howling patch of snow for 4 s: anyone inside is chilled and loses health.' },
  eruption:  { id: 'eruption', magic: true,  name: 'Eruption',  area: { kind: 'eruption', r: 1.5, delay: 1.0, dmg: 12 }, speed: 0, drop: 0, dmg: { blunt: 0 }, mass: 0, windup: 0.5, recovery: 0.5, radius: 0, effect: 'burn', color: '#ff4a12', blurb: 'The ground glows where they stand, then bursts into a fire geyser a second later: heavy damage, burning, and a chance of being thrown off their feet. Step off the glow.' },
  mend:      { id: 'mend',     magic: true,  name: 'Mend',      area: { kind: 'mend', heal: 14, dur: 3 }, self: true, speed: 0, drop: 0, dmg: { blunt: 0 }, mass: 0, windup: 0.6, recovery: 0.4, radius: 0, effect: 'none', color: '#9affb0', blurb: 'A healing glow on the caster: 14 health back over 3 s.' },
  // the wider spellbook, after the old court-mage schools: each one a single cast object, like the three above
  hail:      { id: 'hail',  magic: true, look: 'ice',  name: 'Hail',      speed: 20, drop: 5,   dmg: { pierce: 0.55 }, mass: 0.5, windup: 0.55, recovery: 0.45, radius: 0.1,  effect: 'hail',  color: '#cfefff', blurb: 'A lobbed fist of jagged ice; chills and rocks the target.' },
  aero:      { id: 'aero',  magic: true, look: 'orb',  name: 'Aero',      speed: 22, drop: 0,   dmg: { blunt: 0.35 }, mass: 0.3, windup: 0.4,  recovery: 0.4,  radius: 0.16, effect: 'push',  color: '#9ff0c8', blurb: 'A spinning gale; light damage, but blows the target well back.' },
  bio:       { id: 'bio',   magic: true, look: 'orb',  name: 'Bio',       speed: 12, drop: 0,   dmg: { blunt: 0.3 },  mass: 0.3, windup: 0.5,  recovery: 0.45, radius: 0.13, effect: 'poison', color: '#8fd14a', blurb: 'A sickly green cloud; once it reaches flesh, poison eats at health for a while.' },
  quake:     { id: 'quake', magic: true, name: 'Quake', area: { kind: 'wave', speed: 7, reach: 8, band: 0.55, dmg: 6 }, speed: 0, drop: 0, dmg: { blunt: 0 }, mass: 0, windup: 0.7, recovery: 0.6, radius: 0, effect: 'quake', color: '#a07a4a', blurb: 'The caster stamps and a shockwave rolls out across the sand: damage, a hard stagger and lost stamina. Roll over it.' },
  holy:      { id: 'holy',  magic: true, look: 'orb',  name: 'Holy',      speed: 16, drop: 0,   dmg: { blunt: 0.95 }, mass: 0.4, windup: 0.8,  recovery: 0.6,  radius: 0.12, effect: 'none',  color: '#fff6d0', blurb: 'Pure white light; no tricks, the hardest-hitting spell of all.' },
  meteor:    { id: 'meteor', magic: true, look: 'meteor', name: 'Meteor', speed: 11, drop: 0,   dmg: { blunt: 0.85 }, mass: 2.0, windup: 1.0,  recovery: 0.8,  radius: 0.2,  effect: 'knockdown', color: '#ff5a2a', blurb: 'A burning rock, slow to call and slow to fly; whatever it hits goes down.' },
  drain:     { id: 'drain', magic: true, look: 'orb',  name: 'Drain',     speed: 14, drop: 0,   dmg: { blunt: 0.45 }, mass: 0.2, windup: 0.5,  recovery: 0.45, radius: 0.1,  effect: 'drain', color: '#c04aa0', blurb: 'Steals life: half of any health it takes flows back to the caster.' },
  arrow:     { id: 'arrow',     name: 'Bow',       speed: 32, drop: 4,   dmg: { pierce: 0.8 }, mass: 0.1, windup: 0.6,  recovery: 0.35, radius: 0.03, effect: 'bleed',  color: '#c9b48a', blurb: 'Quick and cheap; opens a bleeding wound on flesh but barely scratches anything harder than leather.' },
  crossbow:  { id: 'crossbow',  name: 'Crossbow',  speed: 40, drop: 3,   dmg: { pierce: 1.0 }, mass: 0.4, windup: 0.35, recovery: 1.2,  radius: 0.03, effect: 'stagger', color: '#9a8a6a', blurb: 'Heavy bolt that knocks the target back on its heels; slow to span again.' },
  revolver:  { id: 'revolver',  name: 'Revolver',  speed: 75, drop: 0,   dmg: { pierce: 1.15 }, mass: 0.15, windup: 0.3, recovery: 0.6,  radius: 0.015, effect: 'knock', color: '#ffd27a', blurb: 'Old six-shooter. Hardest-hitting and fastest; the only answer is to see the draw coming.' },
};
export const RANGED_IDS = Object.keys(RANGED).filter((k) => !RANGED[k].magic);   // the weapon picks
export const SPELL_IDS = Object.keys(RANGED).filter((k) => RANGED[k].magic);
export const SPELL = { gap: 10, first: 3, book: 3 };   // seconds between casts at the least; first cast after `first` s; `book` spells picked per round
export const isArea = (id) => !!RANGED[id]?.area;
// a fighter's spell: picked outright, or a magic ranged pick from older loadouts, else it follows the blade's element
export function spellOf(loadout) {
  if (RANGED[loadout?.spell]?.magic) return loadout.spell;
  if (RANGED[loadout?.ranged]?.magic) return loadout.ranged;
  return { fire: 'fireball', frost: 'iceball', storm: 'lightning', venom: 'bio', thorns: 'quake', acid: 'bio', vine: 'quake' }[loadout?.element] ?? 'lightning';
}

export function bladeOf(weapon, blade) {
  const b = BLADES[blade ?? 'steel'];
  if (!weapon || !b || b.id === 'steel') return weapon;
  const edged = !!(weapon.damage?.cut || weapon.damage?.pierce);
  const damage = { ...weapon.damage };
  for (const k of ['cut', 'pierce', 'blunt']) if (damage[k]) damage[k] *= b[k];
  return { ...weapon, blade: b.id, damage, armorBite: (weapon.armorBite ?? 0) + (edged ? b.bite : 0) };
}

// body: height and width scale of the frame (pose.js scales joints and hit volumes by it).
// Size only, never stats: a dwarf is a smaller target who swings low, an orc a broad one.
export const ANCESTRIES = {
  human:      { id: 'human',      name: 'Human', body: { h: 1, w: 1 },      look: { skin: '#c99a76', ears: 'round',  tusks: false, beard: false, snout: false, tail: false } },
  dwarf:      { id: 'dwarf',      name: 'Dwarf', body: { h: 0.78, w: 0.97 },      look: { skin: '#b98566', ears: 'round',  tusks: false, beard: true,  snout: false, tail: false } },
  elf:        { id: 'elf',        name: 'Elf', body: { h: 1.09, w: 0.97 },        look: { skin: '#e2c2a4', ears: 'long',   tusks: false, beard: false, snout: false, tail: false } },
  orc:        { id: 'orc',        name: 'Orc', body: { h: 1.12, w: 1.24 },        look: { skin: '#6f8a4f', ears: 'pointed', tusks: true, beard: false, snout: false, tail: false } },
};

// Historical inspiration: art and gear styling only. The rules never see it, so it can
// never become a combat trait. Names and periods are specific on purpose; the coliseum
// is a fiction that brings eras together, not a claim they ever met.
//   palette: [primary, secondary, trim] for cloth, banners and cards. helm: placeholder helmet shape.
export const INSPIRATIONS = {
  inca:          { id: 'inca',          name: 'Inca Empire',              period: 'Tawantinsuyu, c. 1438–1533',             palette: ['#b3262e', '#e0a526', '#1d1d1d'], helm: 'round',      motif: 'tocapu checks' },
  hre:           { id: 'hre',           name: 'Holy Roman Empire',        period: 'Hohenstaufen era, c. 1150–1250',         palette: ['#e8c547', '#1a1a1a', '#f2efe6'], helm: 'pot',        motif: 'black eagle' },
  anglosaxon:    { id: 'anglosaxon',    name: 'Anglo-Saxon England',      period: 'c. 900–1066',                            palette: ['#6b2c2c', '#c9a65a', '#3a4a2a'], helm: 'nasal',      motif: 'interlace' },
  viking:        { id: 'viking',        name: 'Viking-age Scandinavia',   period: 'c. 793–1066',                            palette: ['#2d4a6b', '#c2b280', '#7a2d22'], helm: 'spectacle',  motif: 'knotwork' },
  rome:          { id: 'rome',          name: 'Roman Empire',             period: 'Principate, c. 27 BCE–235 CE',           palette: ['#9b1c1c', '#d4a640', '#ece3cf'], helm: 'galea',      motif: 'laurel' },
  greece:        { id: 'greece',        name: 'Classical Greece',         period: 'Athens and Sparta, c. 500–338 BCE',      palette: ['#8c2b1f', '#dcc391', '#1f2a44'], helm: 'corinthian', motif: 'meander' },
  egypt:         { id: 'egypt',         name: 'New Kingdom Egypt',        period: 'c. 1550–1070 BCE',                       palette: ['#1f4e8c', '#d9b44a', '#efe6d0'], helm: 'khepresh',   motif: 'lotus' },
  ottoman:       { id: 'ottoman',       name: 'Ottoman Empire',           period: 'c. 1450–1550',                           palette: ['#7d1424', '#2f5d3a', '#e2c26b'], helm: 'chichak',    motif: 'tughra scroll' },
  rus:           { id: 'rus',           name: 'Kievan Rus’',              period: 'c. 980–1240',                            palette: ['#a3241f', '#e8d9b0', '#24456b'], helm: 'shishak',    motif: 'falcon' },
  mexica:        { id: 'mexica',        name: 'Mexica (Aztec) Empire',    period: 'c. 1428–1521',                           palette: ['#1b8a7a', '#d9472b', '#f0d36b'], helm: 'feathered',  motif: 'step fret' },
  haudenosaunee: { id: 'haudenosaunee', name: 'Haudenosaunee Confederacy', period: 'pre-contact, c. 1450–1600',             palette: ['#5a3a22', '#d8c7a0', '#6e2a20'], helm: 'roach',      motif: 'wampum bands' },
};

export const ATTACK_STYLES = ['overhead', 'diag_r', 'diag_l', 'horizontal_r', 'horizontal_l', 'thrust'];
export const ATTACK_HEIGHTS = ['high', 'mid', 'low'];

// What a loadout costs against GEAR_BUDGET. Armor prices come from the rules.
export function loadoutCost(loadout, rules) {
  const w = WEAPONS[loadout?.weapon], s = SHIELDS[loadout?.shield ?? 'none'];
  let total = (w?.cost ?? 0) + (s?.cost ?? 0);
  for (const [slot, mat] of Object.entries(loadout?.armor ?? {})) if (mat) total += +rules.armorCost(mat, slot) || 0;
  return total;
}


// Armor durability is shown to viewers as points (current / max). The rules decide wear as a 0..1
// condition; this is the display scale, and it starts far above fighter health (100) on purpose.
// Rules may publish describe().armorPoints = { slot: { material: points } } to replace these numbers.
export const ARMOR_POINTS = { head: 300, torso: 600, legs: 400 };
export function armorMaxPoints(slot, material, desc) {
  const given = desc?.armorPoints?.[slot]?.[material];
  if (given > 0) return Math.round(given);
  const m = desc?.materials?.[material];
  return Math.round((ARMOR_POINTS[slot] ?? 300) * (m?.durability ?? 1));
}

// Loadout shape (what an agent submits):
// { ancestry: 'orc', inspiration: 'viking', weapon: 'hatchet', shield: 'round',
//   armor: { head: 'iron', torso: 'leather', legs: null } }
export function validateLoadout(loadout, rules) {
  const errors = [];
  if (loadout?.blade && !BLADES[loadout.blade]) errors.push(`unknown blade "${loadout.blade}"`);
  if (loadout?.element && !ELEMENTS[loadout.element]) errors.push(`unknown element "${loadout.element}" (${Object.keys(ELEMENTS).join(', ')})`);
  if (BLADES[loadout?.blade]?.edgedOnly && !(WEAPONS[loadout.weapon]?.damage?.cut || WEAPONS[loadout.weapon]?.damage?.pierce)) errors.push(`${loadout.blade} blades are for edged weapons only`);
  if (!ANCESTRIES[loadout?.ancestry]) errors.push(`unknown ancestry "${loadout?.ancestry}" (${Object.keys(ANCESTRIES).join(', ')})`);
  if (!INSPIRATIONS[loadout?.inspiration]) errors.push(`unknown inspiration "${loadout?.inspiration}" (${Object.keys(INSPIRATIONS).join(', ')})`);
  const w = WEAPONS[loadout?.weapon];
  if (!w) errors.push(`unknown weapon "${loadout?.weapon}" (melee only: ${Object.keys(WEAPONS).join(', ')})`);
  const s = SHIELDS[loadout?.shield ?? 'none'];
  if (!s) errors.push(`unknown shield "${loadout?.shield}"`);
  if (loadout?.shieldMat && loadout.shieldMat !== 'none' && !SHIELD_MATS[loadout.shieldMat]) errors.push(`unknown shield facing "${loadout.shieldMat}" (${Object.keys(SHIELD_MATS).join(', ')})`);
  if (w && s && s.id !== 'none' && w.hands === 2) errors.push(`${w.name} is two-handed: no shield allowed`);
  if (loadout?.stance != null && w && s) {
    if (!STANCES[loadout.stance]) errors.push(`unknown stance "${loadout.stance}" (${Object.keys(STANCES).join(', ')})`);
    else if (!stanceFits(loadout.stance, loadout)) errors.push(`${STANCES[loadout.stance].name} does not fit ${w.name}${s.id !== 'none' ? ' + ' + s.name : ''} (fits: ${stancesFor(loadout).join(', ')})`);
  }
  const armorCheck = rules.validateArmor(loadout?.armor ?? {});
  if (!armorCheck.ok) errors.push(...armorCheck.errors);
  if (!errors.length) {
    const cost = loadoutCost(loadout, rules);
    if (GEAR_BUDGET != null && cost > GEAR_BUDGET) errors.push(`over budget: ${cost} > ${GEAR_BUDGET} points`);
  }
  return { ok: errors.length === 0, errors };
}

export function normalizeLoadout(loadout, rules) {
  const armor = {};
  for (const slot of rules.armorSlots) armor[slot] = loadout?.armor?.[slot] ?? null;
  return {
    ancestry: loadout.ancestry ?? 'human', inspiration: loadout.inspiration ?? 'anglosaxon',
    weapon: loadout.weapon, blade: BLADES[loadout.blade] ? loadout.blade : 'steel',
    element: loadout.weapon !== 'unarmed' && fullSet(armor, 'netherite') ? netherElement(loadout.weapon) : loadout.element === 'darkflame' ? 'none' : loadout.element ?? 'none',
    shieldMat: (loadout.shield ?? 'none') === 'none' ? 'none' : SHIELD_MATS[loadout.shieldMat] ? loadout.shieldMat : 'wood', ranged: (loadout.shield ?? 'none') !== 'none' ? 'none' : RANGED[loadout.ranged] && !RANGED[loadout.ranged].magic ? loadout.ranged : 'arrow', spell: spellOf(loadout), shield: loadout.shield ?? 'none', armor,
    stance: resolveStance(loadout.stance ?? null, { weapon: loadout.weapon, shield: loadout.shield ?? 'none' }),
  };
}

// The part of a loadout the rules may see: never the historical inspiration.
export function rulesLoadout(loadout) {
  const { inspiration, stance, element, ranged, spell, shieldMat, ...rest } = loadout;   // stance shapes the pose and element is a sim status, never the numbers
  return rest;
}


// One row per selectable weapon, for the gear screen and the docs: hand requirement, whether a
// shield may be added, what an attack costs in stamina, and how far it reaches. Stamina comes from
// the rules (Dot's side), never from a number kept here. Reach is shoulder-pivot to tip, in metres.
export function weaponCard(id, rules) {
  const w = WEAPONS[id];
  if (!w) return null;
  const lo = { ancestry: 'human', weapon: id, shield: 'none', armor: {} };
  const f = { loadout: lo, profile: rules.profile(rulesLoadout(lo)) };
  const cost = (kind) => +rules.actionCost(f, { kind }).toFixed(1);
  return {
    id, name: w.name, category: w.category, class: classLabel(id), hands: w.hands, takesShield: w.hands === 1,
    reach: +(w.reachArm + w.length).toFixed(2), mass: w.mass, cost: w.cost,
    stamina: { attack: cost('attack'), feint: cost('feint'), counter: cost('counter') },
    speed: { windup: w.windup, recovery: w.recovery },
  };
}

// "One-handed axe", "Two-handed polearm", "Unarmed": what a viewer needs to know about the class.
export function classLabel(id) {
  const w = WEAPONS[id];
  if (!w) return '';
  if (w.category === 'unarmed') return 'MMA (no weapon, no shield)';
  const c = WEAPON_CATEGORIES[w.category]?.one ?? w.category;
  return `${w.hands === 2 ? 'Two-handed' : 'One-handed'} ${c}`;
}

export function shieldClass(id) {
  const s = SHIELDS[id];
  return !s || s.id === 'none' ? '' : `${s.name} · ${s.radius >= 0.35 ? 'large' : s.radius >= 0.25 ? 'medium' : 'small'}`;
}

export function shieldCard(id) {
  const s = SHIELDS[id];
  return s ? { id, name: s.name, radius: s.radius, mass: s.mass, cost: s.cost } : null;
}

export function weaponTable(rules) {
  return Object.keys(WEAPONS).map((id) => weaponCard(id, rules));
}

// ---- MMA: no weapon and no shield (the 'unarmed' weapon with shield 'none') ----------------------------
// A fighter who brings nothing but their hands fights as a mixed martial artist (user spec):
//  - slips MMA.dodge (70%) of the blows, kicks and shots that would land on the body, if not tied up or down;
//  - boxes MMA.speed (5x) faster than the lightest real weapon (windup, swing and recovery all divided);
//  - wins clinches more easily (MMA.clinch added to the throw contest) and kicks at the legs (MMA.hobble);
//  - and only MMA has the chokehold: an MMA counter that lands up close (inside MMA.chokeRange) takes the back
//    and chokes, draining MMA.chokeDrain health a second until the foe escapes. Every escape attempt is a coin
//    flip (MMA.escape = 0.5), one attempt every MMA.tryGap seconds.
export const MMA = { dodge: 0.7, speed: 5, clinch: 0.35, hobble: { dur: 2.5, moveMul: 0.75 }, chokeRange: 1.3, chokeDrain: 5, chokeStamina: 6, escape: 0.5, tryGap: 0.9, escapeCost: 5,
  // the counters to MMA (user spec): spells hit it hard and cannot be slipped; a long or two-handed weapon that breaks
  // free of a grapple, or stuffs a choke, gets a sure follow-up: the grappler is stunned, cannot slip it, and it lands double
  spellMul: 1.75, punish: { window: 2.6, stun: 2.3, mul: 2 }, stuff: 0.6 };
// long or two-handed (a real weapon, not fists): the class that answers MMA's grappling
export const isReachy = (lo) => { const w = WEAPONS[lo?.weapon]; return !!w && w.category !== 'unarmed' && w.look !== 'fist' && (w.hands === 2 || w.length >= 1.2); };
export const isMMA = (lo) => lo?.weapon === 'unarmed' && (lo.shield ?? 'none') === 'none';
// the lightest real weapon (by mass, then quickest windup): the yardstick MMA's hands are 5x faster than
export const LIGHTEST_WEAPON = Object.values(WEAPONS).filter((w) => w.id !== 'unarmed').sort((a, b) => a.mass - b.mass || a.windup - b.windup)[0].id;
