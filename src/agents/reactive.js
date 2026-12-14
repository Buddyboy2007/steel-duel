// A reactive duelist. No attack menu with fixed odds: every tick it reads the
// (delayed) opponent, models their habits, and chooses footwork, facing, guard and
// actions. Its personality only weights the choices; everything it does is driven
// by what the other fighter is doing. All randomness is seeded.
import { makeRng } from '../sim/rng.js';
import { clamp, toLocal } from '../sim/math.js';
import { ATTACK_STYLES, ATTACK_HEIGHTS, WEAPONS, SHIELDS, BLADES, INSPIRATIONS, RANGED_IDS, SPELL_IDS, RANGED, RANGED_MIN, weaponRange, SHIELD_MATS } from '../sim/catalog.js';
import { STANCES, stancesFor, stanceFits } from '../sim/stances.js';
import { kitCard } from '../sim/kit-guards.js';
import { canDrink } from '../sim/potions.js';

// Fighting styles. The first six numbers are the temperament every style has; the rest are behaviour
// levers, and a style that leaves one out gets the neutral value in STYLE_DEFAULTS (which is how the
// original duelist, bruiser and fencer fight exactly as they always did).
//   rangeBias    metres added to the distance it tries to hold (+ stands off, - crowds in)
//   initiative   how readily it starts an exchange when in range (x the attack chance)
//   patience     extra line quality it waits for before attacking unprovoked
//   blockBias / evadeBias / stopBias   added to the appeal of each answer to an incoming strike
//   feintWary    how much a history of enemy feints makes it hold its answer
//   punishReach  how far out (m past its reach) it lunges at an opponent who whiffed or is staggered
//   recoverAt / recoverUntil   stamina where it backs off to breathe, and where it comes back
//   strafeKeep / strafeTime   chance to keep circling the same way, and how long each circle lasts
//   lineNoise    randomness in which line it cuts (higher = less predictable)
//   highBias     extra taste for head-height lines
//   thinkMul     time between unprovoked decisions (lower = busier)
//   press        when the opponent is near the fence: drive straight in and stop circling
//   hitRun       seconds it backs out of reach after each of its own strikes
//   rollBias     added to the appeal of rolling through an incoming strike (20 stamina, invulnerable)
//   slipBias     added to the appeal of head movement: slipping or ducking a strike late, feet planted, then countering
//   ranged       taste for the ranged weapon: how often it backs off to shoot once it has no shield
//   closeRange / closeChance / close   when and how it uses kicks, shoves, grabs, bashes up close
export const STYLE_DEFAULTS = {
  rangeBias: 0, initiative: 1, patience: 0, blockBias: 0, evadeBias: 0, stopBias: 0, feintWary: 1, punishReach: 0.1,
  recoverAt: 0.22, recoverUntil: 0.45, strafeKeep: 0.75, strafeTime: [0.8, 2.2], lineNoise: 0.08, highBias: 0,
  thinkMul: 1, press: 0, hitRun: 0, rollBias: 0, slipBias: 0, ranged: 0.35, closeRange: 1.0, closeChance: 0.55, close: {},
};
export const PERSONALITIES = {
  duelist:  { aggression: 0.55, caution: 0.5, feintRate: 0.35, grapple: 0.25, footwork: 0.65, armorTaste: 'balanced',
    name: 'Duelist', blurb: 'Even-tempered. Keeps a measured distance, mixes feints in, picks balanced armor.' },
  bruiser:  { aggression: 0.75, caution: 0.35, feintRate: 0.15, grapple: 0.5, footwork: 0.35, armorTaste: 'heavy',
    name: 'Bruiser', blurb: 'Presses forward, grapples, trades hits. Likes big weapons and heavy armor.' },
  fencer:   { aggression: 0.45, caution: 0.6, feintRate: 0.5, grapple: 0.15, footwork: 0.85, armorTaste: 'light',
    name: 'Fencer', blurb: 'Light on its feet. Feints often, waits for openings, travels light.' },
  counter:  { aggression: 0.35, caution: 0.75, feintRate: 0.15, grapple: 0.15, footwork: 0.6, armorTaste: 'balanced',
    name: 'Counterpuncher', blurb: 'Waits just outside their reach, rarely starts anything, and punishes every miss.',
    rangeBias: 0.15, initiative: 0.35, patience: 0.15, blockBias: 0.25, stopBias: 0.35, slipBias: 0.45, ranged: 0.25, feintWary: 1.6, punishReach: 0.4, thinkMul: 1.4,
    weapons: ['sword', 'longsword', 'spear', 'mace'], shield: 'heater',
    stances: { hanging: 0.7, plow: 0.6, ox: 0.4, longpoint: 0.4, highfists: 0.5, wall: 0.3 } },
  berserker: { aggression: 0.95, caution: 0.1, feintRate: 0.05, grapple: 0.3, footwork: 0.3, armorTaste: 'balanced',
    name: 'Berserker', blurb: 'Never stops swinging. Crowds in, trades blows, and only breathes when it is spent.',
    rangeBias: -0.2, initiative: 1.8, patience: -0.15, blockBias: -0.2, slipBias: -0.9, ranged: 0.05, evadeBias: -0.15, rollBias: -0.2, stopBias: 0.5, feintWary: 0.3,
    recoverAt: 0.14, recoverUntil: 0.35, thinkMul: 0.55, press: 0.8, highBias: 0.1, closeChance: 0.4, close: { shove: 0.2, kick: 0.1, step: -0.3 },
    weapons: ['axe', 'mace', 'hatchet', 'greataxe', 'falchion'], shield: 'round',
    stances: { roof: 0.8, tail: 0.6, brawler: 0.7, ox: 0.2 } },
  trickster: { aggression: 0.5, caution: 0.55, feintRate: 0.95, grapple: 0.2, footwork: 0.9, armorTaste: 'balanced',
    name: 'Trickster', blurb: 'Feints constantly, switches direction, and never throws the same line twice in a row.',
    strafeKeep: 0.4, strafeTime: [0.35, 1.0], lineNoise: 0.18, feintWary: 1.2, rollBias: 0.25, slipBias: 0.05, ranged: 0.6, thinkMul: 0.8, close: { kick: 0.3, step: 0.2 },
    weapons: ['sword', 'hatchet', 'spear', 'longsword', 'cutlass', 'rapier'], shield: 'heater',
    stances: { gate: 0.7, hip: 0.6, ox: 0.4, plow: 0.4, hanging: 0.3 } },
  grappler: { aggression: 0.7, caution: 0.4, feintRate: 0.15, grapple: 1.0, footwork: 0.45, armorTaste: 'heavy',
    name: 'Grappler', blurb: 'Walks through the weapon to grab, shove and throw. Pins people on the fence.',
    rangeBias: -0.5, initiative: 0.8, press: 0.7, recoverAt: 0.12, recoverUntil: 0.3, closeRange: 1.3, closeChance: 0.85, close: { grapple: 0.6, shove: 0.35, kick: 0.1, step: -0.6 },
    weapons: ['hatchet', 'mace', 'sword', 'axe'], shield: 'buckler',
    stances: { brawler: 0.8, highfists: 0.7, hip: 0.4, plow: 0.3 } },
  sentinel: { aggression: 0.4, caution: 0.95, feintRate: 0.1, grapple: 0.2, footwork: 0.25, armorTaste: 'heavy',
    name: 'Sentinel', blurb: 'Shield up, slow steps forward. Blocks first, bashes the guard open, then strikes.',
    initiative: 0.6, patience: 0.05, punishReach: -0.15, blockBias: 0.55, evadeBias: -0.35, rollBias: -0.5, slipBias: -0.5, recoverAt: 0.3, recoverUntil: 0.6, thinkMul: 1.2, closeChance: 0.7, close: { bash: 0.6, step: -0.3 },
    weapons: ['spear', 'sword', 'mace', 'axe'], shield: 'round',
    stances: { wall: 0.9, ox: 0.4, longpoint: 0.3 } },
  skirmisher: { aggression: 0.6, caution: 0.6, feintRate: 0.3, grapple: 0.05, footwork: 1.0, armorTaste: 'balanced',
    name: 'Skirmisher', blurb: 'Hit and run: darts in for one strike, then backs out of reach before the answer comes.',
    initiative: 1.3, evadeBias: 0.1, rollBias: 0.35, slipBias: 0.15, ranged: 0.8, hitRun: 1.0, strafeKeep: 0.6, close: { step: 0.7, kick: -0.2 },
    weapons: ['spear', 'sword', 'hatchet', 'longsword', 'cutlass', 'sabre'], shield: 'heater',
    stances: { longpoint: 0.8, hip: 0.5, gate: 0.4, tail: 0.3 } },
};
// A style with every lever filled in. Unknown ids fall back to the duelist.
export function styleOf(id) {
  const p = PERSONALITIES[id] ?? PERSONALITIES.duelist;
  return { ...STYLE_DEFAULTS, ...p, close: { ...(p.close ?? {}) } };
}

const LINES = [];
for (const style of ATTACK_STYLES) for (const height of ATTACK_HEIGHTS) {
  if (style === 'overhead' && height === 'low') continue; // not a real cut
  LINES.push({ style, height, key: `${style}:${height}` });
}

// The guard a defender needs to stop a line. Swings from the attacker's right land on my left.
export function guardFor(style, height) {
  const side = style === 'diag_r' || style === 'horizontal_r' ? -1 : style === 'diag_l' || style === 'horizontal_l' ? 1 : 0;
  if (style === 'overhead') return [1, 0];
  if (style === 'thrust') return [height === 'high' ? 0.5 : height === 'low' ? -1 : 0, 0];
  if (height === 'high') return style.startsWith('horizontal') ? [0.4, side] : [1, side * 0.6];
  if (height === 'low') return style === 'diag_l' ? [-0.5, 1] : [-1, side];
  return [0, side];
}

const gdist = (g, h, s) => Math.hypot(g[0] - h, g[1] - s);

// How much each temperament likes each stance, and what each kind of weapon adds. Scored with noise
// from its own seeded stream, so adding stances never changes the rest of the fighter's choices.
const STANCE_TASTE = {
  duelist: { ox: 0.6, plow: 0.5, hanging: 0.45, longpoint: 0.4, hip: 0.25, highfists: 0.5, brawler: 0.3 },
  bruiser: { roof: 0.6, tail: 0.5, wall: 0.55, brawler: 0.6, ox: 0.2, hip: 0.3, highfists: 0.3 },
  fencer:  { gate: 0.55, plow: 0.5, hip: 0.5, ox: 0.4, longpoint: 0.5, hanging: 0.3, highfists: 0.5, brawler: 0.2 },
};
const HEAVY = new Set(['axe', 'greataxe', 'maul', 'mace', 'hatchet']);
const POLES = new Set(['spear', 'halberd', 'staff', 'glaive', 'trident', 'pike', 'handlance', 'scythe']);
function stanceGearTaste(weapon, shield, id) {
  let b = 0;
  if (HEAVY.has(weapon)) b += { roof: 0.3, tail: 0.2, hip: 0.1 }[id] ?? 0;
  if (POLES.has(weapon)) b += { longpoint: 0.4, hip: 0.2, tail: 0.1 }[id] ?? 0;
  if (weapon === 'sword' || weapon === 'longsword') b += { ox: 0.2, plow: 0.2, hanging: 0.15, roof: 0.1 }[id] ?? 0;
  if (weapon === 'dagger') b += { plow: 0.3, hip: 0.25 }[id] ?? 0;
  if ((SHIELDS[shield]?.radius ?? 0) >= 0.3) b += { wall: 0.35, ox: 0.1 }[id] ?? 0;
  return b;
}

export function createReactiveAgent({ seed = 1, name = 'Reactive', personality = 'duelist', identity = null, build = null, growth = null } = {}) {
  const P = styleOf(personality);
  // what this AI has grown over past matches (skills.js): added on top of its style, capped at 1
  for (const [k, d] of Object.entries(growth ?? {})) if (typeof d === 'number' && typeof P[k] === 'number') P[k] = Math.min(1, P[k] + d);
  const base = { ...P, zoneCare: 0 };   // where my temperament started, before any lessons
  const learned = {}, reviews = [];
  P.zoneCare = 0;
  const rng = makeRng(seed);
  const stanceRng = makeRng((seed ^ 0x57a4ce) >>> 0);
  const potionRng = makeRng((seed ^ 0x9071f) >>> 0);
  const shotRng = makeRng((seed ^ 0x5407) >>> 0);       // ranged choices draw here, so fights without shots keep their dice   // its own stream, so the flask pick never shifts the fight's dice
  const potionLog = [];                                // flasks picked in earlier rounds (survives reset)
  const spellLog = [];                                 // spellbooks picked in earlier rounds
  let mem;

  const resetMemory = () => {
    mem = {
      lastEventTick: -1,
      oppLines: {},           // what the opponent throws at me
      myLines: {},            // outcome of my lines: { tries, hits, stopped }
      oppAttacks: 0, oppFeints: 0,
      windupsWatched: 0, oppReacted: 0, // did they move their guard while I wound up?
      watching: null,
      oppEvades: 0, oppBlocks: 0, oppGrabs: 0,
      handledOppSeq: null,    // which opponent action we already answered
      plan: null, planUntil: 0,
      nextThink: 0, strafe: rng.chance(0.5) ? 1 : -1, strafeUntil: 0,
      lastGuard: [0, 0], idleGuardHeld: 0,
      kiteUntil: 0, nextKiteRoll: 0, nextShotAt: 0, handledShot: 0, shotPlan: null, dodgeDraw: null,
      readForFeint: false,
      retreatUntil: 0,
    };
  };
  resetMemory();

  function lineStats(key) {
    const s = mem.myLines[key] ?? { tries: 0, hits: 0, stopped: 0 };
    return (s.hits + 1) / (s.tries + 2); // Beta(1,1) prior
  }

  function ingestEvents(obs) {
    const meId = obs.me.id;
    for (const e of obs.events) {
      if (e.tick <= mem.lastEventTick) continue;
      if (e.type === 'action' && e.who !== meId && (e.kind === 'attack' || e.kind === 'counter')) {
        mem.oppAttacks++;
        const k = `${e.style}:${e.height}`;
        mem.oppLines[k] = (mem.oppLines[k] ?? 0) + 1;
      }
      if (e.type === 'feint' && e.who !== meId) mem.oppFeints++;
      if (e.type === 'action' && e.who !== meId && e.kind === 'evade') mem.oppEvades++;
      if (e.type === 'action' && e.who !== meId && e.kind === 'grapple') mem.oppGrabs++;
      if (e.type === 'action' && e.who === meId && (e.kind === 'attack' || e.kind === 'counter')) {
        const k = `${e.style}:${e.height}`;
        (mem.myLines[k] ??= { tries: 0, hits: 0, stopped: 0 }).tries++;
        mem.watching = { tick: e.tick, guard0: null, reacted: false };
      }
      if (e.type === 'hit' && e.who === meId) { const s = mem.myLines[`${e.style}:${e.height}`]; if (s) s.hits++; }
      if ((e.type === 'block' || e.type === 'parry' || e.type === 'glance') && e.who !== meId) {
        mem.oppBlocks++;
        const s = mem.myLines[`${e.style}:${e.height}`]; if (s) s.stopped++;
      }
    }
    if (obs.events.length) mem.lastEventTick = obs.events[obs.events.length - 1].tick;
  }

  // Track whether the opponent visibly reacts to my windups (feint bait).
  function watchReaction(obs) {
    const w = mem.watching;
    const a = obs.me.action;
    if (!w) return;
    if (!w.guard0) w.guard0 = [obs.opp.guard.h, obs.opp.guard.s];
    if (Math.hypot(obs.opp.guard.h - w.guard0[0], obs.opp.guard.s - w.guard0[1]) > 0.5 || obs.opp.action?.kind === 'evade') w.reacted = true;
    if (!a || a.phase !== 'windup') {
      mem.windupsWatched++;
      if (w.reacted) mem.oppReacted++;
      mem.watching = null;
    }
  }

  // How well the opponent's current guard (and shield) covers a line, 0..1.
  function coverage(obs, line) {
    const g = guardFor(line.style, line.height);
    const d = gdist(g, obs.opp.guard.h, obs.opp.guard.s);
    let c = Math.max(0, 1 - d / 1.2);
    const sh = obs.opp.shield;
    if (sh && sh.radius > 0 && (obs.opp.shieldRaise ?? 1) > 0.5 && !obs.opp.shieldBroken) {
      // a shield sits on the left arm and covers my right-side swings into their left well
      const onShieldSide = g[1] <= 0 && line.height !== 'low';
      c = Math.min(1, c + (onShieldSide ? 0.25 : 0.08) * (sh.radius / 0.3) + (line.style === 'thrust' ? 0.15 : 0));
    }
    return c;
  }

  function weaponTaste(weapon, line, obs) {
    const t = {
      sword: { thrust: 0.2, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.05, horizontal_l: 0.0, overhead: 0.05 },
      longsword: { thrust: 0.2, diag_r: 0.15, diag_l: 0.15, horizontal_r: 0.05, horizontal_l: 0.05, overhead: 0.1 },
      mace: { overhead: 0.2, diag_r: 0.15, diag_l: 0.08, horizontal_r: 0.08, horizontal_l: 0.0, thrust: -0.3 },
      maul: { overhead: 0.25, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.05, thrust: -0.2 },
      axe: { overhead: 0.15, diag_r: 0.2, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.0, thrust: -0.4 },
      greataxe: { overhead: 0.2, diag_r: 0.2, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.05, thrust: -0.3 },
      cutlass: { diag_r: 0.2, horizontal_r: 0.15, diag_l: 0.12, horizontal_l: 0.05, overhead: 0.05, thrust: -0.1 },
      sabre: { diag_r: 0.2, horizontal_r: 0.12, diag_l: 0.15, horizontal_l: 0.05, overhead: 0.1, thrust: 0.0 },
      falchion: { diag_r: 0.2, overhead: 0.15, horizontal_r: 0.1, diag_l: 0.1, horizontal_l: 0.0, thrust: -0.25 },
      rapier: { thrust: 0.35, diag_r: 0.0, diag_l: 0.0, horizontal_r: -0.1, horizontal_l: -0.1, overhead: -0.2 },
      gladius: { thrust: 0.3, diag_r: 0.1, diag_l: 0.05, horizontal_r: 0.0, horizontal_l: 0.0, overhead: -0.1 },
      hatchet: { diag_r: 0.2, horizontal_r: 0.12, overhead: 0.1, diag_l: 0.1, horizontal_l: 0.0, thrust: -0.5 },
      spear: { thrust: 0.3, diag_r: 0.05, diag_l: 0.0, horizontal_r: 0.0, horizontal_l: 0.0, overhead: 0.05 },
      halberd: { thrust: 0.2, overhead: 0.2, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.05 },
      club: { overhead: 0.2, diag_r: 0.2, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.05, thrust: -0.3 },
      greatclub: { overhead: 0.25, diag_r: 0.15, horizontal_r: 0.15, diag_l: 0.1, horizontal_l: 0.05, thrust: -0.25 },
      lighthammer: { overhead: 0.2, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.05, horizontal_l: 0.0, thrust: -0.3 },
      warhammer: { overhead: 0.25, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.05, horizontal_l: 0.0, thrust: -0.3 },
      warpick: { overhead: 0.3, diag_r: 0.15, diag_l: 0.1, horizontal_r: 0.0, horizontal_l: -0.05, thrust: -0.4 },
      morningstar: { overhead: 0.2, diag_r: 0.2, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.05, thrust: -0.3 },
      flail: { overhead: 0.3, diag_r: 0.15, horizontal_r: 0.15, diag_l: 0.1, horizontal_l: 0.05, thrust: -0.6 },
      sickle: { horizontal_r: 0.2, diag_r: 0.2, diag_l: 0.1, horizontal_l: 0.1, overhead: 0.0, thrust: -0.3 },
      scimitar: { diag_r: 0.22, horizontal_r: 0.15, diag_l: 0.15, horizontal_l: 0.05, overhead: 0.05, thrust: -0.1 },
      greatsword: { overhead: 0.2, diag_r: 0.2, horizontal_r: 0.15, diag_l: 0.1, horizontal_l: 0.05, thrust: 0.05 },
      glaive: { horizontal_r: 0.2, diag_r: 0.2, overhead: 0.15, diag_l: 0.1, horizontal_l: 0.1, thrust: 0.0 },
      battleaxe: { overhead: 0.2, diag_r: 0.2, diag_l: 0.1, horizontal_r: 0.1, horizontal_l: 0.0, thrust: -0.4 },
      trident: { thrust: 0.32, diag_r: 0.05, diag_l: 0.0, horizontal_r: 0.0, horizontal_l: 0.0, overhead: 0.05 },
      whip: { horizontal_r: 0.2, diag_r: 0.2, overhead: 0.15, diag_l: 0.1, horizontal_l: 0.1, thrust: -0.6 },
      pike: { thrust: 0.4, diag_r: -0.1, diag_l: -0.1, horizontal_r: -0.15, horizontal_l: -0.15, overhead: 0.0 },
      handlance: { thrust: 0.32, diag_r: 0.05, diag_l: 0.0, horizontal_r: 0.0, horizontal_l: 0.0, overhead: 0.0 },
      scythe: { horizontal_r: 0.25, diag_r: 0.2, horizontal_l: 0.15, diag_l: 0.1, overhead: 0.05, thrust: -0.5 },
      chainwhip: { horizontal_r: 0.2, overhead: 0.2, diag_r: 0.15, diag_l: 0.1, horizontal_l: 0.1, thrust: -0.6 },
      unarmed: { thrust: 0.25, horizontal_r: 0.1, horizontal_l: 0.1, overhead: -0.3, diag_r: 0.0, diag_l: 0.0 },
    }[weapon.id] ?? {};
    let v = t[line.style] ?? 0;
    // blunt weapons love heads; cutters like the open legs of a shield-user
    if (weapon.damage.blunt > 1 && line.height === 'high') v += 0.12;
    if (line.height === 'low') v -= 0.05;
    if (line.height === 'high') v += P.highBias;
    // size: a fighter well below the other's height finds the legs right in front of them (and the head out of reach)
    const dh = (obs.opp.frame?.h ?? 1) - (obs.me.frame?.h ?? 1);
    if (line.height === 'low') v += clamp(dh * 1.6, -0.15, 0.5);
    if (line.height === 'high') v -= clamp(dh * 0.8, -0.1, 0.25);
    return v;
  }

  function bestLine(obs, exclude) {
    let best = null, bestScore = -Infinity, scored = [];
    for (const line of LINES) {
      if (exclude && line.key === exclude) continue;
      const open = 1 - coverage(obs, line);
      const learned = lineStats(line.key);
      const score = open * 0.6 + learned * 0.35 + weaponTaste(obs.me.weapon, line, obs) + rng.range(-P.lineNoise, P.lineNoise);
      scored.push([line, score]);
      if (score > bestScore) { bestScore = score; best = line; }
    }
    return { line: best, score: bestScore, scored };
  }

  // A line on the far side from `line`, for feint -> real strike.
  function oppositeLine(line) {
    const flip = { diag_r: 'diag_l', diag_l: 'diag_r', horizontal_r: 'horizontal_l', horizontal_l: 'horizontal_r', overhead: 'thrust', thrust: 'overhead' };
    const h = { high: 'low', low: 'high', mid: 'high' }[line.height];
    const style = flip[line.style];
    return { style, height: style === 'overhead' && h === 'low' ? 'high' : h };
  }

  const WEAPON_PREFS = {
    duelist: ['sword', 'hatchet', 'spear', 'axe', 'longsword', 'sabre', 'gladius', 'scimitar', 'battleaxe', 'sickle', 'warpick', 'trident', 'handlance'],
    bruiser: ['halberd', 'maul', 'greataxe', 'mace', 'axe', 'greatclub', 'greatsword', 'warhammer', 'morningstar', 'flail', 'club', 'pike', 'scythe'],
    fencer: ['sword', 'spear', 'longsword', 'hatchet', 'rapier', 'sabre', 'glaive', 'whip', 'lighthammer', 'scimitar', 'pike', 'chainwhip'],
  };

  // Pick ancestry, inspiration and loadout from the published rules and the shared gear budget.
  // Ancestry is scored on its (modest) published modifiers; inspiration is a look-only pick
  // and never enters a score. Forced parts (test presets) are respected and budgeted around.
  function chooseLoadout(ctx) {
    const rules = ctx.rules;
    const force = ctx.constraints?.force ?? {};
    const budget = ctx.budget ?? Infinity;   // no gear limit: null/undefined budget means free choice
    const prefs = build?.weapons ?? P.weapons ?? WEAPON_PREFS[personality] ?? WEAPON_PREFS.duelist;
    // a forced shield means a free hand: only one-handed weapons are on the table then
    // (unknown ids are dropped; if a forced shield leaves nothing one-handed, a plain sword)
    const known = prefs.filter((id) => WEAPONS[id]);
    const oneHand = known.filter((id) => WEAPONS[id].hands === 1);
    const pool = force.shield && force.shield !== 'none' && !force.weapon ? (oneHand.length ? oneHand : ['sword']) : (known.length ? known : ['sword']);
    const weapon = force.weapon ?? pool[Math.floor(rng.range(0, Math.min(build?.spread ?? 3, pool.length)))];
    const w = WEAPONS[weapon];
    let shield = force.shield ?? 'none';
    // no weapon means no shield either: fists alone fight as MMA
    if (force.shield === undefined && w.hands === 1 && weapon !== 'unarmed') shield = (build?.shields ? build.shields[Math.floor(rng.range(0, build.shields.length)) % build.shields.length] : build?.shield) ?? P.shield ?? (P.caution >= 0.5 ? (P.footwork > 0.6 ? 'heater' : 'round') : (P.footwork > 0.6 ? 'buckler' : 'round'));
    // A fresh shape choice, on a separate stream so the rest of this build's choices are not shifted.
    if (force.shield === undefined && shield !== 'none') {
      const shapeRoll = makeRng((seed ^ 0x2a0f1) >>> 0).next();
      if ((shield === 'tower' && shapeRoll < 0.23) || (P.armorTaste === 'heavy' && shield !== 'buckler' && shapeRoll < 0.16)) shield = 'pavise';
      else if ((shield === 'heater' && shapeRoll < 0.36) || (shield === 'round' && shapeRoll < 0.10)) shield = 'kite';
    }
    const foeW = ctx.opponent?.force?.weapon ? WEAPONS[ctx.opponent.force.weapon] : null;
    const oppBlunt = !!foeW && (foeW.damage.blunt ?? 0) > 1;
    const W = {
      light:    { prot: 0.8, move: 2.2, regen: 1.6, poise: 0.3 },
      balanced: { prot: 1.0, move: 1.4, regen: 1.0, poise: 0.5 },
      heavy:    { prot: 1.3, move: 0.7, regen: 0.6, poise: 0.9 },
    }[P.armorTaste];
    // ancestry: a small modifier, scored like any other tradeoff, plus noise so rosters vary
    let ancestry = 'human', bestA = -Infinity;
    for (const [id, m] of Object.entries(rules.ancestries ?? { human: { regen: 1, poise: 0 } })) {
      const sc = (m.regen - 1) * 10 * W.regen + m.poise * 10 * W.poise + rng.range(-0.25, 0.25);
      if (sc > bestA) { bestA = sc; ancestry = id; }
    }
    const inspIds = Object.keys(INSPIRATIONS);
    const inspiration = inspIds[Math.floor(rng.range(0, inspIds.length)) % inspIds.length];

    const slots = rules.slots;
    const slotProtW = { head: 1.4, torso: 1.2, legs: 0.8 };
    const slotMoveW = { head: 0.3, torso: 0.8, legs: 1.6 };
    // a build can wear one set in every slot whatever the budget (Grok: full netherite); forced test gear still wins
    const forcedSet = force.armor?.torso ?? slots.map((sl) => force.armor?.[sl]).find(Boolean);
    const buildSet = forcedSet ?? build?.armorSet;
    const armor = { ...(buildSet && rules.materials[buildSet] ? Object.fromEntries(slots.map((sl) => [sl, buildSet])) : {}), ...(force.armor ?? {}) };
    const weaponPoolSize = Math.min(build?.spread ?? 3, pool.length);
    const why = { weaponReason: force.weapon ? null
      : force.shield && force.shield !== 'none'
        ? 'The weapon shortlist was filtered to one-handed gear for the chosen shield.'
        : build ? `Picked from the ${build.name} build’s weapon shortlist (${weaponPoolSize} eligible).`
          : `Picked from the ${P.name} style’s weapon shortlist (${weaponPoolSize} eligible).` };
    let spent = (w.cost ?? 0) + (SHIELDS[shield]?.cost ?? 0);
    for (const m of Object.values(armor)) if (m) spent += rules.materials[m]?.cost ?? 0;
    // Score whole armor sets, not different materials per slot.
    const share = { head: 0.15, torso: 0.55, legs: 0.30 };
    const aff = Object.fromEntries(Object.keys(rules.materials).map((id) => [id, rng.range(-0.3, 0.3)]));
    for (const [m, b] of Object.entries(build?.armor ?? {})) aff[m] = (aff[m] ?? 0) + b;   // its standing build
    const slotScore = (slot, id) => {
      if (!id) return 0;
      const m = rules.materials[id], p = m.protect;
      const prot = oppBlunt ? p.blunt * 0.6 + p.cut * 0.2 + p.pierce * 0.2 : p.cut * 0.45 + p.pierce * 0.35 + p.blunt * 0.2;
      const sh = (share[slot] ?? 0.33) * 3;   // the special qualities count by how much of the body the piece covers
      return prot * W.prot * (slotProtW[slot] ?? 1) - m.move * 4 * W.move * (slotMoveW[slot] ?? 1) - m.regen * 2.5 * W.regen + m.poise * W.poise - m.cost * 0.05
        + sh * ((m.staminaPool ?? 0) / 45 * 0.22 * W.regen + (m.power ?? 0) * 0.9 * (0.4 + P.aggression) - (m.exertion ?? 0) * 0.5 * W.regen + (m.ward ? 0.3 * W.prot : 0) + (m.thorns ?? 0) * 0.6 * (0.4 + P.aggression) + (m.shock ?? 0) * 2.2)
        + aff[id];
    };
    const free = slots.filter((sl) => !(sl in armor));
    for (const sl of slots) if (sl in armor) why[sl] = `forced ${armor[sl] ?? 'bare'}`;
    let pick = Object.fromEntries(free.map((sl) => [sl, null])), pickS = -Infinity, pickNote = 'bare: no set fits the budget';
    // leather is never an AI's own pick (user: it is too poor a set); forced test gear can still use it
    const mats = Object.keys(rules.materials).filter((id) => id !== 'leather');
    const consider = (asg, bonus, note) => {
      let cost = 0, sc = bonus;
      for (const sl of free) { if (asg[sl]) cost += rules.materials[asg[sl]].cost; sc += slotScore(sl, asg[sl]); }
      if (spent + cost > budget || sc <= pickS) return;
      pick = asg; pickS = sc; pickNote = note;
    };
    if (free.length) consider(Object.fromEntries(free.map((sl) => [sl, null])), 0, 'bare');
    for (const set of mats) {
      const full = Object.fromEntries(free.map((sl) => [sl, set]));
      consider(full, free.length >= 3 ? 0.25 : 0.1, `${set} set`);
    }
    for (const sl of free) {
      armor[sl] = pick[sl];
      if (pick[sl]) spent += rules.materials[pick[sl]].cost;
      why[sl] = `${pick[sl] ?? 'bare'}: ${pickNote} (scored ${pickS.toFixed(2)})`;
    }
    if (free.length) {
      const weights = {
        light: 'The style scores mobility and stamina recovery ahead of heavier armor.',
        balanced: 'The style weighs protection against movement and stamina recovery.',
        heavy: 'The style gives protection and resistance to stagger more weight.',
      };
      const setName = pickNote.replace(/\b(\w+)\b/g, (token) => rules.materials[token]?.name ?? token);
      why.armorReason = pickNote === 'bare' ? `Bare was the highest-scoring available option. ${weights[P.armorTaste]}`
        : `${setName.charAt(0).toUpperCase() + setName.slice(1)} scored best. ${weights[P.armorTaste]}${oppBlunt ? ' The opposing preset also favored blunt damage.' : ''}`;
    } else if (build?.armorSet && !Object.keys(force.armor ?? {}).length) {
      why.armorReason = `${rules.materials[build.armorSet]?.name ?? build.armorSet} is the standing armor set for the ${build.name} build.`;
    }
    // stance: the corner's own pick when it fits this gear, else scored from temperament and weapon
    const lo = { weapon, shield };
    const asked = force.stance ?? ctx.prefs?.stance ?? null;
    let stance = null;
    // a fist guard asked for with a weapon in hand falls back to the build's armed guard (Claude: plow when handed a sword)
    const armed = !force.stance && asked && !stanceFits(asked, lo) && build?.armedStance && stanceFits(build.armedStance, lo) ? build.armedStance : null;
    if (ctx.automaticStances) { const kit=kitCard(lo); stance=kit?.template ?? null; why.stance = `automatic: ${kit?.name ?? 'default'}`; }
    else if (asked && stanceFits(asked, lo)) { stance = asked; why.stance = force.stance ? `forced ${asked}` : `${asked}: the corner's own pick`; }
    else if (armed) { stance = armed; why.stance = `${armed}: the corner's guard when armed`; }
    else {
      const base = P.stances ?? STANCE_TASTE[personality] ?? STANCE_TASTE.duelist;
      const taste = build?.stance ? { ...base, [build.stance]: (base[build.stance] ?? 0.1) + 0.7 } : base;
      let bestS = -Infinity;
      for (const id of stancesFor(lo)) {
        const sc = (taste[id] ?? 0.1) + stanceGearTaste(weapon, shield, id) + stanceRng.range(-0.3, 0.3);
        if (sc > bestS) { bestS = sc; stance = id; }
      }
      why.stance = `${stance} scored ${bestS.toFixed(2)}${asked ? ` (asked for ${asked}, which does not fit a ${weapon}${shield !== 'none' ? ' + ' + shield : ''})` : ''}`;
    }
    const edgedWeapon = !!(WEAPONS[weapon]?.damage?.cut || WEAPONS[weapon]?.damage?.pierce);
    // the weapon is usually forged from the metal the corner wears most (leather armour has no blade); otherwise any
    // armour metal (never leather) or plain steel. A standing build can name one. Fists have nothing to forge.
    const gearRng = makeRng((seed ^ 0xf02e) >>> 0);   // its own stream: the forge never shifts the fight's dice
    const worn = Object.values(armor).filter((m) => m && BLADES[m]);
    const mostWorn = worn.sort((x, y) => worn.filter((m) => m === y).length - worn.filter((m) => m === x).length)[0];
    const METALS = ['steel', 'iron', 'bronze', 'gold', 'emerald', 'sapphire', 'ruby', 'diamond', 'netherite', 'mithril', 'briar', 'stormsteel', 'bone'];
    const wanted = force.blade ?? build?.blade ?? (mostWorn && gearRng.next() < 0.6 ? mostWorn : METALS[Math.floor(gearRng.next() * METALS.length)]);
    const blade = weapon === 'unarmed' ? 'steel' : BLADES[wanted] && (!BLADES[wanted].edgedOnly || edgedWeapon) ? wanted : 'steel';
    // about half the fighters carry an enchanted weapon: flaming, frost, electric (stuns), thorned (rends armour),
    // poison, acid (eats armour) or vine (roots a bare-skinned target in place)
    const er = gearRng.next();
    const ENCH = ['fire', 'frost', 'storm', 'thorns', 'venom', 'acid', 'vine'];
    const element = force.element ?? build?.element ?? (weapon === 'unarmed' || er >= 0.49 ? 'none' : ENCH[Math.floor(er / 0.07)]);
    // a shield OR a ranged weapon beside the melee one, never both: no shield means a bow, crossbow or revolver,
    // from its own stream so it never shifts the rest of the draw
    const rangedRng = makeRng((seed ^ 0x5a7e) >>> 0);
    const ranged = shield !== 'none' ? 'none' : force.ranged ?? build?.ranged ?? RANGED_IDS[Math.floor(rangedRng.next() * RANGED_IDS.length)];
    // the spell kept for when the shield breaks: any page of the spellbook, from its own stream
    const spell = force.spell ?? build?.spell ?? SPELL_IDS[Math.floor(makeRng((seed ^ 0x5be1) >>> 0).next() * SPELL_IDS.length)];
    // a shield's facing: usually the metal the corner wears most, else any facing, from its own stream
    const FACINGS = Object.keys(SHIELD_MATS), facRng = makeRng((seed ^ 0x51d3) >>> 0);
    const shieldMat = shield === 'none' ? 'none' : force.shieldMat ?? build?.shieldMat
      ?? (mostWorn && SHIELD_MATS[mostWorn] && facRng.next() < 0.6 ? mostWorn : FACINGS[Math.floor(facRng.next() * FACINGS.length)]);
    return { ancestry, inspiration, weapon, blade, element, ranged, spell, shield, shieldMat, armor, stance, _why: { personality, oppBlunt, budgetSpent: spent, inspiration: 'chosen for look only', ...why } };
  }

  // The round's flasks. Personality, build and gear tilt them; a little variety between rounds.
  function choosePotion(ctx) {
    const lo = ctx.loadout ?? {}, W = WEAPONS[lo.weapon] ?? WEAPONS.unarmed;
    const OW = WEAPONS[ctx.opponentLoadout?.weapon] ?? WEAPONS.unarmed;
    const R = weaponRange(W.id), OR = weaponRange(OW.id);
    const armorPieces = Object.values(lo.armor ?? {}).filter(Boolean).length;
    const opts = [
      ['mending', 0.8 + P.caution * 0.7 + P.patience * 0.3, 'a slow heal suits a patient fight'],
      ['surge', 0.7 + P.aggression * 0.6, 'an instant heal to swing a close finish'],
      ['haste', 0.5 + P.footwork * 0.7 + (R.cls === 'short' && OR.cls !== 'short' ? 0.45 : 0) + (R.cls === 'long' && OR.cls === 'short' ? 0.35 : 0),
        R.cls === 'short' ? 'quick feet to get inside their reach' : R.cls === 'long' ? 'quick feet to keep them at the end of my reach' : 'quick feet to control the distance'],
      ['wind', 0.55 + (W.hands === 2 ? 0.4 : 0) + P.aggression * 0.3 + (P.press ?? 0) * 0.3, W.hands === 2 ? 'a heavy weapon eats stamina' : 'more stamina to keep the pressure on'],
      ['temper', armorPieces ? 0.25 + armorPieces * 0.14 + P.caution * 0.2 : 0, `${armorPieces} armor piece${armorPieces === 1 ? '' : 's'} worth keeping whole`],
    ];
    // A belt of ctx.flasks (3): draw one at a time. A kind already on the belt loses a little pull, so a build
    // that leans hard on one flask carries two or three of it and a balanced one mixes.
    const last = potionLog[potionLog.length - 1];
    const n = Math.max(1, ctx.flasks ?? 1), ids = [], whys = [];
    for (let k = 0; k < n; k++) {
      const weighted = opts.map(([id, u, why]) => [[id, why], Math.max(0.01, u + (build?.flasks?.[id] ?? 0) * 0.6
        - (k === 0 && id === last ? 0.25 : 0) - ids.filter((x) => x === id).length * 0.3) ** 3]);
      const [id, why] = potionRng.weighted(weighted);
      if (!ids.includes(id)) whys.push(why);
      ids.push(id);
    }
    potionLog.push(ids[0]);
    return { id: ids[0], ids, why: `${build ? build.name + ' build: ' : ''}${whys.join('; ')}` };
  }

  // This round's spellbook: SPELL.book spells, picked for the matchup and my temperament, with a little variety
  function chooseSpells(ctx) {
    const lo = ctx.loadout ?? {}, ol = ctx.opponentLoadout ?? {};
    const oppArmor = Object.values(ol.armor ?? {}).filter(Boolean).length, myArmor = Object.values(lo.armor ?? {}).filter(Boolean).length;
    const oppShield = (ol.shield ?? 'none') !== 'none', oppLong = weaponRange(ol.weapon ?? 'unarmed').cls === 'long';
    const oppMMA = ol.weapon === 'unarmed';
    const u = {
      lightning: [0.9 + oppArmor * 0.25 + P.aggression * 0.3, oppArmor ? 'a storm bolt ignores their plate' : 'a storm to lock them up'],
      fireball:  [0.7 + (3 - oppArmor) * 0.15 + P.aggression * 0.3, oppArmor ? 'fire sets them burning even through armour' : 'they wear little; fire takes hold'],
      iceball:   [0.6 + (oppMMA ? 0.5 : 0) + P.ranged * 0.4, oppMMA ? 'a fast shard freezes the slippery one' : 'a quick shard that is hard to dodge'],
      blizzard:  [0.55 + P.caution * 0.4 + (oppLong ? 0 : 0.25), 'a blizzard to slow their feet'],
      eruption:  [0.5 + P.patience * 0.5, 'a geyser to punish them for standing still'],
      quake:     [0.55 + (oppShield ? 0.4 : 0) + P.press * 0.2, oppShield ? 'a quake goes under the shield' : 'a quake to stagger them'],
      mend:      [0.45 + P.caution * 0.8 + (myArmor < 2 ? 0.3 : 0), 'a heal to outlast them'],
      holy:      [0.5 + P.aggression * 0.2, 'raw damage'],
      meteor:    [0.4 + P.aggression * 0.3, 'a meteor to put them down'],
      drain:     [0.45 + P.caution * 0.3, 'drain to steal health back'],
      bio:       [0.4 + (3 - oppArmor) * 0.1, 'poison for a long fight'],
      aero:      [0.35 + (oppLong ? 0 : 0.3), 'wind to blow them out of my face'],
      hail:      [0.35, 'hail to chill and rock them'],
    };
    const prev = spellLog[spellLog.length - 1] ?? [];
    const rng2 = makeRng(((seed ^ 0x5be1) + (ctx.round ?? 1) * 7919) >>> 0);
    const pool = SPELL_IDS.map((id) => [id, ...(u[id] ?? [0.3, ''])]);
    const ids = [], whys = [];
    for (let k = 0; k < (ctx.book ?? 3) && pool.length; k++) {
      const [pick] = rng2.weighted(pool.map(([id, w, why], i) => [[i], Math.max(0.01, w + (build?.spells?.[id] ?? 0) - (prev.includes(id) ? 0.2 : 0)) ** 3]));
      const [id, , why] = pool.splice(pick, 1)[0];
      ids.push(id); if (why) whys.push(why);
    }
    spellLog.push(ids);
    return { ids, why: whys.slice(0, 2).join('; ') };
  }

  // Which page of the book now? Mend when hurt; a storm or geyser on a target that is slowed, rooted or stuck in place;
  // the quake when they are near; else the bolt that fits the range.
  function pickSpell(obs, d) {
    const me = obs.me, opp = obs.opp, book = me.spells ?? [];
    const vit = me.vitality / 100, oppSlow = opp.state === 'stagger' || opp.state === 'down' || opp.rooted || opp.chilled;
    const score = { mend: vit < 0.55 ? 2.2 - vit : vit < 0.8 ? 0.4 : -1,
      lightning: 1 + (oppSlow ? 0.8 : 0) - (d < 4 ? 0.6 * (1 + P.zoneCare * 2) : 0), blizzard: 0.8 + (oppSlow ? 0.4 : 0) - (d < 4 ? 0.5 : 0),
      eruption: 0.7 + (oppSlow ? 1.1 : 0) + (opp.action ? 0.3 : 0), quake: d < 7 ? 1.1 : -1,
      iceball: 0.9 + (d > 6 ? 0.3 : 0), fireball: 0.9 + (opp.burning ? -0.6 : 0), meteor: 0.6 + (oppSlow ? 0.5 : 0) };
    const opts = book.filter((id) => id !== 'mend' || vit < 0.9).map((id) => [id, (score[id] ?? 0.7) + shotRng.range(0, 0.6)]);
    if (!opts.length) return null;
    const best = opts.sort((a, b) => b[1] - a[1])[0];
    return best[1] > 0 ? best[0] : null;
  }

  // Area spells on the ground: get out of anything hostile (or my own storm) before it hurts
  function zoneMove(obs) {
    const me = obs.me;
    const z = (obs.zones ?? []).find((z) => z.inside && z.kind !== 'mend' && (!z.mine || z.kind === 'storm' || z.kind === 'eruption' || z.kind === 'blizzard'));
    if (!z || me.rooted) return null;
    const loc = toLocal(me.pos, me.yaw, z.center);
    const L = Math.hypot(loc[0], loc[2]) || 1;
    const move = [clamp(-loc[0] / L + mem.strafe * 0.2, -1, 1), clamp(-loc[2] / L, -1, 1)];
    // a geyser about to go: dive out of the glow
    if (z.kind === 'eruption' && z.left < 0.45 && me.state === 'idle' && me.stamina > 15) return { action: { kind: 'roll', dir: move }, intent: 'escape', reason: 'the ground is about to erupt — roll clear' };
    return { move, intent: 'escape', reason: `${z.mine ? 'my own' : 'their'} ${z.kind} — get out of it` };
  }

  // Should I drink now? Each flask has its moment; drinking leaves me open, so only with room to spare.
  function potionMove(obs, d, stam) {
    const me = obs.me, opp = obs.opp;
    if (me.state !== 'idle') return null;
    const live = new Set((me.flasks ?? []).filter((f) => f.live).map((f) => f.id));
    const wants = (id) => !live.has(id) && canDrink(id, me) && {
      surge: true, mending: true, temper: true,   // regen flasks only unlock when low (canDrink), so drink as soon as they do
      haste: obs.t > 0.6,
      wind: stam < 0.45,
    }[id];
    // the belt in order of need: an instant heal first, then the slow ones, then the rest
    const order = ['surge', 'mending', 'temper', 'wind', 'haste'];
    const corked = (me.flasks ?? (me.potion ? [me.potion] : [])).filter((f) => !f.drunk).map((f) => f.id);
    const pick = order.find((id) => corked.includes(id) && wants(id));
    if (!pick) return null;
    const p = { id: pick };
    const oa = opp.action;
    const oppBusy = opp.state === 'down' || opp.state === 'stagger' || (oa && oa.phase === 'recovery' && oa.kind !== 'slip');
    const safe = me.rollOpen > 0 || (d > opp.reach + 0.7 && !(oa && (oa.kind === 'attack' || oa.kind === 'counter'))) || (oppBusy && d > 1.1);
    const urgent = p.id === 'surge' || p.id === 'mending';
    if (safe) return { action: { kind: 'drink', potion: p.id }, intent: 'drink', reason: me.rollOpen > 0 ? 'rolled clear — quick swig' : `${p.id === 'haste' ? 'room to breathe' : 'needed now'} — uncork the flask` };
    if (urgent) return { move: [mem.strafe * 0.6, -1], intent: 'make space', reason: 'back off far enough to drink' };
    return null;
  }

  // Ranged play. Returns null when there is nothing to do with shots this tick.
  function rangedMove(obs, d, stam, handFree, oa) {
    const me = obs.me, t = obs.t;
    const canShoot = !!RANGED[me.loadout.ranged] || !!me.spellReady;   // the ranged pick, or a spell from this round's book
    // Mend is cast on myself at any range, when hurt and with a moment's room
    if (me.spellReady && (me.spells ?? []).includes('mend') && me.vitality < 55 && me.state === 'idle' && d > (obs.opp.reach ?? 1.5) + 0.8 && !(oa && (oa.kind === 'attack' || oa.kind === 'counter')))
      return { action: { kind: 'shoot', magic: true, spell: 'mend' }, intent: 'cast', reason: `hurt (${Math.round(me.vitality)}) — mend` };
    const inc = (obs.projectiles ?? []).filter((p) => p.eta != null).sort((a, b) => a.eta - b.eta)[0];
    const drawing = oa?.kind === 'shoot' && oa.phase === 'windup';
    const shielded = me.shield.radius > 0 && me.shieldRaise > 0.5;
    if (drawing && shielded) return { move: [mem.strafe * 0.4, 1], intent: 'shot-shield', reason: 'shield up and walk into the shot' };
    // Arrival time: in flight it is plain to see; while they draw, guess from the draw and the distance. Most shots
    // cross the gap in a few tenths of a second, so the answer is chosen off the draw and then timed to the arrival.
    let arrive = null, key = null, height = 1.3, kind = null;
    if (inc && !shielded) { arrive = inc.eta; key = mem.shotPlan?.key ?? `s${inc.id}`; height = inc.pos[1]; kind = inc.kind; }
    else if (drawing) {
      const R = RANGED[oa.ranged ?? obs.opp.loadout?.ranged] ?? RANGED.arrow;
      // the draw's true length shows in its own progress (their speed scales it), not in the catalogue
      const drawT = oa.progress > 0.05 ? oa.elapsed / oa.progress : R.windup;
      // what I see of the draw is a reaction-time old
      arrive = drawT * (1 - oa.progress) + Math.max(0, d - 0.3) / R.speed - (obs.perceptionDelay ?? 0); key = `d${Math.round((t - oa.elapsed) * 20)}`; kind = R.id;
    }
    if (arrive != null) {
      if (!mem.shotPlan || mem.shotPlan.key !== key) {
        const w = me.weapon, sp = me.profile.actionSpeedMul;
        const windup = w.windup / sp, active = 2.95 / (w.swingSpeed * sp);
        const swatAt = windup + active * 0.5, opts = [];
        if (w.id !== 'unarmed' && arrive > swatAt) opts.push([{ act: { kind: 'attack', style: 'horizontal_r', height: height > 1.35 ? 'high' : 'mid' }, at: swatAt }, 0.65 + P.aggression * 0.5 + P.slipBias * 0.3, 'swat it back']);
        opts.push([{ act: { kind: 'slip', dir: [mem.strafe, height > 1.35 ? 1 : 0] }, at: 0.14 }, 0.6 + P.slipBias + P.footwork * 0.3, 'slip the shot']);
        opts.push([{ act: { kind: 'evade', dir: [mem.strafe, 0] }, at: 0.2 }, 0.55 + P.evadeBias + P.footwork * 0.5, 'sidestep the shot']);
        if (stam > 0.35) opts.push([{ act: { kind: 'roll', dir: [mem.strafe, 0.3] }, at: 0.25 }, 0.6 + P.rollBias, 'roll under the shot']);
        // a guard set just as it arrives turns it aside on the blade
        if (w.id !== 'unarmed') opts.push([{ guard: [0.5, height > 1.2 ? 0.45 : 0.05], at: 0.16 }, 0.5 + P.blockBias + P.caution * 0.3, 'parry the shot']);
        const [plan, why] = shotRng.weighted(opts.map(([o, u, why]) => [[o, why], Math.max(0.01, u) ** 3]));
        mem.shotPlan = { key, ...plan, why, done: false };
      }
      const sp = mem.shotPlan;
      const reason = `${sp.why} (${kind}, ${arrive.toFixed(2)}s out)`;
      if (!sp.done && arrive <= sp.at + 0.05) {
        if (sp.guard) return { guard: sp.guard, intent: 'shot-parry', reason };
        sp.done = true;
        return { action: sp.act, intent: `shot-${sp.act.kind}`, reason };
      }
      if (sp.guard && sp.done === false && arrive <= sp.at + 0.05) return { guard: sp.guard, intent: 'shot-parry', reason };
      return { move: [mem.strafe * (sp.act?.kind === 'attack' ? 0 : 0.8), P.aggression * 0.7], guard: sp.guard && arrive < 0.4 ? sp.guard : undefined, intent: 'shot-wait', reason: `${reason} — waiting for it` };
    }
    // kiting: a quick back-step opens the gap faster than walking backwards ever could
    if (canShoot && t < mem.kiteUntil && d < RANGED_MIN && d > (obs.opp.reach ?? 1.5) + 0.4 && me.state === 'idle' && stam > 0.4 && shotRng.chance(0.08)) {
      return { action: { kind: 'evade', dir: [mem.strafe * 0.3, -1] }, intent: 'kite', reason: 'back-step out to shooting range' };
    }
    // my own shot: long range, nothing better to do
    if (canShoot && d >= RANGED_MIN + 0.05 && t >= mem.nextShotAt && me.state === 'idle' && stam > 0.25 && !(oa && (oa.kind === 'attack' || oa.kind === 'counter'))) {
      mem.nextShotAt = t + shotRng.range(0.4, 1.4) / (0.4 + P.ranged);
      // a spell when one is ready (the engine allows one every SPELL.gap s): the page that fits the moment
      const sp = me.spellReady && shotRng.chance(0.75) ? pickSpell(obs, d) : null;
      if (sp && sp !== 'mend') {
        const r = RANGED[sp];
        return { action: { kind: 'shoot', magic: true, spell: sp }, intent: 'cast', reason: `${r.name} from ${d.toFixed(1)} m` };
      }
      if (RANGED[me.loadout.ranged] && shotRng.chance(0.55 + P.ranged * 0.4)) {
        const r = RANGED[me.loadout.ranged];
        return { action: { kind: 'shoot' }, intent: 'shoot', reason: `${r?.name ?? 'shot'} from ${d.toFixed(1)} m` };
      }
    }
    return null;
  }

  function decide(obs) {
    ingestEvents(obs);
    watchReaction(obs);
    const me = obs.me, opp = obs.opp, rel = obs.rel;
    const t = obs.t;
    const d = rel.distance;
    const myReach = me.reach, oppReach = opp.reach;
    const stam = me.stamina / me.staminaMax;
    const out = { move: [0, 0], face: 'opponent', guard: mem.lastGuard, action: null, shield: 'up', intent: 'hold', reason: '' };
    const feintSuspicion = (mem.oppFeints + 0.5) / (mem.oppAttacks + mem.oppFeints + 3);
    const reactRate = (mem.oppReacted + 1) / (mem.windupsWatched + 3);

    // --- clinch: throw if I'm the fresher one, else try to break
    if (me.state === 'clinch' && me.clinch.mode === 'choke') {
      // choked: fight the arm every chance (each try is a coin flip); choking: squeeze and hold on
      if (me.clinch.role === 'choked') { out.action = { kind: 'escape' }; out.intent = 'escape the choke'; out.reason = `attempt ${me.clinch.tries + 1}: half a chance each time`; }
      else { out.intent = 'choke'; out.reason = 'back taken, arm under the chin'; }
      return out;
    }
    if (me.state === 'clinch') {
      const oppStam = { fresh: 0.8, winded: 0.45, exhausted: 0.15 }[opp.staminaBucket];
      if (me.clinch.t > 0.2 + rng.range(0, 0.25) && !me.clinch.choice) {
        const throwIt = stam + P.grapple * 0.3 > oppStam + 0.1 || me.clinch.role === 'initiator';
        out.action = { kind: throwIt ? 'throw' : 'break' };
        out.intent = throwIt ? 'clinch-throw' : 'clinch-break';
        out.reason = `stamina ${Math.round(stam * 100)}% vs opponent ${opp.staminaBucket}`;
      } else out.intent = 'clinch';
      return out;
    }
    if (me.state === 'dead' || me.state === 'down' || me.state === 'stagger') {
      out.intent = me.state; out.guard = [0, 0];
      out.move = [0, -1];
      return out;
    }

    // --- read the opponent's action
    const oa = opp.action;
    const oppSwinging = oa && (oa.kind === 'attack' || oa.kind === 'counter');
    const oppAux = oa && (oa.kind === 'kick' || oa.kind === 'shove' || oa.kind === 'bash' || oa.kind === 'grapple');
    const oppVulnerable = (oa && oa.phase === 'recovery' && oa.kind !== 'slip') || opp.state === 'stagger' || opp.state === 'down';
    const seqKey = oa ? `${oa.kind}:${oa.style}:${oa.height}:${Math.round((t - oa.elapsed) * 20)}` : null;

    // footwork defaults: hold my preferred range and circle
    // Spacing follows the striking part of the weapon, not just its tip: an axe wants its head on the
    // target, a sword the last two thirds of its blade. Inside that range only the haft lands.
    const mySweet = me.sweet ?? myReach - 0.2;
    const kite = myReach > oppReach + 0.08;
    const baseD = kite ? Math.max(mySweet, (oppReach + myReach) / 2 + 0.05) : mySweet;
    let wantD = baseD + P.rangeBias;
    // hit and run: after a strike, get back out of their reach before coming in again
    const retreating = t < mem.retreatUntil;
    if (retreating) wantD = Math.max(wantD, oppReach + 0.45);
    wantD = Math.max(Math.min(baseD, 0.55), wantD);   // crowding in never asks to stand inside them
    // Weapon range: a long weapon never invites them inside its crowded distance; a short one wants to be
    // inside, and against a long weapon it dives past the point to where the long one cannot swing.
    const R = me.range ?? { cls: 'medium', crowded: 0, jammed: 0, close: 0 }, OR = opp.range ?? R;
    if (R.cls === 'long') wantD = Math.max(wantD, R.crowded + 0.2);
    else if (OR.cls === 'long' && !retreating) wantD = Math.min(wantD, Math.max(0.66, OR.jammed - 0.05));
    else if (R.cls === 'short' && !retreating) wantD = Math.min(wantD, R.sweet - 0.08);
    // ranged: with the off hand free, now and then back off past shooting range and use it
    const handFree = (me.shield?.radius ?? 0) <= 0;
    if (handFree && t >= mem.nextKiteRoll) {
      mem.nextKiteRoll = t + 4;
      if (d > oppReach + 0.4 && shotRng.chance(RANGED[me.loadout.ranged] ? P.ranged * 0.8 : me.spellReady ? 0.25 + P.ranged * 0.3 : 0)) mem.kiteUntil = t + shotRng.range(3, 6);
    }
    if (handFree && t < mem.kiteUntil && !retreating) wantD = Math.max(wantD, RANGED_MIN + 0.7);
    let fwd = Math.max(-1, Math.min(1, (d - wantD) * 2.2));
    const crowdedNow = R.cls !== 'short' && d < R.crowded, jammedNow = d < R.jammed;
    if (t > mem.strafeUntil) { mem.strafe = rng.chance(P.strafeKeep) ? mem.strafe : -mem.strafe; mem.strafeUntil = t + rng.range(P.strafeTime[0], P.strafeTime[1]); }
    let side = mem.strafe * P.footwork * 0.6;
    // pressing: when they are near the fence, walk straight at them and stop circling
    if (P.press > 0 && obs.arena.oppWall < 1.6 && !retreating) { fwd = Math.max(fwd, P.press * Math.min(1, (d - 0.6) * 2)); side *= 1 - P.press; }
    // circle toward the opponent's weapon-free (shield) side when they have no shield, else toward their weapon side
    if (obs.arena.myWall < 1.3) {
      // pinned near the fence: step off the line toward the centre
      fwd = Math.max(fwd, 0.2);
      side = mem.strafe;
    }
    out.move = [side, fwd];

    // default guard: where their favourite lines land, nudged by my shield
    const topOpp = Object.entries(mem.oppLines).sort((a, b) => b[1] - a[1])[0];
    let idleGuard = topOpp ? guardFor(...topOpp[0].split(':')) : [0.2, 0];
    if (me.shield.radius > 0) idleGuard = [idleGuard[0] * 0.7 + 0.15, idleGuard[1] * 0.5 + 0.1];
    idleGuard = idleGuard.map((x) => x * 0.7);
    // Out of their reach, settle into my stance; as the threat closes, drift toward the line I expect.
    const st = STANCES[me.loadout?.stance];
    if (st) {
      const calm = Math.max(0, Math.min(1, (d - oppReach) / 0.8)) * 0.65 + 0.35 * (topOpp ? 0 : 1);
      idleGuard = idleGuard.map((x, k) => x + (st.rest[k] - x) * Math.max(0.35, calm));
    }
    out.guard = idleGuard;

    if (me.state === 'action') {
      // committed; keep the shield arm sensible and keep pressing in
      out.intent = `committed:${me.action.kind}`;
      out.move = [0, me.action.phase === 'windup' ? 0.6 : 0];
      if (P.hitRun > 0 && (me.action.kind === 'attack' || me.action.kind === 'counter') && me.action.phase !== 'windup') mem.retreatUntil = t + P.hitRun;
      // If they started evading during my windup, abort into a feint.
      if (me.action.phase === 'windup' && me.action.kind === 'attack' && oa?.kind === 'evade' && me.action.progress < 0.7) {
        out.action = { kind: 'cancel' };
        out.intent = 'cancel'; out.reason = 'opponent stepped out — pull the swing';
      }
      // Shield gone, one-hander in hand: now and then the free fist follows the swing in. Rolled once per swing, rare.
      const swing = me.action.kind === 'attack' || me.action.kind === 'counter';
      if (swing && me.action.phase !== 'recovery') mem.punchRolled = false;
      if (swing && me.action.phase === 'recovery' && !mem.punchRolled && me.shieldBroken && me.weapon.hands !== 2 && me.weapon.id !== 'unarmed' && me.weapon.id !== 'knuckles') {
        mem.punchRolled = true;
        if (d < 1.15 && me.stamina >= 12 && rng.chance(0.14)) { out.action = { kind: 'punch' }; out.intent = 'punch'; out.reason = 'shield is gone — free fist follows the swing'; }
      }
      mem.lastGuard = out.guard;
      return out;
    }

    // --- 0. the flask
    const pm = potionMove(obs, d, stam);
    if (pm && !(pm.action && (oppSwinging || oppAux) && d < oppReach + 0.55)) {
      if (pm.move) out.move = pm.move;
      if (pm.action) out.action = pm.action;
      out.intent = pm.intent; out.reason = pm.reason; mem.lastGuard = out.guard;
      return out;
    }

    // --- 0b. a slip that was chosen early fires late: the head moves just before the blade arrives
    if (mem.pendingSlip) {
      const ps = mem.pendingSlip;
      if (!oppSwinging || ps.seq !== seqKey || t > ps.until) mem.pendingSlip = null;
      else if (t >= ps.at) {
        mem.pendingSlip = null;
        out.action = { kind: 'slip', dir: ps.dir }; out.intent = 'slip'; out.reason = ps.why;
        mem.lastGuard = out.guard;
        return out;
      } else { out.guard = ps.g; out.intent = 'slip'; out.reason = `${ps.why} — waiting for it`; mem.lastGuard = out.guard; return out; }
    }

    // --- 0b2. area spells underfoot: get out
    const zm = zoneMove(obs);
    if (zm && !(oppSwinging && d < oppReach + 0.3)) {
      out.move = zm.move ?? out.move; if (zm.action) out.action = zm.action;
      out.intent = zm.intent; out.reason = zm.reason; mem.lastGuard = out.guard;
      return out;
    }

    // --- 0c. shots: dodge the draw, answer a shot in flight, or take one of my own
    const rs = rangedMove(obs, d, stam, handFree, oa);
    if (rs) {
      if (rs.move) out.move = rs.move;
      if (rs.action) out.action = rs.action;
      if (rs.guard) out.guard = rs.guard;
      if (rs.face !== undefined) out.face = rs.face;
      out.intent = rs.intent; out.reason = rs.reason; mem.lastGuard = out.guard;
      return out;
    }

    // --- 1. answer an incoming strike
    const threatRange = oppReach + 0.55;
    if ((oppSwinging || oppAux) && d < threatRange && (oa.phase === 'windup' || oa.phase === 'active') && mem.handledOppSeq !== seqKey) {
      const ow = opp.weapon;
      const estWindup = oa.kind === 'counter' ? ow.windup * 0.55 : oppAux ? 0.2 : ow.windup;
      const remaining = oa.phase === 'windup' ? estWindup * (1 - oa.progress) : 0.02;
      // Feint-wary: wait for the strike to commit unless it is about to land
      if (oa.phase === 'windup' && feintSuspicion * P.feintWary > 0.3 && oa.progress < 0.55 && remaining > 0.18 && rng.chance(0.8)) {
        out.intent = 'read'; out.reason = `opponent feints ${Math.round(feintSuspicion * 100)}% — waiting on the ${oa.style ?? oa.kind}`;
        out.guard = mem.lastGuard;
        mem.lastGuard = out.guard;
        return out;
      }
      mem.handledOppSeq = seqKey;
      const options = [];
      if (oppSwinging) {
        const g = guardFor(oa.style, oa.height);
        const travel = gdist(g, me.guard.h, me.guard.s) / (6 * me.profile.guardSpeedMul);
        const inTime = travel < remaining + 0.04;
        const heavyBlunt = ow.damage.blunt > 1 && ow.mass > 1.5;
        // a shield block costs no stamina but chews up the shield: lean on it while it is sound, spare it once it cracks
        const shCond = me.shield.radius > 0 ? (me.shieldCondition ?? 1) : 0;
        let blockU = P.blockBias + (inTime ? 0.9 : 0.25) + P.caution * 0.3 + (me.shield.radius > 0 ? 0.45 - (1 - shCond) * 0.7 : 0) - (heavyBlunt && me.shield.radius === 0 ? 0.25 : 0) - (stam < 0.2 && me.shield.radius === 0 ? 0.3 : 0);
        options.push([{ type: 'block', g }, blockU, `guard ${g.join(',')} for ${oa.style} ${oa.height} (${inTime ? 'in time' : 'late'})`]);
        // evade: step back out of their reach, or sidestep a thrust/overhead
        const sidestep = oa.style === 'thrust' || oa.style === 'overhead';
        const away = oa.style === 'diag_r' || oa.style === 'horizontal_r' ? 1 : -1; // their right swing comes from my left
        const dir = sidestep ? [mem.strafe, 0.1] : [away * 0.3, -1];
        let evU = P.evadeBias + P.footwork * 0.7 + (heavyBlunt ? 0.25 : 0) + (remaining > 0.12 ? 0.2 : -0.3) - (obs.arena.myWall < 1.2 && !sidestep ? 0.6 : 0) - (stam < 0.15 ? 0.5 : 0) + mem.oppEvades * 0;
        options.push([{ type: 'evade', dir }, evU, `${sidestep ? 'sidestep' : 'back-step'} the ${oa.style}`]);
        // head movement, Half Sword style: lean off the line of a thrust, overhead or high cut, or duck under a flat
        // swing, with the feet planted. Made late, it leaves them in range and wide open for the counter.
        const duck = (oa.style === 'horizontal_r' || oa.style === 'horizontal_l') && oa.height !== 'low';
        const slipDir = duck ? [0, 1] : [oa.style === 'thrust' || oa.style === 'overhead' ? (mem.strafe >= 0 ? 1 : -1) : away, 0];
        if (oa.height !== 'low' && (duck || oa.style !== 'horizontal_r' && oa.style !== 'horizontal_l')) {
          const slipU = P.slipBias + 0.35 + P.footwork * 0.35 + (1 - P.caution) * 0.2 + (oa.height === 'high' ? 0.25 : 0) + (me.shield.radius > 0 ? -0.2 : 0.15)
            + (heavyBlunt ? 0.2 : 0) - (stam < 0.12 ? 0.6 : 0);
          options.push([{ type: 'slip', dir: slipDir, g }, slipU, `${duck ? 'duck under' : 'slip'} the ${oa.style} ${oa.height}`]);
        }
        // roll: 20 stamina for a long stretch of invulnerability, past their flank and into a free strike
        if (me.stamina >= 22) {
          const rollU = P.rollBias + 0.2 + P.footwork * 0.45 + (heavyBlunt ? 0.3 : 0) + (inTime ? -0.15 : 0.35) + (remaining > 0.04 ? 0.1 : -0.4)
            - (obs.arena.myWall < 1.0 ? 0.4 : 0) - (me.profile.moveSpeedMul < 0.7 ? 0.35 : 0) - (stam < 0.35 ? 0.4 : 0);
          options.push([{ type: 'roll', dir: [mem.strafe * 0.85, 0.35] }, rollU, `roll through the ${oa.style} to their ${mem.strafe > 0 ? 'left' : 'right'}`]);
        }
        // stop-hit: beat their slower windup with a fast thrust or jab
        const myFast = me.weapon.windup * 0.9 / me.profile.actionSpeedMul / (R.quick ?? 1) * (crowdedNow ? 1.5 : 1);
        if (oa.phase === 'windup' && myFast + 0.12 < remaining && d < myReach + 0.1 && !jammedNow && stam > 0.3) {
          options.push([{ type: 'stophit' }, P.stopBias + P.aggression * 0.9 + 0.2, `their windup is slow (${remaining.toFixed(2)}s) — stop-hit`]);
        }
      } else {
        // kicks/shoves/grabs: step back or strike first
        options.push([{ type: 'evade', dir: [mem.strafe * 0.5, -1] }, 0.7 + P.footwork * 0.3, `slip the ${oa.kind}`]);
        if (d < myReach && !jammedNow) options.push([{ type: 'stophit' }, P.aggression * 0.8, `hit them as they come in for the ${oa.kind}`]);
        options.push([{ type: 'block', g: [0, -0.3] }, 0.35 + (me.shield.radius > 0 ? 0.3 : 0), `brace for the ${oa.kind}`]);
      }
      const choice = rng.weighted(options.map(([o, u, why]) => [[o, why], Math.max(0.01, u) ** 3]));
      const [o, why] = choice;
      if (o.type === 'block') { out.guard = o.g; out.intent = 'block'; out.reason = why; out.move = [0, Math.min(0, fwd)]; }
      if (o.type === 'evade') { out.action = { kind: 'evade', dir: o.dir }; out.intent = 'evade'; out.reason = why; }
      if (o.type === 'slip') {
        // fire it ~0.1 s before contact; until then hold a guard as a hedge
        if (remaining > 0.14) {
          mem.pendingSlip = { at: t + remaining - 0.1, until: t + remaining + 0.3, dir: o.dir, g: o.g, seq: seqKey, why };
          out.guard = o.g; out.intent = 'slip'; out.reason = `${why} — waiting for it`;
        } else { out.action = { kind: 'slip', dir: o.dir }; out.intent = 'slip'; out.reason = why; }
      }
      if (o.type === 'roll') { out.action = { kind: 'roll', dir: o.dir }; out.intent = 'roll'; out.reason = why; }
      if (o.type === 'stophit') {
        const line = me.weapon.id === 'mace' || me.weapon.id === 'maul' ? { style: 'diag_r', height: 'high' } : { style: 'thrust', height: 'mid' };
        out.action = { kind: 'attack', ...line }; out.intent = 'stop-hit'; out.reason = why;
      }
      mem.blockHoldUntil = t + 0.45;
      mem.lastGuard = out.guard;
      return out;
    }
    // keep a block up while their strike is still live
    if (oppSwinging && t < (mem.blockHoldUntil ?? 0)) {
      out.guard = mem.lastGuard; out.intent = 'block'; out.move = [0, Math.min(0, fwd)];
      return out;
    }
    if (mem.handledOppSeq && !oa) mem.handledOppSeq = null;

    // --- 2. punish: counter window, or they're open
    // A long weapon with its power shove ready drives a foe who got inside straight back out to its range.
    const heave = R.cls === 'long' && me.heaveIn === 0 && d < R.crowded + 0.15 && me.stamina >= 40;
    if (heave && (jammedNow || me.counterOpen > 0 || oppVulnerable || rng.chance(0.35))) {
      out.action = { kind: 'shove', power: true }; out.intent = 'power shove';
      out.reason = `they got inside the ${me.weapon.name.toLowerCase()} — drive them off with the haft`; return out;
    }
    // too close to swing a long weapon: the opening is answered with the boot or the shield instead
    if (jammedNow && (me.counterOpen > 0 || oppVulnerable) && stam > 0.12) {
      out.action = { kind: me.shield.radius > 0 && rng.chance(0.5) ? 'bash' : rng.chance(0.6) ? 'kick' : 'shove' };
      out.intent = out.action.kind; out.reason = `opening, but too close for the ${me.weapon.name.toLowerCase()} — ${out.action.kind} instead`;
      return out;
    }
    // out of a roll: the next strike costs nothing and comes fast
    if (me.rollOpen > 0 && d < myReach + 0.3 && !jammedNow) {
      const { line } = bestLine(obs);
      out.action = { kind: 'attack', style: line.style, height: line.height };
      out.intent = 'roll strike'; out.reason = `rolled clear — free ${line.style} ${line.height} while they turn`;
      return out;
    }
    // broke the grappler off or stuffed their choke: they are stunned and cannot slip it, so go and land it
    if (me.punishReady > 0 && !jammedNow && d < myReach + 0.2 && stam > 0.05) {
      const { line } = bestLine(obs);
      out.action = { kind: 'attack', style: line.style, height: line.height };
      out.intent = 'punish'; out.reason = `the grappler is stunned — sure ${line.style} ${line.height} for double`;
      return out;
    }
    if (me.counterOpen > 0 && d < myReach + 0.25 && stam > 0.1) {
      const { line } = bestLine(obs);
      out.action = { kind: 'counter', style: line.style, height: line.height };
      out.intent = 'counter'; out.reason = `counter window ${me.counterOpen.toFixed(2)}s — ${line.style} ${line.height} at the open line`;
      return out;
    }
    if (oppVulnerable && d < myReach + P.punishReach && stam > 0.15) {
      const { line } = bestLine(obs);
      out.action = { kind: 'attack', style: line.style, height: line.height };
      out.intent = 'punish'; out.reason = `opponent ${opp.state === 'action' ? 'recovering' : opp.state} — ${line.style} ${line.height}`;
      return out;
    }

    // A raised shield tires the arm: rest it while recovering at a safe distance, otherwise keep it up.
    const restShield = me.shield.radius > 0 && mem.recovering && d > oppReach + 1.0 && !oppSwinging;
    if (restShield) out.shield = 'down';
    // --- 3. take the initiative (unless I'm winded: back off and breathe, with hysteresis)
    if (stam < P.recoverAt) mem.recovering = true;
    else if (stam > P.recoverUntil) mem.recovering = false;
    if (mem.recovering) {
      out.move = [mem.strafe * 0.7, d < oppReach + 0.6 ? -0.9 : 0];
      out.intent = 'recover'; out.reason = `stamina ${Math.round(stam * 100)}% — back off and breathe`;
      mem.lastGuard = out.guard;
      return out;
    }
    const think = t >= mem.nextThink;
    if (!think) { mem.lastGuard = out.guard; out.intent = retreating ? 'fall back' : kite ? 'keep range' : 'close in'; return out; }
    mem.nextThink = t + rng.range(0.12, 0.42) * (1.3 - P.aggression) * P.thinkMul;
    if (retreating) {
      out.intent = 'fall back'; out.reason = 'struck once — out of reach before the answer comes';
      mem.lastGuard = out.guard; return out;
    }

    const turtle = mem.oppBlocks >= 2 && mem.oppBlocks > (mem.oppAttacks * 0.8);
    const oppNearWall = obs.arena.oppWall < 1.4;
    // close quarters: grapple, shove, kick, bash
    // A long weapon crowded in close has to fight its way back out: kicks, shoves, bashes, a step back.
    // A short weapon is at home here and mostly just keeps stabbing (only grapplers still go for the clinch).
    const fightsInside = R.cls === 'short' || R.cls === 'flexible';
    const closeAt = R.cls === 'long' ? Math.max(P.closeRange, R.crowded) : fightsInside ? Math.min(P.closeRange, 0.8) : P.closeRange;
    if (heave && rng.chance(0.8)) {
      out.action = { kind: 'shove', power: true }; out.intent = 'power shove';
      out.reason = `they got inside the ${me.weapon.name.toLowerCase()} — drive them off with the haft`; return out;
    }
    if (d < closeAt && stam > 0.2) {
      const cb = P.close, longCramp = R.cls === 'long' ? (jammedNow ? 0.9 : 0.5) : 0;
      const mma = me.weapon.id === 'unarmed' && !(me.shield.radius > 0);   // MMA: the clinch and the leg kick are home
      const wname = me.weapon.name.toLowerCase();
      const opts = [
        [{ kind: 'shove' }, (cb.shove ?? 0) + 0.4 + longCramp + (oppNearWall ? 0.6 : 0) + (me.weapon.hands === 2 ? 0.3 : 0), oppNearWall ? 'shove them into the fence' : longCramp ? `shove them back out to ${wname} range` : 'make space'],
        [{ kind: 'grapple' }, (cb.grapple ?? 0) + P.grapple * (turtle ? 1.4 : 0.8) + (opp.staminaBucket !== 'fresh' ? 0.3 : 0) + (mma ? 0.7 : 0), turtle ? 'they turtle — grab them' : mma ? 'shoot for the takedown' : 'clinch up close'],
        [{ kind: 'kick' }, (cb.kick ?? 0) + 0.35 + longCramp + (opp.shield.radius > 0 ? 0.2 : 0) + (mma ? 0.6 : 0), longCramp ? `too close for the ${wname} — kick` : mma ? 'chop the lead leg' : 'kick to break their stance'],
        [{ kind: 'evade', dir: [mem.strafe * 0.4, -1] }, (cb.step ?? 0) + (R.cls === 'long' ? 0.6 + longCramp * 0.5 : R.cls === 'medium' ? 0.2 : -0.4), `too close for my ${wname} — step out`],
      ];
      if (me.shield.radius > 0) opts.push([{ kind: 'bash' }, (cb.bash ?? 0) + 0.55 + longCramp + (turtle ? 0.3 : 0), longCramp ? 'too close to swing — bash with the shield' : 'shield bash at close range']);
      const [a, why] = rng.weighted(opts.map(([a, u, why]) => [[a, why], Math.max(0.01, u) ** 2]));
      const chance = mma ? 0.5 + P.aggression * 0.2 : R.cls === 'long' && d < R.crowded ? 0.92 : fightsInside ? (P.closeChance + P.aggression * 0.3) * 0.4 : P.closeChance + P.aggression * 0.3;
      if (rng.chance(chance)) { out.action = a; out.intent = a.kind; out.reason = why; return out; }
      if (jammedNow) { out.move = [mem.strafe * 0.5, -1]; out.intent = 'back out'; out.reason = `no room to swing the ${wname}`; mem.lastGuard = out.guard; return out; }
    }

    // In range: up to the tip, and no closer than the weapon still works (short weapons work all the way in;
    // a long weapon crowded inside its range only rarely tries a haft-blow).
    const inRange = d < myReach + 0.05 && (fightsInside || d > mySweet - 0.45) && !jammedNow && (!crowdedNow || R.cls !== 'long' || rng.chance(0.15));
    if (inRange && stam > 0.25 + P.caution * 0.15) {
      const { line, score } = bestLine(obs);
      // Turtle-breaker from mid range: kick the shield or close for a grab
      if (turtle && d < 1.25 && rng.chance(0.35)) {
        out.action = { kind: opp.shield.radius > 0 && me.shield.radius > 0 ? 'bash' : 'kick' };
        out.intent = out.action.kind; out.reason = `opponent has stopped ${mem.oppBlocks} strikes — break the guard`;
        return out;
      }
      // Feint when they bite on windups
      if (rng.chance(Math.min(0.9, 1.3 * P.feintRate ** 1.5 * (0.3 + reactRate * 1.4))) && stam > 0.4) {
        const bait = { style: line.style, height: line.height };
        const real = oppositeLine(line);
        out.action = { kind: 'feint', ...bait, at: +rng.range(0.45, 0.7).toFixed(2), then: real };
        out.intent = 'feint';
        out.reason = `they react to ${Math.round(reactRate * 100)}% of windups — show ${bait.style} ${bait.height}, hit ${real.style} ${real.height}`;
        return out;
      }
      if (score > 0.25 + P.patience - P.aggression * 0.2 || rng.chance(Math.min(1, P.aggression * 0.5 * P.initiative))) {
        out.action = { kind: 'attack', style: line.style, height: line.height };
        out.intent = 'attack';
        out.reason = `${line.style} ${line.height}: guard coverage ${(coverage(obs, line) * 100) | 0}%, my success ${(lineStats(line.key) * 100) | 0}%`;
        return out;
      }
    }
    // Out of range: bait a whiff at the edge of their reach
    if (!inRange && d < oppReach + 0.25 && P.footwork > 0.5 && rng.chance(0.2)) {
      out.move = [mem.strafe, -0.6];
      out.intent = 'bait'; out.reason = 'dance at the edge of their reach';
    } else out.intent = kite ? 'keep range' : 'close in';
    mem.lastGuard = out.guard;
    return out;
  }

  return {
    name, personality: PERSONALITIES[personality] ? personality : 'duelist', kind: 'bot', identity,
    chooseLoadout,
    choosePotion,
    chooseSpells,
    // the post-round review's lessons: small, capped nudges to my temperament that carry into later rounds
    learn(review) {
      const L = review?.lessons ?? {};
      for (const [k, d] of Object.entries(L)) {
        if (typeof d !== 'number') continue;
        learned[k] = clamp((learned[k] ?? 0) + d, -0.3, 0.45);
        P[k] = (base[k] ?? 0) + learned[k];
      }
      reviews.push({ rating: review.rating, lessons: { ...L } });
    },
    learned: () => ({ ...learned }),
    reset() { resetMemory(); },
    decide,
    describeModel: () => ({ oppLines: mem.oppLines, myLines: mem.myLines, oppFeints: mem.oppFeints, oppReacted: mem.oppReacted, windupsWatched: mem.windupsWatched }),
  };
}
