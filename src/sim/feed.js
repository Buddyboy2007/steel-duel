import { COUNTRIES } from './countries.js';
// The live state feed: one read-only JSON document describing everything an overlay may show.
// The game builds it from the running sim; overlays only ever read it. Pure function, no I/O.
//
//   FEED_VERSION 1. Fields never change meaning inside a version; new fields may appear.
//
//   { v, source, seq, phase, title, scenario, rulesId, episode: { title, subtitle } | null, map: { id, name } | null (cosmetic),
//     round: { n, of, toWin, wins: {red, blue}, practice, swapped },
//     clock: { t, max, tick }, winner, reason, replay: { active, label } | null,
//     fighters: { red|blue: { side, name, kind: 'bot'|'model'|'fallback', fallbackFor,
//         ai: { id, name, maker, color, main, hi, adjusted, flag, flagName, picksBy: 'self'|'submitted'|'stand-in',
//               empire: { id, name, era } | null  (historic empire that held land in the flag's country; cosmetic) } | null,
//         stance: { id, name, blurb } | null,
//         style: { id, name, blurb, own } | null   (how the fight engine pilots it; own = the AI's own pick),
//         ancestry: {id,name}, inspiration: {id,name,period},
//         weapon: { id, name, class, hands, reach, takesShield },
//         shield: { id, name, facing, class, raised, condition 0..1, broken } | null,
//         health: { cur, max }, stamina: { cur, max }, balance, state,
//         armor: [ { slot, material, name, cur, max, broken } ], gear: { cost, budget },
//         potion: { id, name, effect, color, blurb, by: 'engine'|'agent'|'forced', why, drunk, live, left } | null  (headline flask)
//         flasks: [{ id, name, effect, color, blurb, drunk, live, left }]  (the whole belt)
//             (this round's flask; by 'engine' = the Steel Duel fight engine's pilot picked it, not the AI model),
//         weapon.range: 'short'|'medium'|'long',
//         corner: 'south'|'north', decision: { intent, reason } | null,
//         decisions: [ { t, intent, reason, action } ]   (newest last, at most 6),
//         input: { move:[x,z], guard:[x,y], shield:'up'|'down', action } | null,
//         replies: { asked, ok, invalid, timeout, lastMs, medianMs, longestMs, recentMs: [..36] },
//         limits: { decisionHz, perceptionDelayMs } } } }
//
//   fighters are keyed by competitor colour: red is always the first agent and sits on the left of the
//   overlay, even in rounds where the two swap corners in the arena.
//
// `seq` rises by one per published document and `wallTime` is stamped by the publisher; an overlay that
// stops receiving new documents must say so rather than keep showing the last numbers.
import { WEAPONS, SHIELDS, ANCESTRIES, INSPIRATIONS, GEAR_BUDGET, classLabel, shieldClass, BLADES, ELEMENTS, SHIELD_MATS, RANGED, shieldDurability } from './catalog.js';
import { fighterView } from './world.js';
import { stanceCard } from './stances.js';
import { kitCard } from './kit-guards.js';
import { PERSONALITIES } from '../agents/reactive.js';
import { cornerColors } from './roster.js';
import { potionCard } from './potions.js';
import { weaponRange, bladeOf, damageTypeFor } from './catalog.js';
import { FLAGS } from './flags.js';
import { skillBars } from './skills.js';
import { empireForIdentity } from './empires.js';

export const FEED_VERSION = 1;
const r1 = (x) => Math.round(x * 10) / 10;

function staminaCost(match, side) {
  const f = match.world.fighters[side === 'red' ? 0 : 1];
  try { const c = +match.rules.actionCost(fighterView(f), { kind: 'attack', weapon: WEAPONS[f.loadout.weapon] }); return Number.isFinite(c) ? +c.toFixed(1) : null; } catch { return null; }
}
// A comparable weapon stat: same 8 m/s, bare torso, no counter or fighter bonus.
function baseWeaponHit(rules, weapon, blade) {
  const forged=bladeOf(weapon,blade), damageType=damageTypeFor(weapon,'swing');
  return r1(rules.resolveImpact({ kind:'weapon', weapon:forged, speed:8, zone:'torso', damageType, blockedBy:'none',
    defender:{ stamina:100, profile:{poise:0}, loadout:{armor:{}}, armorCondition:{} },
  }).vitalityDamage);
}
// Cache the latest actual weapon contact per side as events append. Never scan the round on every frame.
const hitCache=new WeakMap();
function lastWeaponHit(world,side) {
  const events=world.events;
  let scan=hitCache.get(events);
  if(!scan || scan.cursor>events.length){scan={cursor:0,recent:{}};hitCache.set(events,scan);}
  while(scan.cursor<events.length){
    const e=events[scan.cursor++];
    if(e.type==='hit' && Number.isFinite(e.damage)) scan.recent[e.who]={damage:e.damage, armor:!!e.held};
  }
  return scan.recent[side] ?? null;
}
const r2 = (x) => Math.round(x * 100) / 100;
function replyFeed(R) {
  if (!R) return null;
  const sorted = [...R.ms].sort((a, b) => a - b);
  const median = sorted.length ? sorted[sorted.length >> 1] : 0;
  return { asked: R.asked, ok: R.ok, invalid: R.invalid, timeout: R.timeout, lastMs: r2(R.lastMs), medianMs: r2(median), longestMs: r2(R.longest), recentMs: R.ms.map(r2) };
}

// The identity block: the AI's own colour pick, the shades the overlay uses (blue is lightened or
// darkened when both corners picked nearly the same colour; `adjusted` says so), and its flag.
function aiFeed(id, shades) {
  if (!id) return null;
  return { id: id.ai, name: id.name, maker: id.maker, color: id.color, main: shades?.main ?? id.color, hi: shades?.hi ?? id.color,
    adjusted: !!shades?.adjusted, flag: id.flag, flagName: COUNTRIES[id.flag]?.name ?? FLAGS[id.flag]?.name ?? id.flag, countryFact: id.characterId ? COUNTRIES[id.flag]?.fact : null, picksBy: id.picksBy,
    empire: (({ id: eid, name, era } = {}) => eid ? { id: eid, name, era } : null)(empireForIdentity(id) ?? undefined) };
}

function styleFeed(id, identity) {
  const p = id && PERSONALITIES[id];
  return p ? { id, name: p.name, blurb: p.blurb, own: !!identity?.style && identity.style === id && identity.picksBy !== 'stand-in' } : null;
}

// "Flaming ruby cutlass": the enchantment, then the metal (plain steel and bare fists say nothing), then the weapon
function forgedName(lo, base) {
  const parts = [];
  if (lo.element && lo.element !== 'none') parts.push(ELEMENTS[lo.element]?.name ?? lo.element);
  if (lo.weapon !== 'unarmed' && lo.blade && lo.blade !== 'steel') parts.push(BLADES[lo.blade]?.name ?? lo.blade);
  if (!parts.length) return base;
  return `${parts.join(' ')} ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
}

// This is a description of actual selection metadata, not dialogue or hidden model reasoning.
export function loadoutNotes(match, side) {
  const p = match.picks?.[side] ?? {}, force = match.sc?.[side]?.constraints?.force ?? {};
  const forced = new Set(p.forced ?? Object.keys(force));
  const forcedSlots = forced.has('armor') ? Object.keys(force.armor ?? {}) : [];
  const slots = Object.keys(match.loadouts?.[side]?.armor ?? {});
  const by = match.kinds?.[side] === 'model' ? 'agent' : 'engine';
  const read = (entry) => typeof entry === 'string' ? entry.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  const note = (text) => ({ by, text });
  const forceNote = (text) => ({ by: 'forced', text });
  const armor = read(p.armorReason);
  const oldSet = !armor && by === 'engine' ? slots.map((slot) => read(p[slot]))
    .map((line) => line.match(/^[^:]+: (.*?) \(scored /)?.[1]).find(Boolean) : null;
  const materialNotes = forcedSlots.length ? `Preset locks ${forcedSlots.join(', ')}.` : '';
  return {
    weapon: forced.has('weapon') ? forceNote('Weapon locked by the match preset.')
      : note(read(p.weaponReason) || read(p.weapon) || (by === 'agent' ? 'No weapon reason submitted.' : 'No weapon reason was recorded for this match.')),
    armor: forced.has('armor') && (!slots.length || forcedSlots.length >= slots.length)
      ? forceNote('Armor slots locked by the match preset.')
      : note([armor || (oldSet ? `The engine’s recorded result: ${oldSet}.` : by === 'agent' ? 'No armor reason submitted.' : 'No armor reason was recorded for this match.'), materialNotes].filter(Boolean).join(' ')),
  };
}

export function fighterFeed(color, side, match, snap, vanity, shades = null, showLoadoutNotes = false) {
  const lo = match.loadouts[side], w = WEAPONS[lo.weapon], sh = SHIELDS[lo.shield ?? 'none'];
  const mats = match.rules.describe().materials ?? {};
  const armor = Object.entries(lo.armor ?? {}).filter(([, mat]) => mat).map(([slot, mat]) => {
    const max = snap.armorMax?.[slot] ?? 0, cond = snap.armorCondition?.[slot] ?? 1;
    const cur = Math.round(max * cond);
    return { slot, material: mat, name: mats[mat]?.name ?? mat, cur, max, broken: cond <= 0 };
  });
  const sk = lo.skin ?? {};
  const wearVersion = match.options?.shieldWearVersion ?? 1;
  const wearMax = sh?.id && sh.id !== 'none' ? shieldDurability(sh.id, lo.shieldMat, wearVersion) : Infinity;
  const shieldWearRatio = Number.isFinite(wearMax) ? +(wearMax / shieldDurability(sh.id, 'wood', wearVersion)).toFixed(2) : null;
  return {
    side: color, corner: side === 'red' ? 'south' : 'north', name: match.names[side], kind: match.kinds[side], fallbackFor: match.fallbackFor?.[side] ?? null,
    ai: aiFeed(match.identity?.[side], shades),
    style: styleFeed(match.styles?.[side], match.identity?.[side]),
    // the four skill bars: the style's numbers plus what this AI has grown over past matches (skills.js)
    skills: match.styles?.[side] && match.identity?.[side]?.ai ? skillBars(match.identity[side].ai, match.styles[side]) : null,
    stance: match.options?.kitStances ? kitCard(lo) : lo.stance ? { id: lo.stance, name: stanceCard(lo.stance)?.name ?? lo.stance, blurb: stanceCard(lo.stance)?.blurb ?? '' } : null,
    spellbook: match.spells?.[side] ? {
      spells: match.spells[side].ids.map((id) => ({ id, name: RANGED[id]?.name ?? id })),
      by: match.spells[side].by, why: match.spells[side].why ?? '',
    } : null,
    ancestry: { id: lo.ancestry, name: ANCESTRIES[lo.ancestry]?.name ?? lo.ancestry },
    inspiration: { id: lo.inspiration, name: INSPIRATIONS[lo.inspiration]?.name ?? lo.inspiration, period: INSPIRATIONS[lo.inspiration]?.period ?? '' },
    weapon: { id: w.id, name: forgedName(lo, vanity?.weapon?.name ?? w.name), base: w.name, blade: lo.blade ?? 'steel', element: lo.element ?? 'none', burning: !!snap.burning, chilled: !!snap.chilled, class: classLabel(w.id), hands: w.hands, reach: +(w.reachArm + w.length).toFixed(2), takesShield: w.hands === 1, stamina: staminaCost(match, side), skin: sk.weapon ?? null, range: weaponRange(w.id, match.options?.flexibleLashes).cls, baseHit: baseWeaponHit(match.rules,w,lo.blade), lastHit: lastWeaponHit(match.world,side) },
    shield: sh && sh.id !== 'none' ? { id: sh.id, name: vanity?.shield?.name ?? ((lo.shieldMat && lo.shieldMat !== 'wood' ? SHIELD_MATS[lo.shieldMat]?.name + '-faced ' : '') + sh.name.toLowerCase()).replace(/^./, (c) => c.toUpperCase()), facing: lo.shieldMat ?? 'wood', wearVsWood: shieldWearRatio, unbreakable: wearMax === Infinity, class: shieldClass(sh.id), raised: +snap.shieldRaise.toFixed(2), condition: +((snap.shieldBroken ? 0 : snap.shieldCondition ?? 1).toFixed(2)), broken: !!snap.shieldBroken, skin: sk.shield ?? null } : null,
    health: { cur: r1(snap.vitality), max: 100 }, stamina: { cur: r1(snap.stamina), max: r1(snap.staminaMax) },
    balance: +snap.balance.toFixed(2), state: snap.state,
    armor, gear: { cost: lo.cost ?? null, budget: GEAR_BUDGET, notes: showLoadoutNotes ? loadoutNotes(match, side) : null },
    potion: match.potions?.[side] ? { ...potionCard(snap.potion?.id ?? match.potions[side].id), by: match.potions[side].by, why: match.potions[side].why ?? '',
      drunk: !!snap.potion?.drunk, live: !!snap.potion?.live, left: snap.potion?.left ?? 0 } : null,
    flasks: (snap.flasks ?? []).map((p) => ({ ...potionCard(p.id), drunk: p.drunk, live: p.live, left: p.left })),
    decision: match.agentNow?.[side]?.intent ? { intent: match.agentNow[side].intent, reason: match.agentNow[side].reason ?? '' } : null,
    input: match.held?.[side] ? { move: match.held[side].move, guard: match.held[side].guard, shield: match.held[side].shield, action: match.held[side].action?.kind ?? null } : null,
    replies: replyFeed(match.replies?.[side]),
    limits: { decisionHz: 10, perceptionDelayMs: 117 },
    decisions: (match.decisions ?? []).filter((d) => d.who === side).slice(-6).map((d) => ({ t: d.t, intent: d.intent, reason: d.reason, action: d.action ? d.action.kind + (d.action.style ? ':' + d.action.style : '') : null })),
  };
}

// phase: 'gear' | 'versus' | 'countdown' | 'fight' | 'roundend' | 'winner' | 'replay'
// phase also: 'intro' | 'explain' | 'practice'
// banner: big centre text ('3', 'FIGHT', 'ROUND 2') or null; status: one line for the bottom bar;
// breakdown: { title, text, speed } while a key moment is frozen or slowed for explanation; realTime: seconds
// of real time since the round started (shows how long the models took, which the game clock hides).
export function buildFeed({ series, match, phase, seq = 0, wallTime = 0, replay = null, vanity = {}, episode = null, banner = null, status = '', breakdown = null, realTime = null, map = null, memory = null }) {
  const m = match ?? series.match, w = m.world, snaps = w.snapshot();
  const sideOf = (c) => (series ? series.simSide(c) : c);
  const idc = (c) => m.identity?.[sideOf(c)];
  const shades = idc('red') && idc('blue') ? cornerColors(idc('red').color, idc('blue').color) : {};
  const one = (c) => { const s = sideOf(c); return fighterFeed(c, s, m, snaps[s === 'red' ? 0 : 1], vanity[c], shades[c], phase === 'gear'); };
  return {
    v: FEED_VERSION, source: 'steel-duel', seq, wallTime, phase,
    title: m.sc.title, scenario: m.scenario, rulesId: m.rules.id,
    episode, banner, status, breakdown, realTime, map,
    learning: phase === 'roundend' || phase === 'winner' ? {
      reviews: series?.rounds?.at(-1)?.reviews ?? null,
      memory: phase === 'winner' ? memory : null,
    } : null,
    series: series ? { rounds: series.rounds.map((r) => ({ n: r.n, winner: r.winner, reason: r.reason, time: r.time })), champion: series.champion, over: series.over } : null,
    round: { n: series?.n ?? 1, of: series?.bestOf ?? 1, toWin: series?.toWin ?? 1, wins: series ? { ...series.wins } : { red: 0, blue: 0 },
      practice: series?.mode === 'practice', swapped: !!series?.swapped },
    clock: { t: +Math.min(w.t, m.maxTime ?? m.sc.maxTime).toFixed(2), max: m.maxTime ?? m.sc.maxTime, tick: w.tick },
    winner: w.winner ? (series ? series.colorOf(w.winner) : w.winner) : null, reason: w.endReason ?? null, replay,
    fighters: { red: one('red'), blue: one('blue') },
  };
}
