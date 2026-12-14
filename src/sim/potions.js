// Potions: each fighter carries a belt of FLASKS flasks a round, chosen fresh every round, and drinks each when it
// decides to (a short 'drink' action that leaves it open). Same five for both corners.
//
// These are engine effects layered on top of the rules, never inside them: the rules still decide
// regen, damage and armor; a potion only adds to vitality, stamina or armor condition afterwards, or
// scales movement/action speed for a while. All deterministic, all in the state hash.
//
// Armor mending only restores pieces that still hold together: a piece worn to 0 is broken and stays
// broken until the next round (the armor durability rule), potion or not.
export const POTIONS = {
  mending: {
    id: 'mending', name: 'Mending draught', effect: 'Health regen', color: '#b8483a',
    blurb: 'Heals 22 health slowly over 25 s. Only drinkable at half health or less.',
    dur: 25, vitPerSec: 22 / 25,
  },
  surge: {
    id: 'surge', name: 'Bloodrush tonic', effect: 'Instant health', color: '#e0503c',
    blurb: 'Heals 16 health the moment it is drunk. Only drinkable at half health or less.',
    dur: 0, vitNow: 16,
  },
  haste: {
    id: 'haste', name: 'Quickstep elixir', effect: 'Speed', color: '#d9b440',
    blurb: 'Feet 18% faster and hands 8% faster for 18 s.',
    dur: 18, moveMul: 1.18, actionMul: 1.08,
  },
  wind: {
    id: 'wind', name: 'Second-wind cordial', effect: 'Stamina regen', color: '#5f9f6a',
    blurb: 'Gets back 10 extra stamina a second for 20 s.',
    dur: 20, stamPerSec: 10,
  },
  temper: {
    id: 'temper', name: 'Smith\'s temper', effect: 'Armor regen', color: '#7d8a9a',
    blurb: 'Every armor piece still holding together mends 3% a second for 25 s. Only drinkable once a piece is worn to half or less; broken pieces stay broken.',
    dur: 25, armorPerSec: 0.03,
  },
};
export const POTION_IDS = Object.keys(POTIONS);
// Regen flasks are for when it is low (user spec): health ones at half health or less, the armor one once a
// piece still holding is worn to half or less. Speed and stamina flasks can be drunk any time.
export const LOW_HEALTH = 50, LOW_ARMOR = 0.5;
export function canDrink(id, f) {
  if (id === 'mending' || id === 'surge') return f.vitality <= LOW_HEALTH;
  if (id === 'temper') return Object.values(f.armorCondition ?? {}).some((c) => c > 0 && c <= LOW_ARMOR);
  return true;
}
export const DRINK_TIMINGS = [0.3, 0.55, 0.35];   // windup (uncork), active (drinking), recovery (flask away)

export function potionCard(id) {
  const p = POTIONS[id];
  return p ? { id: p.id, name: p.name, effect: p.effect, color: p.color, blurb: p.blurb } : null;
}

// Each corner carries a belt of FLASKS a round (user spec: three, the same kind or different ones, whichever
// the pilot wants). Effects of two live flasks stack.
export const FLASKS = 3;
