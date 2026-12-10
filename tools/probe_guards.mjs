// Geometry probe: does the "right" guard stop each line, and the wrong one not?
// node test/probe_guards.mjs [weapon] [defWeapon] [distance]
import { World } from '../src/sim/world.js';
import rules from '../src/rules/index.js';
import { guardFor } from '../src/agents/reactive.js';
import { ATTACK_STYLES, ATTACK_HEIGHTS } from '../src/sim/catalog.js';
const [aw = 'mace', dw = 'sword', dist = '1.3', shield = 'none'] = process.argv.slice(2);
function trial(style, height, g) {
  const w = new World({ seed: 1, rules, red: { ancestry: 'human', weapon: aw, shield: 'none', armor: {} }, blue: { ancestry: 'human', weapon: dw, shield, armor: {} } });
  w.red.pos = [0, 0, -(+dist) / 2]; w.blue.pos = [0, 0, (+dist) / 2];
  w.blue.guard = { h: g[0], s: g[1] }; w.blue.guardTarget = { h: g[0], s: g[1] };
  for (let i = 0; i < 90; i++) {
    w.step([{ guard: [0, 0], action: i === 0 ? { kind: 'attack', style, height } : null }, { guard: g }]);
    const e = w.events.find((e) => ['hit', 'block', 'parry'].includes(e.type));
    if (e) return e.type === 'hit' ? e.zone[0].toUpperCase() : e.type === 'block' ? 'b' : 'p';
    if (w.events.find((e) => e.type === 'whiff')) return '.';
  }
  return '?';
}
const guards = { 'right': null, 'center 0,0': [0, 0], 'high 1,0': [1, 0], 'L 0,-1': [0, -1], 'R 0,1': [0, 1], 'low -1,0': [-1, 0] };
console.log(`${aw} attacks ${dw}${shield !== 'none' ? '+' + shield : ''} at ${dist}m.  b=blocked  H/T/A/L=hit zone  .=whiff`);
console.log('line'.padEnd(20) + Object.keys(guards).map((k) => k.padEnd(11)).join(''));
for (const s of ATTACK_STYLES) for (const h of ATTACK_HEIGHTS) {
  if (s === 'overhead' && h === 'low') continue;
  const row = Object.values(guards).map((g) => trial(s, h, g ?? guardFor(s, h)).padEnd(11)).join('');
  console.log(`${s} ${h}`.padEnd(20) + row);
}
