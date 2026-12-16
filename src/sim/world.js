// The duel simulation: fixed 60 Hz timestep, seeded RNG, no wall-clock anything.
// Same seed + same loadouts + same control stream => bit-identical fight.
import { v, add, sub, scale, len, norm, dot, clamp, lerp, wrapAngle, basis, yawTo, segSegDist, pointSegDist, cross, toLocal, round } from './math.js';
import { makeRng } from './rng.js';
import { WEAPONS, SHIELDS, ELEMENTS, POISON, RANGED, RANGED_MIN, SPELL, SPELL_IDS, spellOf, ATTACK_STYLES, ATTACK_HEIGHTS, damageTypeFor, normalizeLoadout, rulesLoadout, armorMaxPoints, weaponRange, bladeOf, MMA, isMMA, isReachy, LIGHTEST_WEAPON, shieldDurability, SHIELD_WEAR_REFORGED, MASTERIES } from './catalog.js';
import { POTIONS, DRINK_TIMINGS, canDrink } from './potions.js';
import { computePose, bodyToWorld, bodyScale, aimDir, weaponPoseLocal, SHIELD_ACTIVE_RAISE, weaponCrossesDisc, lashPath, attackArc } from './pose.js';
import { dirToWorld } from './math.js';
import { sanitizeOutcome, sanitizeProfile } from '../rules/contract.js';

export const DT = 1 / 60;
export const ARENA = { radius: 7.0, wallMargin: 0.35 };
export const BASE = { walk: 2.3, turn: 7.0, guard: 6.0, evadeSpeed: 4.8 };
export const PERCEPTION_DELAY_TICKS = 7; // ~117 ms: both fighters see each other this late
const COUNTER_WINDOW = 0.6;
const PARRY_WINDOW = 0.15;
const DOWN_TIME = 1.3;
const SHIELD_RAISE_TIME = 0.18;   // seconds from lowered to fully raised
const GLANCE_RATIO = 0.78;        // contact beyond this fraction of the shield radius is a glancing deflection
const SWEEP_STEP = 0.04;          // max blade travel per collision substep (m), so fast swings cannot skip a shield

// Non-weapon action timings (seconds at actionSpeedMul 1): [windup, active, recovery]
const TIMINGS = {
  evade: [0.03, 0.24, 0.18],
  slip: [0.02, 0.26, 0.14],     // head movement: lean off the line or duck under, feet planted
  roll: [0.06, 0.55, 0.22],     // i-frames through windup + active; recovery is open
  kick: [0.22, 0.14, 0.36],
  punch: [0.09, 0.1, 0.28],    // off-hand jab once the shield is gone
  shove: [0.12, 0.14, 0.30],
  bash: [0.16, 0.14, 0.32],
  grapple: [0.12, 0.18, 0.45],
  drink: DRINK_TIMINGS,
};
// Bleeding: a cut or pierce that reaches flesh opens a wound. Each wound adds to a bleed rate (vitality/s) that
// clots away over time; the rate is capped so a fighter cannot bleed out in seconds.
export const BLEED = { perDamage: 0.035, cap: 1.6, clot: 7, min: 3 };   // clot: e-folding seconds; min: smallest wound that bleeds
const SHOT = { activeT: 0.08, ttl: 2.5, reflectSpeed: 1.15 };
const CRAMPED_LOG_GAP = 1.5;
const HEAVE_COOLDOWN = 20;         // seconds between a long weapon's power shoves
const ROLL_OPENING = 0.6;          // seconds after a roll's recovery in which the next attack is free and quick
export const ROLL_SPEED = 4.2;     // m/s at moveSpeedMul 1 (netherite rolls short and slow)      // seconds between 'cramped' notes for the same fighter

export function quantizeControl(c) {
  const q = (x, step) => Math.round(clamp(+x || 0, -1, 1) / step) * step;
  const out = {
    move: [round(q(c?.move?.[0], 0.05), 100), round(q(c?.move?.[1], 0.05), 100)],
    face: typeof c?.face === 'number' ? round(wrapAngle(c.face), 1000) : 'opponent',
    guard: [round(q(c?.guard?.[0], 0.05), 100), round(q(c?.guard?.[1], 0.05), 100)],
    shield: c?.shield === 'down' ? 'down' : 'up',
    action: null,
  };
  const a = c?.action;
  if (a && typeof a.kind === 'string') {
    const act = { kind: a.kind };
    if (a.kind === 'attack' || a.kind === 'counter' || a.kind === 'feint') {
      act.style = ATTACK_STYLES.includes(a.style) ? a.style : 'diag_r';
      act.height = ATTACK_HEIGHTS.includes(a.height) ? a.height : 'mid';
      if (a.kind === 'feint') {
        act.at = round(clamp(+a.at || 0.6, 0.3, 0.9), 100);
        if (a.then) act.then = { style: ATTACK_STYLES.includes(a.then.style) ? a.then.style : 'diag_l', height: ATTACK_HEIGHTS.includes(a.then.height) ? a.then.height : 'mid' };
      }
    }
    if (a.kind === 'shove' && a.power) act.power = true;
    if (a.kind === 'drink' && POTIONS[a.potion]) act.potion = a.potion;   // which flask off the belt (else the first that can be drunk)
    if (a.kind === 'shoot' && a.magic) { act.magic = true; if (SPELL_IDS.includes(a.spell)) act.spell = a.spell; }   // a spell from this round's book
    if (a.kind === 'evade' || a.kind === 'roll' || a.kind === 'slip') act.dir = [round(q(a.dir?.[0], 0.05), 100), round(q(a.dir?.[1] ?? -1, 0.05), 100)];
    out.action = act;
  }
  return out;
}

// ---- resting overlap: a weapon that is not mid-swing gives way instead of passing through the
// opponent's weapon, shield or body. f.deflect [yaw, pitch, draw] eases toward the smallest turn (or draw-in) that
// clears and back to zero once nothing is in the way. Visual geometry only: hits still come from
// the swept contact check, which runs on the swing arcs.
const DEFLECT_TRIES = (() => {
  const out = [];
  const st = [0, 0.08, 0.16, 0.25, 0.35, 0.5, 0.65, 0.8];
  for (const y of st) for (const sy of y ? [1, -1] : [1]) for (const p of st) for (const sp of p ? [1, -1] : [1]) out.push([y * sy, p * sp, 0]);
  return out.sort((a, b) => Math.hypot(a[0], a[1] * 1.1) - Math.hypot(b[0], b[1] * 1.1));
})();
// last resort at body contact: draw the hand in (with a smaller set of turns)
const DRAW_TRIES = [0.12, 0.24, 0.36].flatMap((d) => [0, 0.25, -0.25, 0.5, -0.5].flatMap((y) => [0, 0.3, -0.3, 0.6].map((p) => [y, p, d])));
const deflectCost = (t, cur) => Math.hypot(t[0], t[1] * 1.1) + 3 * t[2] + 1.5 * Math.hypot(t[0] - cur[0], t[1] - cur[1], (t[2] - cur[2]) * 3);
const DEFLECT_RATE = 6;      // per second toward the target
const DEFLECT_MAX_STEP = 0.25; // rad per tick while the weapon still pokes through: quick, not a pop
const BLADE_R = 0.03;
function restingSeg(f, deflect) {
  const keep = f.deflect; f.deflect = deflect;
  const wp = weaponPoseLocal(f); f.deflect = keep;
  const w = WEAPONS[f.loadout.weapon];
  const dir = dirToWorld(f.yaw, wp.dir), grip = bodyToWorld(f, wp.hand);
  return { a: add(grip, scale(dir, -(w.butt || 0))), b: add(grip, scale(dir, w.length)), hand: wp.hand, dirL: wp.dir, w };
}
function segBlocked(seg, opp, oppPose) {
  if (seg.w.id === 'unarmed' || seg.w.id === 'knuckles') return false;
  const ow = oppPose.weapon, owId = WEAPONS[opp.loadout.weapon].id;
  if (owId !== 'unarmed' && owId !== 'knuckles' && segSegDist(seg.a, seg.b, ow.a, ow.b) < BLADE_R * 2) return true;
  const sh = oppPose.shield;
  if (sh && weaponCrossesDisc(seg.a, norm(sub(seg.b, seg.a)), { length: len(sub(seg.b, seg.a)), butt: 0 }, sh, 0.02)) return true;
  for (const c of oppPose.caps) if (c.zone !== 'arms' && segSegDist(seg.a, seg.b, c.a, c.b) < c.r + BLADE_R) return true;
  return false;
}
export { restingSeg, segBlocked };   // for the overlap tests
// The solids two bodies collide with. Forearms and weapons are left out (a reaching hand or blade must not shove
// the other fighter away: the blade is turned aside by settleOverlaps instead); the shield is a thin cross of two
// capsules laid across its face, so a tower shield keeps the other fighter off and a buckler barely does.
const PUSH_ZONES = new Set(['head', 'torso', 'legs']);
function bodySolids(pose) {
  const out = pose.caps.filter((c, i) => PUSH_ZONES.has(c.zone) || (c.zone === 'arms' && (i === 2 || i === 4)));
  const sh = pose.shield;
  if (sh && sh.radius > 0) {
    let up = sub(v(0, 1, 0), scale(sh.normal, dot(v(0, 1, 0), sh.normal)));
    up = len(up) > 1e-4 ? norm(up) : v(1, 0, 0);
    const side = norm(cross(up, sh.normal)), h = sh.radius * 0.8;   // a thin cross through the disc: upright and level chords
    out.push({ zone: 'shield', a: add(sh.center, scale(up, -h)), b: add(sh.center, scale(up, h)), r: 0.05 });
    out.push({ zone: 'shield', a: add(sh.center, scale(side, -h)), b: add(sh.center, scale(side, h)), r: 0.05 });
  }
  return out;
}
// How far apart (metres, along the line between the two fighters' centres) the bodies must move so that no
// solid of one overlaps a solid of the other. 0 when they only touch or don't. A floor keeps a fighter from
// ever standing inside the other through a gap between legs.
const MIN_CENTRE_GAP = 0.24;
export function bodyPenetration(fs) {
  const d = sub(fs[1].pos, fs[0].pos), dl = Math.hypot(d[0], d[2]);
  const ax = dl > 1e-6 ? v(d[0] / dl, 0, d[2] / dl) : v(1, 0, 0);
  const A = bodySolids(computePose(fs[0])), B = bodySolids(computePose(fs[1]));
  let need = Math.max(0, MIN_CENTRE_GAP - dl);
  for (const a of A) for (const b of B) {
    const r = segSegDist(a.a, a.b, b.a, b.b);
    const over = a.r + b.r - r.d;
    if (over <= 0) continue;
    // closest points: how much of their separation already lies along the centre axis decides how far to slide
    const pa = add(a.a, scale(sub(a.b, a.a), r.s)), pb = add(b.a, scale(sub(b.b, b.a), r.t));
    const sep = sub(pb, pa), along = dot(sep, ax);
    const lateral = Math.hypot(...sub(sep, scale(ax, along)));
    const reach = a.r + b.r;
    if (lateral >= reach) continue;
    // slide along the axis until the pair is reach apart in 3D
    need = Math.max(need, Math.sqrt(reach * reach - lateral * lateral) - along);
  }
  return round(Math.min(need, 0.6), 1e6);
}

export function settleOverlaps(fs, poses) {
  for (let i = 0; i < fs.length; i++) {
    const f = fs[i], o = fs[1 - i];
    const a = f.action;
    const committed = f.state === 'down' || f.state === 'dead' || f.state === 'clinch' ||
      (f.state === 'action' && a && (a.kind === 'attack' || a.kind === 'counter' || a.kind === 'feint') && a.phase !== 'recovery');
    let target = [0, 0, 0];
    if (!committed && o && o.state !== 'dead') {
      if (segBlocked(restingSeg(f, [0, 0, 0]), o, poses[1 - i])) {
        // the clear turn nearest where the weapon already is (hysteresis: no flipping side to side),
        // then the smallest overall
        target = null; let best = Infinity;
        for (const set of [DEFLECT_TRIES, DRAW_TRIES]) {
          for (const t of set) {
            const cost = deflectCost(t, f.deflect);
            if (cost < best && !segBlocked(restingSeg(f, t), o, poses[1 - i])) { target = t; best = cost; }
          }
          if (target) break;
        }
        target ??= f.deflect;   // wedged: hold where it is
      }
    }
    // ease gently back to rest, but get out quickly when the weapon is actually inside something
    const inside = target.some((x) => x !== 0) ? segBlocked(restingSeg(f, f.deflect), o, poses[1 - i]) : false;
    const gap = Math.hypot(target[0] - f.deflect[0], target[1] - f.deflect[1], target[2] - f.deflect[2]);
    const k = inside ? (gap > DEFLECT_MAX_STEP ? DEFLECT_MAX_STEP / gap : 1) : Math.min(1, DEFLECT_RATE * DT);
    f.deflect = f.deflect.map((x, j) => round(x + (target[j] - x) * k, 1e6));
    if (f.deflect.every((x) => Math.abs(x) < 1e-4)) f.deflect = [0, 0, 0];
  }
}

function makeFighter(id, loadout, rules, pos, yaw) {
  const rl = rulesLoadout(loadout);
  const profile = sanitizeProfile(rules.profile(rl));
  const armorCondition = {}, armorMax = {};
  const desc = rules.describe?.();
  for (const slot of Object.keys(loadout.armor ?? {})) if (loadout.armor[slot]) { armorCondition[slot] = 1; armorMax[slot] = armorMaxPoints(slot, loadout.armor[slot], desc); }
  return {
    id, loadout, profile, rawProfile: rules.profile(rl),
    shieldWant: 'up', shieldRaise: 1, shieldCondition: 1, shieldBroken: false, armorCondition, armorMax, balance: 1, prevShield: null,
    pos, vel: v(0, 0, 0), yaw,
    guard: { h: 0, s: 0 }, guardTarget: { h: 0, s: 0 }, guardSetAt: -1, guardSettledAt: 0,
    state: 'idle', stateT: 0, action: null, actionSeq: 0,
    stamina: profile.staminaMax, vitality: 100,
    counterUntil: -1, punishUntil: -1, punishOn: null, rollOpenUntil: -1, heaveReadyAt: 0, skidUntil: -1, clinch: null,
    walkPhase: 0, stepAmp: 0, stepDir: [0, 1], weave: 0,
    prevWeapon: null, prevAux: null, deflect: [0, 0, 0],
    stats: { attacks: 0, feints: 0, counters: 0, hits: 0, haftHits: 0, blocked: 0, parried: 0, whiffs: 0, kicks: 0, punches: 0, shoves: 0, bashes: 0, grapples: 0, throws: 0, evades: 0, rolls: 0, dodged: 0, damageDealt: 0, knockdowns: 0 },
  };
}

const KNOCKDOWN_ODDS = 40;

export function fighterView(f) {
  return {
    id: f.id, loadout: rulesLoadout(f.loadout), profile: f.rawProfile, stamina: f.stamina, staminaMax: f.profile.staminaMax,
    armorCondition: { ...f.armorCondition }, shieldCondition: f.shieldBroken ? 0 : f.shieldCondition, shieldRaise: f.shieldRaise,
    vitality: f.vitality, state: f.state, action: f.state === 'action' ? f.action.kind : null,
    phase: f.state === 'action' ? f.action.phase : null,
    guarding: f.state === 'idle' && Math.abs(f.guard.h - f.guardTarget.h) + Math.abs(f.guard.s - f.guardTarget.s) < 0.05,
    speed: len(f.vel),
  };
}

// What the opponent can see of you (delayed). Feints look like real attacks.
export function publicSnapshot(f, t) {
  const a = f.state === 'action' ? f.action : null;
  const stam = f.stamina / f.profile.staminaMax;
  return {
    pos: [round(f.pos[0]), 0, round(f.pos[2])], vel: [round(f.vel[0]), 0, round(f.vel[2])], yaw: round(f.yaw),
    guard: { h: round(f.guard.h, 100), s: round(f.guard.s, 100) }, shieldRaise: round(f.shieldRaise, 100), shieldBroken: f.shieldBroken,
    state: f.state, stateT: round(f.stateT, 100),
    action: a ? {
      kind: a.kind === 'feint' ? 'attack' : a.kind, phase: a.phase,
      progress: round(a.t / Math.max(a.dur, 1e-6), 100), style: a.style ?? null, height: a.height ?? null,
      elapsed: round(t - a.startedAt, 100), dir: a.dir ?? null, ranged: a.ranged ?? null,
    } : null,
    staminaBucket: stam > 0.6 ? 'fresh' : stam > 0.25 ? 'winded' : 'exhausted',
    vitality: Math.round(f.vitality / 5) * 5,
  };
}

// A one-handed blade or haft leaves the other hand free once the shield is gone (fists and two-handers do not).
export function offHandFree(weapon) { return weapon.hands !== 2 && weapon.id !== 'unarmed' && weapon.id !== 'knuckles'; }

export class World {
  // collision: test-only knobs for the swept shield/weapon/body test (defaults are what matches use).
  // potions: { red: ids|id|null, blue: … }, the flasks each corner carries this round (potions.js; FLASKS of
  // them, kinds may repeat). A bare id is one flask (recordings from before the belt).
  constructor({ seed, rules, red, blue, collision = {}, options = {}, potions = {}, spells = {} }) {
    // shieldBreak: ON by default (shield blocks cost the shield, not stamina); a match may turn it off.
    // Armor wears out per piece; both come back whole next round.
    this.options = { flexibleLashes: true, shieldBreak: true, ...options };
    this.collision = { sweepStep: SWEEP_STEP, sweepMin: 4, sweepMax: 48, ...collision };
    this.seed = seed >>> 0;
    this.rules = rules;
    this.rng = makeRng(this.seed);
    this.tick = 0;
    this.t = 0;
    this.events = [];
    this.over = false;
    this.winner = null;
    this.endReason = null;
    const r = normalizeLoadout(red, rules), b = normalizeLoadout(blue, rules);
    this.fighters = [makeFighter('red', r, rules, v(0, 0, -2.2), 0), makeFighter('blue', b, rules, v(0, 0, 2.2), Math.PI)];
    for (const f of this.fighters) {
      const ids = [].concat(potions[f.id] ?? []).filter((id) => POTIONS[id]);
      f.flasks = ids.map((id) => ({ id, drunk: false, at: -1, until: -1 }));
      f.potion = f.flasks[0] ?? null;   // the headline flask: live one, else next corked, else the last drunk
      // this round's spellbook (picked before the bell); old replays fall back to the loadout's single spell
      const book = (spells[f.id] ?? []).filter((s) => SPELL_IDS.includes(s));
      f.spells = book.length ? book.slice(0, SPELL.book) : [spellOf(f.loadout)];
      f.spellReadyAt = SPELL.first;
    }
    this.zones = [];         // area spells on the ground: { id, kind, spell, owner, center, r, t, dur, ... }
    this.projectiles = [];   // shots in flight: { id, kind, owner, pos, vel, ttl, firedAt, reflected }
    this.shotSeq = 0;
    this.history = []; // public snapshots per tick, for perception delay
    this.pushHistory();
  }

  get red() { return this.fighters[0]; }
  get blue() { return this.fighters[1]; }
  other(f) { return f === this.fighters[0] ? this.fighters[1] : this.fighters[0]; }

  log(type, who, detail = {}, text = '') {
    this.events.push({ tick: this.tick, t: round(this.t, 1000), type, who: who?.id ?? who ?? null, ...detail, text });
  }

  pushHistory() {
    this.history.push([publicSnapshot(this.fighters[0], this.t), publicSnapshot(this.fighters[1], this.t)]);
    if (this.history.length > 64) this.history.shift();
  }

  // Delayed view of fighter index i.
  perceived(i) {
    const k = Math.max(0, this.history.length - 1 - PERCEPTION_DELAY_TICKS);
    return this.history[k][i];
  }

  // ---- actions ---------------------------------------------------------------------
  // d: centre-to-centre distance when the action starts. Weapon range shapes attack timing:
  // short weapons are quicker (quicker still up close); medium and long weapons crowded inside their
  // `crowded` distance swing slowly (catalog.js weaponRange). Inside `jammed` a long weapon cannot swing at all.
  timings(f, kind, weapon, style, d = 9) {
    const m = f.profile.actionSpeedMul * this.potionMul(f, 'actionMul');
    if ((kind === 'attack' || kind === 'counter' || kind === 'feint') && isMMA(f.loadout) && weapon.id === 'unarmed') {
      // MMA boxes 5x faster than the lightest real weapon: its whole timing, divided (the swing at least 3 ticks so it still lands)
      const t = this.timings(f, kind, WEAPONS[LIGHTEST_WEAPON], style, d);
      return [t[0] / MMA.speed, Math.max(3 * DT, t[1] / MMA.speed), t[2] / MMA.speed];
    }
    if (kind === 'attack' || kind === 'counter' || kind === 'feint') {
      const styleMul = { overhead: 1.12, thrust: 0.9, horizontal_r: 1.0, horizontal_l: 1.05, diag_r: 1.0, diag_l: 1.04 }[style] ?? 1;
      const R = weaponRange(weapon.id, this.options.flexibleLashes);
      const quick = R.quick * (d < R.close ? 1.15 : 1);
      const cramp = d < R.crowded ? (R.cls === 'long' ? 1.55 : 1.2) : 1;
      let windup = weapon.windup * styleMul * cramp / (m * quick);
      if (kind === 'counter') windup *= 0.55;
      const active = (style === 'thrust' ? 0.16 / m : 2.95 / (weapon.swingSpeed * m)) * (cramp > 1 ? 1.25 : 1) / quick;
      return [windup, active, weapon.recovery * (cramp > 1 ? 1.15 : 1) / (m * quick)];
    }
    if (kind === 'shoot') { const r = RANGED[f.shotKind ?? f.loadout.ranged] ?? RANGED.arrow; return [r.windup / m, SHOT.activeT, r.recovery / m]; }
    const t = TIMINGS[kind];
    const mul = kind === 'evade' || kind === 'roll' || kind === 'slip' ? 1 : 1 / m;
    return [t[0] * mul, t[1] * mul, t[2] * mul];
  }

  tryStart(f, req) {
    if (!req) return false;
    const opp = this.other(f);
    const weapon = WEAPONS[f.loadout.weapon];
    const kind = req.kind;
    const legal = {
      attack: true, feint: true, evade: true, slip: true, roll: true, kick: true, shove: true, grapple: true,
      counter: this.t <= f.counterUntil && f.loadout.shield !== 'tower',   // a tower is for turtling: no counter-strikes behind it
      bash: SHIELDS[f.loadout.shield].radius > 0 && !f.shieldBroken && f.shieldRaise >= 0.6,
      drink: !!this.nextFlask(f, req.potion),
      // the arm that held the shield is free: a one-hander can throw a jab with it
      punch: !!f.shieldBroken && offHandFree(weapon),
      // a shield OR a ranged weapon, never both: the ranged pick at long range. Spells: anyone, any page of this
      // round's book, one every SPELL.gap s; the self-cast Mend at any range, everything else from range
      shoot: opp.state !== 'dead' && (req.magic
        ? this.t >= (f.spellReadyAt ?? 0) && f.spells.includes(req.spell ?? f.spells[0]) && (RANGED[req.spell ?? f.spells[0]].self || len(sub(opp.pos, f.pos)) >= RANGED_MIN)
        : !!RANGED[f.loadout.ranged] && len(sub(opp.pos, f.pos)) >= RANGED_MIN),
    }[kind];
    if (!legal) return false;
    const d = len(sub(opp.pos, f.pos));
    const R = weaponRange(weapon.id, this.options.flexibleLashes);
    // Power shove: a long weapon's haft driven two-handed into a foe who got inside, once every 20 s.
    const power = kind === 'shove' && !!req.power;
    if (power && (R.cls !== 'long' || d > R.crowded + 0.15 || this.t < (f.heaveReadyAt ?? 0))) return false;
    if ((kind === 'attack' || kind === 'counter' || kind === 'feint') && d < R.jammed) {
      // chest to chest with a long weapon: no room to bring it round. Kick, shove or bash out to range.
      if (this.t - (f.lastCrampedAt ?? -9) >= CRAMPED_LOG_GAP) {
        f.lastCrampedAt = this.t;
        this.log('cramped', f, { weapon: weapon.id, dist: round(d, 100) }, `${f.id} is too close to swing the ${weapon.name.toLowerCase()}`);
      }
      return false;
    }
    const view = fighterView(f);
    if (!this.rules.canStart(view, { kind, weapon })) { return false; }
    // Out of a roll: the next attack is free and quick, or the flask comes up fast.
    const opening = this.t <= (f.rollOpenUntil ?? -1) && (kind === 'attack' || kind === 'drink');
    if (opening) f.rollOpenUntil = -1;
    const cost = opening && kind === 'attack' ? 0 : Math.max(0, +this.rules.actionCost(view, { kind, weapon, power }) || 0);
    f.stamina = Math.max(0, f.stamina - cost);
    f.shotKind = kind === 'shoot' ? (req.magic ? req.spell ?? f.spells[0] : f.loadout.ranged) : null;
    if (kind === 'shoot' && req.magic) f.spellReadyAt = this.t + SPELL.gap;
    let [windup, active, recovery] = this.timings(f, kind, weapon, req.style, d);
    if (this.options.impactBalance && weapon.id === 'maul' && (kind === 'attack' || kind === 'counter')) { windup *= 1.10; recovery *= 1.12; }
    if (opening) { windup *= 0.6; if (kind === 'drink') { active *= 0.6; recovery *= 0.6; } }
    const a = {
      kind, phase: 'windup', t: 0, dur: windup, durs: { windup, active, recovery },
      startedAt: this.t, seq: ++f.actionSeq, contact: false,
      from: weaponPoseLocal(f),
    };
    if (kind === 'attack' || kind === 'counter' || kind === 'feint') {
      a.style = req.style; a.height = req.height; a.aim = aimDir(req.height, d);
      if (weapon.category === 'whip') a.lashMotion = d < .95 ? 'lashFlick' : d > 1.55 ? 'lashReach' : 'lashSweep';
      // New duels use the segmented lash arcs. A saved replay can still request all
      // experimental collision arcs with the explicit boolean option.
      if (this.options.weaponArcs === true || (this.options.weaponArcs === 'lash' && weapon.category === 'whip'))
        a.arc = attackArc(weapon, a, !f.shieldBroken && f.loadout.shield !== 'none');
      if (kind === 'feint') { a.feintAt = req.at; a.then = req.then ?? null; }
      if (d < R.crowded) a.cramped = R.cls;     // crowded: slow, and a long weapon only lands its haft
      if (R.cls === 'short' && d < R.close) a.close = true;
    }
    if (kind === 'evade' || kind === 'roll') a.dir = norm(v(req.dir[0], 0, req.dir[1]));
    // slip: dir[0] leans the head left (-1) or right (+1); dir[1] > 0.5 ducks under instead
    if (kind === 'slip') a.dir = [clamp(+req.dir?.[0] || 0, -1, 1), (req.dir?.[1] ?? 0) > 0.5 ? 1 : 0];
    if (opening) a.fromRoll = true;
    if (power) { a.power = true; f.heaveReadyAt = this.t + HEAVE_COOLDOWN; }
    if (kind === 'punch') f.vel = add(f.vel, v(Math.sin(f.yaw) * 1.8, 0, Math.cos(f.yaw) * 1.8));   // the jab steps in behind the fist
    f.action = a;
    f.state = 'action';
    if (kind === 'counter') f.counterUntil = -1;
    const st = f.stats;
    if (kind === 'attack') st.attacks++;
    else if (kind === 'feint') st.feints++;
    else if (kind === 'counter') { st.counters++; st.attacks++; }
    else if (kind === 'kick') st.kicks++;
    else if (kind === 'punch') st.punches++;
    else if (kind === 'shove') st.shoves++;
    else if (kind === 'bash') st.bashes++;
    else if (kind === 'grapple') st.grapples++;
    else if (kind === 'evade') st.evades++;
    else if (kind === 'slip') st.slips = (st.slips ?? 0) + 1;
    else if (kind === 'roll') st.rolls++;
    else if (kind === 'shoot') { st.shots = (st.shots ?? 0) + 1; if (req.magic) st.spells = (st.spells ?? 0) + 1; }
    if (kind === 'drink') { const fl = this.nextFlask(f, req.potion); a.potion = fl.id; a.flask = f.flasks.indexOf(fl); }
    if (kind === 'shoot') { a.ranged = f.shotKind; if (req.magic) a.magic = true; }
    const what = a.style ? `${kind} ${a.style.replace('_', ' ')} ${a.height}` : kind;
    this.log('action', f, { kind, style: a.style ?? null, height: a.height ?? null, feint: kind === 'feint', fromRoll: !!opening, power }, `${f.id} starts ${power ? 'a power shove with the haft' : what}${kind === 'feint' ? ' (feint)' : ''}${opening ? ' out of the roll' : ''}`);
    return true;
  }

  invulnerable(f) { return f.state === 'action' && f.action.kind === 'roll' && f.action.phase !== 'recovery'; }

  // ---- potions ---------------------------------------------------------------------
  // the corked flask a drink would open: the one asked for if it can be drunk, else the first that can
  nextFlask(f, want) {
    const ok = (p) => !p.drunk && canDrink(p.id, f);
    return (want && f.flasks?.find((p) => p.id === want && ok(p))) || f.flasks?.find(ok) || null;
  }
  liveFlasks(f) { return (f.flasks ?? []).filter((p) => p.drunk && this.t < p.until); }
  potionLive(f) { const l = this.liveFlasks(f); return l.length ? POTIONS[l[l.length - 1].id] : null; }
  headFlask(f) {
    const fl = f.flasks ?? [], live = this.liveFlasks(f);
    return live[live.length - 1] ?? fl.find((p) => !p.drunk) ?? fl[fl.length - 1] ?? null;
  }
  // every live flask and frost chill multiply together
  potionMul(f, key) {
    return this.liveFlasks(f).reduce((m, p) => m * (POTIONS[p.id][key] ?? 1), 1) * (this.t < (f.chillUntil ?? -1) ? ELEMENTS.frost[key] ?? 1 : 1)
      * (key === 'moveMul' && this.t < (f.hobbleUntil ?? -1) ? MMA.hobble.moveMul : 1)
      * (key === 'moveMul' && this.t < (f.rootUntil ?? -1) ? 0 : 1)
      * (key === 'moveMul' && this.t < (f.slowUntil ?? -1) ? MASTERIES.slow.moveMul : 1);   // a cudgel or lash dragged at the legs   // vines (or ice) hold the feet fast   // legs kicked out from under them
  }

  // ---- MMA head movement: an MMA fighter slips 70% of what would land on the body ------------------------------
  // Rolled once per blow or shot (deterministic, the world's own dice). Not while tied up, knocked down or
  // staggered, nor in the middle of their own committed strike.
  mmaDodge(def, att, what) {
    if (!isMMA(def.loadout) || def.state === 'dead' || def.state === 'down' || def.state === 'stagger' || def.state === 'clinch') return false;
    if (this.punishing(att, def)) return false;   // the sure follow-up after a grapple is broken or a choke stuffed
    if (def.state === 'action' && def.action.phase === 'active' && def.action.kind !== 'slip' && def.action.kind !== 'evade') return false;
    if (this.rng.next() >= MMA.dodge) return false;
    const toAtt = norm(sub(att.pos, def.pos)), { r: rt } = basis(def.yaw);
    const side = dot(rt, toAtt) > 0 ? -1 : 1, duck = what === 'high' ? 1 : 0;
    if (def.state === 'idle') {
      // the body shows it: a free, instant slip off the line (no stamina, it is their trade)
      const [windup, active, recovery] = this.timings(def, 'slip', WEAPONS[def.loadout.weapon], null, 1);
      def.action = { kind: 'slip', phase: 'active', t: 0, dur: active, durs: { windup, active, recovery }, startedAt: this.t, seq: ++def.actionSeq, contact: false, from: weaponPoseLocal(def), dir: [side, duck], made: true, mma: true };
      def.state = 'action';
    }
    def.counterUntil = this.t + COUNTER_WINDOW + 0.25;
    def.stats.dodged++; def.stats.mmaDodges = (def.stats.mmaDodges ?? 0) + 1;
    const head = computePose(def).joints.head;
    this.log('slip', def, { attacker: att.id, dir: [side, duck], at: head, mma: true, what }, `${def.id} ${duck ? 'ducks under' : 'slips'} ${att.id}'s ${what}`);
    return true;
  }

  // ---- enchantments: a clean body hit (not the haft) from a flaming or frost weapon leaves a status ----------
  elementHit(att, def, haft, o, zone) {
    const e = ELEMENTS[att.loadout.element ?? 'none'];
    if (!e?.status || haft || def.state === 'dead') return;
    if (e.status === 'corrode') {   // acid: any landed blow, armour or flesh
      const fresh = !(this.t < (def.acidUntil ?? -1));
      def.acidUntil = round(this.t + e.dur, 1e6);
      if (fresh) this.log('corrode', def, { by: att.id, dur: e.dur }, `${def.id} is splashed with acid (${e.dur}s)`);
      return;
    }
    if (e.status === 'root') {   // vines: only where the blow found bare flesh
      const slot = { head: 'head', torso: 'torso', arms: 'torso', legs: 'legs' }[zone] ?? 'torso';
      const bare = !(def.armorCondition[slot] > 0);
      if (!bare || !(o?.vitalityDamage > 0)) return;
      const fresh = !(this.t < (def.rootUntil ?? -1));
      def.rootUntil = round(this.t + e.dur, 1e6);
      if (fresh) this.log('root', def, { by: att.id, dur: e.dur, zone }, `vines wrap ${def.id}'s bare ${zone}: rooted for ${e.dur}s`);
      return;
    }
    if ((e.status === 'burn' || e.status === 'poison') && !(o?.vitalityDamage > 0)) return;   // fire and venom only take hold on flesh: armour first
    if (e.status === 'shock') {   // storm: a chance, on any landed swing, to stun the target outright
      if (this.rng.next() >= e.chance) return;
      def.shockUntil = round(this.t + e.stun, 1e6);
      this.enterStagger(def, e.stun, 'stunned');
      this.log('shock', def, { by: att.id, dur: e.stun, element: 'storm' }, `${def.id} is stunned by the charged blow`);
      return;
    }
    if (e.status === 'rend') {   // thorns: the barbs tear at whatever armour took the blow
      for (const [slot, w] of Object.entries(o?.armorWear ?? {})) this.wearArmor(def, slot, Math.max(0.01, w * e.rend), 'thorns');
      return;
    }
    if (e.status === 'poison') return this.poison(att, def, POISON.dur);
    const key = e.status === 'burn' ? 'burnUntil' : 'chillUntil';
    const fresh = !(this.t < (def[key] ?? -1));
    def[key] = round(this.t + e.dur, 1e6);
    if (e.status === 'burn') def.burnRate = e.burnPerSec ?? ELEMENTS.fire.burnPerSec;
    if (fresh) this.log(e.status, def, { by: att.id, dur: e.dur }, `${def.id} ${e.status === 'burn' ? (e.id === 'darkflame' ? 'is wreathed in dark flame' : 'catches fire') : 'is chilled'} (${e.dur}s)`);
  }
  elementTick(f) {
    if (f.state === 'dead') return;
    const burn = this.t < (f.burnUntil ?? -1), sick = this.t < (f.poisonUntil ?? -1), acid = this.t < (f.acidUntil ?? -1);
    if (!burn && !sick && !acid) return;
    f.vitality = Math.max(0, f.vitality - ((burn ? (f.burnRate ?? ELEMENTS.fire.burnPerSec) : 0) + (sick ? POISON.perSec : 0) + (acid ? ELEMENTS.acid.perSec : 0)) * DT);
    if (f.vitality <= 0) { f.state = 'dead'; this.log('ko', f, { by: burn ? 'burning' : sick ? 'poison' : 'acid' }, `${f.id} ${burn ? 'burns down' : sick ? 'succumbs to the poison' : 'is eaten away by the acid'}`); this.finish(this.other(f).id, 'ko'); }
  }
  poison(att, def, dur) {
    const fresh = !(this.t < (def.poisonUntil ?? -1));
    def.poisonUntil = round(this.t + dur, 1e6);
    if (fresh) this.log('poison', def, { by: att.id, dur }, `${def.id} is poisoned (${dur}s)`);
  }
  // wear an armour piece directly (thorns, briar), logging the break; a broken piece stays broken
  wearArmor(f, slot, w, why) {
    const before = f.armorCondition?.[slot];
    if (!(before > 0) || !(w > 0)) return;
    f.armorCondition[slot] = round(Math.max(0, before - w), 1e6);
    if (f.armorCondition[slot] === 0) this.log('armor_break', f, { slot, why }, `${f.id}'s ${slot} armor gives way (${why})`);
  }
  // special armour: blows that land on a briar piece scratch the striker's own armour; a storm-plate piece may stun them
  armorReply(att, def, o) {
    for (const [slot, w] of Object.entries(o?.armorWear ?? {})) {
      if (!(w > 0) || att.state === 'dead') continue;
      const m = (this.matDesc ??= this.rules.describe?.()?.materials ?? {})[def.loadout.armor?.[slot]];
      if (m?.thorns) {
        const back = ['torso', 'head', 'legs'].find((s) => att.armorCondition?.[s] > 0);
        if (back) this.wearArmor(att, back, w * m.thorns, 'briar thorns');
        else att.stamina = Math.max(0, att.stamina - 4);
      }
      if (m?.shock && this.rng.next() < m.shock) {
        att.shockUntil = round(this.t + 0.5, 1e6);
        this.enterStagger(att, 0.5, 'shocked');
        this.log('shock', att, { by: def.id, dur: 0.5, armor: slot }, `${att.id} is jolted by ${def.id}'s storm-plate`);
      }
    }
  }

  bleedTick(f) {
    if (!(f.bleedRate > 0) || f.state === 'dead') return;
    f.vitality = Math.max(0, f.vitality - f.bleedRate * DT);
    f.bleedRate *= Math.exp(-DT / BLEED.clot);
    if (f.bleedRate < 0.02) f.bleedRate = 0;
    if (f.vitality <= 0) { f.state = 'dead'; this.log('ko', f, { by: 'bleeding' }, `${f.id} bleeds out`); this.finish(this.other(f).id, 'ko'); }
  }

  // ---- ranged ----------------------------------------------------------------------
  // The shot leaves the off hand at chest height, aimed at where the shooter last SAW the target's chest
  // (perception delay), so a target moving across the line makes it miss.
  fire(f) {
    const r = RANGED[f.action?.ranged ?? f.loadout.ranged] ?? RANGED.arrow;
    const opp = this.other(f);
    const seen = this.perceived(this.fighters.indexOf(opp)).pos;
    if (r.area) return this.castArea(f, r, seen);
    const pose = computePose(f);
    const from = add(lerp(pose.joints.shoulderL, pose.joints.handL, 0.8), v(0, 0.05, 0));
    const target = v(seen[0], 1.3, seen[2]);
    const dir = norm(sub(target, from));
    const flat = Math.hypot(target[0] - from[0], target[2] - from[2]);
    const tof = flat / r.speed;
    // lob a dropping shot just enough to land on target
    const vel = add(scale(dir, r.speed), v(0, r.drop * tof * 0.5, 0));
    const p = { id: ++this.shotSeq, kind: r.id, owner: f.id, pos: from, prev: from, vel, ttl: SHOT.ttl, firedAt: this.t, reflected: 0, passed: null };
    this.projectiles.push(p);
    const magic = !!f.action?.magic;
    this.log('shot', f, { ranged: r.id, magic, shot: p.id, from: from.map((x) => round(x, 100)), dist: round(len(sub(opp.pos, f.pos)), 100) }, `${f.id} ${{ fireball: 'hurls a fireball', iceball: 'flings an ice shard', arrow: 'looses an arrow', crossbow: 'shoots a crossbow bolt', revolver: 'fires the revolver' }[r.id]}${magic ? ' — the shield is gone, so the spell comes out' : ''}`);
  }

  // ---- area spells: nothing flies; the spell lands on the ground and works on whoever is inside, caster too ----
  castArea(f, r, seen) {
    const A = r.area;
    const at = A.kind === 'wave' || A.kind === 'mend' ? v(f.pos[0], 0, f.pos[2]) : v(seen[0], 0, seen[2]);
    const z = { id: ++this.shotSeq, kind: A.kind, spell: r.id, owner: f.id, center: at.map((x) => round(x, 1000)), r: A.r ?? 0, t: 0, dur: A.dur ?? A.delay ?? (A.reach / A.speed), next: A.every ?? 0, hit: {} };
    this.zones.push(z);
    const say = { storm: 'calls down a thunderstorm', blizzard: 'calls up a blizzard', eruption: 'makes the ground glow under', wave: 'stamps a quake into the sand', mend: 'glows with mending light' }[A.kind];
    this.log('shot', f, { ranged: r.id, magic: true, area: A.kind, zone: z.id, center: z.center, r: z.r, dur: z.dur }, `${f.id} ${say}${A.kind === 'eruption' ? ` ${this.other(f).id}` : ''}`);
  }

  // flat damage from an area spell, straight to health (no armour roll: a lightning bolt does not care for plate)
  zoneHurt(z, f, dmg, why, at) {
    if (f.state === 'dead' || this.over || dmg <= 0) return false;
    if (this.invulnerable(f)) return false;   // rolled through it
    if (this.options.impactBalance) dmg *= (this.options.impactBalance >= 2 ? { storm: 1.75, eruption: 1.90, wave: 1.68 } : { storm: 1.25, eruption: 1.55, wave: 1.45 })[z.kind] ?? 1;
    if (isMMA(f.loadout) && z.owner !== f.id) dmg *= MMA.spellMul;
    dmg *= 1 - Math.min(0.8, f.rawProfile?._resist ?? 0);   // netherite turns magic aside
    f.vitality = Math.max(0, f.vitality - dmg);
    const att = this.fighters.find((x) => x.id === z.owner);
    if (att && att !== f) { att.stats.damageDealt += dmg; att.stats.spellHits = (att.stats.spellHits ?? 0) + 1; }
    this.log('zone_hit', f, { spell: z.spell, zone: z.id, area: z.kind, damage: round(dmg, 10), at: at?.map((x) => round(x, 100)), by: z.owner, self: z.owner === f.id }, `${why} hits ${f.id}${z.owner === f.id ? ' (their own spell!)' : ''} — ${round(dmg, 10)} dmg`);
    if (f.vitality <= 0) { f.state = 'dead'; this.log('ko', f, { by: z.spell }, `${f.id} falls to the ${RANGED[z.spell].name.toLowerCase()}`); this.finish(this.other(f).id, 'ko'); }
    return true;
  }

  stepZones() {
    if (!this.zones.length) return;
    const keep = [];
    for (const z of this.zones) {
      z.t += DT;
      const A = RANGED[z.spell].area, c = z.center;
      const flat = (f) => Math.hypot(f.pos[0] - c[0], f.pos[2] - c[2]);
      if (this.over) continue;
      if (z.kind === 'storm') {
        // a bolt every `every` s: some aimed at whoever stands in the storm, the rest anywhere under the cloud
        z.next -= DT;
        if (z.next <= 0 && z.t < z.dur) {
          z.next += A.every;
          const inside = this.fighters.filter((f) => f.state !== 'dead' && flat(f) <= z.r);
          let p;
          if (inside.length && this.rng.next() < A.aim) {
            const f = inside[Math.floor(this.rng.next() * inside.length)];
            const ang = this.rng.next() * Math.PI * 2, rr = this.rng.next() * 0.8;
            p = v(f.pos[0] + Math.cos(ang) * rr, 0, f.pos[2] + Math.sin(ang) * rr);
          } else {
            const ang = this.rng.next() * Math.PI * 2, rr = Math.sqrt(this.rng.next()) * z.r;
            p = v(c[0] + Math.cos(ang) * rr, 0, c[2] + Math.sin(ang) * rr);
          }
          this.log('bolt', z.owner, { zone: z.id, at: p.map((x) => round(x, 100)) }, '');
          for (const f of this.fighters) {
            if (Math.hypot(f.pos[0] - p[0], f.pos[2] - p[2]) > A.strike) continue;
            if (this.zoneHurt(z, f, A.dmg, 'a lightning bolt', v(f.pos[0], 1.4, f.pos[2])) && f.state !== 'dead') {
              f.shockUntil = round(this.t + A.stun, 1e6);
              this.enterStagger(f, A.stun, 'struck by lightning');
            }
          }
        }
      } else if (z.kind === 'blizzard') {
        for (const f of this.fighters) {
          if (f.state === 'dead' || flat(f) > z.r) continue;
          f.chillUntil = Math.max(f.chillUntil ?? -1, round(this.t + 0.6, 1e6));
          if (!this.invulnerable(f)) {
            const damage = A.perSec * DT * (this.options.impactBalance >= 2 ? 1.75 : this.options.impactBalance ? 1.45 : 1);
            f.vitality = Math.max(0, f.vitality - damage);
            const att = this.fighters.find((x) => x.id === z.owner);
            if (att !== f) att.stats.damageDealt += damage;
            if (f.vitality <= 0) { f.state = 'dead'; this.log('ko', f, { by: 'blizzard' }, `${f.id} freezes in the blizzard`); this.finish(this.other(f).id, 'ko'); }
          }
        }
      } else if (z.kind === 'eruption') {
        if (z.t >= A.delay && !z.done) {
          z.done = true;
          this.log('erupt', z.owner, { zone: z.id, at: c }, '');
          for (const f of this.fighters) {
            if (flat(f) > z.r) continue;
            if (this.zoneHurt(z, f, A.dmg, 'the eruption', v(f.pos[0], 0.8, f.pos[2])) && f.state !== 'dead') {
              f.burnUntil = round(this.t + ELEMENTS.fire.dur, 1e6);
              this.knockDown(f, 'eruption');
            }
          }
        }
      } else if (z.kind === 'wave') {
        // a ring rolling out from the caster; it catches whoever it passes who is on their feet and not rolling
        const R = A.speed * z.t;
        z.r = round(R, 1000);
        for (const f of this.fighters) {
          if (f.id === z.owner || z.hit[f.id] || Math.abs(flat(f) - R) > A.band) continue;
          z.hit[f.id] = true;
          if (f.state === 'down' || f.state === 'dead') continue;
          if (this.zoneHurt(z, f, A.dmg, 'the quake', v(f.pos[0], 0.2, f.pos[2])) && f.state !== 'dead') {
            f.stamina = Math.max(0, f.stamina - 22);
            this.enterStagger(f, 0.9, 'quake');
          } else if (f.state !== 'dead') this.log('shot_dodge', f, { ranged: 'quake', how: 'roll', attacker: z.owner }, `${f.id} rolls over the quake`);
        }
      } else if (z.kind === 'mend') {
        const f = this.fighters.find((x) => x.id === z.owner);
        if (f.state !== 'dead') f.vitality = Math.min(100, f.vitality + (A.heal / A.dur) * DT);
      }
      if (z.t < z.dur + (z.kind === 'storm' ? 0.4 : 0)) keep.push(z);
    }
    this.zones = keep;
  }

  stepProjectiles(poses, poses0) {
    if (!this.projectiles.length) return;
    const keep = [];
    for (const p of this.projectiles) {
      const r = RANGED[p.kind];
      p.prev = p.pos;
      p.vel = add(p.vel, v(0, -r.drop * DT, 0));
      p.pos = add(p.pos, scale(p.vel, DT));
      p.ttl -= DT;
      const gone = p.ttl <= 0 || p.pos[1] < 0 || Math.hypot(p.pos[0], p.pos[2]) > ARENA.radius + 1.5;
      if (this.over || gone) { if (gone && !this.over) this.log('shot_spent', p.owner, { shot: p.id, ranged: p.kind }, ''); continue; }
      const di = this.fighters.findIndex((f) => f.id !== p.owner);
      const def = this.fighters[di], att = this.other(def);
      if (def.state === 'dead' || p.passed === def.id) { keep.push(p); continue; }
      if (this.shotContact(p, r, att, def, poses[di], poses0?.[di])) continue;   // spent on contact
      // past them without contact: whatever they were doing got them out of the way
      const toward = dot(sub(def.pos, p.pos), p.vel), was = dot(sub(def.pos, p.prev), p.vel);
      if (toward < 0 && was >= 0 && Math.hypot(p.pos[0] - def.pos[0], p.pos[2] - def.pos[2]) < 1.2) {
        p.passed = def.id;
        const how = def.state === 'action' ? def.action.kind : def.state === 'down' ? 'down' : 'moved';
        if (how === 'slip' || how === 'evade' || how === 'roll' || how === 'moved') {
          def.stats.dodged++;
          this.log('shot_dodge', def, { shot: p.id, ranged: p.kind, how, attacker: att.id }, `${def.id} ${how === 'slip' ? (def.action.dir[1] ? 'ducks under' : 'slips') : how === 'roll' ? 'rolls under' : how === 'evade' ? 'sidesteps' : 'steps off the line of'} ${att.id}'s ${r.name.toLowerCase()} shot`);
        }
      }
      keep.push(p);
    }
    this.projectiles = keep;
  }

  // Returns true when the shot is used up. Order: roll i-frames, shield, the weapon (reflect or parry), the body.
  shotContact(p, r, att, def, pose, pose0) {
    const a = p.prev, b = p.pos;
    const near = (c) => segSegDist(a, b, c.a, c.b).d < c.r + r.radius;
    const bodyHit = pose.caps.find(near);
    if (this.invulnerable(def) && (bodyHit || pointSegDist(def.pos, a, b) < 0.6)) {
      p.passed = def.id; def.stats.dodged++;
      this.log('shot_dodge', def, { shot: p.id, ranged: p.kind, how: 'roll', attacker: att.id }, `${def.id} rolls through ${att.id}'s ${r.name.toLowerCase()} shot`);
      return false;
    }
    // shield: the shot stops dead in the boards and takes nothing out of them
    const S = pose.shield;
    if (S && S.active && !def.shieldBroken && S.raise >= SHIELD_ACTIVE_RAISE) {
      const n = S.normal, c = S.center;
      const da = dot(n, sub(a, c)), db = dot(n, sub(b, c));
      if (da > 0 && db <= 0.02) {
        const q = lerp(a, b, Math.abs(da - db) > 1e-9 ? clamp(da / (da - db), 0, 1) : 1);
        const dd = sub(q, c);
        if (len(sub(dd, scale(n, dot(n, dd)))) <= S.radius + r.radius) {
          def.stats.blocked++;
          this.impact(att, def, 'projectile', { projectile: r, blockedBy: 'shield', speed: len(p.vel), damageType: Object.keys(r.dmg)[0] });
          this.log('shot_block', def, { shot: p.id, ranged: p.kind, by: 'shield', at: q.map((x) => round(x, 100)), attacker: att.id }, `${def.id} catches ${att.id}'s ${r.name.toLowerCase()} shot on the shield`);
          return true;
        }
      }
    }
    // the blade: swung into the shot it goes back where it came from; a set guard turns it aside
    // the blade sweeps between ticks: test it at a few points along that sweep, not only where it ended up
    const ws = pose.weapon, w0 = pose0?.weapon ?? ws;
    let bladeD = Infinity;
    if (ws) for (const u of [0, 0.25, 0.5, 0.75, 1]) bladeD = Math.min(bladeD, segSegDist(a, b, lerp(w0.a, ws.a, u), lerp(w0.b, ws.b, u)).d);
    if (ws && def.loadout.weapon !== 'unarmed' && bladeD < 0.07 + r.radius) {
      const at = lerp(a, b, 0.5).map((x) => round(x, 100));
      const swinging = def.state === 'action' && (def.action.kind === 'attack' || def.action.kind === 'counter') && def.action.phase === 'active';
      if (swinging && r.id !== 'lightning' || swinging && p.reflected === 0 && r.id === 'lightning') {
        // reflected: back at the shooter's chest, a little faster, now theirs to dodge
        const target = v(att.pos[0], 1.3, att.pos[2]);
        p.vel = scale(norm(sub(target, p.pos)), len(p.vel) * SHOT.reflectSpeed);
        p.owner = def.id; p.reflected++; p.passed = null; p.ttl = SHOT.ttl;
        def.action.contact = true; def.stats.reflects = (def.stats.reflects ?? 0) + 1;
        this.log('reflect', def, { shot: p.id, ranged: p.kind, at, attacker: att.id }, `${def.id} swats ${att.id}'s ${r.name.toLowerCase()} back at them!`);
        return false;
      }
      const set = def.state === 'idle' && def.guardSetAt >= p.firedAt - 0.4 && this.t - def.guardSettledAt <= PARRY_WINDOW * 3;
      if (set) {
        def.stats.parried++;
        this.impact(att, def, 'projectile', { projectile: r, blockedBy: 'weapon', parry: true, speed: len(p.vel), damageType: Object.keys(r.dmg)[0] });
        this.log('shot_parry', def, { shot: p.id, ranged: p.kind, at, attacker: att.id }, `${def.id} parries ${att.id}'s ${r.name.toLowerCase()} shot aside`);
        return true;
      }
      if (def.state === 'idle' || def.state === 'action') {
        this.impact(att, def, 'projectile', { projectile: r, blockedBy: 'weapon', speed: len(p.vel), damageType: Object.keys(r.dmg)[0] });
        this.log('shot_block', def, { shot: p.id, ranged: p.kind, by: 'weapon', at, attacker: att.id }, `${def.id} blocks ${att.id}'s ${r.name.toLowerCase()} shot with the ${WEAPONS[def.loadout.weapon].name.toLowerCase()}`);
        return true;
      }
    }
    if (!bodyHit) return false;
    if (!p.mmaRolled) {
      p.mmaRolled = true;
      if (SPELL_IDS.includes(p.kind)) p.mmaRolled = 'spell';   // magic cannot be slipped: spells are MMA's bane   // one roll per shot: slipped, it flies on past
      if (p.mmaRolled !== 'spell' && this.mmaDodge(def, att, `${r.name.toLowerCase()} shot`)) { p.passed = def.id; return false; }
    }
    const zone = bodyHit.zone, damageType = Object.keys(r.dmg)[0];
    const hp = lerp(a, b, 0.5).map((x) => round(x, 100));
    const { o } = this.impact(att, def, 'projectile', { projectile: r, zone, damageType, speed: len(p.vel), reflected: p.reflected > 0 });
    att.stats.hits = (att.stats.hits ?? 0) + 1;
    this.log('shot_hit', def, { shot: p.id, ranged: p.kind, zone, at: hp, attacker: att.id, damage: round(o.vitalityDamage, 10), reflected: p.reflected > 0, note: o.note }, `${att.id}'s ${p.reflected ? 'returned ' : ''}${r.name.toLowerCase()} shot hits ${def.id} in the ${zone}${o.note ? ` (${o.note})` : ''}`);
    if (def.state !== 'dead') this.shotEffect(r, att, def, p, o);   // magic and heavy shots work through armour
    return true;
  }

  // what a clean hit does on top of the damage
  shotEffect(r, att, def, p, o) {
    const t = this.t;
    if (r.effect === 'freeze') { def.chillUntil = round(t + ELEMENTS.frost.dur * 1.5, 1e6); def.rootUntil = round(t + 0.9, 1e6); this.enterStagger(def, 0.9, 'frozen solid'); this.log('chill', def, { by: att.id, dur: 0.9, frozen: true }, `${def.id} is frozen solid`); }
    else if (r.effect === 'burn') { const fresh = !(t < (def.burnUntil ?? -1)); def.burnUntil = round(t + ELEMENTS.fire.dur, 1e6); if (fresh) this.log('burn', def, { by: att.id, dur: ELEMENTS.fire.dur }, `${def.id} catches fire`); }
    else if (r.effect === 'chill') { const fresh = !(t < (def.chillUntil ?? -1)); def.chillUntil = round(t + ELEMENTS.frost.dur * 1.5, 1e6); if (fresh) this.log('chill', def, { by: att.id, dur: ELEMENTS.frost.dur * 1.5 }, `${def.id} is chilled`); }
    else if (r.effect === 'shock') { def.shockUntil = round(t + 0.7, 1e6); def.stamina = Math.max(0, def.stamina - 15); this.enterStagger(def, 0.7, 'shocked'); }
    else if (r.effect === 'stagger') this.enterStagger(def, 0.55, 'crossbow bolt');
    else if (r.effect === 'hail') { const fresh = !(t < (def.chillUntil ?? -1)); def.chillUntil = round(t + ELEMENTS.frost.dur, 1e6); this.enterStagger(def, 0.35, 'hail'); if (fresh) this.log('chill', def, { by: att.id, dur: ELEMENTS.frost.dur }, `${def.id} is chilled by the hail`); }
    else if (r.effect === 'push') { const away = norm(v(p.vel[0], 0, p.vel[2])); def.vel = add(def.vel, scale(away, 6 * 80 / def.profile.mass)); def.lastKnockAt = t; this.enterStagger(def, 0.3, 'blown back'); }
    else if (r.effect === 'poison') { if (o?.vitalityDamage > 0) this.poison(att, def, POISON.dur * 1.4); }
    else if (r.effect === 'quake') { def.stamina = Math.max(0, def.stamina - 22); this.enterStagger(def, 0.9, 'quake'); }
    else if (r.effect === 'knockdown') this.knockDown(def, 'meteor');
    else if (r.effect === 'drain') { if (o?.vitalityDamage > 0 && att.state !== 'dead') { const gain = o.vitalityDamage * 0.5; att.vitality = Math.min(100, att.vitality + gain); this.log('drain', att, { from: def.id, gain: round(gain, 10) }, `${att.id} drains ${round(gain, 10)} health from ${def.id}`); } }
    else if (r.effect === 'knock') { const away = norm(v(p.vel[0], 0, p.vel[2])); def.vel = add(def.vel, scale(away, 2.5 * 80 / def.profile.mass)); this.enterStagger(def, 0.35, 'shot'); }
    // 'bleed' (arrow) needs nothing extra: a pierce to flesh already opens a wound
  }

  drink(f, i) {
    const fl = f.flasks[i] ?? this.nextFlask(f);
    if (!fl || fl.drunk) return;
    const p = POTIONS[fl.id];
    fl.drunk = true; fl.at = this.t; fl.until = this.t + p.dur;
    f.potion = this.headFlask(f);
    if (p.vitNow) f.vitality = Math.min(100, f.vitality + p.vitNow);
    this.log('potion', f, { potion: p.id, effect: p.effect, dur: p.dur }, `${f.id} drinks the ${p.name.toLowerCase()} (${p.effect.toLowerCase()})`);
  }

  potionTick(f) {
    for (const fl of f.flasks ?? []) if (fl.drunk && !fl.ended && this.t >= fl.until && POTIONS[fl.id].dur > 0) {
      fl.ended = true; this.log('potion_end', f, { potion: fl.id }, `${f.id}'s ${POTIONS[fl.id].effect.toLowerCase()} wears off`);
    }
    if (f.flasks?.length) f.potion = this.headFlask(f);
    for (const fl of this.liveFlasks(f)) this.flaskTick(f, POTIONS[fl.id]);
  }
  flaskTick(f, p) {
    if (p.vitPerSec) f.vitality = Math.min(100, f.vitality + p.vitPerSec * DT);
    if (p.stamPerSec) f.stamina = Math.min(f.profile.staminaMax, f.stamina + p.stamPerSec * DT);
    if (p.armorPerSec) for (const slot of Object.keys(f.armorCondition)) {
      const c = f.armorCondition[slot];
      if (c > 0 && c < 1) f.armorCondition[slot] = Math.min(1, c + p.armorPerSec * DT);   // a broken piece (0) stays broken
    }
  }

  enterStagger(f, secs, why) {
    if (secs <= 0 || f.state === 'dead' || f.state === 'down') return;
    if (f.clinch) this.endClinch(f.clinch.partner === 'red' ? this.red : this.blue, f, false);
    f.state = 'stagger';
    f.action = null;
    f.stateT = Math.max(f.stateT, secs);
    if (secs >= 0.3) this.log('stagger', f, { secs: round(secs, 100), why }, `${f.id} staggered ${round(secs, 100)}s (${why})`);
  }

  knockDown(f, why) {
    if (f.state === 'dead') return;
    // knockdowns are very rare (user spec): a throw always floors, anything else only 1 time in KNOCKDOWN_ODDS;
    // the rest of the time the fighter keeps their feet and reels instead
    if (why !== 'thrown' && this.rng.next() * KNOCKDOWN_ODDS >= 1) { this.enterStagger(f, 0.7, `${why}, kept their feet`); return; }
    if (f.clinch) this.endClinch(this.other(f), f, false);
    f.state = 'down'; f.action = null; f.stateT = DOWN_TIME;
    f.stats.knockdowns++;
    this.log('knockdown', f, { why }, `${f.id} is knocked down (${why})`);
  }

  // ---- contact ---------------------------------------------------------------------
  applyOutcome(att, def, im, raw) {
    const o = sanitizeOutcome(raw);
    // a block (shield or weapon, parried or not) never costs the blocker stamina (user spec): guarding is the safe choice
    if (im.blockedBy && im.blockedBy !== 'none') o.defenderStamina = 0;
    if (im.kind === 'projectile' && SPELL_IDS.includes(im.projectile?.id)) o.vitalityDamage *= 1 - Math.min(0.8, def.rawProfile?._resist ?? 0);   // netherite turns magic aside
    if (isMMA(def.loadout) && im.kind === 'projectile' && SPELL_IDS.includes(im.projectile?.id)) o.vitalityDamage *= MMA.spellMul;
    else if (isMMA(def.loadout) && im.kind === 'weapon' && im.zone && (!im.blockedBy || im.blockedBy === 'none') && this.punishing(att, def)) {
      {
        // double on whatever the blow bites: armour that holds takes twice the wear, flesh twice the damage
        o.vitalityDamage *= MMA.punish.mul; att.punishUntil = -1;
        for (const k of Object.keys(o.armorWear ?? {})) o.armorWear[k] *= MMA.punish.mul;
        att.stats.punishes = (att.stats.punishes ?? 0) + 1;
        this.log('punish', att, { target: def.id, damage: round(o.vitalityDamage, 10) }, `${att.id} makes ${def.id} pay — a sure hit for double ${o.vitalityDamage > 0 ? `damage (${round(o.vitalityDamage, 10)})` : 'armour wear'}`);
      }
    }
    if (im.kind === 'weapon') this.masteryBefore(att, def, im, o);
    def.vitality = Math.max(0, def.vitality - o.vitalityDamage);
    def.stamina = Math.max(0, def.stamina - o.defenderStamina);
    att.stamina = Math.max(0, att.stamina - o.attackerStamina);
    att.stats.damageDealt += o.vitalityDamage;
    if (this.t < (def.acidUntil ?? -1)) for (const k in o.armorWear ?? {}) o.armorWear[k] *= ELEMENTS.acid.wearMul;   // corroded plate gives
    for (const [slot, w] of Object.entries(o.armorWear ?? {})) {
      if (def.armorCondition[slot] === undefined || w <= 0) continue;
      const before = def.armorCondition[slot];
      def.armorCondition[slot] = Math.max(0, before - w);
      if (before > 0 && def.armorCondition[slot] === 0) this.log('armor_break', def, { slot }, `${def.id}'s ${slot} armor gives way`);
    }
    if (this.options.shieldBreak && o.shieldWear > 0 && !def.shieldBroken && im.blockedBy === 'shield') {
      const durability = shieldDurability(def.loadout.shield, def.loadout.shieldMat, this.options.shieldWearVersion ?? SHIELD_WEAR_REFORGED);
      def.shieldCondition = Math.max(0, def.shieldCondition - o.shieldWear / durability);
      if (def.shieldCondition === 0) {
        def.shieldBroken = true;
        this.log('shield_break', def, {}, `${def.id}'s shield splinters and falls away`);
      }
    }
    // a cut or pierce that got through to flesh opens a wound
    if ((im.kind === 'weapon' || im.kind === 'projectile') && im.blockedBy === 'none' && (im.damageType === 'cut' || im.damageType === 'pierce') && o.vitalityDamage >= BLEED.min && def.state !== 'dead') {
      const was = def.bleedRate ?? 0;
      def.bleedRate = Math.min(BLEED.cap, was + o.vitalityDamage * BLEED.perDamage);
      def.stats.wounds = (def.stats.wounds ?? 0) + 1;
      this.log('bleed', def, { zone: im.zone, rate: round(def.bleedRate, 100), fresh: was < 0.05 }, was < 0.05 ? `${def.id} is bleeding from the ${im.zone}` : `${def.id} bleeds harder`);
    }
    def.balance = Math.max(0, def.balance - (o.knockback * 0.07 + o.defenderStagger * 0.25 + (o.knockdown ? 0.5 : 0)));
    if (o.knockback > 0) {
      const away = norm(v(def.pos[0] - att.pos[0], 0, def.pos[2] - att.pos[2]));
      def.vel = add(def.vel, scale(away, o.knockback * (80 / def.profile.mass)));
      def.lastKnockAt = this.t;
    }
    if (o.knockdown) this.knockDown(def, o.note || im.kind);
    else if (o.defenderStagger > 0) this.enterStagger(def, o.defenderStagger, o.note || im.kind);
    if (o.attackerStagger > 0) this.enterStagger(att, o.attackerStagger * (im.parry ? WEAPONS[att.loadout.weapon].parriedMul ?? 1 : 1), im.parry ? 'parried' : 'recoil');
    if (im.kind === 'weapon' && def.vitality > 0) this.masteryAfter(att, def, im, o);
    if (def.vitality <= 0 && def.state !== 'dead') {
      def.state = 'dead'; def.action = null; def.clinch = null;
      this.log('ko', def, { by: att.id }, `${def.id} is down for good — ${att.id} wins`);
      this.finish(att.id, 'ko');
    }
    return o;
  }

  // ---- weapon masteries (catalog MASTERIES) ------------------------------------------
  // Before the damage lands: a sapped attacker hits weak, a vexing one hits hard, a grazing swing
  // bites through a block, a cleaving one bites armour harder.
  masteryBefore(att, def, im, o) {
    const t = this.t, clean = im.zone && (!im.blockedBy || im.blockedBy === 'none');
    if (t < (att.sapUntil ?? -1) && o.vitalityDamage > 0) { o.vitalityDamage *= MASTERIES.sap.mul; att.sapUntil = -1; }
    if (clean && t < (att.vexUntil ?? -1) && o.vitalityDamage > 0) { o.vitalityDamage *= MASTERIES.vex.mul; att.vexUntil = -1; this.log('mastery', att, { mastery: 'vex', target: def.id }, `${att.id} follows through on the opening`); }
    const m = WEAPONS[att.loadout.weapon]?.mastery;
    if (m === 'graze' && im.blockedBy && im.blockedBy !== 'none' && !im.parry && o.vitalityDamage < MASTERIES.graze.chip) {
      o.vitalityDamage = MASTERIES.graze.chip;
      this.log('mastery', att, { mastery: 'graze', target: def.id }, `${att.id}'s swing grazes past the guard`);
    }
    if (m === 'cleave' && clean) for (const k of Object.keys(o.armorWear ?? {})) o.armorWear[k] *= MASTERIES.cleave.wear;
  }
  // After a clean hit: the weapon's trick on the struck fighter.
  masteryAfter(att, def, im, o) {
    const m = WEAPONS[att.loadout.weapon]?.mastery, t = this.t;
    if (!m || !im.zone || (im.blockedBy && im.blockedBy !== 'none') || def.state === 'dead') return;
    const say = (text) => this.log('mastery', att, { mastery: m, target: def.id }, text);
    if (m === 'slow') { const fresh = !(t < (def.slowUntil ?? -1)); def.slowUntil = round(t + MASTERIES.slow.dur, 1e6); if (fresh) say(`${def.id} is hobbled`); }
    else if (m === 'push') {
      const away = norm(v(def.pos[0] - att.pos[0], 0, def.pos[2] - att.pos[2]));
      def.vel = add(def.vel, scale(away, MASTERIES.push.shove * 80 / def.profile.mass)); def.lastKnockAt = t; say(`${att.id} drives ${def.id} back`);
    } else if (m === 'topple' && def.state !== 'down' && (im.zone === 'legs' || def.balance < MASTERIES.topple.balance)) { say(`${att.id} topples ${def.id}`); this.knockDown(def, 'toppled'); }
    else if (m === 'sap') def.sapUntil = round(t + MASTERIES.sap.dur, 1e6);
    else if (m === 'vex') att.vexUntil = round(t + MASTERIES.vex.dur, 1e6);
    else if (m === 'nick' && (im.damageType === 'cut' || im.damageType === 'pierce') && o.vitalityDamage > 0 && o.vitalityDamage < BLEED.min) {
      def.bleedRate = Math.min(BLEED.cap, (def.bleedRate ?? 0) + MASTERIES.nick.bleed);
      say(`${att.id} nicks ${def.id} open`);
    }
  }

  impact(att, def, kind, extra, before) {
    const im = {
      kind, attacker: fighterView(att), defender: fighterView(def),
      weapon: null, style: null, zone: null, damageType: 'none', speed: 0, blockedBy: 'none', parry: false, counter: false,
      ...extra,
    };
    let tweak = null;
    if (this.options.impactBalance && im.zone && im.blockedBy === 'none') {
      if (kind === 'projectile') {
        const p = im.projectile;
        const k = ({ fireball: 1.65, iceball: 1.35, hail: 1.4, holy: 1.55, meteor: 1.8, aero: 1.15, bio: 1.15, drain: 1.3 })[p?.id];
        if (k) tweak = { ...im, projectile: { ...p, dmg: Object.fromEntries(Object.entries(p.dmg).map(([d, v]) => [d,v*k*(this.options.impactBalance >= 2 && ['fireball','holy','meteor'].includes(p.id) ? 1.12 : 1)])) } };
      } else if (kind === 'weapon' && att.loadout.weapon === 'maul' && im.damageType === 'blunt' && !im.haft && !im.cramped) {
        // Scale damage and armor wear together. Blocks still use the existing shield rules.
        const out = sanitizeOutcome(this.rules.resolveImpact(im));
        out.vitalityDamage *= 1.16;
        out.knockback *= 1.20;
        for (const k in out.armorWear ?? {}) out.armorWear[k] *= 1.16;
        if (before) before(sanitizeOutcome(out));
        return { im, o: this.applyOutcome(att, def, im, out) };
      }
    }
    const raw = this.rules.resolveImpact(tweak ?? im);
    if (before) before(sanitizeOutcome(raw));
    const o = this.applyOutcome(att, def, im, raw);
    return { im, o };
  }

  isParry(def, att) {
    // Guard target set after the attack began, and the guard arrived just before contact.
    // Some weapons telegraph so plainly that the parry window is wider (catalog parryEase, e.g. the hatchet).
    const ease = WEAPONS[att.loadout.weapon].parryEase ?? 1;
    return def.guardSetAt >= att.action.startedAt && this.t - def.guardSettledAt <= PARRY_WINDOW * ease;
  }

  // Where does a blade sweep meet a shield disc? Two tests per substep, so nothing tunnels:
  //  1. the blade segment itself crosses (or lies against) the disc plane inside the rim;
  //  2. points along the blade travelled through the plane between the last substep and this one.
  // Returns { dist, ratio } (distance from the attacker's grip, radial position 0 centre .. 1 rim) or null.
  shieldContact(att, grip, prevSeg, seg, S) {
    const n = S.normal, c = S.center;
    if (dot(n, sub(att.pos, c)) <= 0) return null;          // shield faces away from the attacker
    const R = S.radius + 0.03;
    const radialOf = (p) => { const d = sub(p, c); return len(sub(d, scale(n, dot(n, d)))); };
    let best = null;
    const consider = (p) => {
      const r = radialOf(p);
      if (r <= R && (!best || len(sub(p, grip)) < best.dist)) best = { dist: len(sub(p, grip)), ratio: Math.min(1, r / S.radius), point: p };
    };
    const da = dot(n, sub(seg[0], c)), db = dot(n, sub(seg[1], c));
    if (da * db <= 0 && Math.abs(da - db) > 1e-9) consider(lerp(seg[0], seg[1], da / (da - db)));
    else {
      const near = Math.abs(da) < Math.abs(db) ? seg[0] : seg[1];
      if (Math.min(Math.abs(da), Math.abs(db)) < 0.03) consider(near);
    }
    if (prevSeg) for (const u of [0.35, 0.65, 1]) {
      const p0 = lerp(prevSeg[0], prevSeg[1], u), p1 = lerp(seg[0], seg[1], u);
      const d0 = dot(n, sub(p0, c)), d1 = dot(n, sub(p1, c));
      if (d0 * d1 < 0) consider(lerp(p0, p1, d0 / (d0 - d1)));
    }
    return best;
  }

  checkWeaponContact(att, def, poseA, poseD) {
    const a = att.action;
    const weapon = WEAPONS[att.loadout.weapon];
    const cur = poseA.weapon;
    const prev = att.prevWeapon ?? cur;
    const lash = this.options.flexibleLashes && weapon.category === 'whip';
    const sweepCord = lash && this.options.weaponArcs;
    const defGuarding = def.state === 'idle' || (def.state === 'action' && (def.action.kind === 'evade'));
    const defHasWeapon = WEAPONS[def.loadout.weapon].id !== 'unarmed';
    const shCur = poseD.shield && poseD.shield.active ? poseD.shield : null;
    const shPrev = def.prevShield && shCur ? def.prevShield : shCur;
    // substeps scale with how far the blade (and the shield) moved this tick
    const lashNow = lash ? lashPath(cur.grip, cur.b, a.phase, a.t / Math.max(a.dur, DT), 18, a) : null;
    const lashBefore = lash ? (att.prevLash ?? lashPath(prev.grip, prev.b, a.phase, a.t / Math.max(a.dur, DT), 18, a)) : null;
    const travel = Math.max(len(sub(cur.b, prev.b)), len(sub(cur.a, prev.a)) * 0.5,
      lash && lashBefore ? Math.max(...lashNow.map((p, j) => len(sub(p, lashBefore[j])))) : 0)
      + (shCur && shPrev ? len(sub(shCur.center, shPrev.center)) : 0);
    const cs = this.collision;
    const N = Math.min(cs.sweepMax, Math.max(cs.sweepMin, Math.ceil(travel / cs.sweepStep)));
    const strike = (w, k) => {
      const sb = lerp(w.prev.b, w.cur.b, k), gr = lerp(w.prev.grip, w.cur.grip, k);
      const sa = weapon.id === 'unarmed' ? sub(sb, scale(cur.dir, 0.12)) : add(gr, scale(norm(sub(sb, gr)), 0.08));
      return { sa, sb, gr };
    };
    let lastSeg = null;
    for (let i = 0; i <= N; i++) {
      const k = i / N;
      const { sa, sb, gr } = strike({ prev, cur }, k);
      const path = sweepCord ? lashBefore.map((p, j) => lerp(p, lashNow[j], k))
        : lash ? lashPath(gr, sb, a.phase, a.t / Math.max(a.dur, DT)) : [sa, sb];
      const oldPath = lash ? lashBefore.map((p, j) => lerp(p, lashNow[j], sweepCord ? Math.max(0, k - 1 / N) : k)) : null;
      const seg = lash ? [path[0], path[1]] : [sa, sb];
      const cands = [];
      if (shCur) {
        const S = { center: lerp(shPrev.center, shCur.center, k), normal: norm(lerp(shPrev.normal, shCur.normal, k)), radius: shCur.radius };
        let hit = lash ? null : this.shieldContact(att, gr, lastSeg, seg, S);
        if (lash) for (let j = 0; j < path.length - 1; j++) {
          const part = this.shieldContact(att, gr, oldPath ? [oldPath[j], oldPath[j+1]] : null, [path[j], path[j+1]], S);
          if (part && (!hit || part.dist < hit.dist)) hit = part;
        }
        if (hit && hit.ratio <= GLANCE_RATIO) cands.push({ type: 'shield', dist: hit.dist - 0.02, ratio: hit.ratio, point: hit.point });  // front-most surface wins ties
        // The outer rim only catches the blade. If the swing then carries on to the body the rim turns
        // it into a glancing contact; if it carries on into the shield's face it is a full block.
        else if (hit && (!a.rimCatch || hit.ratio < a.rimCatch.ratio)) a.rimCatch = { ratio: hit.ratio, tick: this.tick, point: hit.point };
      }
      if (defGuarding && defHasWeapon) {
        const dw = poseD.weapon;
        for (let j = 0; j < (sweepCord ? path.length - 1 : 1); j++) {
          const start = sweepCord ? path[j] : sa, end = sweepCord ? path[j + 1] : sb;
          const r = segSegDist(start, end, dw.a, dw.b);
          if (r.d < .07) {
            const point = lerp(start, end, r.s);
            cands.push({ type: 'weapon', point: sweepCord ? point : null, dist: len(sub(point, gr)) });
            break;
          }
        }
      }
      let zone = null, zoneDist = Infinity, bestPen = Infinity, bodyPoint = null;
      for (const c of poseD.caps) {
        const parts = lash ? path.slice(0, -1).map((p, j) => ({ ...segSegDist(p, path[j+1], c.a, c.b), j })) : [segSegDist(sa, sb, c.a, c.b)];
        for (const r of parts) {
          const pen = r.d - c.r - (lash ? 0.035 : 0.02);
          if (pen < 0 && pen < bestPen) {
            bestPen = pen;
            zone = c.zone;
            if (lash) bodyPoint = lerp(path[r.j], path[r.j + 1], r.s);
            zoneDist = lash ? (r.j + r.s) * len(sub(path.at(-1), path[0])) / (path.length - 1)
              : len(sub(lerp(sa, sb, r.s), gr));
          }
        }
      }
      if (zone) {
        // where on the weapon it landed: 0 at the hand, 1 at the tip (the strike zone is WEAPONS[].strike)
        const bladeLen = Math.max(1e-6, len(sub(sb, gr)));
        const frac = weapon.id === 'unarmed' ? 1 : Math.min(1, zoneDist / bladeLen);
        cands.push({ type: 'body', dist: zoneDist, zone, frac, point: bodyPoint });
      }
      lastSeg = seg;
      if (!cands.length) continue;
      cands.sort((x, y) => x.dist - y.dist);
      const first = cands[0];
      const rim = first.type === 'body' && a.rimCatch && this.tick - a.rimCatch.tick <= 6 ? a.rimCatch : null;
      const firstType = rim ? 'shield' : first.type;
      const coverage = rim ? rim.ratio : first.ratio;
      const blockedBy = firstType === 'body' ? 'none' : firstType;
      const hitZone = firstType === 'body' ? first.zone : null;
      const glancing = !!rim;
      // Inside the striking zone the hit lands at full speed with the weapon's edge, point or head.
      // Nearer the hand it is the haft or the forte: a slow, blunt knock (the spacing lesson).
      // A long weapon swung while crowded only ever lands its haft, whatever part of it touches.
      const strikeStart = this.options.flexibleLashes && weapon.category === 'whip' ? 0.12 : weapon.strike?.[0] ?? 0;
      const haft = !!hitZone && !this.punishing(att, def) && ((first.frac ?? 1) < strikeStart || a.cramped === 'long');
      const crampMul = a.cramped === 'long' ? 0.7 : a.cramped ? 0.8 : 1;
      let speed = len(sub(cur.b, prev.b)) / DT;
      if (sweepCord) {
        const fraction = clamp(first.frac ?? first.dist / weapon.length, 0, 1);
        const node = fraction * (lashNow.length - 1);
        const left = Math.min(lashNow.length - 2, Math.floor(node));
        const now = lerp(lashNow[left], lashNow[left + 1], node - left);
        const before = lerp(lashBefore[left], lashBefore[left + 1], node - left);
        // Sudden changes in the shield clearance correction cannot create unbounded hit energy.
        speed = Math.min(len(sub(now, before)) / DT, weapon.swingSpeed * (weapon.length + weapon.reachArm));
      } else if (lash) {
        speed = Math.max(...path.map((p, j) => j ? len(sub(p, path[j - 1])) / DT : 0));
      }
      speed *= crampMul;
      if (haft) speed *= .45 * Math.max(.3, Math.min(1, first.frac / Math.max(.01, strikeStart)));
      const parry = blockedBy !== 'none' && this.isParry(def, att);
      const style = a.style;
      a.contact = true;
      if (hitZone && !a.dodgeRolled) {
        a.dodgeRolled = true;
        if (this.mmaDodge(def, att, hitZone === 'head' ? 'high' : `${style.replace('_', ' ')}`)) { a.dodged = true; return true; }   // swing carries on through empty air
      }
      // where along the blade it happened (for the viewer's sparks; never read by the rules)
      const point = lash ? rim?.point ?? first.point : null;
      const contactPoint = point ? point.map(value => round(value, 100))
        : [0, 1, 2].map((q) => round(gr[q] + norm(sub(sb, sa))[q] * (first.dist + (first.type === 'shield' ? 0.02 : 0)), 100));
      const shieldState = def.shieldBroken ? 'broken' : def.shieldRaise >= 0.99 ? 'raised' : def.shieldRaise <= 0.01 ? 'lowered' : 'moving';
      this.impact(att, def, 'weapon', {
        weapon: bladeOf(weapon, att.loadout.blade), style, zone: hitZone, damageType: hitZone ? (haft ? 'blunt' : damageTypeFor(weapon, style)) : 'none', speed, blockedBy, parry, haft,
        counter: a.kind === 'counter', glancing, shieldCoverage: firstType === 'shield' ? round(coverage, 100) : 0,
      }, (o) => {
        const order = cands.map((c) => c.type);
        this.log('contact', att, {
          target: def.id, first: firstType, order, rim: !!rim, glancing, shield: shieldState, shieldRaise: round(def.shieldRaise, 100),
          coverage: firstType === 'shield' ? round(coverage, 100) : null, substep: `${i}/${N}`,
          at: contactPoint, ...(hitZone ? { onWeapon: round(first.frac, 100), haft } : {}),
        }, `contact ${att.id}→${def.id}: ${order.join(' > ')} (shield ${shieldState}${firstType === 'shield' ? `, coverage ${round(coverage, 100)}${rim ? ' rim' : ''}` : ''}) — ${rim ? 'shield rim' : firstType} resolves first`);
        const res = { health: round(-o.vitalityDamage, 10), stamina: round(-o.defenderStamina, 10), stagger: round(o.defenderStagger, 100), shieldWear: round(o.shieldWear, 1000) };
        if (hitZone) {
          att.stats.hits++;
          this.elementHit(att, def, haft, o, hitZone);
          this.armorReply(att, def, o);
          if (haft) att.stats.haftHits++;
          this.log('hit', att, { target: def.id, zone: hitZone, style, height: a.height, damage: round(o.vitalityDamage, 10), speed: round(speed, 10), counter: a.kind === 'counter', haft, at: contactPoint, held: o.vitalityDamage === 0 && Object.values(o.armorWear ?? {}).some((x) => x > 0), element: att.loadout.element ?? 'none', ...res }, `${att.id} ${a.kind === 'counter' ? 'counters' : 'hits'} ${def.id}'s ${hitZone} with ${haft ? 'the haft (too close for the head)' : style.replace('_', ' ')} — ${round(o.vitalityDamage, 10)} dmg${o.note ? ` (${o.note})` : ''}`);
        } else {
          def.stats[parry ? 'parried' : 'blocked']++;
          if (parry) def.counterUntil = this.t + COUNTER_WINDOW;
          const type = parry ? 'parry' : glancing ? 'glance' : 'block';
          this.log(type, def, { attacker: att.id, by: blockedBy, style, height: a.height, glancing, at: contactPoint, ...res },
            `${def.id} ${parry ? 'parries' : glancing ? 'turns a glancing blow off the shield rim of' : 'blocks'} ${att.id}'s ${style.replace('_', ' ')} with ${blockedBy} — ${res.stamina} stamina, ${res.health} health, stagger ${res.stagger}s`);
        }
      });
      // MMA chokehold: a counter that lands up close takes the back and sinks the choke
      if (hitZone && a.kind === 'counter' && isMMA(att.loadout) && !this.over && att.state === 'action'
        && def.state !== 'dead' && def.state !== 'down' && len(sub(def.pos, att.pos)) <= MMA.chokeRange) {
        if (isReachy(def.loadout) && this.rng.next() < MMA.stuff) { this.stuffChoke(att, def); return true; }
        this.startChoke(att, def);
        return true;
      }
      if (att.state === 'action') this.toRecovery(att, poseA);
      return true;
    }
    return false;
  }

  checkAuxContact(att, def, poseA, poseD) {
    const a = att.action;
    const J = poseA.joints;
    let seg = null, sphere = null;
    if (a.kind === 'kick') seg = [J.kneeR, J.ankleR];
    if (a.kind === 'punch') seg = [J.elbowL, J.handL];
    if (a.kind === 'shove' || a.kind === 'grapple') seg = [J.handL, J.handR];
    if (a.kind === 'bash' && poseA.shield) sphere = poseA.shield;
    if (!seg && !sphere) return false;
    const hitsShield = () => {
      if (!poseD.shield || !poseD.shield.active) return false;
      const sh = poseD.shield;
      if (dot(sh.normal, sub(att.pos, sh.center)) <= 0) return false;
      if (seg) return pointSegDist(sh.center, seg[0], seg[1]) < sh.radius + 0.08;
      return len(sub(sphere.center, sh.center)) < sh.radius + sphere.radius + 0.04;
    };
    let zone = null;
    const legKick = a.kind === 'kick' && isMMA(att.loadout);
    // an MMA kick goes for the legs: try them before the torso
    const caps = legKick ? [...poseD.caps].sort((x, y) => (y.zone === 'legs') - (x.zone === 'legs')) : poseD.caps;
    for (const c of caps) {
      if (c.zone !== 'torso' && c.zone !== 'legs' && !(a.kind === 'bash' && c.zone === 'arms') && !(a.kind === 'punch' && c.zone === 'head')) continue;
      const d = seg ? segSegDist(seg[0], seg[1], c.a, c.b).d - c.r - 0.06 : pointSegDist(sphere.center, c.a, c.b) - c.r - sphere.radius;
      if (d < 0) { zone = c.zone; break; }
    }
    const shielded = hitsShield();
    if (!zone && !shielded) return false;
    a.contact = true;
    if (zone && !shielded && a.kind !== 'grapple' && !a.dodgeRolled) {
      a.dodgeRolled = true;
      if (this.mmaDodge(def, att, a.kind)) { a.dodged = true; return true; }
    }

    if (a.kind === 'grapple') {
      if (def.state === 'down' || def.state === 'dead') return false;
      if (def.state === 'action' && def.action.phase === 'active' && def.action.kind !== 'evade') {
        this.log('grapple_fail', att, { target: def.id }, `${att.id}'s grab is beaten by ${def.id}'s strike`);
        this.enterStagger(att, 0.3, 'grab stuffed');
        return true;
      }
      this.startClinch(att, def);
      return true;
    }
    const kind = a.kind;
    this.impact(att, def, kind, { zone: shielded ? null : zone, blockedBy: shielded ? 'shield' : 'none', speed: 3, power: !!a.power }, (o) =>
      this.log(kind, att, { target: def.id, shielded, stamina: round(o.defenderStamina, 10), power: !!a.power }, `${att.id} ${a.power ? 'power-shoves' : kind === 'bash' ? 'shield-bashes' : kind === 'punch' ? 'punches' : kind + 's'} ${def.id}${shielded ? ' into the shield' : ''}${o.note ? ` — ${o.note}` : ''}`));
    if (a.power) def.skidUntil = this.t + 0.3;
    if (legKick && zone === 'legs' && !shielded && def.state !== 'dead') {
      // chopped at the thigh or calf: slower feet for a while
      const fresh = !(this.t < (def.hobbleUntil ?? -1));
      def.hobbleUntil = round(this.t + MMA.hobble.dur, 1e6);
      if (fresh) this.log('hobble', def, { by: att.id, until: def.hobbleUntil }, `${att.id} chops ${def.id}'s leg — slowed`);
    }
    if (att.state === 'action') this.toRecovery(att, poseA);
    return true;
  }

  toRecovery(f, pose) {
    const a = f.action;
    a.from = weaponPoseLocal(f);
    a.phase = 'recovery'; a.t = 0; a.dur = a.durs.recovery;
  }

  // ---- clinch ----------------------------------------------------------------------
  startClinch(att, def) {
    for (const [f, role] of [[att, 'initiator'], [def, 'defender']]) {
      f.state = 'clinch'; f.action = null; f.stateT = 0;
      f.clinch = { partner: this.other(f).id, role, t: 0, choice: null };
    }
    this.log('clinch', att, { target: def.id }, `${att.id} grabs ${def.id} — clinch`);
  }

  // A long or two-handed weapon versus MMA: whoever wins free of the grappler (or stuffs the choke) gets a sure
  // follow-up. The grappler is stunned, cannot slip, and the next clean weapon hit lands for double.
  grantPunish(f, mma, why) {
    f.punishUntil = round(this.t + MMA.punish.window, 1e6); f.punishOn = mma.id;
    if (f.state === 'stagger') { f.state = 'idle'; f.stateT = 0; }
    this.enterStagger(mma, MMA.punish.stun, why);
    const away = norm(v(mma.pos[0] - f.pos[0], 0, mma.pos[2] - f.pos[2]));   // heaved off to the weapon's sweet spot
    mma.vel = add(mma.vel, scale(away, 2.0)); mma.lastKnockAt = this.t;
  }
  // the guaranteed punish: a stunned grappler inside the weapon's reach is hit square in the body even if the
  // swept line would have sailed over the hunch (the counter promised a sure hit, so it lands)
  landPunish(att, def, a) {
    a.contact = true;
    const weapon = WEAPONS[att.loadout.weapon], style = a.style;
    this.impact(att, def, 'weapon', {
      weapon: bladeOf(weapon, att.loadout.blade), style, zone: 'torso', damageType: damageTypeFor(weapon, style), speed: 14, blockedBy: 'none', parry: false, haft: false,
      counter: a.kind === 'counter', glancing: false, shieldCoverage: 0,
    }, (o) => {
      att.stats.hits++;
      this.elementHit(att, def, false, o, 'torso');
      this.armorReply(att, def, o);
      this.log('hit', att, { target: def.id, zone: 'torso', style, height: a.height, damage: round(o.vitalityDamage, 10), speed: 14, counter: a.kind === 'counter', haft: false, element: att.loadout.element ?? 'none', health: round(-o.vitalityDamage, 10) },
        `${att.id} lands the sure ${style.replace('_', ' ')} on ${def.id}'s torso — ${round(o.vitalityDamage, 10)} dmg${o.note ? ` (${o.note})` : ''}`);
    });
  }
  punishing(att, def) { return this.t < (att.punishUntil ?? -1) && att.punishOn === def.id; }
  stuffChoke(att, def) {
    if (att.state === 'action') this.toRecovery(att, computePose(att));
    def.stats.chokeStuffs = (def.stats.chokeStuffs ?? 0) + 1;
    this.log('choke_stuff', def, { from: att.id }, `${def.id} stuffs ${att.id}'s choke with the ${WEAPONS[def.loadout.weapon].name.toLowerCase()} haft — the counter is on`);
    this.grantPunish(def, att, 'choke stuffed');
  }

  // MMA only: the counter landed up close, so the MMA fighter slips round behind and locks a choke.
  startChoke(att, def) {
    att.action = null; def.action = null;
    att.state = 'clinch'; def.state = 'clinch'; att.stateT = 0; def.stateT = 0;
    att.clinch = { partner: def.id, role: 'choker', mode: 'choke', t: 0, choice: null, tries: 0, nextTry: 0.5 };
    def.clinch = { partner: att.id, role: 'choked', mode: 'choke', t: 0, choice: null, tries: 0, nextTry: 0.5 };
    att.stats.chokes = (att.stats.chokes ?? 0) + 1;
    this.log('choke', att, { target: def.id }, `${att.id} takes ${def.id}'s back — CHOKEHOLD`);
  }

  // The choker stays glued to the back; health drains until the foe escapes (a coin flip per attempt) or passes out.
  stepChoke(choker, choked) {
    const c = choked.clinch;
    choker.clinch.t += DT; c.t += DT;
    const { f: fw } = basis(choked.yaw);
    choked.vel = v(); choker.vel = v();
    choker.pos = sub(choked.pos, scale(fw, 0.17 * (bodyScale(choked).w + bodyScale(choker).w)));   // chest to back
    choker.yaw = choked.yaw;
    choked.vitality = Math.max(0, choked.vitality - MMA.chokeDrain * DT);
    choked.stamina = Math.max(0, choked.stamina - MMA.chokeStamina * DT);
    if (choked.vitality <= 0) {
      choked.state = 'dead'; choked.clinch = null; choker.state = 'idle'; choker.clinch = null;
      this.log('ko', choked, { by: choker.id, choke: true }, `${choked.id} passes out in ${choker.id}'s chokehold — ${choker.id} wins`);
      this.finish(choker.id, 'ko');
      return;
    }
    if (!c.choice || c.t < c.nextTry) return;
    c.choice = null;
    c.tries++; c.nextTry = c.t + MMA.tryGap;
    choked.stamina = Math.max(0, choked.stamina - MMA.escapeCost);
    if (this.rng.next() < MMA.escape) {
      this.log('choke_escape', choked, { from: choker.id, tries: c.tries, held: round(c.t, 100) }, `${choked.id} escapes the chokehold (attempt ${c.tries})`);
      this.endClinch(choker, choked, true);
      if (isReachy(choked.loadout)) this.grantPunish(choked, choker, 'choke broken');
      else this.enterStagger(choker, 0.25, 'choke escaped');
    } else {
      this.log('choke_hold', choker, { against: choked.id, tries: c.tries }, `${choked.id} fights the choke — ${choker.id} holds on (attempt ${c.tries} fails)`);
    }
  }

  endClinch(a, b, push) {
    for (const f of [a, b]) {
      if (f.state === 'clinch') { f.state = 'idle'; f.stateT = 0; }
      f.clinch = null;
    }
    if (push) {
      const away = norm(sub(b.pos, a.pos));
      a.vel = add(a.vel, scale(away, -1.8)); b.vel = add(b.vel, scale(away, 1.8));
    }
  }

  stepClinch() {
    const [r, b] = this.fighters;
    if (r.state !== 'clinch' || b.state !== 'clinch') return;
    if (r.clinch.mode === 'choke') return this.stepChoke(...(r.clinch.role === 'choker' ? [r, b] : [b, r]));
    r.clinch.t += DT; b.clinch.t += DT;
    // lock positions around their midpoint
    const mid = scale(add(r.pos, b.pos), 0.5);
    const axis = norm(v(b.pos[0] - r.pos[0], 0, b.pos[2] - r.pos[2]));
    r.pos = sub(mid, scale(axis, 0.3)); b.pos = add(mid, scale(axis, 0.3));
    r.vel = v(); b.vel = v();
    r.yaw = yawTo(r.pos, b.pos); b.yaw = yawTo(b.pos, r.pos);
    const t = r.clinch.t;
    if (t < 0.35) return;
    const choosers = this.fighters.filter((f) => f.clinch.choice);
    if (!choosers.length) {
      if (t > 2.2) { this.log('clinch_end', null, {}, 'clinch breaks apart on its own'); this.endClinch(r, b, true); }
      return;
    }
    const score = (f) => this.rng.next() * 0.5 + (f.stamina / f.profile.staminaMax) * 0.4 + (f.clinch.role === 'initiator' ? 0.1 : 0) + (f.profile.mass - 90) * 0.003 + (isMMA(f.loadout) ? MMA.clinch : 0);
    const sr = score(r), sb = score(b);
    const winner = sr >= sb ? r : b, loser = winner === r ? b : r;
    const choice = winner.clinch.choice;
    if (!choice) {
      // the loser tried something and was held
      loser.stamina = Math.max(0, loser.stamina - 6);
      this.log('clinch_hold', winner, { against: loser.id, tried: loser.clinch.choice }, `${winner.id} holds on; ${loser.id}'s ${loser.clinch.choice} fails`);
      loser.clinch.choice = null;
      return;
    }
    const view = fighterView(winner);
    winner.stamina = Math.max(0, winner.stamina - Math.max(0, +this.rules.actionCost(view, { kind: choice }) || 0));
    if (choice === 'throw') {
      winner.stats.throws++;
      this.endClinch(r, b, false);
      loser.vel = scale(norm(sub(loser.pos, winner.pos)), 1.5);
      this.impact(winner, loser, 'throw', { speed: 2 }, () => this.log('throw', winner, { target: loser.id }, `${winner.id} throws ${loser.id} to the ground`));
    } else {
      this.log('clinch_break', winner, { from: loser.id }, `${winner.id} breaks the clinch`);
      this.endClinch(r, b, true);
      if (isMMA(loser.loadout) && isReachy(winner.loadout)) this.grantPunish(winner, loser, 'grapple broken');
      else this.enterStagger(loser, 0.22, 'clinch break');
    }
  }

  // ---- main step -------------------------------------------------------------------
  step(controls) {
    if (this.over) { this.tick++; this.t = this.tick * DT; this.overT = (this.overT ?? 0) + DT; return; }
    const fs = this.fighters;
    const qc = controls.map(quantizeControl);
    const poses0 = fs.map((f) => computePose(f));

    // 1. controls -> intent
    fs.forEach((f, i) => {
      const c = qc[i];
      const opp = this.other(f);
      if (f.state === 'dead') return;
      const gt = { h: c.guard[0], s: c.guard[1] };
      if (Math.abs(gt.h - f.guardTarget.h) + Math.abs(gt.s - f.guardTarget.s) > 0.15) f.guardSetAt = this.t;
      f.guardTarget = gt;
      if (c.shield !== f.shieldWant && SHIELDS[f.loadout.shield].radius > 0 && !SHIELDS[f.loadout.shield].fixed && !f.shieldBroken) {
        f.shieldWant = c.shield;
        this.log('guard', f, { shield: c.shield, raise: round(f.shieldRaise, 100) }, `${f.id} ${c.shield === 'up' ? 'raises' : 'lowers'} the shield`);
      }
      if (f.state === 'clinch') {
        if (f.clinch.mode === 'choke') { if (f.clinch.role === 'choked' && c.action && ['escape', 'break', 'throw'].includes(c.action.kind)) f.clinch.choice = 'escape'; }
        else if (c.action && (c.action.kind === 'throw' || c.action.kind === 'break') && !f.clinch.choice) f.clinch.choice = c.action.kind;
      } else if (f.state === 'idle' && c.action) {
        this.tryStart(f, c.action);
      } else if (f.state === 'action' && c.action?.kind === 'punch' && f.action.phase === 'recovery' && (f.action.kind === 'attack' || f.action.kind === 'counter')) {
        // a second strike: the off hand follows the weapon in with a jab, cutting the recovery short
        if (this.tryStart(f, c.action)) f.action.followUp = true;
      } else if (f.state === 'action' && c.action?.kind === 'cancel' && f.action.phase === 'windup' && (f.action.kind === 'attack' || f.action.kind === 'counter')) {
        // late change of mind: an improvised feint
        f.action.kind = 'feint'; f.action.feintAt = 0; f.stats.feints++;
      }
      // facing
      const desired = c.face === 'opponent' ? yawTo(f.pos, opp.pos) : c.face;
      let rate = BASE.turn * f.profile.turnSpeedMul;
      if (f.state === 'action') rate *= f.action.phase === 'active' ? 0.25 : f.action.kind === 'evade' ? 0.5 : f.action.kind === 'roll' ? 0.15 : 0.6;
      if (f.state === 'stagger' || f.state === 'down' || f.state === 'clinch') rate = 0;
      const dy = wrapAngle(desired - f.yaw);
      f.yaw = wrapAngle(f.yaw + clamp(dy, -rate * DT, rate * DT));
      // movement
      const { f: fw, r: rt } = basis(f.yaw);
      let speedMul = 0;
      if (f.state === 'idle') speedMul = 1;
      else if (f.state === 'action') speedMul = f.action.kind === 'evade' || f.action.kind === 'roll' ? 0 : f.action.kind === 'slip' ? 0.3 : f.action.kind === 'drink' ? 0.35 : f.action.phase === 'windup' ? 0.4 : f.action.phase === 'active' ? 0.55 : 0.3;
      const mv = c.move;
      let mvLen = Math.hypot(mv[0], mv[1]);
      const mx = mvLen > 1 ? mv[0] / mvLen : mv[0], mz = mvLen > 1 ? mv[1] / mvLen : mv[1];
      // walking backward is slower than forward, as with real footwork
      const backMul = mz < 0 ? 0.75 : 1;
      const maxV = BASE.walk * f.profile.moveSpeedMul * this.potionMul(f, 'moveMul') * speedMul * backMul;
      const want = add(scale(rt, mx * maxV), scale(fw, mz * maxV));
      if (f.state === 'action' && f.action.kind === 'evade' && f.action.phase === 'active') {
        const d = f.action.dir;
        const burst = BASE.evadeSpeed * f.profile.moveSpeedMul * this.potionMul(f, 'moveMul');
        f.vel = add(scale(rt, d[0] * burst), scale(fw, d[2] * burst));
      } else if (f.state === 'action' && f.action.kind === 'roll' && f.action.phase === 'active') {
        // roll direction is locked in world space at the start, so turning mid-tumble does not steer it
        const a = f.action;
        if (!a.wdir) a.wdir = add(scale(rt, a.dir[0]), scale(fw, a.dir[2]));
        const burst = ROLL_SPEED * f.profile.moveSpeedMul * this.potionMul(f, 'moveMul') * (1 - 0.45 * a.t / a.dur);
        f.vel = scale(a.wdir, burst);
      } else if (f.state === 'idle' || f.state === 'action') {
        const accel = 14 * DT;
        f.vel = add(f.vel, scale(sub(want, f.vel), Math.min(1, accel)));
      } else {
        // sliding from knockback; a power shove keeps them skidding a little longer
        f.vel = scale(f.vel, f.state === 'down' ? 0.85 : this.t < (f.skidUntil ?? -1) ? 0.955 : 0.9);
      }
    });

    // 2. guards (and shield raise/lower)
    for (const f of fs) {
      if (f.state === 'dead') continue;
      const goal = f.shieldWant === 'up' && f.state !== 'down' ? 1 : 0;
      const stepR = DT / SHIELD_RAISE_TIME * (f.state === 'stagger' ? 0.5 : 1);
      f.shieldRaise = f.shieldRaise < goal ? Math.min(goal, f.shieldRaise + stepR) : Math.max(goal, f.shieldRaise - stepR);
    }
    for (const f of fs) {
      if (f.state === 'dead' || f.state === 'down') continue;
      const rate = BASE.guard * f.profile.guardSpeedMul * (f.loadout.shield === 'tower' && !f.shieldBroken ? SHIELDS.tower.guardMul ?? 1 : 1) * (f.state === 'stagger' || f.state === 'clinch' ? 0.25 : 1) * DT;
      const dh = f.guardTarget.h - f.guard.h, ds = f.guardTarget.s - f.guard.s;
      const d = Math.hypot(dh, ds);
      if (d <= rate) {
        if (d > 0.01) f.guardSettledAt = this.t;
        f.guard = { ...f.guardTarget };
      } else f.guard = { h: f.guard.h + dh / d * rate, s: f.guard.s + ds / d * rate };
    }

    // 3. advance timers and action phases
    for (const f of fs) {
      if (f.state === 'stagger' || f.state === 'down') {
        f.stateT -= DT;
        if (f.stateT <= 0) {
          if (f.state === 'down') { f.state = 'stagger'; f.stateT = 0.3; this.log('getup', f, {}, `${f.id} gets back up`); }
          else { f.state = 'idle'; f.stateT = 0; }
        }
      }
      if (f.state !== 'action') continue;
      const a = f.action;
      a.t += DT;
      if (a.kind === 'feint' && a.phase === 'windup' && a.t >= a.dur * a.feintAt) {
        this.log('feint', f, { style: a.style, height: a.height }, `${f.id} pulls the ${a.style.replace('_', ' ')} — feint`);
        const then = a.then;
        f.state = 'idle'; f.action = null;
        if (then) this.tryStart(f, { kind: 'attack', ...then });
        continue;
      }
      if (a.t >= a.dur) {
        if (a.phase === 'windup') { a.phase = 'active'; a.t = 0; a.dur = a.durs.active; if (a.kind === 'shoot') this.fire(f); }
        else if (a.phase === 'active') {
          if (a.kind === 'drink') this.drink(f, a.flask);
          else if (a.kind === 'shoot') { /* the shot left at the start of the active phase */ }
          else if (a.kind === 'roll') f.rollOpenUntil = this.t + a.durs.recovery + ROLL_OPENING;
          else if (!a.contact && a.kind !== 'evade' && !a.mma && (a.kind === 'attack' || a.kind === 'counter') && this.punishing(f, this.other(f))
            && len(sub(this.other(f).pos, f.pos)) <= (WEAPONS[f.loadout.weapon]?.length ?? 1) + 0.7) this.landPunish(f, this.other(f), a);
          else if (!a.contact && a.kind !== 'evade' && !a.mma) {
            const opp = this.other(f);
            if (a.kind === 'attack' || a.kind === 'counter') f.stats.whiffs++;
            this.log('whiff', f, { kind: a.kind, style: a.style ?? null }, `${f.id}'s ${a.style ? a.style.replace('_', ' ') : a.kind} misses`);
            if (len(sub(opp.pos, f.pos)) < 2.4 && opp.state !== 'dead') opp.counterUntil = this.t + COUNTER_WINDOW;
            // they made it miss with their head: a slip leaves them square and close, so the counter comes sooner and lasts longer
            if (opp.state === 'action' && opp.action.kind === 'slip' && (a.kind === 'attack' || a.kind === 'counter')) {
              opp.counterUntil = this.t + COUNTER_WINDOW + 0.25; opp.stats.dodged++; opp.action.made = true;
              this.log('slip', opp, { attacker: f.id, dir: opp.action.dir, at: computePose(opp).joints.head }, `${opp.id} ${opp.action.dir[1] ? 'ducks under' : 'slips'} ${f.id}'s ${a.style ? a.style.replace('_', ' ') : a.kind}`);
            }
          }
          this.toRecovery(f);
        } else { f.state = 'idle'; f.action = null; }
      }
    }

    // 4. contact
    const poses = fs.map((f) => computePose(f));
    for (let i = 0; i < 2 && !this.over; i++) {
      const att = fs[i], def = fs[1 - i];
      if (att.state !== 'action' || att.action.phase !== 'active' || att.action.contact) continue;
      if (def.state === 'dead') continue;
      if (this.invulnerable(def)) {
        // rolling through the strike: it passes clean through (and whiffs when its swing ends)
        if (!att.action.rolledThrough) {
          att.action.rolledThrough = true; def.stats.dodged++;
          this.log('rolled_through', def, { attacker: att.id, kind: att.action.kind }, `${def.id} rolls through ${att.id}'s ${att.action.style ? att.action.style.replace('_', ' ') : att.action.kind}`);
        }
        continue;
      }
      const k = att.action.kind;
      if (k === 'attack' || k === 'counter') this.checkWeaponContact(att, def, poses[i], poses[1 - i]);
      else if (k !== 'evade' && k !== 'slip' && k !== 'feint' && k !== 'drink' && k !== 'shoot') this.checkAuxContact(att, def, poses[i], poses[1 - i]);
    }
    this.stepProjectiles(poses, poses0);
    this.stepZones();
    this.stepClinch();

    // 5. integrate, keep inside the circle, separate bodies, keep inside the circle again
    // (the second clamp matters: the separation push can nudge a fighter back out)
    for (const f of fs) {
      f.pos = add(f.pos, scale(f.vel, DT));
      this.clampToCircle(f, true);
    }
    if (fs[0].state !== 'clinch') {
      // bodies collide limb against limb: head, torso, thighs, shins, upper arms and the shield face,
      // the same capsules the hits use, not a circle round the feet. Depth is measured across the ground plane.
      const d = sub(fs[1].pos, fs[0].pos);
      const dl = Math.hypot(d[0], d[2]);
      const pen = dl > 1e-6 ? bodyPenetration(fs) : 0;
      if (pen > 0) {
        const push = scale(v(d[0] / dl, 0, d[2] / dl), pen / 2);
        const axisN = norm(v(d[0], 0, d[2]));
        const closing = dot(sub(fs[0].vel, fs[1].vel), axisN);
        if (closing > 1.2) {
          // shoulder-to-shoulder bump: both rock, the lighter one more
          const m0 = fs[0].profile.mass, m1 = fs[1].profile.mass;
          fs[0].balance = Math.max(0, fs[0].balance - 0.12 * closing * (m1 / (m0 + m1)) * 2);
          fs[1].balance = Math.max(0, fs[1].balance - 0.12 * closing * (m0 / (m0 + m1)) * 2);
          fs[0].vel = sub(fs[0].vel, scale(axisN, closing * 0.35)); fs[1].vel = add(fs[1].vel, scale(axisN, closing * 0.35));
          if (!this.lastBumpAt || this.t - this.lastBumpAt > 0.5) { this.lastBumpAt = this.t; this.log('bump', null, { closing: round(closing, 10) }, `fighters collide (${round(closing, 10)} m/s)`); }
        }
        fs[0].pos = sub(fs[0].pos, push); fs[1].pos = add(fs[1].pos, push);
      }
    }
    for (const f of fs) this.clampToCircle(f, false);

    // 6. rules tick: regen, bleed
    for (const f of fs) {
      if (f.state === 'dead') continue;
      const d = this.rules.tick(fighterView(f), DT) ?? {};
      f.stamina = clamp(f.stamina + (+d.stamina || 0), 0, f.profile.staminaMax);
      if (+d.vitality) {
        f.vitality = clamp(f.vitality + (+d.vitality || 0), 0, 100);
        if (f.vitality <= 0) { f.state = 'dead'; this.log('ko', f, { by: 'bleeding' }, `${f.id} collapses`); this.finish(this.other(f).id, 'ko'); }
      }
      if (f.state !== 'dead') this.potionTick(f);
      this.elementTick(f);
      this.bleedTick(f);
      // balance: recovers while upright, and a fighter who has lost it stumbles
      f.balance = Math.min(1, f.balance + (f.state === 'idle' ? 0.9 : f.state === 'action' ? 0.4 : 0.2) * DT);
      if (f.balance < 0.2 && (f.state === 'idle' || f.state === 'action')) {
        f.balance = 0.55;
        this.enterStagger(f, 0.32, 'lost balance');
      }
      // walk animation bookkeeping
      const sp = Math.hypot(f.vel[0], f.vel[2]);
      f.walkPhase = (f.walkPhase + sp * DT * 5.4) % (Math.PI * 2);
      f.weave = ((f.weave ?? 0) + DT * (f.state === 'stagger' ? 2.2 : 1)) % 1000;
      f.stepAmp += (clamp(sp / BASE.walk, 0, 1) - f.stepAmp) * 0.2;
      if (sp > 0.05) {
        const l = toLocal(v(0, 0, 0), f.yaw, v(f.vel[0], 0, f.vel[2]));
        f.stepDir = [round(l[0] / sp, 1000), round(l[2] / sp, 1000)];
      }
    }

    // keep blade positions for swept collision next tick
    settleOverlaps(fs, fs.map((f) => computePose(f)));
    const after = fs.map((f) => computePose(f));
    fs.forEach((f, i) => {
      f.prevWeapon = after[i].weapon;
      f.prevShield = after[i].shield ? { center: after[i].shield.center, normal: after[i].shield.normal } : null;
      f.prevLash = this.options.flexibleLashes && WEAPONS[f.loadout.weapon].category === 'whip'
        ? lashPath(after[i].weapon.grip, after[i].weapon.b, f.action?.phase ?? 'idle',
          f.action ? f.action.t / Math.max(f.action.dur, DT) : 0, 18, f.action) : null;
    });
    this.tick++;
    this.t = this.tick * DT;
    this.pushHistory();
  }

  // The arena boundary is invisible: a hard limit on the fighter's centre. Applies to every motion
  // (walk, dodge, knockback, stagger, fall, shove) because it runs on the integrated position.
  clampToCircle(f, report) {
    const r = Math.hypot(f.pos[0], f.pos[2]);
    const lim = ARENA.radius - ARENA.wallMargin;
    if (r <= lim) return;
    const n = v(f.pos[0] / r, 0, f.pos[2] / r);
    const into = dot(f.vel, n);
    f.pos = scale(n, lim);
    if (into <= 0) return;
    f.vel = sub(f.vel, scale(n, into));
    if (!report) return;
    if (into > 1.1 && f.state !== 'stagger' && f.state !== 'down') {
      f.balance = Math.max(0, f.balance - 0.12 * into);
      if (into > 1.9) this.log('rail', f, { speed: round(into, 10) }, `${f.id} thumps against the boundary`);
    }
    if (into > 1.4 && f.state === 'stagger' && this.t - (f.lastKnockAt ?? -9) < 0.6) {
      const opp = this.other(f);
      this.impact(opp, f, 'wall', { speed: into }, () => this.log('wall', f, { speed: round(into, 10) }, `${f.id} is pinned against the boundary`));
    }
  }

  finish(winnerId, reason) {
    if (this.over) return;
    this.over = true; this.winner = winnerId; this.endReason = reason;
  }

  // Debug export for the viewer's collider toggle: exactly the volumes the contact code tests.
  colliders() {
    return this.fighters.map((f) => {
      const p = computePose(f);
      const sh = p.shield;
      return {
        id: f.id, state: f.state,
        weapon: { a: p.weapon.a, b: p.weapon.b },
        shield: sh ? { center: sh.center, normal: sh.normal, radius: sh.radius, raise: sh.raise, active: sh.active } : null,
        body: p.caps.map((c) => ({ zone: c.zone, a: c.a, b: c.b, r: c.r })),
      };
    });
  }

  judge() {
    // Time-out decision: damage dealt, then vitality left.
    const [r, b] = this.fighters;
    const sr = r.stats.damageDealt + r.vitality * 0.2, sb = b.stats.damageDealt + b.vitality * 0.2;
    const w = Math.abs(sr - sb) < 1 ? 'draw' : sr > sb ? 'red' : 'blue';
    this.log('decision', null, { winner: w, red: round(sr, 10), blue: round(sb, 10) }, w === 'draw' ? 'time — scored a draw' : `time — ${w} wins on the cards (${round(sr, 10)} to ${round(sb, 10)})`);
    this.finish(w, 'decision');
  }

  stateHash() {
    const s = JSON.stringify(this.fighters.map((f) => [f.pos.map((x) => round(x, 1e6)), round(f.yaw, 1e6), round(f.vitality, 1e6), round(f.stamina, 1e6), round(f.shieldRaise, 1e6), round(f.shieldCondition, 1e6), round(f.balance, 1e6), f.deflect, f.state, f.stats, f.flasks?.length > 1 ? f.flasks.map((p) => [p.id, p.drunk, round(p.at, 1000)]) : f.potion ? [f.potion.id, f.potion.drunk, round(f.potion.at, 1000)] : null, Object.values(f.armorCondition).map((x) => round(x, 1e6))])) + this.events.length + this.tick;
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h.toString(16).padStart(8, '0');
  }

  // Compact per-tick snapshot for the viewer (everything computePose needs + HUD).
  snapshot() {
    return this.fighters.map((f) => ({
      id: f.id, loadout: f.loadout, pos: [...f.pos], vel: [...f.vel], yaw: f.yaw, guard: { ...f.guard },
      state: f.state, stateT: f.stateT, action: f.action ? { ...f.action, durs: { ...f.action.durs } } : null,
      walkPhase: f.walkPhase, weave: round(f.weave ?? 0, 1000), stepAmp: f.stepAmp, stepDir: [...f.stepDir], stamina: f.stamina, staminaMax: f.profile.staminaMax,
      vitality: f.vitality, counterUntil: f.counterUntil, rollOpenUntil: f.rollOpenUntil, heaveReadyAt: f.heaveReadyAt, skidUntil: f.skidUntil, clinch: f.clinch ? { ...f.clinch } : null,
      shieldRaise: f.shieldRaise, shieldWant: f.shieldWant, shieldBroken: f.shieldBroken, shieldCondition: f.shieldCondition, armorCondition: { ...f.armorCondition }, armorMax: { ...f.armorMax }, balance: f.balance, deflect: [...f.deflect],
      burning: this.t < (f.burnUntil ?? -1), chilled: this.t < (f.chillUntil ?? -1), bleeding: round(f.bleedRate ?? 0, 100), shocked: this.t < (f.shockUntil ?? -1), poisoned: this.t < (f.poisonUntil ?? -1), corroded: this.t < (f.acidUntil ?? -1), rooted: this.t < (f.rootUntil ?? -1), slowed: this.t < (f.slowUntil ?? -1),
      spells: [...f.spells], spellReadyIn: round(Math.max(0, (f.spellReadyAt ?? 0) - this.t), 10),
      potion: f.potion ? { ...f.potion, live: f.potion.drunk && this.t < f.potion.until, left: f.potion.drunk && this.t < f.potion.until ? round(f.potion.until - this.t, 10) : 0 } : null,
      flasks: (f.flasks ?? []).map((p) => ({ id: p.id, drunk: p.drunk, live: p.drunk && this.t < p.until, left: p.drunk && this.t < p.until ? round(p.until - this.t, 10) : 0 })),
    }));
  }
}
