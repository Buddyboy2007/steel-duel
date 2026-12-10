#!/usr/bin/env node
// The shield regression: hatchet + round shield + iron helmet against a two-handed halberd.
//   node scripts/shield-check.js [--matches 20] [--json] [--colliders]
// Part 1 scripted exchanges (same World/collision code as a match): raised, lowered, outside coverage,
//        rapid blade speed, and a shield raised too late.
// Part 2 full matches of the hatchet_vs_polearm scenario over many seeds; every one is replayed and re-hashed.
// Numbers come from the logs; nothing here picks a winner.
import { Match } from '../src/sim/match.js';
import rules from '../src/rules/index.js';
import { runExchange, sweepCase, speedSweep, lateRaiseSweep, CASES } from '../src/sim/shieldcheck.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes(`--${k}`);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');

const out = { exchanges: {}, speed: null, lateRaise: null, matches: null };

// ---- 1. one exchange, with its full contact log ---------------------------------------------
const ex = runExchange({ ...CASES.raised, style: 'diag_r', height: 'mid', dist: 1.65 });
console.log('== one exchange: raised shield, diag-right swing at mid height');
for (const e of ex.events) console.log(`  tick ${String(e.tick).padStart(3)}  ${e.text}`);
if (flag('colliders')) console.log(JSON.stringify(ex.world.colliders(), null, 1));

// ---- 2. cases --------------------------------------------------------------------------------
console.log('\n== every attack line (6 styles x 3 heights x 3 distances) against each shield state');
console.log('case      n   block glance  hit  weaponblk  shield-first  mean dmg  mean stamina lost');
for (const name of Object.keys(CASES)) {
  const r = sweepCase(name);
  out.exchanges[name] = { counts: r.counts, meanDamage: r.meanDamage, meanStaminaLost: r.meanStaminaLost, shieldFirst: r.shieldFirst, n: r.n };
  const c = r.counts;
  console.log(`${name.padEnd(9)} ${String(r.n).padStart(2)}  ${String(c.block).padStart(5)} ${String(c.glance).padStart(6)} ${String(c.hit).padStart(4)} ${String(c['weapon-block']).padStart(9)}  ${String(r.shieldFirst).padStart(12)}  ${String(r.meanDamage).padStart(8)}  ${String(r.meanStaminaLost).padStart(10)}   ${r.note}`);
}

// ---- 3. rapid movement -----------------------------------------------------------------------
console.log('\n== rapid blade movement (same swing, 1x..6x speed): the swept test must not change the answer');
out.speed = speedSweep();
console.table(out.speed.map((x) => ({ speed: `${x.speed}x`, swept: x.swept, damage: x.sweptDamage, substeps: x.substeps, 'without sweep': x.unswept })));

// ---- 4. late raise ---------------------------------------------------------------------------
console.log('== shield commanded up N ticks after the swing starts (contact lands ~38 ticks in)');
out.lateRaise = lateRaiseSweep();
console.table(out.lateRaise);

// ---- 5. matches ------------------------------------------------------------------------------
const N = +opt('matches', 20);
const agg = { n: 0, wins: { red: 0, blue: 0, draw: 0 }, redBlocks: 0, redGlances: 0, redParries: 0, redHitsTaken: 0, blueHitsTaken: 0, shieldBreaks: 0, redDmgTaken: 0, blueDmgTaken: 0, time: 0, replayOk: 0 };
for (let seed = 1; seed <= N; seed++) {
  const m = new Match({ seed, rules });
  const r = m.run();
  const ev = m.world.events;
  agg.n++;
  agg.wins[r.winner ?? 'draw']++;
  agg.time += r.time;
  agg.redBlocks += ev.filter((e) => e.type === 'block' && e.who === 'red' && e.by === 'shield').length;
  agg.redGlances += ev.filter((e) => e.type === 'glance' && e.who === 'red').length;
  agg.redParries += ev.filter((e) => e.type === 'parry' && e.who === 'red').length;
  agg.redHitsTaken += ev.filter((e) => e.type === 'hit' && e.target === 'red').length;
  agg.blueHitsTaken += ev.filter((e) => e.type === 'hit' && e.target === 'blue').length;
  agg.shieldBreaks += ev.filter((e) => e.type === 'shield_break').length;
  agg.redDmgTaken += 100 - r.red.vitality; agg.blueDmgTaken += 100 - r.blue.vitality;
  const rep = JSON.parse(JSON.stringify(m.toReplay()));
  if (new Match({ rules, replay: rep }).run().hash === r.hash) agg.replayOk++;
}
out.matches = agg;
const shieldContacts = agg.redBlocks + agg.redGlances;
console.log(`\n== ${N} matches, ${m0().title}`);
console.log(`wins            hatchet+shield (red) ${agg.wins.red} · halberd (blue) ${agg.wins.blue} · draws ${agg.wins.draw}`);
console.log(`shield contacts ${shieldContacts}: full blocks ${agg.redBlocks} (${pct(agg.redBlocks, shieldContacts)}), rim glances ${agg.redGlances}; weapon parries ${agg.redParries}; shield breaks ${agg.shieldBreaks}`);
console.log(`hits landed     on hatchet side ${agg.redHitsTaken}, on halberd side ${agg.blueHitsTaken}`);
console.log(`mean damage     taken by red ${(agg.redDmgTaken / N).toFixed(1)}, by blue ${(agg.blueDmgTaken / N).toFixed(1)} · mean length ${(agg.time / N).toFixed(1)}s`);
console.log(`replays         ${agg.replayOk}/${N} reproduce their final hash`);
if (flag('json')) console.log(JSON.stringify(out));
process.exit(agg.replayOk === N ? 0 : 1);

function m0() { return new Match({ seed: 1, rules }).sc; }
