# Agent interface (rules API v2)

Every entrant — built-in bot or external model — gets the same observations, the same legal
actions, the same gear budget (12 points) and the same decision clock. The 60 Hz physics never
waits for anyone: agents choose a loadout once, then update their *intentions* at 10 Hz.

```js
{
  name: 'Ser Reactive',
  kind: 'bot',                  // 'bot' (built-in) or 'model' (external). HUD and logs show it.
  fallbackFor: 'Some Model',    // set only on a stand-in: shown as FALLBACK for Some Model, never as the model
  chooseLoadout(ctx) -> { ancestry, inspiration, weapon, shield, armor: { head, torso, legs }, blade? },
  reset(info),                  // { side, seed, rules: rules.describe(), decisionTicks }
  decide(obs) -> control,       // called every DECISION_TICKS (6) physics ticks = 10 Hz
}
```

`ctx` = `{ side, budget, decisionTicks, constraints: { force }, opponent: { force }, rules: rules.describe(), catalog }`.
`force` is a test preset (e.g. `{ weapon: 'hatchet', shield: 'round' }`): whatever it names is fixed, the
agent picks the rest. Normal matches have an empty `force` and need no manual roster.

## Loadout

| pick | options | notes |
|---|---|---|
| `ancestry` | human, dwarf, elf, orc | same body size, collision and base stats. Modest tradeoffs only (stamina regen, stagger resistance). |
| `inspiration` | inca, hre, anglosaxon, viking, rome, greece, egypt, ottoman, rus, mexica, haudenosaunee | look only: palette, helm style, banner motif. The rules never see it. |
| `weapon` | unarmed, knuckles, dagger, hatchet, sword, axe, mace, spear (one-handed) · staff, longsword, greataxe, maul, halberd (two-handed) | |
| `shield` | none, buckler, round, heater, tower | one-handed weapons only. The tower shield is always up (knee to crown, no raise needed) but heavy. |
| `armor` | `{ head, torso, legs }` each `leather \| emerald \| sapphire \| iron \| bronze \| gold \| ruby \| diamond \| netherite \| null` | materials trade protection, movement, stamina and durability. Emerald is light like leather but protects better; sapphire deepens the stamina pool; ruby hits harder but tires you; netherite shrugs off blows (no health lost where an unbroken piece covers) but is very slow. Durability (how slowly a piece wears) runs leather (lowest) < gold < bronze < sapphire < emerald = iron < ruby < diamond < netherite (highest). |
| `blade` | steel (default), obsidian, bronze, iron, gold, emerald, sapphire, ruby, diamond, netherite | optional; the weapon's metal. Each scales the weapon's cut, pierce and blunt damage and armour bite. Obsidian is razor sharp but fragile and needs an edged weapon; diamond is fragile too. Left out, the engine forges it from the metal worn most. |

Total cost (weapon + shield + armor, see `catalog.js` / `rules.describe()`) must be ≤ `budget`.

## Observation

`obs` comes from `src/sim/observe.js`. The opponent half is ~117 ms old (7 ticks), and an opponent
feint shows up as an ordinary attack until it is pulled. `obs.me` includes `stamina`, `balance`,
`shieldRaise`, `shieldCondition` and `armorCondition` per slot.

## Control

Anything missing falls back to a safe default; everything is quantized. Controls persist between
decisions; `action` is one-shot and fires on the decision tick only.

| field | meaning |
|---|---|
| `move: [x, z]` | local stick, -1..1. x = strafe right, z = forward. Backward is 25% slower. |
| `face: 'opponent' \| yaw` | turn toward the opponent, or toward an absolute yaw (radians). Turn rate is limited. |
| `guard: [h, s]` | where to hold the guard. h: -1 low .. 1 high. s: -1 cover my left .. 1 cover my right. Finite speed; arriving < 0.15 s before a blocked hit is a parry. The shield follows the guard. |
| `shield: 'up' \| 'down'` | raise or lower the shield (~0.18 s). Only a raised shield (≥ 0.4) has a collider; a lowered one gives no free block. Raising costs regen while held. |
| `action` | one of the actions below, or null. Only starts when idle. |
| `intent`, `reason` | free text for the decision log (not used by the sim). |

Actions:

- `{ kind: 'attack', style, height }` — style: `overhead`, `diag_r`, `diag_l`, `horizontal_r`, `horizontal_l`, `thrust`; height: `high`, `mid`, `low`.
- `{ kind: 'feint', style, height, at: 0.3..0.9, then?: { style, height } }` — wind up, pull it at `at` of the windup, optionally chain straight into a real attack.
- `{ kind: 'counter', style, height }` — only inside a counter window (after you parry, or after the opponent whiffs near you); much faster windup, bonus damage.
- `{ kind: 'cancel' }` — during your own windup: turn it into a feint on the spot.
- `{ kind: 'evade', dir: [x, z] }` — quick step burst in a local direction.
- `{ kind: 'slip', dir: [side, duck] }` — head movement with the feet planted: `side` -1/+1 leans the head and torso off the line to the left/right; `duck` 1 drops under the blow instead. ~0.4 s, 5 stamina. A strike that misses because of it opens a longer counter window.
- `{ kind: 'shoot' }` — the corner's ranged weapon (`me.loadout.ranged`: arrow, crossbow or revolver). A corner picks a shield OR a ranged weapon beside its melee weapon, never both: with a shield, `me.loadout.ranged` is `'none'` and plain shots are illegal. Legal at least 3.5 m apart (beyond any weapon's reach); unlimited. The shot flies as an object (`obs.projectiles`) and is aimed where you last saw the target: it can be dodged, slipped, rolled through, blocked on a shield (no shield wear), parried by a guard set just in time, or reflected by a strike whose active phase meets it.
- `{ kind: 'shoot', magic: true }` — the corner's spell (`me.loadout.spell`: fireball, iceball, lightning, hail, aero, bio, quake, holy, meteor or drain). Legal only once the corner's shield has broken (`me.spellReady`), at least 3.5 m apart, and then at most once every 12 s.
- `{ kind: 'roll', dir: [x, z] }` — a full tumble (20 stamina, needs 20 to start). Invulnerable from the start until it ends (0.6 s); the short recovery after it is open. For 0.6 s after the recovery your next `attack` costs no stamina and winds up 40% faster, or a `drink` goes down 40% faster (`obs.me.rollOpen` > 0 while that lasts). Heavy armor rolls shorter, not longer.
- `{ kind: 'kick' }`, `{ kind: 'shove' }`, `{ kind: 'bash' }` (raised shield only), `{ kind: 'grapple' }`.
- In a clinch: `{ kind: 'throw' }` or `{ kind: 'break' }`; a seeded contest weighted by stamina decides who gets their way.

Blocking is not a button. It is geometry: your blade or shield has to be where theirs passes.
Melee only: there are no ranged actions, projectiles or energy weapons in the interface.

## Balance

Bumps, rail hits, impacts and stagger drain balance (0..1); it regenerates while upright. Below 0.2
the fighter stumbles (short stagger, "lost balance"). Fighters keep moving between attacks, and the
rail pushes back the same way open space does: there is one physics, not a rail special case.
