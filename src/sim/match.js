// Match runner: sets up a duel from a seed + scenario, asks each agent for a loadout,
// steps the world, and records everything a replay needs (control stream, agent
// decisions, engine events, final hash). A replay re-runs the sim from the recorded
// controls, so it reproduces the fight even for agents that are not deterministic.
import { SHIELD_WEAR_REFORGED } from './catalog.js';
import { kitCard } from './kit-guards.js';
import { World, DT, quantizeControl } from './world.js';
import { buildObservation } from './observe.js';
import { childSeed } from './rng.js';
import { WEAPONS, SHIELDS, ANCESTRIES, INSPIRATIONS, GEAR_BUDGET, validateLoadout, normalizeLoadout, loadoutCost } from './catalog.js';
import { createReactiveAgent } from '../agents/reactive.js';
import { buildFor } from './builds.js';
import { identityOf } from './roster.js';
import { POTIONS, POTION_IDS, FLASKS, potionCard } from './potions.js';
import { RANGED, SPELL, SPELL_IDS } from './catalog.js';
import { growthFor } from './skills.js';

export const REPLAY_FORMAT = 'steel-duel-replay';
export const REPLAY_VERSION = 11;  // 11: spell impact tier 2; earlier recordings keep their original settings
                                   // 6: weapon range (crowding, jamming, short-weapon speed) + one potion per corner per round
// Agents see the world and update their intentions on this slower clock (10 Hz); the 60 Hz physics never waits for them.
export const DECISION_TICKS = 6;
export const DEFAULT_SCENARIO = 'hatchet_vs_polearm';

// A scenario may FORCE parts of a loadout for testing (constraints.force). The agent still picks
// everything else (ancestry, inspiration, remaining armor) within the shared gear budget.
export const SCENARIOS = {
  hatchet_vs_polearm: {
    title: 'Hatchet & Round Shield vs Halberd',
    maxTime: 600,
    red: { name: 'Claude', ai: 'claude', kind: 'bot', personality: 'duelist', constraints: { force: { weapon: 'hatchet', shield: 'round', armor: { head: 'iron' } } } },
    blue: { name: 'Grok', ai: 'grok', kind: 'bot', personality: 'bruiser', constraints: { force: { weapon: 'halberd', shield: 'none' } } },
  },
  lash_knights: {
    title: 'Knight of Blood vs Knight Dallios',
    maxTime: 600,
    red: { name: 'Knight of Blood', kind: 'bot', personality: 'duelist', constraints: { force: { weapon: 'whip', shield: 'tower' } } },
    blue: { name: 'Knight Dallios', kind: 'bot', personality: 'fencer', constraints: { force: { weapon: 'chainwhip', shield: 'tower' } } },
  },
  sword_vs_mace: {
    title: 'Sword vs Mace',
    maxTime: 600,
    red: { name: 'ChatGPT', ai: 'chatgpt', kind: 'bot', personality: 'fencer', constraints: { force: { weapon: 'sword' } } },
    blue: { name: 'Gemini', ai: 'gemini', kind: 'bot', personality: 'bruiser', constraints: { force: { weapon: 'mace' } } },
  },
};

// A scenario built at run time (menu picks, Auto mode). It travels inside every replay as scenarioDef,
// so a saved custom match replays on any machine without the menu that made it.
export function registerScenario(id, def) {
  if (!/^custom-[a-z0-9-]+$/.test(id)) throw new Error(`custom scenario ids look like custom-<name>, got ${id}`);
  SCENARIOS[id] = def;
  return id;
}

// A corner's AI identity: the one the scenario recorded (custom matchups resolve it when they are
// built), else looked up from the active picks by its roster id.
export function cornerIdentity(c) {
  if (c.identity) return { ...c.identity };
  return c.ai ? { ...identityOf(c.ai), name: c.name ?? identityOf(c.ai).name } : null;
}

export function makeAgents(seed, scenario) {
  const sc = SCENARIOS[scenario];
  return {
    red: createReactiveAgent({ seed: childSeed(seed, 'red-agent'), name: sc.red.name, personality: sc.red.personality, identity: cornerIdentity(sc.red), build: sc.customCharacters ? null : buildFor(sc.red.ai), growth: sc.customCharacters ? null : growthFor(sc.red.ai) }),
    blue: createReactiveAgent({ seed: childSeed(seed, 'blue-agent'), name: sc.blue.name, personality: sc.blue.personality, identity: cornerIdentity(sc.blue), build: sc.customCharacters ? null : buildFor(sc.blue.ai), growth: sc.customCharacters ? null : growthFor(sc.blue.ai) }),
  };
}

export class Match {
  // replay: a parsed replay object to play back instead of asking agents.
  // loadouts: reuse an earlier round's gear instead of asking the agents again (rounds keep their picks).
  // options: engine switches that change the rules of the fight; recorded in the replay.
  constructor({ seed = 7, scenario = DEFAULT_SCENARIO, rules, agents, replay, loadouts: fixed, picks: fixedPicks, options, maxTime, round = 1, potions: fixedPotions } = {}) {
    if (!rules) throw new Error('Match needs a rules object');
    this.rules = rules;
    if (replay) {
      if (replay.format !== REPLAY_FORMAT) throw new Error('not a steel-duel replay');
      seed = replay.seed; scenario = replay.scenario;
      if (!SCENARIOS[scenario] && replay.scenarioDef) registerScenario(scenario, replay.scenarioDef);
    }
    const sc = SCENARIOS[scenario];
    if (!sc) throw new Error(`unknown scenario ${scenario}`);
    this.seed = seed >>> 0; this.scenario = scenario; this.sc = sc;
    this.maxTime = maxTime ?? sc.maxTime;       // practice rounds are shorter than scored ones
    this.maxTicks = Math.round(this.maxTime / DT);
    this.replaySource = replay ?? null;
    this.options = { shieldBreak: true, impactBalance: replay ? false : 2, shieldWearVersion: replay ? 1 : SHIELD_WEAR_REFORGED, flexibleLashes: !replay, kitStances: !replay, weaponArcs: replay ? false : 'lash', ...(replay ? replay.options : options) };
    this.agents = replay ? null : (agents ?? makeAgents(this.seed, scenario));
    this.names = replay ? replay.names : { red: this.agents.red.name, blue: this.agents.blue.name };
    // Who is really playing: a built-in bot or an external model. Fallbacks are labelled, never passed off as a model.
    // A stand-in is never shown under the model's name: agent.fallbackFor = 'Model Name' makes it kind 'fallback'.
    const kindOf = (a) => (a.fallbackFor ? 'fallback' : (this.sc.customCharacters ? 'custom' : a.kind ?? 'bot'));
    this.kinds = replay ? replay.kinds : { red: kindOf(this.agents.red), blue: kindOf(this.agents.blue) };
    this.fallbackFor = replay ? replay.fallbackFor ?? {} : { red: this.agents.red.fallbackFor ?? null, blue: this.agents.blue.fallbackFor ?? null };
    // Which AI each corner is named for, and that AI's colour/flag/stance picks (null for an unnamed agent).
    this.identity = replay ? replay.identity ?? { red: null, blue: null } : { red: this.agents.red.identity ?? null, blue: this.agents.blue.identity ?? null };

    // Which fighting style the fight engine flew each corner in (reactive.js PERSONALITIES).
    this.styles = replay ? replay.styles ?? { red: null, blue: null } : { red: this.agents.red.personality ?? null, blue: this.agents.blue.personality ?? null };

    let loadouts, picks = {};
    if (replay) loadouts = replay.loadouts;
    else if (fixed) {
      loadouts = fixed; picks = fixedPicks ?? {};
      const desc = rules.describe();
      for (const side of ['red', 'blue']) this.agents[side].reset({ side, seed: this.seed, rules: desc, decisionTicks: DECISION_TICKS });
    } else {
      const desc = rules.describe();
      const catalog = { weapons: WEAPONS, shields: SHIELDS, ancestries: ANCESTRIES, inspirations: INSPIRATIONS };
      loadouts = {};
      for (const side of ['red', 'blue']) {
        const other = side === 'red' ? 'blue' : 'red';
        const requested = sc[side].constraints?.force ?? {};
        // Older presets can specify different pieces; use the chest material first and retain bare slots.
        const presetArmor = requested.armor;
        const set = presetArmor?.torso ?? Object.values(presetArmor ?? {}).find(Boolean);
        const force = !set ? requested : { ...requested, armor: Object.fromEntries(
          Object.entries(presetArmor).map(([slot, mat]) => [slot, mat ? set : null])) };
        const ctx = { side, constraints: { force }, opponent: { force: sc[other].constraints?.force ?? {} }, rules: desc, catalog, budget: GEAR_BUDGET, decisionTicks: DECISION_TICKS,
          automaticStances: this.options.kitStances, prefs: { stance: this.options.kitStances ? null : (this.identity[side]?.stance ?? null) } };   // the corner's own stance pick, if it made one
        const raw = this.agents[side].chooseLoadout(ctx);
        const { _why, skin: _skin, ...lo0 } = raw;
        // forced test presets override the agent's pick; armor merges per slot
        const lo = { ...lo0, ...Object.fromEntries(Object.entries(force).filter(([k, value]) => k !== 'armor' && value !== undefined)), armor: { ...(lo0.armor ?? {}), ...(force.armor ?? {}) } };
        // Also enforce the set on kits submitted by a non-engine agent; saved replays bypass this branch.
        const chosenSet = set ?? lo.armor.torso ?? Object.values(lo.armor).find(Boolean);
        if (chosenSet) for (const slot of Object.keys(lo.armor)) if (lo.armor[slot]) lo.armor[slot] = chosenSet;
        picks[side] = { ...(_why ?? {}), forced: Object.keys(force), skin: raw.skin ?? null };   // skin: display only, see vanity.js
        // The two corners never share an empire or a race: blue steps off red's pick if they collide.
        if (!sc.customCharacters && side === 'blue' && loadouts.red) {
          if (lo.ancestry === loadouts.red.ancestry) lo.ancestry = Object.keys(ANCESTRIES).find((k) => k !== loadouts.red.ancestry);
          if (lo.inspiration === loadouts.red.inspiration) lo.inspiration = Object.keys(INSPIRATIONS).find((k) => k !== loadouts.red.inspiration);
        }
        if (this.options.kitStances) {
          const kit = kitCard(lo);
          if (kit) { lo.stance = kit.template; picks[side].stance = `automatic: ${kit.name}`; }
        }
        const check = validateLoadout(lo, rules);
        if (!check.ok) throw new Error(`${side} loadout rejected: ${check.errors.join('; ')}`);
        loadouts[side] = normalizeLoadout(lo, rules);
        loadouts[side].cost = loadoutCost(loadouts[side], rules);
      }
      for (const side of ['red', 'blue']) this.agents[side].reset({ side, seed: this.seed, rules: desc, decisionTicks: DECISION_TICKS });
    }
    this.loadouts = loadouts; this.picks = replay ? replay.picks : picks;
    this.round = replay ? replay.round ?? 1 : round;
    // A belt of FLASKS flasks per corner per round (kinds may repeat), picked by whoever pilots that corner, before
    // the bell; same five for both. potions[side] = { id (the first), ids, why, by } — by: 'engine' when the Steel Duel fight engine's pilot chose it,
    // 'forced' when a test preset fixed it. Never presented as a model's own choice.
    this.potions = replay ? replay.potions ?? { red: null, blue: null } : fixedPotions ?? this.choosePotions();
    // and a spellbook: SPELL.book spells for this round, picked the same way (any spell, any round)
    this.spells = replay ? replay.spells ?? { red: null, blue: null } : this.chooseSpells();
    this.world = new World({ seed: this.seed, rules, red: loadouts.red, blue: loadouts.blue, options: this.options,
      potions: { red: this.potions.red?.ids ?? this.potions.red?.id ?? null, blue: this.potions.blue?.ids ?? this.potions.blue?.id ?? null },
      spells: { red: this.spells.red?.ids ?? null, blue: this.spells.blue?.ids ?? null } });
    this.controls = { red: [], blue: [] };      // [tick, control] whenever it changes
    this.lastControlJson = { red: '', blue: '' };
    this.decisions = [];                         // agent intents + reasons
    this.lastIntent = { red: '', blue: '' };
    this.cursor = { red: 0, blue: 0 };
    this.current = { red: quantizeControl({}), blue: quantizeControl({}) };
    this.agentNow = { red: null, blue: null };
    this.held = { red: null, blue: null };
    // Reply bookkeeping for the overlay only (wall-clock, never part of the replay or the state hash).
    const rs = () => ({ asked: 0, ok: 0, invalid: 0, timeout: 0, ms: [], lastMs: 0, longest: 0 });
    this.replies = { red: rs(), blue: rs() };
  }

  choosePotions() {
    const out = {};
    for (const side of ['red', 'blue']) {
      const other = side === 'red' ? 'blue' : 'red';
      const force = this.sc[side].constraints?.force?.potion;
      if (force !== undefined) {
        const ids = [].concat(force ?? []).filter((id) => POTIONS[id]).slice(0, FLASKS);
        out[side] = ids.length ? { id: ids[0], ids, why: 'test preset', by: 'forced' } : null; continue;
      }
      const a = this.agents[side];
      const ctx = { side, round: this.round, potions: POTION_IDS.map(potionCard), flasks: FLASKS, loadout: this.loadouts[side], opponentLoadout: this.loadouts[other], maxTime: this.maxTime };
      const raw = typeof a.choosePotion === 'function' ? a.choosePotion(ctx) : null;
      // a pilot may name the whole belt, or one kind (then every flask on the belt is that kind)
      let ids = (Array.isArray(raw) ? raw : raw?.ids ?? [typeof raw === 'string' ? raw : raw?.id]).filter((id) => POTIONS[id]).slice(0, FLASKS);
      while (ids.length && ids.length < FLASKS) ids.push(ids[ids.length - 1]);
      out[side] = ids.length ? { id: ids[0], ids, why: raw && typeof raw === 'object' && !Array.isArray(raw) ? String(raw.why ?? '') : '', by: a.kind === 'bot' ? 'engine' : 'agent' } : null;
    }
    return out;
  }

  chooseSpells() {
    const out = {};
    const cards = SPELL_IDS.map((id) => ({ id, name: RANGED[id].name, area: RANGED[id].area?.kind ?? null, self: !!RANGED[id].self, blurb: RANGED[id].blurb }));
    for (const side of ['red', 'blue']) {
      const other = side === 'red' ? 'blue' : 'red';
      const corner = this.sc.customCharacters ? Object.values(this.sc).find(c => c?.identity?.characterId === this.identity[side]?.characterId) : this.sc[side];
      const force = corner?.constraints?.force?.spells;
      if (Array.isArray(force)) { out[side] = { ids: force.filter((s) => SPELL_IDS.includes(s)).slice(0, SPELL.book), why: 'test preset', by: 'forced' }; continue; }
      const a = this.agents[side];
      const ctx = { side, round: this.round, spells: cards, book: SPELL.book, loadout: this.loadouts[side], opponentLoadout: this.loadouts[other], maxTime: this.maxTime };
      const raw = typeof a.chooseSpells === 'function' ? a.chooseSpells(ctx) : null;
      const ids = [...new Set((Array.isArray(raw) ? raw : raw?.ids ?? []).filter((s) => SPELL_IDS.includes(s)))].slice(0, SPELL.book);
      out[side] = ids.length ? { ids, why: Array.isArray(raw) ? '' : String(raw?.why ?? ''), by: a.kind === 'bot' ? 'engine' : 'agent' } : null;
    }
    return out;
  }

  // Put the agents back to their start-of-fight state (used when an earlier practice bout borrowed them).
  rearm() {
    if (this.replaySource) return;
    const desc = this.rules.describe();
    for (const side of ['red', 'blue']) this.agents[side].reset({ side, seed: this.seed, rules: desc, decisionTicks: DECISION_TICKS });
  }

  get done() {
    const w = this.world;
    return (w.over && (w.overT ?? 0) >= 2.0) || w.tick >= this.maxTicks + 1;
  }

  controlFor(side, i) {
    const w = this.world;
    if (this.replaySource) {
      const list = this.replaySource.controls[side];
      while (this.cursor[side] < list.length && list[this.cursor[side]][0] <= w.tick) {
        this.current[side] = list[this.cursor[side]][1]; this.cursor[side]++;
      }
      return this.current[side];
    }
    // Slow decision clock: the agent is consulted every DECISION_TICKS; in between its last
    // movement/guard intention persists, and one-shot actions fire only on the decision tick.
    const decide = w.tick % DECISION_TICKS === 0;
    if (!decide && this.held[side]) {
      const q = { ...this.held[side], action: null };
      const j = JSON.stringify(q);
      if (j !== this.lastControlJson[side]) { this.controls[side].push([w.tick, q]); this.lastControlJson[side] = j; }
      return q;
    }
    const t0 = (globalThis.performance ?? Date).now();
    let raw = this.agents[side].decide(buildObservation(w, i));
    const ms = (globalThis.performance ?? Date).now() - t0;
    const R = this.replies[side];
    R.asked++; R.lastMs = ms; R.longest = Math.max(R.longest, ms); R.ms.push(ms); if (R.ms.length > 36) R.ms.shift();
    if (!raw || typeof raw !== 'object') { R.invalid++; raw = { intent: 'invalid reply: holding still' }; } else R.ok++;
    const q = quantizeControl(raw);
    this.held[side] = q;
    const j = JSON.stringify(q);
    if (j !== this.lastControlJson[side]) { this.controls[side].push([w.tick, q]); this.lastControlJson[side] = j; }
    const f = w.fighters[i];
    const startsSomething = q.action && (f.state === 'idle' || f.state === 'clinch' || q.action.kind === 'cancel');
    // Log choices, not bookkeeping: skip states the agent is merely sitting in.
    const quiet = /^(committed|stagger|down|dead|clinch$|hold)/.test(raw.intent ?? '');
    if ((raw.intent !== this.lastIntent[side] && !quiet) || startsSomething) {
      this.decisions.push({ tick: w.tick, t: +w.t.toFixed(3), who: side, intent: raw.intent ?? '', reason: raw.reason ?? '', action: q.action });
    }
    this.lastIntent[side] = raw.intent;
    this.agentNow[side] = { intent: raw.intent, reason: raw.reason };
    return q;
  }

  step() {
    if (this.done) return false;
    const w = this.world;
    if (!w.over) {
      const c = [this.controlFor('red', 0), this.controlFor('blue', 1)];
      w.step(c);
      if (!w.over && w.tick >= this.maxTicks) w.judge();
    } else w.step([{}, {}]);
    return true;
  }

  run() { while (this.step()); return this.result(); }

  result() {
    const w = this.world;
    return {
      winner: w.winner, reason: w.endReason, time: +(Math.min(w.tick, this.maxTicks) * DT).toFixed(2), hash: w.stateHash(),
      red: { vitality: +w.red.vitality.toFixed(1), stamina: +w.red.stamina.toFixed(1), ...w.red.stats, damageDealt: +w.red.stats.damageDealt.toFixed(1) },
      blue: { vitality: +w.blue.vitality.toFixed(1), stamina: +w.blue.stamina.toFixed(1), ...w.blue.stats, damageDealt: +w.blue.stats.damageDealt.toFixed(1) },
    };
  }

  toReplay() {
    if (this.replaySource) return this.replaySource;
    return {
      format: REPLAY_FORMAT, version: REPLAY_VERSION, rulesId: this.rules.id,
      seed: this.seed, scenario: this.scenario, ...(this.sc.custom ? { scenarioDef: this.sc } : {}), title: this.sc.title, names: this.names, kinds: this.kinds, fallbackFor: this.fallbackFor, identity: this.identity, styles: this.styles, budget: GEAR_BUDGET, decisionTicks: DECISION_TICKS,
      loadouts: this.loadouts, picks: this.picks, options: this.options, round: this.round, potions: this.potions, spells: this.spells,
      result: this.result(), controls: this.controls, decisions: this.decisions, events: this.world.events,
    };
  }
}
