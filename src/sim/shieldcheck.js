// Scripted shield-vs-polearm exchanges, shared by scripts/shield-check.js and the tests.
// Defender: hatchet + round shield + iron helmet, standing still. Attacker: halberd, one swing.
// Every trial is a real World run (same collision code as a match), nothing is mocked.
import { World, DT } from './world.js';
import { ATTACK_STYLES, ATTACK_HEIGHTS } from './catalog.js';
import { v, add, scale } from './math.js';
import rules from '../rules/index.js';

export const DEFENDER = { ancestry: 'human', inspiration: 'viking', weapon: 'hatchet', shield: 'round', armor: { head: 'iron', torso: null, legs: null } };
export const ATTACKER = { ancestry: 'human', inspiration: 'anglosaxon', weapon: 'halberd', shield: 'none', armor: { head: null, torso: null, legs: null } };

// cases: what the defender does and where the attacker stands.
export const CASES = {
  raised:  { shield: 'up',   bearing: 0,   guard: [0.1, 0],  note: 'shield raised, attacker in front' },
  lowered: { shield: 'down', bearing: 0,   guard: [0.1, 0],  note: 'shield lowered, same attacks' },
  flank:   { shield: 'up',   bearing: 80, face: 0, guard: [0.1, 0],  note: 'shield raised, attacker off the shield side (outside coverage)' },
};

// One swing. opts: { shield, bearing (deg, 0 = in front of defender), guard, style, height, dist, sweepStep, seed }
export function runExchange(opts) {
  const w = new World({ seed: opts.seed ?? 1, rules, red: DEFENDER, blue: ATTACKER, collision: opts.collision });
  const [def, att] = w.fighters;
  const b = (opts.bearing ?? 0) * Math.PI / 180;
  def.pos = v(0, 0, 0); def.yaw = 0;
  const dist = opts.dist ?? 1.7;
  // bearing measured from the defender's facing, positive toward the defender's right
  att.pos = v(Math.sin(b) * dist, 0, Math.cos(b) * dist);
  att.yaw = Math.atan2(def.pos[0] - att.pos[0], def.pos[2] - att.pos[2]);
  if (opts.attackerSpeed) att.profile.actionSpeedMul *= opts.attackerSpeed;   // 'rapid movement': the blade covers more distance per tick
  const defCtl = { move: [0, 0], face: opts.face ?? 'opponent', guard: opts.guard ?? [0.1, 0], shield: opts.shield ?? 'up', action: null };
  const attCtl = { move: [0, 0], face: 'opponent', guard: [0, 0], shield: 'up', action: null };
  const swing = { kind: 'attack', style: opts.style ?? 'diag_r', height: opts.height ?? 'mid' };
  // let the shield finish its raise/lower before the swing starts
  const settle = 20;
  let start = -1;
  // opts.raiseAt: the defender starts with the shield down and raises it this many ticks after the swing begins
  const lateRaise = opts.raiseAt !== undefined;
  if (lateRaise) defCtl.shield = 'down';
  for (let i = 0; i < 160 && !w.over; i++) {
    const a = i === settle ? swing : null;
    if (lateRaise && i === settle + opts.raiseAt) defCtl.shield = 'up';
    w.step([defCtl, { ...attCtl, action: a }]);
    if (i === settle) start = w.tick;
    if (i > settle && att.state === 'idle') break;
  }
  const ev = w.events.filter((e) => e.tick >= start - 1);
  const contact = ev.find((e) => e.type === 'contact');
  const hit = ev.find((e) => e.type === 'hit');
  const outcome = !contact ? 'miss' : contact.first === 'shield' ? (contact.glancing ? 'glance' : 'block') : contact.first === 'weapon' ? 'weapon-block' : 'hit';
  return { outcome, damage: def.stats ? 100 - def.vitality : 0, contact, hit, events: ev, stamina: def.stamina, hash: w.stateHash(), world: w };
}

// Run every line over a range of distances and report outcome counts and mean damage.
export function sweepCase(name, extra = {}) {
  const c = { ...CASES[name], ...extra };
  const counts = { block: 0, glance: 0, hit: 0, 'weapon-block': 0, miss: 0 };
  let dmg = 0, n = 0, stam = 0, shieldFirst = 0;
  const rows = [];
  for (const style of ATTACK_STYLES) for (const height of ATTACK_HEIGHTS) {
    if (style === 'overhead' && height === 'low') continue;
    for (const dist of [1.45, 1.65, 1.85]) {
      const r = runExchange({ ...c, style, height, dist });
      counts[r.outcome]++; dmg += r.damage; n++; stam += 100 - r.stamina;
      if (r.contact?.first === 'shield') shieldFirst++;
      rows.push({ style, height, dist, outcome: r.outcome, damage: +r.damage.toFixed(1) });
    }
  }
  return { name, note: c.note, n, counts, meanDamage: +(dmg / n).toFixed(2), meanStaminaLost: +(stam / n).toFixed(2), shieldFirst, rows };
}

// Rapid movement: the same exchange with the blade moving 1x..6x faster. The swept test must give the same answer.
export function speedSweep(style = 'diag_r', height = 'mid', speeds = [1, 2, 3, 4, 6]) {
  const off = { sweepStep: 1e9, sweepMin: 1, sweepMax: 1 };
  return speeds.map((sp) => {
    const a = runExchange({ ...CASES.raised, style, height, attackerSpeed: sp });
    const b = runExchange({ ...CASES.raised, style, height, attackerSpeed: sp, collision: off });
    return { speed: sp, swept: a.outcome, sweptDamage: +a.damage.toFixed(1), substeps: a.contact?.substep, unswept: b.outcome, unsweptDamage: +b.damage.toFixed(1) };
  });
}

// Shield raised too late: the defender starts lowered and commands "up" raiseAt ticks after the swing begins.
export function lateRaiseSweep(style = 'diag_r', height = 'mid', offsets = [0, 8, 16, 24, 28, 32, 36, 40]) {
  return offsets.map((raiseAt) => {
    const r = runExchange({ ...CASES.raised, style, height, raiseAt });
    return { raiseAt, outcome: r.outcome, damage: +r.damage.toFixed(1), shield: r.contact?.shield, raise: r.contact?.shieldRaise };
  });
}
