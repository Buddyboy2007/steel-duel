// Rounds and sets. A Series is a first-to-N run of rounds between the same two competitors with the same gear.
//   - Gear is picked once, before round one. Every round builds a fresh World, so armor that broke in round 1
//     is whole again in round 2 and the loadout never changes.
//   - Competitors are keyed by colour for good: 'red' is always the first agent, 'blue' the second. The overlay
//     keeps red on the left and blue on the right. Which corner of the arena they start in is a separate matter:
//     with swapSides each even round starts them in the opposite corners. `simSide(color)` maps colour -> the
//     World's side ('red' starts south of centre, 'blue' north) for the current round.
//   - A short unscored practice bout can run before round one (same gear, never counted).
import { reviewRound } from './review.js';
import { Match, makeAgents, DEFAULT_SCENARIO, SCENARIOS } from './match.js';
import { childSeed } from './rng.js';

export const SERIES_FORMAT = 'steel-duel-series';
const other = (c) => (c === 'red' ? 'blue' : 'red');

export class Series {
  // bestOf: 1, 3, 5 ... A drawn round counts for nobody; at most 2 extra rounds are played to settle it.
  // practiceAgents: () => { red, blue } builds the pair used for the unscored practice bout. The default gives fresh
  // copies of the same built-in bots, so practice cannot change how the scored round plays out.
  constructor({ seed = 7, scenario = DEFAULT_SCENARIO, rules, agents, bestOf = 3, swapSides = true, options, practiceAgents } = {}) {
    if (!SCENARIOS[scenario]) throw new Error(`unknown scenario ${scenario}`);
    this.seed = seed >>> 0; this.scenario = scenario; this.rules = rules; this.options = options;
    this.bestOf = Math.max(1, bestOf | 0);
    this.toWin = Math.floor(this.bestOf / 2) + 1;
    this.maxRounds = this.bestOf + 2;
    this.swapSides = !!swapSides;
    this.agents = agents ?? makeAgents(this.seed, scenario);   // { red, blue }: competitor identity
    this.practiceAgents = practiceAgents ?? (agents ? () => agents : () => makeAgents(this.seed, scenario));
    this.wins = { red: 0, blue: 0 };
    this.rounds = [];            // finished rounds
    this.n = 1;
    this.swapped = false;
    this.mode = 'round';         // 'round' | 'practice'
    this.recorded = false;
    this.match = new Match({ seed: this.seed, scenario, rules, agents: this.agents, options });
    this.loadouts = this.match.loadouts;   // by colour; round 1 is never swapped, so colour == side here
    this.picks = this.match.picks;
    this.kindsByColor = { ...this.match.kinds };
    this.namesByColor = { ...this.match.names };
    this.fallbackForByColor = { ...this.match.fallbackFor };
    this.identityByColor = { ...this.match.identity };
    this.main = this.match;
  }

  // colour <-> the World side that colour is playing this round
  simSide(color) { return this.swapped ? other(color) : color; }
  colorOf(side) { return this.swapped ? other(side) : side; }

  get names() { return this.namesByColor; }
  get kinds() { return this.kindsByColor; }
  get fallbackFor() { return this.fallbackForByColor; }
  get identity() { return this.identityByColor; }
  get roundDone() { return this.match.done; }
  get decided() {
    const w = { ...this.wins };
    if (this.mode === 'round' && this.roundDone && !this.recorded && this.match.world.winner) w[this.colorOf(this.match.world.winner)]++;
    const played = this.rounds.length + (this.mode === 'round' && this.roundDone && !this.recorded ? 1 : 0);
    return w.red >= this.toWin || w.blue >= this.toWin || played >= this.maxRounds;
  }
  get over() { return this.mode === 'round' && this.roundDone && this.decided; }
  get champion() {
    if (!this.over || this.wins.red === this.wins.blue) return null;
    return this.wins.red > this.wins.blue ? 'red' : 'blue';
  }

  // Unscored practice: same gear, never counted, shorter. Returns the practice Match (also this.match until endPractice).
  beginPractice(seconds = 12) {
    this.mode = 'practice';
    const pa = this.practiceAgents();
    this.practiceShared = pa.red === this.agents.red || pa.blue === this.agents.blue;
    this.match = new Match({
      seed: childSeed(this.seed, 'practice'), scenario: this.scenario, rules: this.rules, agents: pa,
      loadouts: this.loadouts, picks: this.picks, options: this.options, maxTime: seconds, potions: { red: null, blue: null },   // practice: no flasks
    });
    return this.match;
  }
  endPractice() {
    this.mode = 'round';
    this.match = this.main;
    if (this.practiceShared) this.match.rearm();   // the same agents practised: clear what they learned
    return this.match;
  }

  // Close out the finished round: tally it and keep its replay. Idempotent.
  recordRound() {
    if (this.mode !== 'round' || !this.roundDone || this.recorded) return this.rounds[this.rounds.length - 1];
    const res = this.match.result();
    const winner = res.winner ? this.colorOf(res.winner) : null;
    if (winner) this.wins[winner]++;
    // each fighter looks back on the round, marks itself out of 10 and carries its lessons into the next one
    const reviews = {};
    for (const side of ['red', 'blue']) {
      const rv = reviewRound(res, this.match.world.events, side);
      reviews[this.colorOf(side)] = { ...rv, side: this.colorOf(side) };
      const agent = this.match.agents?.[side];
      if (!SCENARIOS[this.scenario].customCharacters && typeof agent?.learn === 'function') agent.learn(rv);
    }
    const replay = { ...this.match.toReplay(), round: this.n, swapped: this.swapped, reviews, colorOfSide: { red: this.colorOf('red'), blue: this.colorOf('blue') } };
    const row = { n: this.n, winner, simWinner: res.winner, swapped: this.swapped, reason: res.reason, time: res.time, hash: res.hash, result: res, replay, reviews };
    this.rounds.push(row);
    this.recorded = true;
    return row;
  }

  // Start the next round: same gear, same agents, fresh World (armor restored), a derived seed, corners swapped if asked.
  nextRound() {
    this.recordRound();
    if (this.over) return null;
    this.n++;
    this.recorded = false;
    this.swapped = this.swapSides && this.n % 2 === 0;
    const L = this.loadouts, P = this.picks;
    const a = this.agents;
    this.match = new Match({
      seed: childSeed(this.seed, `round${this.n}`), scenario: this.scenario, rules: this.rules,
      agents: this.swapped ? { red: a.blue, blue: a.red } : a,
      loadouts: this.swapped ? { red: L.blue, blue: L.red } : L,
      picks: this.swapped ? { red: P.blue, blue: P.red } : P, options: this.options, round: this.n,
    });
    return this.match;
  }

  step() { return this.match.step(); }

  toReplay() {
    this.recordRound();
    return {
      format: SERIES_FORMAT, version: 1, seed: this.seed, scenario: this.scenario, ...(SCENARIOS[this.scenario]?.custom ? { scenarioDef: SCENARIOS[this.scenario] } : {}), bestOf: this.bestOf, swapSides: this.swapSides,
      wins: { ...this.wins }, champion: this.champion, names: this.names, kinds: this.kinds, identity: this.identity,
      rounds: this.rounds.map((r) => r.replay),
    };
  }
}
