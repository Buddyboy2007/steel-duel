#!/usr/bin/env node
// Run one duel headless, print the summary and the event log, save a replay.
//   node scripts/duel.js [--seed 7] [--scenario sword_vs_mace] [--out replays/x.json] [--quiet] [--verify]
import { writeFileSync, readFileSync } from 'node:fs';
import { Match, DEFAULT_SCENARIO } from '../src/sim/match.js';
import rules from '../src/rules/index.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const flag = (k) => args.includes(`--${k}`);

if (opt('replay')) {
  const rep = JSON.parse(readFileSync(opt('replay'), 'utf8'));
  const m = new Match({ rules, replay: rep });
  const r = m.run();
  console.log(r.hash === rep.result.hash ? `replay verified: hash ${r.hash}` : `REPLAY MISMATCH: got ${r.hash}, file says ${rep.result.hash}`);
  process.exit(r.hash === rep.result.hash ? 0 : 1);
}

const seed = +opt('seed', 7);
const scenario = opt('scenario', DEFAULT_SCENARIO);
const m = new Match({ seed, scenario, rules });
const lo = (s) => { const l = m.loadouts[s]; return `[${m.kinds[s]}] ${l.ancestry}/${l.inspiration} ${l.weapon} + ${l.shield}; cost ${l.cost}/${m.rules.describe ? 12 : ''}; armor ${Object.entries(l.armor).map(([k, v]) => `${k}:${v ?? '-'}`).join(' ')}`; };
console.log(`== ${m.sc.title} · seed ${seed} · rules ${rules.id}`);
console.log(`red  ${m.names.red.padEnd(14)} ${lo('red')}`);
console.log(`blue ${m.names.blue.padEnd(14)} ${lo('blue')}`);
const r = m.run();
const rep = m.toReplay();
if (!flag('quiet')) {
  const merged = [
    ...rep.events.map((e) => ({ tick: e.tick, line: `  ${e.text}` })),
    ...(flag('decisions') ? rep.decisions.map((d) => ({ tick: d.tick, line: `    · ${d.who} ${d.intent}${d.reason ? ' — ' + d.reason : ''}` })) : []),
  ].sort((a, b) => a.tick - b.tick);
  for (const x of merged) console.log(`${(x.tick / 60).toFixed(2).padStart(6)}s${x.line}`);
}
console.log(`== winner ${r.winner} by ${r.reason} at ${r.time}s · hash ${r.hash}`);
for (const s of ['red', 'blue']) {
  const x = r[s];
  console.log(`${s.padEnd(4)} vit ${x.vitality} · dealt ${x.damageDealt} · atk ${x.attacks} hit ${x.hits} blk ${x.blocked} parry ${x.parried} whiff ${x.whiffs} feint ${x.feints} ctr ${x.counters} evade ${x.evades} kick ${x.kicks} shove ${x.shoves} bash ${x.bashes} grab ${x.grapples} throw ${x.throws} down ${x.knockdowns}`);
}
const out = opt('out', `replays/${scenario}_seed${seed}.json`);
writeFileSync(out, JSON.stringify(rep));
console.log(`replay -> ${out} (${(JSON.stringify(rep).length / 1024).toFixed(0)} KB, ${rep.decisions.length} decisions, ${rep.events.length} events)`);
