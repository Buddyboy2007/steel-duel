// What an agent is allowed to know each tick. Its own state is exact and current;
// the opponent is seen PERCEPTION_DELAY_TICKS late and feints look like real attacks.
import { len, sub, toLocal, wrapAngle, yawTo, round } from './math.js';
import { WEAPONS, SHIELDS, ANCESTRIES, sweetReach, weaponRange } from './catalog.js';
import { ARENA, DT, PERCEPTION_DELAY_TICKS, publicSnapshot } from './world.js';

// Rough reach from body centre to where the weapon can still connect with a torso.
export function reachOf(loadout) {
  const w = WEAPONS[loadout.weapon], h = frameOf(loadout).h;
  return round((0.12 + w.reachArm) * h + w.length + 0.12, 100);
}
// Body frame by ancestry ({ h, w }): size only, as pose.js draws and collides it.
export const frameOf = (loadout) => ANCESTRIES[loadout?.ancestry]?.body ?? ANCESTRIES.human.body;

function eventVisibleTo(e, meId) {
  if (e.type === 'action' && e.who !== meId) {
    const { feint, ...rest } = e;
    return { ...rest, kind: e.kind === 'feint' ? 'attack' : e.kind, text: e.text.replace(' (feint)', '') };
  }
  return e;
}

export function buildObservation(world, i) {
  const me = world.fighters[i], opp = world.fighters[1 - i];
  const o = world.perceived(1 - i);
  const delayT = PERCEPTION_DELAY_TICKS * DT;
  const d = len(sub(o.pos, me.pos));
  const oppLocal = toLocal(me.pos, me.yaw, o.pos);
  const wall = (p) => round(ARENA.radius - ARENA.wallMargin - Math.hypot(p[0], p[2]), 100);
  const since = world.tick - PERCEPTION_DELAY_TICKS - 60;
  const events = world.events.filter((e) => e.tick >= since && e.tick <= world.tick - (e.who === me.id ? 0 : PERCEPTION_DELAY_TICKS)).map((e) => eventVisibleTo(e, me.id));
  return {
    t: round(world.t, 1000), tick: world.tick, dt: DT, perceptionDelay: round(delayT, 1000),
    me: {
      id: me.id, ...publicSnapshot(me, world.t),
      action: me.state === 'action' ? { kind: me.action.kind, phase: me.action.phase, progress: round(me.action.t / me.action.dur, 100), style: me.action.style ?? null, height: me.action.height ?? null } : null,
      guardTarget: { ...me.guardTarget }, stamina: round(me.stamina, 10), staminaMax: me.profile.staminaMax, vitality: round(me.vitality, 10),
      counterOpen: me.counterUntil >= world.t ? round(me.counterUntil - world.t, 100) : 0,
      rollOpen: (me.rollOpenUntil ?? -1) >= world.t ? round(me.rollOpenUntil - world.t, 100) : 0,
      heaveIn: round(Math.max(0, (me.heaveReadyAt ?? 0) - world.t), 10),   // seconds until a long weapon's power shove is ready
      clinch: me.clinch ? { role: me.clinch.role, mode: me.clinch.mode ?? 'clinch', t: round(me.clinch.t, 100), choice: me.clinch.choice, tries: me.clinch.tries ?? 0 } : null,
      loadout: me.loadout, profile: me.profile, frame: frameOf(me.loadout), reach: reachOf(me.loadout), sweet: sweetReach(me.loadout.weapon),
      shieldRaise: round(me.shieldRaise, 100), shieldCondition: round(me.shieldBroken ? 0 : me.shieldCondition, 100), armorCondition: { ...me.armorCondition }, balance: round(me.balance, 100),
      weapon: WEAPONS[me.loadout.weapon], shield: SHIELDS[me.shieldBroken ? 'none' : me.loadout.shield], shieldBroken: !!me.shieldBroken, spellReady: world.t >= (me.spellReadyAt ?? 0), spells: [...(me.spells ?? [])], rooted: world.t < (me.rootUntil ?? -1), punishReady: Math.max(0, round((me.punishUntil ?? -1) - world.t, 100)), range: weaponRange(me.loadout.weapon, world.options.flexibleLashes),
      // my flasks for this round (potion = the headline one): which, whether drunk, and how long each still works
      flasks: (me.flasks ?? []).map((p) => ({ id: p.id, drunk: p.drunk, live: p.drunk && world.t < p.until, left: p.drunk ? round(Math.max(0, p.until - world.t), 10) : 0 })),
      potion: me.potion ? { id: me.potion.id, drunk: me.potion.drunk, live: me.potion.drunk && world.t < me.potion.until, left: me.potion.drunk ? round(Math.max(0, me.potion.until - world.t), 10) : 0 } : null,
    },
    opp: {
      id: opp.id, ...o, loadout: opp.loadout, frame: frameOf(opp.loadout), reach: reachOf(opp.loadout), sweet: sweetReach(opp.loadout.weapon),
      weapon: WEAPONS[opp.loadout.weapon], shield: SHIELDS[opp.shieldBroken ? 'none' : opp.loadout.shield], shieldBroken: !!opp.shieldBroken,
      shieldCondition: round(opp.shieldBroken ? 0 : opp.shieldCondition, 10),   // splinters are plain to see
      range: weaponRange(opp.loadout.weapon, world.options.flexibleLashes),
      // you only learn which flask they carry when you see them drink it
      flasks: (opp.flasks ?? []).map((p) => (p.drunk ? { id: p.id, drunk: true } : { drunk: false })),
      potion: opp.potion ? (opp.potion.drunk ? { id: opp.potion.id, drunk: true } : { drunk: false }) : null,
    },
    rel: {
      distance: round(d, 1000),
      bearing: round(Math.atan2(oppLocal[0], oppLocal[2]), 1000), // + means opponent is to my right
      oppFacingMe: round(Math.abs(wrapAngle(yawTo(o.pos, me.pos) - o.yaw)), 1000), // 0 = squarely facing me
      yawToOpp: round(yawTo(me.pos, o.pos), 1000),
    },
    // shots in flight: where each is, where it is going, and how long until it reaches my body (null if it will not)
    projectiles: (world.projectiles ?? []).map((p) => {
      const rel = [me.pos[0] - p.pos[0], me.pos[2] - p.pos[2]], sp = Math.hypot(p.vel[0], p.vel[2]) || 1;
      const along = (rel[0] * p.vel[0] + rel[1] * p.vel[2]) / sp, miss = Math.abs(rel[0] * p.vel[2] - rel[1] * p.vel[0]) / sp;
      return { id: p.id, kind: p.kind, mine: p.owner === me.id, pos: p.pos.map((x) => round(x, 100)), vel: p.vel.map((x) => round(x, 100)), eta: !p.owner || p.owner === me.id || along < 0 || miss > 0.7 ? null : round(along / sp, 1000), miss: round(miss, 100), reflected: p.reflected };
    }),
    // area spells on the ground (anyone can see a storm cloud or a glowing patch): stand outside them
    zones: (world.zones ?? []).map((z) => ({ id: z.id, kind: z.kind, spell: z.spell, mine: z.owner === me.id, center: [...z.center], r: z.r, left: round(Math.max(0, z.dur - z.t), 100),
      inside: z.kind === 'wave' ? null : Math.hypot(me.pos[0] - z.center[0], me.pos[2] - z.center[2]) <= z.r + 0.3 })),
    arena: { radius: ARENA.radius, myWall: wall(me.pos), oppWall: wall(o.pos), center: [0, 0, 0] },
    events,
  };
}
