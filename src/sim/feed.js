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
//         potion: { id, name, effect, color, blurb, by: 'engine'|'agent'|'forced', why, drunk, live, left } | null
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
import { WEAPONS, SHIELDS, ANCESTRIES, INSPIRATIONS, GEAR_BUDGET, classLabel, shieldClass, BLADES, ELEMENTS, SHIELD_MATS } from './catalog.js';
import { fighterView } from './world.js';
import { stanceCard } from './stances.js';
import { PERSONALITIES } from '../agents/reactive.js';
import { cornerColors } from './roster.js';
import { potionCard } from './potions.js';
import { weaponRange } from './catalog.js';
import { FLAGS } from './flags.js';
import { empireFor } from './empires.js';

export const FEED_VERSION = 1;
const r1 = (x) => Math.round(x * 10) / 10;

function staminaCost(match, side) {
  const f = match.world.fighters[side === 'red' ? 0 : 1];
  try { const c = +match.rules.actionCost(fighterView(f), { kind: 'attack', weapon: WEAPONS[f.loadout.weapon] }); return Number.isFinite(c) ? +c.toFixed(1) : null; } catch { return null; }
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
    adjusted: !!shades?.adjusted, flag: id.flag, flagName: FLAGS[id.flag]?.name ?? id.flag, picksBy: id.picksBy,
    empire: (({ id: eid, name, era } = {}) => eid ? { id: eid, name, era } : null)(empireFor(id.flag) ?? undefined) };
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

export function fighterFeed(color, side, match, snap, vanity, shades = null) {
  const lo = match.loadouts[side], w = WEAPONS[lo.weapon], sh = SHIELDS[lo.shield ?? 'none'];
  const mats = match.rules.describe().materials ?? {};
  const armor = Object.entries(lo.armor ?? {}).filter(([, mat]) => mat).map(([slot, mat]) => {
    const max = snap.armorMax?.[slot] ?? 0, cond = snap.armorCondition?.[slot] ?? 1;
    const cur = Math.round(max * cond);
    return { slot, material: mat, name: mats[mat]?.name ?? mat, cur, max, broken: cond <= 0 };
  });
  const sk = lo.skin ?? {};
  return {
    side: color, corner: side === 'red' ? 'south' : 'north', name: match.names[side], kind: match.kinds[side], fallbackFor: match.fallbackFor?.[side] ?? null,
    ai: aiFeed(match.identity?.[side], shades),
    style: styleFeed(match.styles?.[side], match.identity?.[side]),
    stance: lo.stance ? { id: lo.stance, name: stanceCard(lo.stance)?.name ?? lo.stance, blurb: stanceCard(lo.stance)?.blurb ?? '' } : null,
    ancestry: { id: lo.ancestry, name: ANCESTRIES[lo.ancestry]?.name ?? lo.ancestry },
    inspiration: { id: lo.inspiration, name: INSPIRATIONS[lo.inspiration]?.name ?? lo.inspiration, period: INSPIRATIONS[lo.inspiration]?.period ?? '' },
    weapon: { id: w.id, name: forgedName(lo, vanity?.weapon?.name ?? w.name), base: w.name, blade: lo.blade ?? 'steel', element: lo.element ?? 'none', burning: !!snap.burning, chilled: !!snap.chilled, class: classLabel(w.id), hands: w.hands, reach: +(w.reachArm + w.length).toFixed(2), takesShield: w.hands === 1, stamina: staminaCost(match, side), skin: sk.weapon ?? null, range: weaponRange(w.id).cls },
    shield: sh && sh.id !== 'none' ? { id: sh.id, name: vanity?.shield?.name ?? ((lo.shieldMat && lo.shieldMat !== 'wood' ? SHIELD_MATS[lo.shieldMat]?.name + '-faced ' : '') + sh.name.toLowerCase()).replace(/^./, (c) => c.toUpperCase()), facing: lo.shieldMat ?? 'wood', class: shieldClass(sh.id), raised: +snap.shieldRaise.toFixed(2), condition: +((snap.shieldBroken ? 0 : snap.shieldCondition ?? 1).toFixed(2)), broken: !!snap.shieldBroken, skin: sk.shield ?? null } : null,
    health: { cur: r1(snap.vitality), max: 100 }, stamina: { cur: r1(snap.stamina), max: r1(snap.staminaMax) },
    balance: +snap.balance.toFixed(2), state: snap.state,
    armor, gear: { cost: lo.cost ?? null, budget: GEAR_BUDGET },
    potion: match.potions?.[side] ? { ...potionCard(match.potions[side].id), by: match.potions[side].by, why: match.potions[side].why ?? '',
      drunk: !!snap.potion?.drunk, live: !!snap.potion?.live, left: snap.potion?.left ?? 0 } : null,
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
export function buildFeed({ series, match, phase, seq = 0, wallTime = 0, replay = null, vanity = {}, episode = null, banner = null, status = '', breakdown = null, realTime = null, map = null }) {
  const m = match ?? series.match, w = m.world, snaps = w.snapshot();
  const sideOf = (c) => (series ? series.simSide(c) : c);
  const idc = (c) => m.identity?.[sideOf(c)];
  const shades = idc('red') && idc('blue') ? cornerColors(idc('red').color, idc('blue').color) : {};
  const one = (c) => { const s = sideOf(c); return fighterFeed(c, s, m, snaps[s === 'red' ? 0 : 1], vanity[c], shades[c]); };
  return {
    v: FEED_VERSION, source: 'steel-duel', seq, wallTime, phase,
    title: m.sc.title, scenario: m.scenario, rulesId: m.rules.id,
    episode, banner, status, breakdown, realTime, map,
    series: series ? { rounds: series.rounds.map((r) => ({ n: r.n, winner: r.winner, reason: r.reason, time: r.time })), champion: series.champion, over: series.over } : null,
    round: { n: series?.n ?? 1, of: series?.bestOf ?? 1, toWin: series?.toWin ?? 1, wins: series ? { ...series.wins } : { red: 0, blue: 0 },
      practice: series?.mode === 'practice', swapped: !!series?.swapped },
    clock: { t: +Math.min(w.t, m.maxTime ?? m.sc.maxTime).toFixed(2), max: m.maxTime ?? m.sc.maxTime, tick: w.tick },
    winner: w.winner ? (series ? series.colorOf(w.winner) : w.winner) : null, reason: w.endReason ?? null, replay,
    fighters: { red: one('red'), blue: one('blue') },
  };
}
