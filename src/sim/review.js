// After a round, each fighter looks back at what it did: what went well, what went badly, a mark out of 10,
// and the lessons it takes into the next round (small nudges to its temperament: see reactive.js learn()).
// Pure function of the round's result and event log, so a replay always reviews the same way.

const pct = (a, b) => (b > 0 ? a / b : 0);

export function reviewRound(res, events, side) {
  const other = side === 'red' ? 'blue' : 'red';
  const me = res[side] ?? {}, op = res[other] ?? {};
  const won = res.winner === side, lost = res.winner === other;
  const mine = (type, pred = () => true) => events.filter((e) => e.type === type && e.who === side && pred(e)).length;
  const good = [], bad = [], lessons = {};
  const push = (arr, score, text) => arr.push({ score, text });
  const nudge = (k, d) => { lessons[k] = Math.round(((lessons[k] ?? 0) + d) * 100) / 100; };

  // --- the result itself
  if (won && res.reason === 'ko') push(good, 2.5, `Won by knockout in ${res.time}s.`);
  else if (won) push(good, 1.8, `Won the round (${res.reason}).`);
  else if (lost && res.reason === 'ko') push(bad, 2.5, `Got knocked out after ${res.time}s.`);
  else if (lost) push(bad, 1.8, `Lost the round (${res.reason}).`);
  else push(bad, 0.4, 'No winner: never found the finish.');

  // --- hitting
  const attacks = me.attacks ?? 0, hits = me.hits ?? 0, whiffs = me.whiffs ?? 0;
  const acc = pct(hits, attacks);
  if (attacks >= 4 && acc >= 0.45) push(good, 1.2, `Accurate: ${hits} of ${attacks} swings landed (${Math.round(acc * 100)}%).`);
  if (attacks >= 4 && pct(whiffs, attacks) >= 0.4) { push(bad, 1.2, `Swung at air ${whiffs} times out of ${attacks}: attacking from too far out.`); nudge('rangeBias', -0.08); nudge('patience', 0.05); }
  if (attacks <= 2 && res.time > 20) { push(bad, 1.0, `Only ${attacks} attacks in ${res.time}s: too passive.`); nudge('initiative', 0.15); nudge('aggression', 0.05); }
  const dmgFor = me.damageDealt ?? 0, dmgAgainst = op.damageDealt ?? 0;
  if (dmgFor > dmgAgainst * 1.5 && dmgFor > 15) push(good, 1.3, `Out-damaged them ${Math.round(dmgFor)} to ${Math.round(dmgAgainst)}.`);
  if (dmgAgainst > dmgFor * 1.5 && dmgAgainst > 15) { push(bad, 1.3, `Took ${Math.round(dmgAgainst)} damage and gave back only ${Math.round(dmgFor)}.`); nudge('caution', 0.06); nudge('blockBias', 0.05); }

  // --- defence
  const def = (me.blocked ?? 0) + (me.parried ?? 0) + (me.dodged ?? 0) + (me.evades ?? 0);
  const theirHits = op.hits ?? 0;
  if (def >= 4 && def > theirHits) push(good, 1.0, `Solid defence: ${me.blocked ?? 0} blocks, ${me.parried ?? 0} parries, ${me.dodged ?? 0} dodges.`);
  if (theirHits >= 5 && def < theirHits / 2) { push(bad, 1.1, `Got hit ${theirHits} times and stopped only ${def}: defence was too slow.`); nudge('blockBias', 0.08); nudge('evadeBias', 0.05); }
  if ((me.parried ?? 0) >= 2) push(good, 0.8, `Parried ${me.parried} blows clean.`);
  if ((op.blocked ?? 0) + (op.parried ?? 0) >= 6 && (me.feints ?? 0) < 2) { push(bad, 0.9, `They blocked ${(op.blocked ?? 0) + (op.parried ?? 0)} times and I barely feinted.`); nudge('feintRate', 0.1); }
  if ((me.feints ?? 0) >= 3 && acc >= 0.35) push(good, 0.6, `Feints opened them up (${me.feints} feints).`);

  // --- staggers, knockdowns, the fence
  const downs = mine('knockdown'), staggers = mine('stagger');
  if ((me.knockdowns ?? 0) >= 1) push(good, 0.9, `Put them on the ground ${me.knockdowns} time${me.knockdowns > 1 ? 's' : ''}.`);
  if (downs >= 2) { push(bad, 1.0, `Was knocked down ${downs} times.`); nudge('caution', 0.05); nudge('rollBias', 0.08); }
  if (staggers >= 4 && staggers / Math.max(1, res.time) * 60 > 5) { push(bad, 0.7, `Got staggered ${staggers} times.`); nudge('caution', 0.04); }

  // --- stamina
  if (me.stamina !== undefined && me.stamina < 10 && lost) { push(bad, 0.8, `Ran out of stamina (${Math.round(me.stamina)} left at the end).`); nudge('recoverAt', 0.04); nudge('aggression', -0.05); }

  // --- spells and shots
  const casts = events.filter((e) => e.type === 'shot' && e.who === side && e.magic).length;
  const spellHits = me.spellHits ?? 0;
  const selfZone = events.filter((e) => e.type === 'zone_hit' && e.who === side && e.self);
  const selfDmg = selfZone.reduce((s, e) => s + (e.damage ?? 0), 0);
  if (spellHits >= 2) push(good, 1.0, `Spells found the mark ${spellHits} times.`);
  if (casts >= 2 && spellHits === 0 && !events.some((e) => e.type === 'shot_hit' && e.attacker === side)) { push(bad, 0.7, `Cast ${casts} spells and none of them hit.`); nudge('ranged', -0.08); }
  if (selfDmg >= 5) { push(bad, 1.2, `Stood in my own spell and took ${Math.round(selfDmg)} damage from it.`); nudge('zoneCare', 0.3); }
  const theirZone = events.filter((e) => e.type === 'zone_hit' && e.who === side && !e.self).reduce((s, e) => s + (e.damage ?? 0), 0);
  if (theirZone >= 12) { push(bad, 1.0, `Stayed in their area spells too long (${Math.round(theirZone)} damage).`); nudge('zoneCare', 0.3); }
  if (mine('potion') && won) push(good, 0.4, 'Timed the flask well.');

  // --- armour
  const broke = events.filter((e) => (e.type === 'armor_break' || e.type === 'shield_break') && e.who === other).length;
  if (broke >= 1) push(good, 0.6, `Broke ${broke} piece${broke > 1 ? 's' : ''} of their armour.`);

  // the mark: start at 5, the result and each note pull it up or down, then clamp
  let score = 5 + good.reduce((s, x) => s + x.score, 0) - bad.reduce((s, x) => s + x.score, 0);
  if (won) score = Math.max(score, 6); if (lost) score = Math.min(score, 7);
  const rating = Math.max(1, Math.min(10, Math.round(score)));
  const by = (a, b) => b.score - a.score;
  return {
    side, rating,
    good: good.sort(by).slice(0, 4).map((x) => x.text),
    bad: bad.sort(by).slice(0, 4).map((x) => x.text),
    lessons,
  };
}
