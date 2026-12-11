// PLACEHOLDER RULES so the engine runs end to end. Dot owns src/rules/ and is
// expected to replace this file's numbers (or the whole file) with the real
// armor / stamina / stagger / durability design. Engine code only uses the contract.
import { RULES_API_VERSION } from './contract.js';
import { WEAPONS, SHIELDS, ARMOR_POINTS } from '../sim/catalog.js';

const SLOTS = ['head', 'torso', 'legs'];
// Share of the body each slot covers: drives how much a slot's weight matters.
const SLOT_SHARE = { head: 0.15, torso: 0.55, legs: 0.30 };
// Which armor piece covers a hit zone, and how well (arms are only partly covered by the torso piece).
const ZONE_SLOT = { head: ['head', 1], torso: ['torso', 1], arms: ['torso', 0.55], legs: ['legs', 1] };

// Rough intent (tradeoffs, not a ladder). Fighters wear sets: most pieces one material, maybe one odd piece.
//  leather   light, cheap, free to move and breathe, weak vs everything, wears well
//  sapphire  a shade under iron and dearer; its wearer carries a deep stamina pool (stamina)
//  iron      solid vs cuts, middling vs blunt, moderate weight, steady durability
//  gold      soft and very heavy: poor protection and dents fast, but its mass gives poise
//  ruby      better than iron and it hits harder (power), but it is exhausting: every action costs more (exertion)
//  diamond   superb vs cut/pierce, brittle vs blunt (cracks fast), costs stamina to wear
//  every piece tanks: while it holds, blows to the area it covers take no health, they wear the piece
//            (soakIntoArmor). Leather has the fewest points and loses them fastest.
//  netherite extreme: also swallows the blow that breaks it, and blows barely stagger (ward). Tanky, and incredibly slow.
//  stamina / power / exertion are per full set; a piece adds its body share of them.
const MATERIALS = {
  leather:   { name: 'Leather',   color: '#7a4f2c', cost: 1, protect: { cut: 0.25, blunt: 0.20, pierce: 0.15 }, mass: 3,  move: 0.00, regen: 0.00, poise: 0.00, durability: 0.35, brittle: 1.0 },
  emerald:   { name: 'Emerald',   color: '#1f9d55', cost: 2, protect: { cut: 0.42, blunt: 0.30, pierce: 0.36 }, mass: 4,  move: 0.015, regen: 0.02, poise: 0.03, durability: 1.0, brittle: 1.0, haste: 0.12 },   // light like leather, plainly better, and quick: haste (Claude, user request, flagged for Dot)
  sapphire:  { name: 'Sapphire',  color: '#2f5fc4', cost: 3, protect: { cut: 0.44, blunt: 0.28, pierce: 0.36 }, mass: 7,  move: 0.05, regen: 0.03, poise: 0.05, durability: 0.9, brittle: 1.1, stamina: 30 },
  iron:      { name: 'Iron',      color: '#8d949b', cost: 3, protect: { cut: 0.55, blunt: 0.35, pierce: 0.45 }, mass: 11, move: 0.08, regen: 0.08, poise: 0.10, durability: 1.0, brittle: 1.0 },
  bronze:    { name: 'Bronze',    color: '#a0683a', cost: 2, protect: { cut: 0.47, blunt: 0.33, pierce: 0.38 }, mass: 13, move: 0.095, regen: 0.07, poise: 0.20, durability: 0.75, brittle: 1.0 },
  gold:      { name: 'Gold',      color: '#c99a2e', cost: 1, protect: { cut: 0.38, blunt: 0.34, pierce: 0.30 }, mass: 16, move: 0.11, regen: 0.06, poise: 0.35, durability: 0.45, brittle: 1.0 },
  ruby:      { name: 'Ruby',      color: '#b3243a', cost: 4, protect: { cut: 0.64, blunt: 0.44, pierce: 0.55 }, mass: 10, move: 0.07, regen: 0.16, poise: 0.12, durability: 1.05, brittle: 1.2, power: 0.3, exertion: 0.4 },
  diamond:   { name: 'Diamond',   color: '#62c9cf', cost: 4, protect: { cut: 0.72, blunt: 0.22, pierce: 0.68 }, mass: 8,  move: 0.05, regen: 0.18, poise: 0.05, durability: 1.5, brittle: 2.4 },
  netherite: { name: 'Netherite', color: '#3f3838', cost: 6, protect: { cut: 0.88, blunt: 0.78, pierce: 0.88 }, mass: 28, move: 0.48, regen: 0.24, poise: 0.45, durability: 1.6, brittle: 1.0, ward: true, power: 0.2, resist: 0.4 },   // power + resist (magic) added by Claude on user request, flagged for Dot
  // added by Claude on user request (flagged for Dot): the special pieces. thorns / shock are read by the engine (world.armorReply)
  mithril:   { name: 'Mithril',   color: '#c8d4e6', cost: 5, protect: { cut: 0.66, blunt: 0.40, pierce: 0.60 }, mass: 5,  move: 0.03, regen: 0.06, poise: 0.06, durability: 1.2, brittle: 1.0 },   // light and strong, and dear
  briar:     { name: 'Briarwood', color: '#4f6b2a', cost: 3, protect: { cut: 0.40, blunt: 0.32, pierce: 0.34 }, mass: 8,  move: 0.05, regen: 0.05, poise: 0.08, durability: 0.85, brittle: 1.0, thorns: 0.5 },   // thorny: blows on it tear the striker's own armour
  stormsteel:{ name: 'Stormsteel',color: '#6a5fd0', cost: 4, protect: { cut: 0.50, blunt: 0.36, pierce: 0.44 }, mass: 10, move: 0.07, regen: 0.08, poise: 0.10, durability: 0.95, brittle: 1.0, shock: 0.15 },   // charged: a striker may be jolted and stunned
};

// Modest ancestry tradeoffs (placeholder): small nudges to regen and stagger resistance only.
const ANCESTRY_MODS = {
  human:      { regen: 1.00, poise: 0.00, note: 'no modifier' },
  dwarf:      { regen: 0.95, poise: 0.05, note: '+5% stagger resistance, -5% stamina regen' },
  elf:        { regen: 1.06, poise: -0.03, note: '+6% stamina regen, -3% stagger resistance' },
  orc:        { regen: 0.97, poise: 0.04, note: '+4% stagger resistance, -3% stamina regen' },
};

const ZONE_MULT = { head: 1.6, torso: 1.0, arms: 0.55, legs: 0.7 };

function armorWeights(loadout) {
  let move = 0, regen = 0, poise = 0, mass = 0, stamina = 0, power = 0, exertion = 0, haste = 0, resist = 0;
  for (const slot of SLOTS) {
    const m = MATERIALS[loadout.armor?.[slot]];
    if (!m) continue;
    const share = SLOT_SHARE[slot];
    move += m.move * share * (slot === 'legs' ? 1.5 : 1);
    regen += m.regen * share;
    poise += m.poise * share;
    mass += m.mass * share * 2.2;
    stamina += (m.stamina ?? 0) * share; power += (m.power ?? 0) * share; exertion += (m.exertion ?? 0) * share;
    haste += (m.haste ?? 0) * share; resist += (m.resist ?? 0) * share;
  }
  return { move, regen, poise, mass, stamina, power, exertion, haste, resist };
}

function protectionAt(view, zone, damageType) {
  const [slot, cover] = ZONE_SLOT[zone] ?? ['torso', 1];
  const m = MATERIALS[view.loadout.armor?.[slot]];
  if (!m) return { slot, prot: 0, mat: null };
  const cond = view.armorCondition?.[slot] ?? 1;
  // a piece at 0 is broken and protects nothing until the next round; before that it fades with wear
  return { slot, prot: cond <= 0 ? 0 : (m.protect[damageType] ?? 0) * cover * (0.3 + 0.7 * cond), mat: m, cond };
}

// Armour tanks every blow before health drains. A blow chews points from the piece; better metal loses fewer
// points to the same blow (protect), so leather goes fastest and netherite slowest. Only when the piece breaks does
// the share of the blow it could not hold go through, except netherite, which swallows the blow that breaks it.
// Every metal above leather is ten times as hard-wearing (user spec): the material durability ratios still
// apply on top, so diamond still outlasts gold, but none of them is chewed through in a few exchanges.
const TOUGH = 10;
const toughness = (mat) => (mat.name === 'Leather' ? 1 : TOUGH);
export const armorPts = (slot, mat) => (ARMOR_POINTS[slot] ?? 300) * mat.durability * toughness(mat);
const SOAK = 14;   // points lost per point of blow, before protection
function soakIntoArmor(slot, mat, cond, dmg, damageType, armorBite = 0) {
  const pts = armorPts(slot, mat);
  const prot = (mat.protect[damageType] ?? 0) * (1 - armorBite * 0.4);
  const chew = dmg * SOAK * (1 - prot * 0.6) * (damageType === 'blunt' ? mat.brittle : 1);
  const wear = chew / pts;
  if (wear <= cond || mat.ward) return { wear: Math.min(wear, cond), through: 0 };
  return { wear: cond, through: dmg * (wear - cond) / wear };
}

const rules = {
  id: 'baseline-placeholder-1',
  apiVersion: RULES_API_VERSION,
  armorSlots: SLOTS,
  armorMaterials: MATERIALS,

  validateArmor(armor) {
    const errors = [];
    for (const [slot, mat] of Object.entries(armor ?? {})) {
      if (!SLOTS.includes(slot)) errors.push(`unknown armor slot "${slot}" (slots: ${SLOTS.join(', ')})`);
      else if (mat !== null && !MATERIALS[mat]) errors.push(`unknown material "${mat}" in ${slot}`);
    }
    return { ok: errors.length === 0, errors };
  },

  armorCost(mat) { return MATERIALS[mat]?.cost ?? 0; },

  profile(loadout) {
    const w = WEAPONS[loadout.weapon], s = SHIELDS[loadout.shield ?? 'none'];
    const a = armorWeights(loadout);
    const anc = ANCESTRY_MODS[loadout.ancestry] ?? ANCESTRY_MODS.human;
    const torso = MATERIALS[loadout.armor?.torso];
    const carried = w.mass + s.mass;
    return {
      moveSpeedMul: (1 - a.move - s.mass * 0.012) * (1 + a.haste),
      turnSpeedMul: 1 - a.move * 0.6 - carried * 0.01,
      actionSpeedMul: (1 - (torso ? torso.move * 0.35 : 0) - Math.max(0, w.mass - 1.2) * 0.02) * (1 + a.haste * 0.5),
      guardSpeedMul: 1 - (torso ? torso.move * 0.4 : 0) - carried * 0.03,
      staminaMax: 100 + a.stamina,
      mass: 75 + carried + a.mass,
      poise: Math.max(0, Math.min(0.6, a.poise + s.mass * 0.01 + anc.poise)),
      _regenPenalty: a.regen, // private to these rules
      _regenMul: anc.regen,
      _power: a.power,         // ruby: extra damage dealt
      _exertion: a.exertion,   // ruby: extra stamina per action
      _resist: a.resist,       // netherite: share of spell damage turned aside (read by the engine for spells and storms)
    };
  },

  actionCost(f, action) {
    if (action.kind === 'roll') return 20;
    if (action.kind === 'shove' && action.power) return 35;   // long weapon power shove: hefty   // flat, whatever the armor (user spec: a roll takes 20 stamina)
    const w = WEAPONS[f.loadout.weapon];
    const twoHand = w.hands === 2 ? 1.2 : 1;
    const base = {
      attack: 6 + w.mass * 3,
      counter: (6 + w.mass * 3) * 0.8,
      feint: 3 + w.mass * 1.5,
      kick: 11, punch: 7, shove: 8, bash: 10, grapple: 12, evade: 9, slip: 5, shoot: 6, throw: 10, break: 6,
    }[action.kind] ?? 0;
    return base * (action.kind === 'attack' || action.kind === 'counter' ? twoHand : 1) * (1 + f.profile._regenPenalty * 0.5) * (1 + (f.profile._exertion ?? 0));
  },

  canStart(f, action) {
    if (action.kind === 'break') return true;
    if (action.kind === 'roll') return f.stamina >= 20;   // no rolling on fumes
    return f.stamina >= this.actionCost(f, action) * 0.5;
  },

  tick(f, dt) {
    let regen = 0;
    if (f.state === 'idle') regen = f.speed > 0.5 ? 16 : 22;
    else if (f.state === 'clinch') regen = -6;
    else if (f.state === 'down' || f.state === 'stagger') regen = 4;
    regen *= 1 - f.profile._regenPenalty;
    if (regen > 0) {
      regen *= f.profile._regenMul ?? 1;
      // holding a shield up is tiring: a raised round shield costs ~20% of regen
      const sm = SHIELDS[f.loadout.shield ?? 'none'].mass;
      regen *= 1 - sm * 0.05 * (f.shieldRaise ?? 0) * (f.shieldCondition > 0 ? 1 : 0);
    }
    return { stamina: regen * dt, vitality: 0 };
  },

  resolveImpact(im) {
    const d = im.defender;
    const out = { vitalityDamage: 0, defenderStamina: 0, attackerStamina: 0, defenderStagger: 0, attackerStagger: 0, knockdown: false, knockback: 0, armorWear: {}, shieldWear: 0, note: '' };
    const poise = d.profile.poise;
    const exhausted = d.stamina < 8;

    if (im.kind === 'weapon') {
      const w = im.weapon;
      const speedF = Math.min(1.4, Math.max(0.4, im.speed / 8));
      const heft = 1 + w.mass * (im.damageType === 'blunt' ? 0.3 : 0.1);
      const shieldBite = 1 + (w.damage.cut ?? 0) * w.armorBite; // axes chew up shields
      if (im.blockedBy === 'shield' && im.glancing) {
        // deflected off the rim: no clean hit, but it rattles the arm and chips through
        const base = 15 * Math.max(...Object.values(w.damage)) * speedF * heft;
        out.vitalityDamage = base * 0.15;
        // a shield contact costs the shield, not the arm: no stamina, but the boards take it
        out.defenderStagger = Math.max(0, 0.18 + w.mass * 0.04 - poise * 0.15);
        out.attackerStagger = 0.05;
        out.shieldWear = (0.035 + w.mass * 0.018 * speedF) * shieldBite;
        out.knockback = 0.3 + w.mass * 0.15;
        out.note = 'glanced off the shield rim';
        if (w.blade === 'obsidian') out.attackerStagger += 0.25;   // fragile edge: the blade chips on the rim
        return out;
      }
      if (im.blockedBy !== 'none') {
        const sh = im.blockedBy === 'shield';
        // a weapon block still costs stamina; a shield block costs the shield instead
        out.defenderStamina = sh ? 0 : 6 + w.mass * 4.5 * speedF;
        out.attackerStagger = im.parry ? 0.5 : 0.14;
        out.defenderStagger = im.parry ? 0 : Math.max(0, 0.06 + w.mass * 0.04 - poise * 0.1);
        if (exhausted && !im.parry) { out.defenderStagger += 0.4; out.note = 'guard broken'; }
        out.knockback = im.parry ? 0 : 0.4 + w.mass * 0.2;
        if (sh) out.shieldWear = (0.05 + w.mass * 0.026 * speedF) * shieldBite * (im.parry ? 0.5 : 1);
        out.note ||= im.parry ? 'parried' : `blocked (${im.blockedBy})`;
        if (w.blade === 'obsidian') out.attackerStagger += 0.25;   // fragile edge: a blocked obsidian blade chips and jars the wielder
        return out;
      }
      const { slot, mat, cond } = protectionAt(d, im.zone, im.damageType);
      const base = 15 * (w.damage[im.damageType] ?? 0.3) * speedF * heft * (im.counter ? 1.25 : 1) * (1 + (im.attacker?.profile?._power ?? 0));
      out.vitalityDamage = base * ZONE_MULT[im.zone];
      let warded = false;
      if (mat && cond > 0) {
        // armour tanks first: while a piece holds, the blow goes into its points, not the body
        const soak = soakIntoArmor(slot, mat, cond, out.vitalityDamage, im.damageType, w.armorBite);
        out.armorWear[slot] = soak.wear;
        // armour must break before health takes anything (user spec): no share of the blow slips past a piece that holds
        out.vitalityDamage = soak.through;
        warded = soak.through === 0;
      }
      out.defenderStagger = Math.max(0.08, 0.2 + out.vitalityDamage * 0.01 + (im.zone === 'head' ? 0.15 : 0) - poise * 0.3);
      out.defenderStamina = 3 + w.mass * 2;
      out.knockback = 0.3 + w.mass * 0.25;
      out.knockdown = (im.zone === 'head' && im.damageType === 'blunt' && out.vitalityDamage > 20) || (exhausted && out.vitalityDamage > 12);
      out.note = `${im.damageType} to ${im.zone}${mat ? ` (${mat.name}${warded ? ' held' : ''})` : ''}`;
      if (warded && mat.ward) { out.defenderStagger *= 0.35; out.knockback *= 0.5; out.knockdown = false; out.note = `${im.damageType} to ${im.zone} shrugged off (${mat.name})`; }
      return out;
    }
    if (im.kind === 'projectile') {
      // Ranged shots (catalog RANGED). A shield stops them and takes no wear at all; a weapon block costs a
      // little stamina, a parry almost none. On the body they soak into armour like a blow, except an arrow:
      // against anything harder than leather it barely bites (a tenth of the damage, a tenth of the wear).
      const r = im.projectile;
      if (im.blockedBy !== 'none') {
        const sh = im.blockedBy === 'shield';
        out.shieldWear = 0;
        out.defenderStamina = sh ? 0 : im.parry ? 2 : 4 + r.mass * 6;
        out.defenderStagger = im.parry ? 0 : Math.max(0, (sh ? 0.04 : 0.1) + r.mass * 0.1 - poise * 0.1);
        out.knockback = sh ? r.mass * 0.6 : r.mass * 0.4;
        out.note = im.parry ? 'shot parried' : `shot blocked (${im.blockedBy})`;
        return out;
      }
      const { slot, mat, cond } = protectionAt(d, im.zone, im.damageType);
      out.vitalityDamage = 15 * (r.dmg[im.damageType] ?? 0.5) * ZONE_MULT[im.zone] * (im.reflected ? 1.1 : 1);
      const hard = mat && cond > 0 && mat.name !== 'Leather';
      const skip = r.id === 'arrow' && hard;
      if (skip) out.vitalityDamage *= 0.1;
      let warded = false;
      if (mat && cond > 0) {
        const soak = soakIntoArmor(slot, mat, cond, out.vitalityDamage, im.damageType, r.id === 'revolver' ? 0.4 : r.id === 'crossbow' ? 0.25 : 0);
        out.armorWear[slot] = soak.wear;
        out.vitalityDamage = soak.through;   // armour breaks before health takes anything
        warded = soak.through === 0;
      }
      out.defenderStagger = Math.max(0.05, 0.12 + r.mass * 0.25 + (im.zone === 'head' ? 0.12 : 0) - poise * 0.3);
      out.defenderStamina = 2 + r.mass * 4;
      out.knockback = 0.2 + r.mass * 0.8;
      out.note = skip ? `arrow skips off the ${mat.name.toLowerCase()}` : `${r.name.toLowerCase()} to ${im.zone}${mat ? ` (${mat.name}${warded ? ' held' : ''})` : ''}`;
      return out;
    }
    const shielded = im.blockedBy === 'shield';
    if (im.kind === 'kick') Object.assign(out, shielded
      ? { defenderStamina: 0, defenderStagger: 0.12, knockback: 1.6, shieldWear: 0.03, note: 'kick into shield' }
      : { vitalityDamage: 3, defenderStamina: 14, defenderStagger: 0.38 - poise * 0.3, knockback: 2.6, knockdown: exhausted, note: 'kick' });
    // off-hand jab once a shield breaks: light, quick, a little more to the head
    if (im.kind === 'punch') Object.assign(out, shielded
      ? { defenderStamina: 0, defenderStagger: 0.06, knockback: 0.6, shieldWear: 0.02, note: 'punch into shield' }
      : { vitalityDamage: im.zone === 'head' ? 5 : 3, defenderStamina: 8, defenderStagger: (im.zone === 'head' ? 0.34 : 0.24) - poise * 0.3, knockback: 1.1, note: `off-hand punch to the ${im.zone}` });
    if (im.kind === 'shove' && im.power) Object.assign(out, { defenderStamina: 12, defenderStagger: 0.5 - poise * 0.3, knockback: 12, knockdown: exhausted, note: 'power shove' });
    else if (im.kind === 'shove') Object.assign(out, { defenderStamina: 10, defenderStagger: 0.32 - poise * 0.3, knockback: 3.0, knockdown: exhausted, note: 'shove' });
    if (im.kind === 'bash') Object.assign(out, shielded
      ? { defenderStamina: 0, defenderStagger: 0.2, knockback: 2.0, shieldWear: 0.05, note: 'bash into shield' }
      : { vitalityDamage: 4, defenderStamina: 16, defenderStagger: 0.5 - poise * 0.3, knockback: 2.8, note: 'shield bash' });
    if (im.kind === 'throw') Object.assign(out, { vitalityDamage: 8, defenderStamina: 15, knockdown: true, note: 'thrown' });
    if (im.kind === 'wall') Object.assign(out, { vitalityDamage: 2, defenderStamina: 6, defenderStagger: 0.3, note: 'slammed into fence' });
    // kicks, punches, bashes and throws land on the torso piece first too
    const tp = protectionAt(d, 'torso', 'blunt');
    if (tp.mat && tp.cond > 0 && out.vitalityDamage > 0 && im.kind !== 'wall') {
      const soak = soakIntoArmor('torso', tp.mat, tp.cond, out.vitalityDamage, 'blunt', 0);
      out.armorWear.torso = soak.wear; out.vitalityDamage = soak.through;
      if (soak.through === 0) out.note += ` (${tp.mat.name} held)`;
    }
    out.defenderStagger = Math.max(0, out.defenderStagger);
    return out;
  },

  describe() {
    return {
      id: this.id, slots: SLOTS,
      armorPoints: Object.fromEntries(SLOTS.map((sl) => [sl, Object.fromEntries(Object.entries(MATERIALS).map(([k, m]) => [k, Math.round(armorPts(sl, m))]))])),
      materials: Object.fromEntries(Object.entries(MATERIALS).map(([k, m]) => [k, { name: m.name, cost: m.cost, protect: m.protect, mass: m.mass, move: m.move, regen: m.regen, poise: m.poise, durability: m.durability, brittleVsBlunt: m.brittle, color: m.color, staminaPool: m.stamina ?? 0, power: m.power ?? 0, exertion: m.exertion ?? 0, ward: !!m.ward, thorns: m.thorns ?? 0, shock: m.shock ?? 0 }])),
      ancestries: ANCESTRY_MODS, zoneMult: ZONE_MULT, zoneSlot: ZONE_SLOT,
    };
  },
};

export default rules;
