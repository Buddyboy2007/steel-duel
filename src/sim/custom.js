// Matchups chosen in the menu (web/menu.html) or rolled by Auto mode, turned into a scenario the
// Match/Series code already understands. Pure: no DOM, so tests and the server can use it too.
//
// A corner is { ai, personality, gear: { weapon?, shield?, blade?, element?, armor?: { slot: material|null } } }; ai is a
// roster id (chatgpt, gemini, grok, claude, codex, ...) and names the fighter.
// Any gear left out is the fighter's own pick (the fair default). Gear that is set is a TEST
// PRESET: it is forced, recorded as forced in the picks, and labelled that way on screen.
import { WEAPONS, SHIELDS, SHIELD_MATS, BLADES, ELEMENTS, RANGED, ANCESTRIES } from './catalog.js';
import { PERSONALITIES } from '../agents/reactive.js';
import { makeRng } from './rng.js';
import { ROSTER, ROSTER_BY_ID, identityOf } from './roster.js';

// Fighters are named after AI models from the roster (src/sim/roster.js). Each carries that AI's
// colour, flag and stance picks; picks an AI has not submitted are stand-ins and say so.
// The fight engine (src/agents/reactive.js) pilots every fighter; the intro card says that.
export const AI_IDS = ROSTER.map((r) => r.id);

const GEAR_KEYS = ['weapon', 'shield', 'shieldMat', 'blade', 'element', 'ranged', 'spell', 'ancestry', 'armor'];
const SLOTS = ['head', 'torso', 'legs'];

// Clean one corner: unknown ids are dropped (the fighter picks instead), and the hand rule is applied
// up front so a preset can never ask for a shield beside a two-hander.
export function cleanCorner(c = {}, fallbackAi = 'claude') {
  const ai = ROSTER_BY_ID[c.ai] ? c.ai : ROSTER_BY_ID[fallbackAi] ? fallbackAi : 'claude';
  // a style left out is the AI's own style pick when it made one, else the duelist
  const own = identityOf(ai).style;
  const personality = PERSONALITIES[c.personality] ? c.personality : PERSONALITIES[own] ? own : 'duelist';
  const name = ROSTER_BY_ID[ai].name;
  const gear = {};
  const g = c.gear ?? {};
  if (WEAPONS[g.weapon]) gear.weapon = g.weapon;
  if (SHIELDS[g.shield]) gear.shield = g.shield;
  if (gear.weapon && WEAPONS[gear.weapon].hands === 2) gear.shield = 'none';
  if (gear.shield !== 'none' && SHIELD_MATS[g.shieldMat]) gear.shieldMat = g.shieldMat;
  if (BLADES[g.blade] && (!gear.weapon || !BLADES[g.blade].edgedOnly || WEAPONS[gear.weapon].damage?.cut || WEAPONS[gear.weapon].damage?.pierce)) gear.blade = g.blade;
  if (ELEMENTS[g.element]) gear.element = g.element;
  // a shield OR a ranged weapon: picking a bow, crossbow or revolver (and no shield) leaves the off hand bare
  if (RANGED[g.ranged] && !RANGED[g.ranged].magic) { gear.ranged = g.ranged; if (!SHIELDS[g.shield]) gear.shield = 'none'; }
  const spell = RANGED[g.spell]?.magic ? g.spell : RANGED[g.ranged]?.magic ? g.ranged : null;
  if (spell) gear.spell = spell;
  if (ANCESTRIES[g.ancestry]) gear.ancestry = g.ancestry;   // frame size: a test preset like the rest
  if (g.armor && typeof g.armor === 'object') {
    const armor = {};
    for (const slot of SLOTS) if (slot in g.armor) armor[slot] = g.armor[slot] || null;
    if (Object.keys(armor).length) gear.armor = armor;
  }
  return { ai, name, personality, gear };
}

// Archetype kits: one-click test presets in the menu, one per classic arena fighting style. Original designs; any AI
// can wear any of them (the fighter keeps its AI's name, colour and flag, so the website stays AI names only).
const A = (head, torso, legs) => ({ head, torso, legs });
export const ARCHETYPES = {
  bulwark:   { name: 'Netherite bulwark', blurb: 'longsword and the toughest Netherite tower shield', gear: { weapon: 'sword', shield: 'tower', shieldMat: 'netherite', blade: 'steel', armor: A('iron', 'iron', 'iron') } },
  kiteguard: { name: 'Kite guard', blurb: 'battle axe and steel kite shield', gear: { weapon: 'axe', shield: 'kite', shieldMat: 'steel', blade: 'steel', armor: A('iron', 'iron', 'iron') } },
  wall:      { name: 'Pavise sentinel', blurb: 'mace and an iron pavise', gear: { weapon: 'mace', shield: 'pavise', shieldMat: 'iron', blade: 'iron', armor: A('bronze', 'bronze', 'bronze') } },
  bastion:   { name: 'Bastion knight',     blurb: 'longsword and heater shield, full iron',        gear: { weapon: 'sword', shield: 'heater', blade: 'steel', armor: A('iron', 'iron', 'iron') } },
  hearth:    { name: 'Hearth-axe warden',  blurb: 'bearded axe and round shield, full bronze',  gear: { weapon: 'axe', shield: 'round', blade: 'iron', armor: A('bronze', 'bronze', 'bronze') } },
  reaper:    { name: 'Gravefield reaper',  blurb: 'great scythe, bone edge, ragged hide',           gear: { weapon: 'scythe', shield: 'none', blade: 'bone', element: 'venom', armor: A('leather', 'leather', null) } },
  colossus:  { name: 'Ironclad colossus',  blurb: 'two-handed greatblade, mithril plate',           gear: { weapon: 'greatsword', shield: 'none', blade: 'mithril', armor: A('mithril', 'mithril', 'mithril') } },
  brawler:   { name: 'Pit brawler',        blurb: 'iron knuckles, bare-chested',                    gear: { weapon: 'knuckles', shield: 'none', blade: 'iron', armor: A(null, null, 'leather') } },
  sorcerer:  { name: 'Ashen sorcerer',     blurb: 'staff and fireball, robes only',                 gear: { weapon: 'staff', shield: 'none', spell: 'fireball', element: 'fire', armor: A(null, 'leather', null) } },
  phalanx:   { name: 'Phalanx hoplite',    blurb: 'spear and tower shield, bronze',                 gear: { weapon: 'spear', shield: 'tower', blade: 'bronze', armor: A('bronze', 'bronze', 'bronze') } },
  corsair:   { name: 'Saltwind corsair',   blurb: 'cutlass and buckler, light hide',                gear: { weapon: 'cutlass', shield: 'buckler', blade: 'steel', armor: A(null, 'leather', 'leather') } },
  nightlash: { name: 'Night-hunter',       blurb: 'barbed lash and holy flask, long hunting coat',  gear: { weapon: 'whip', shield: 'none', spell: 'holy', blade: 'steel', armor: A(null, 'leather', 'leather') } },
  gravewarden:{ name: 'Gravewarden',       blurb: 'iron chain-lash and buckler, studded iron',      gear: { weapon: 'chainwhip', shield: 'buckler', blade: 'iron', armor: A('iron', 'iron', 'iron') } },
  penitent:  { name: 'Penitent flailer',   blurb: 'spiked flail and heater shield, iron',           gear: { weapon: 'flail', shield: 'heater', blade: 'iron', armor: A('iron', 'iron', 'iron') } },
};

export function scenarioFrom({ red, blue, title, maxTime = 600 } = {}) {
  const r = cleanCorner(red, 'claude'), b = cleanCorner(blue, 'chatgpt');
  if (b.name === r.name) b.name = `${b.name} II`;   // a mirror match still tells the corners apart
  const corner = (c) => {
    const identity = { ...identityOf(c.ai), name: c.name };
    return { name: c.name, ai: c.ai, identity, kind: 'bot', personality: c.personality, constraints: { force: c.gear } };
  };
  const forced = (c) => GEAR_KEYS.some((k) => k in c.gear);
  return {
    title: title || `${r.name} vs ${b.name}${forced(r) || forced(b) ? ' · test preset' : ''}`,
    maxTime, custom: true,
    red: corner(r), blue: corner(b),
  };
}

// An AI that sent (or, for Claude, made) its own style pick fights in it; the rest get the roll.
const ownStyle = (ai, rolled) => { const id = identityOf(ai); return id.style && id.picksBy !== 'stand-in' && PERSONALITIES[id.style] ? id.style : rolled; };

// Auto mode: two different AIs, random temperaments, no presets: both pick their own gear.
export function randomMatchup(seed) {
  const rng = makeRng(seed >>> 0);
  const pick = rng.pick;
  const pers = Object.keys(PERSONALITIES);
  const a1 = pick(AI_IDS);
  let a2 = pick(AI_IDS); while (a2 === a1) a2 = pick(AI_IDS);
  return {
    red: { ai: a1, personality: ownStyle(a1, pick(pers)), gear: {} },
    blue: { ai: a2, personality: ownStyle(a2, pick(pers)), gear: {} },
  };
}

// URL form used by the menu → game hand-off: ?red=<json>&blue=<json>. Short and readable on purpose.
export function cornersFromParams(q) {
  const parse = (k) => { try { return q.get(k) ? JSON.parse(q.get(k)) : null; } catch { return null; } };
  const red = parse('red'), blue = parse('blue');
  return red && blue ? { red, blue } : null;
}
