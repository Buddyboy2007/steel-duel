// Vanity: what an item is CALLED and how it LOOKS, kept apart from how it PLAYS.
//   - Every vanity entry points at one gameplay profile (a WEAPONS or SHIELDS id). Two vanity items can share a
//     profile; the rules never see the vanity name, icon or model, so a skin can never change a fight.
//   - The built-in entries below are original names for original placeholder art. No names, icons, models or
//     numbers from any commercial game are included or implied.
//   - Optional asset packs (assets/packs/<pack>/pack.json) can add skins, but only with a license block saying
//     who owns the art and what permission covers its use here. A pack without one is rejected, never loaded.
//     See assets/packs/README.md.
import { WEAPONS, SHIELDS } from './catalog.js';
import { childSeed, makeRng } from './rng.js';

export const BUILTIN_VANITY = {
  weapon: {
    unarmed:   [{ id: 'unarmed.wraps', name: 'Linen hand-wraps' }],
    dagger:    [{ id: 'dagger.hearth', name: 'Hearth dagger' }, { id: 'dagger.reed', name: 'Reed-leaf knife' }, { id: 'dagger.rondel', name: 'Disc-guard dagger' }],
    knuckles:  [{ id: 'knuckles.bound', name: 'Bound knuckles' }, { id: 'knuckles.studded', name: 'Studded cestus' }],
    hatchet:   [{ id: 'hatchet.bearded', name: 'Bearded hatchet' }, { id: 'hatchet.camp', name: 'Camp hatchet' }, { id: 'hatchet.ridge', name: 'Ridge cleaver' }],
    sword:     [{ id: 'sword.arming', name: 'Arming sword' }, { id: 'sword.broad', name: 'Broad-fuller blade' }, { id: 'sword.leaf', name: 'Leaf-blade sword' }],
    axe:       [{ id: 'axe.wide', name: 'Wide-bit axe' }, { id: 'axe.horn', name: 'Horn-hafted axe' }],
    mace:      [{ id: 'mace.flanged', name: 'Flanged mace' }, { id: 'mace.knob', name: 'Knob-headed club' }, { id: 'mace.star', name: 'Star-headed mace' }],
    spear:     [{ id: 'spear.ash', name: 'Ash spear' }, { id: 'spear.winged', name: 'Winged spear' }],
    staff:     [{ id: 'staff.ash', name: 'Ash quarterstaff' }, { id: 'staff.iron', name: 'Iron-shod staff' }],
    longsword: [{ id: 'longsword.hand', name: 'Hand-and-a-half sword' }, { id: 'longsword.long', name: 'Long-grip blade' }],
    greataxe:  [{ id: 'greataxe.dane', name: 'Long-hafted axe' }, { id: 'greataxe.moon', name: 'Crescent greataxe' }],
    maul:      [{ id: 'maul.lead', name: 'Lead maul' }, { id: 'maul.oak', name: 'Oak war-hammer' }],
    cutlass:   [{ id: 'cutlass.deck', name: 'Deck cutlass' }, { id: 'cutlass.basket', name: 'Basket-hilt cutlass' }],
    sabre:     [{ id: 'sabre.light', name: 'Light sabre' }, { id: 'sabre.stirrup', name: 'Stirrup-hilt sabre' }],
    falchion:  [{ id: 'falchion.cleaver', name: 'Cleaver falchion' }, { id: 'falchion.clipped', name: 'Clipped-point falchion' }],
    rapier:    [{ id: 'rapier.cup', name: 'Cup-hilt rapier' }, { id: 'rapier.swept', name: 'Swept-hilt rapier' }],
    gladius:   [{ id: 'gladius.leaf', name: 'Leaf-point short sword' }, { id: 'gladius.waist', name: 'Waisted short sword' }],
    halberd:   [{ id: 'halberd.hook', name: 'Hooked halberd' }, { id: 'halberd.glaive', name: 'Broad glaive' }, { id: 'halberd.bill', name: 'Hedging bill' }],
    club:        [{ id: 'club.knot', name: "Knotted cudgel" }, { id: 'club.studded', name: "Nail-studded cudgel" }],
    greatclub:   [{ id: 'greatclub.ironbark', name: "Ironbark greatclub" }, { id: 'greatclub.bound', name: "Iron-bound log" }],
    lighthammer: [{ id: 'lighthammer.tinker', name: "Tinker's hammer" }, { id: 'lighthammer.claw', name: "Claw hammer" }],
    warhammer:   [{ id: 'warhammer.rune', name: "Runeface warhammer" }, { id: 'warhammer.crow', name: "Spiked warhammer" }],
    warpick:     [{ id: 'warpick.crowbeak', name: "Crowbeak pick" }, { id: 'warpick.miner', name: "Miner's war pick" }],
    morningstar: [{ id: 'morningstar.thorn', name: "Thornstar" }, { id: 'morningstar.sunburst', name: "Sunburst star" }],
    flail:       [{ id: 'flail.chain', name: "Chain flail" }, { id: 'flail.ball', name: "Spiked-ball flail" }],
    sickle:      [{ id: 'sickle.reap', name: "Reaping sickle" }, { id: 'sickle.hook', name: "Hooked sickle" }],
    scimitar:    [{ id: 'scimitar.dune', name: "Dune scimitar" }, { id: 'scimitar.crescent', name: "Crescent scimitar" }],
    greatsword:  [{ id: 'greatsword.kingsbane', name: "Kingsbane greatblade" }, { id: 'greatsword.flamberge', name: "Wave-edged greatblade" }],
    glaive:      [{ id: 'glaive.moon', name: "Moonreaver glaive" }, { id: 'glaive.broad', name: "Broadhead glaive" }],
    battleaxe:   [{ id: 'battleaxe.ridge', name: "Ridgeback battleaxe" }, { id: 'battleaxe.twin', name: "Twin-bit battleaxe" }],
    trident:     [{ id: 'trident.tide', name: "Tidecaller trident" }, { id: 'trident.barbed', name: "Barbed trident" }],
    whip:        [{ id: 'whip.barb', name: "Barbed lash" }, { id: 'whip.braid', name: "Braided lash" }],
    scythe:      [{ id: 'scythe.grave', name: "Gravefield scythe" }, { id: 'scythe.harvest', name: "Harvest-moon scythe" }],
    chainwhip:   [{ id: 'chainwhip.warden', name: "Gravewarden chain-lash" }, { id: 'chainwhip.thorn', name: "Thorn-link chain-lash" }],
    pike:        [{ id: 'pike.wall', name: "Wallbreaker pike" }, { id: 'pike.ash', name: "Ash pike" }],
    handlance:   [{ id: 'handlance.hand', name: "Hand-lance" }, { id: 'handlance.leaf', name: "Leaf-bladed lance" }],
  },
  shield: {
    buckler: [{ id: 'buckler.boss', name: 'Iron-boss buckler' }, { id: 'buckler.fist', name: 'Fist buckler' }],
    round:   [{ id: 'round.linden', name: 'Linden round shield' }, { id: 'round.hide', name: 'Studded round shield' }],
    heater:  [{ id: 'heater.knight', name: 'Heater shield' }, { id: 'heater.painted', name: 'Painted heater' }],
  },
};

// A pack must say who owns the art and what lets us use it. Nothing here is fetched or assumed.
export function validatePack(pack) {
  const errors = [];
  if (!pack || typeof pack !== 'object') return { ok: false, errors: ['not an object'] };
  if (!pack.id || !/^[a-z0-9_-]+$/.test(pack.id)) errors.push('id: lowercase letters, digits, - and _ only');
  const L = pack.license;
  if (!L || typeof L !== 'object') errors.push('license block missing');
  else {
    if (!L.holder) errors.push('license.holder: who owns the art');
    if (!L.terms) errors.push('license.terms: e.g. "CC-BY-4.0" or "written permission"');
    if (!L.proof) errors.push('license.proof: link or file showing the permission');
    if (L.permission !== true) errors.push('license.permission must be true (the person adding the pack confirms it)');
  }
  const items = Array.isArray(pack.items) ? pack.items : [];
  if (!items.length) errors.push('items: at least one');
  for (const it of items) {
    const table = it.kind === 'shield' ? SHIELDS : it.kind === 'weapon' ? WEAPONS : null;
    if (!table) errors.push(`${it.id}: kind must be weapon or shield`);
    else if (!table[it.profile] || it.profile === 'none') errors.push(`${it.id}: profile "${it.profile}" is not a ${it.kind} in the catalog`);
    if (!it.id || !it.name) errors.push('every item needs id and name');
    if (it.model && !/^[\w./-]+\.(glb|gltf)$/.test(it.model)) errors.push(`${it.id}: model must be a relative .glb/.gltf path inside the pack`);
    for (const k of ['damage', 'dps', 'rarity', 'itemLevel', 'stats']) if (k in it) errors.push(`${it.id}: "${k}" is not allowed; gameplay comes from the profile only`);
  }
  return { ok: errors.length === 0, errors };
}

// Merge valid packs into the built-in table. Invalid packs are skipped and reported.
export function buildVanity(packs = []) {
  const V = { weapon: structuredClone(BUILTIN_VANITY.weapon), shield: structuredClone(BUILTIN_VANITY.shield) };
  const rejected = [];
  for (const p of packs) {
    const r = validatePack(p);
    if (!r.ok) { rejected.push({ id: p?.id, errors: r.errors }); continue; }
    for (const it of p.items) (V[it.kind][it.profile] ??= []).push({ id: `${p.id}:${it.id}`, name: it.name, icon: it.icon ? `${p.id}/${it.icon}` : null, model: it.model ? `${p.id}/${it.model}` : null, pack: p.id });
  }
  return { table: V, rejected };
}

// Which skin a fighter shows. An agent may name one (loadout.skin = { weapon, shield }); it is honoured only if it
// belongs to the weapon/shield profile actually picked. Otherwise the choice is a deterministic function of the
// seed and side, so the same fight always looks the same.
export function skinFor(loadout, { seed = 0, side = 'red', table = BUILTIN_VANITY, picked = null } = {}) {
  const rng = makeRng(childSeed(seed, `skin-${side}`));
  const one = (kind, profile) => {
    const list = table[kind]?.[profile];
    if (!list?.length) return null;
    const want = picked?.[kind] && list.find((s) => s.id === picked[kind]);
    const s = want ?? list[Math.floor(rng.range(0, list.length)) % list.length];
    return { ...s, profile };
  };
  return { weapon: one('weapon', loadout.weapon), shield: loadout.shield && loadout.shield !== 'none' ? one('shield', loadout.shield) : null };
}
