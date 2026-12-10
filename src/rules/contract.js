// RULES CONTRACT v2 — the seam between the engine (Claude) and the combat rules (Dot).
//
// The engine owns geometry: where blades are, what they touched, when, how fast,
// whether a guard was timed (parry) and whether the strike was a counter.
// The rules own numbers: what armor does, what stamina costs, how long things
// stagger, and how much an impact hurts. The engine never hard-codes a damage,
// stamina or stagger number; it asks the rules object exported by src/rules/index.js.
//
// Changing this file changes both sides: agree first, then bump RULES_API_VERSION.

export const RULES_API_VERSION = 2;
// v2: armor slots are the rules' choice (baseline: head/torso/legs), armor and shield
// durability (armorCondition/shieldCondition in, armorWear/shieldWear out), glancing shield
// contacts, shield raised/lowered, gear costs (armorCost) and fantasy ancestry in the loadout.

/**
 * @typedef {'head'|'torso'|'arms'|'legs'} Zone
 * @typedef {'cut'|'blunt'|'pierce'|'none'} DamageType
 *
 * @typedef {Object} Profile           returned by rules.profile(loadout); fixed for the match
 * @property {number} moveSpeedMul      x base walk speed (2.3 m/s) and evade burst
 * @property {number} turnSpeedMul      x base turn rate (7 rad/s)
 * @property {number} actionSpeedMul    divides windup/recovery times, multiplies swing speed
 * @property {number} guardSpeedMul     x base guard travel (6 guard-units/s)
 * @property {number} staminaMax
 * @property {number} mass              total kg incl. body (75) — used for knockback
 * @property {number} poise             0..1, subtracted from incoming stagger by rules (engine only displays it)
 *
 * @typedef {Object} FighterView        read-only snapshot the engine passes to rules
 * @property {string} id                'red' | 'blue'
 * @property {Object} loadout           { ancestry, weapon, shield, armor: { [slot]: materialId|null } }
 *                                      (the historical inspiration is stripped: it is cosmetic and never a combat trait)
 * @property {Object} armorCondition    { [slot]: 0..1 } 1 = intact, 0 = broken (engine applies Outcome.armorWear)
 * @property {number} shieldCondition   0..1; at 0 the shield splinters and the engine removes it
 * @property {number} shieldRaise       0 lowered .. 1 fully raised (the shield collider moves with it)
 * @property {Profile} profile
 * @property {number} stamina
 * @property {number} vitality          0..100
 * @property {string} state             'idle'|'action'|'stagger'|'down'|'clinch'|'dead'
 * @property {string|null} action       current action kind if state==='action'
 * @property {string|null} phase        'windup'|'active'|'recovery'
 * @property {boolean} guarding         true when idle and the guard is held still
 * @property {number} speed             current ground speed m/s
 *
 * @typedef {Object} Impact             one contact the engine detected
 * @property {'weapon'|'projectile'|'kick'|'punch'|'shove'|'bash'|'throw'|'wall'} kind
 * @property {Object} [projectile]   RANGED entry for kind==='projectile' (catalog.js): speed, dmg, mass, effect
 * @property {boolean} [reflected]    projectile was swatted back at its shooter
 * @property {FighterView} attacker
 * @property {FighterView} defender
 * @property {Object|null} weapon       WEAPONS entry for kind==='weapon' (see src/sim/catalog.js)
 * @property {string|null} style        attack style for weapon impacts
 * @property {Zone|null} zone           body zone hit; null when blocked
 * @property {DamageType} damageType
 * @property {number} speed             contact speed m/s (blade/foot/shield)
 * @property {'none'|'weapon'|'shield'} blockedBy
 * @property {boolean} glancing         shield contact near the rim (outer ~22%): a deflection, not a clean block
 * @property {number} shieldCoverage    0 = dead centre of the shield .. 1 = rim (only when blockedBy==='shield')
 * @property {boolean} parry            block whose guard arrived < 0.15 s before contact
 * @property {boolean} counter          strike thrown inside a counter window
 * @property {boolean} [haft]           weapon impact landed nearer the hand than WEAPONS[].strike[0]
 *                                      (too close for the head): the engine already sends speed × ≤0.45
 *                                      and damageType 'blunt'; rules may treat it further if they like
 *
 * @typedef {Object} Outcome            what rules.resolveImpact returns (engine applies it)
 * @property {number} vitalityDamage    >= 0, taken from defender.vitality
 * @property {number} defenderStamina   >= 0, drained from defender
 * @property {number} attackerStamina   >= 0, drained from attacker
 * @property {number} defenderStagger   seconds (0 = none)
 * @property {number} attackerStagger   seconds (bounce off a block, parried, etc.)
 * @property {boolean} knockdown        defender goes down (~1.2 s, engine-owned duration)
 * @property {number} knockback         m/s pushed away from attacker
 * @property {Object} [armorWear]       { [slot]: >= 0 } condition lost by each armor piece
 * @property {number} [shieldWear]      >= 0 condition lost by the defender's shield
 * @property {string} [note]            short human text for the event log
 *
 * @typedef {Object} Action             what an agent is trying to start
 * @property {'attack'|'feint'|'counter'|'kick'|'punch'|'shove'|'bash'|'grapple'|'evade'|'slip'|'roll'|'shoot'|'throw'|'break'|'escape'} kind
 * @property {Object} [weapon]          WEAPONS entry
 *
 * The rules object (default export of src/rules/index.js) must provide:
 *   id: string
 *   apiVersion: RULES_API_VERSION
 *   armorSlots: Zone[]                                  slots an agent may fill
 *   armorMaterials: { [id]: { name, color: '#rrggbb', ...anything } }   color is used by the viewer
 *   validateArmor(armor) -> { ok, errors: string[] }
 *   armorCost(materialId, slot) -> number                gear-budget points (weapons/shields are priced in catalog.js)
 *   profile(loadout) -> Profile
 *   actionCost(fighterView, action) -> number           stamina spent when the action starts
 *   canStart(fighterView, action) -> boolean            e.g. block attacks when exhausted
 *   tick(fighterView, dt) -> { stamina: number, vitality: number }   per-tick deltas (regen, bleed)
 *   resolveImpact(impact) -> Outcome
 *   describe() -> object                                 shown to agents and in replays (tables, not code)
 */

const REQUIRED = ['id', 'apiVersion', 'armorSlots', 'armorMaterials', 'validateArmor', 'armorCost', 'profile', 'actionCost', 'canStart', 'tick', 'resolveImpact', 'describe'];

export function assertRules(rules) {
  const missing = REQUIRED.filter((k) => rules?.[k] === undefined);
  if (missing.length) throw new Error(`rules object missing: ${missing.join(', ')}`);
  if (rules.apiVersion !== RULES_API_VERSION) throw new Error(`rules apiVersion ${rules.apiVersion} != engine ${RULES_API_VERSION}`);
  return rules;
}

const num = (x, lo, hi, dflt = 0) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt);

// The engine runs every outcome through this, so a rules bug can't produce NaN or
// negative damage that desyncs a replay.
export function sanitizeOutcome(o) {
  return {
    vitalityDamage: num(o?.vitalityDamage, 0, 1000),
    defenderStamina: num(o?.defenderStamina, 0, 1000),
    attackerStamina: num(o?.attackerStamina, 0, 1000),
    defenderStagger: num(o?.defenderStagger, 0, 5),
    attackerStagger: num(o?.attackerStagger, 0, 5),
    knockdown: !!o?.knockdown,
    knockback: num(o?.knockback, 0, 12),
    armorWear: Object.fromEntries(Object.entries(o?.armorWear ?? {}).map(([k, x]) => [k, num(x, 0, 1)])),
    shieldWear: num(o?.shieldWear, 0, 1),
    note: typeof o?.note === 'string' ? o.note.slice(0, 80) : '',
  };
}

export function sanitizeProfile(p) {
  return {
    moveSpeedMul: num(p?.moveSpeedMul, 0.3, 1.5, 1),
    turnSpeedMul: num(p?.turnSpeedMul, 0.3, 1.5, 1),
    actionSpeedMul: num(p?.actionSpeedMul, 0.3, 1.5, 1),
    guardSpeedMul: num(p?.guardSpeedMul, 0.3, 1.5, 1),
    staminaMax: num(p?.staminaMax, 10, 400, 100),
    mass: num(p?.mass, 40, 250, 80),
    poise: num(p?.poise, 0, 1, 0),
  };
}
