# Steel Duel

An original AI-vs-AI melee coliseum: two same-size fighters, one painted ring, contact blows only.
Three.js in the browser, with a deterministic Node-compatible sim (60 Hz) underneath. There is no build step.

## Open it

- **Desktop:** the app menu (and `~/Desktop`) has **Steel Duel** (the main menu) and **Steel Duel — Auto Battles**.
  Both run `scripts/launch.sh`, which starts the local server on port 8780 if needed and opens an app window.
- **By hand:**
  - start the server: `npm run serve`
  - main menu: http://localhost:8780/
  - Auto battles: http://localhost:8780/web/index.html?auto=1

## Main menu (web/menu.html)

- **Exhibition:** for each corner, set
  - which AI it is: ChatGPT, Gemini, Grok, Claude, Codex, Llama, Mistral, DeepSeek, Qwen or Copilot. Each chip shows that AI's colour and flag; the note under it shows its stance and whether these are **its own picks** or **stand-in picks**.
  - a fighting style, one of nine (how the Steel Duel fight engine pilots it; see Fighting styles below). Choosing an AI that sent its own style switches to it.
  - gear: **Fighter picks (fair)**, the default, or a **Test preset** of forced weapon, shield and armor. The preset shows hands, shield compatibility, reach, stamina costs and the budget.

  You also set best-of, the practice bout, the seed, short cards, clean mode (for OBS) and the opt-in shield-break rule.
- **Auto battles:** two different AIs from the roster, each in its own style pick if it made one, otherwise a random style; each picks its own gear. The next episode starts by itself once the winner card has been up for the chosen time.
- **First test bout:** hatchet + round shield + iron helmet vs a halberd.
- **OBS overlay:** the Browser Source URL, `http://localhost:8780/web/overlay.html`. If more than one game window is open, the overlay follows the newest one; an older window takes over again only after the newest has been quiet for 5 seconds.

In a match: Space pauses · N skips a card · D shows colliders · L opens the log · H hides the HUD · M mutes · Esc goes back to the menu.

## Game URL options (web/index.html)

| Option | What it does |
|---|---|
| `seed` | Match seed |
| `scenario` | A named scenario from `SCENARIOS` |
| `red`, `blue` | Corner JSON (see `src/sim/custom.js`) |
| `auto=1` | Auto mode |
| `next` | Seconds the winner card stays up in Auto mode |
| `bestOf` | Rounds in the series |
| `practice` | Practice bout length in seconds (0 = none) |
| `speed` | Sim speed |
| `fast=1` | Short cards |
| `clean=1` | No HUD on the page |
| `full=1` | Canvas fills the window |
| `publish=0` | Don't feed the overlay |
| `map` | Force a map (`wastes` Moonwreck Dunes, `scarlet` Bloodsky Barrens, and the rest in `web/maps.js`); the gritty maps take about half of all episodes |
| `fx=0` | Turns off post-processing (bloom and colour grade) |
| `music=1` | Turns on the score (off by default) |
| `shieldBreak=0` | Keeps shields whole (on by default: shield blocks cost the shield, not stamina, and it can splinter) |
| `kenshi=0` | Draws the game's own poses instead of the local Kenshi-inspired motion pack |
| `motion=original` | Use the earlier Auto Battles motion instead of the newer motion pipeline |
| `armor=classic` | Use the earlier armor models instead of fitted Auto Battles armor |
| `motionDebug=1` | Shows which motion clip each fighter is playing |

## AI identities (src/sim/roster.js, data/picks.json)

Each fighter is named after an AI and wears that AI's **colour** (tabard, trim, ring, HUD), **country flag** (name label, tabard patch, HUD) and **stance** (how it holds its guard).

- **Who chose them:** every pick is labelled honestly.
  - Claude's picks are its own (clay orange, US, the Low plow guard, the Counterpuncher style).
  - Every other AI is on **stand-in picks** until it sends its own. The HUD badge is dashed for stand-ins.
  - The intro card states that the Steel Duel fight engine pilots both fighters.
- **Sending picks:** an AI (or someone passing on its answer) posts, from this machine only:
  `curl -X POST localhost:8780/api/picks/grok -H 'content-type: application/json' -d '{"color":"#c9a227","flag":"US","stance":"ox","style":"trickster","note":"why"}'`
  - `stance` can be `null`, meaning it picks one in the ring to suit its gear.
  - `style` is optional (`null` or a style id below).
  - The picks are stored in `data/picks.json` and labelled "own picks" from the next match on. `GET /api/picks` lists them.
  - A bad submission is rejected whole.
  - Flags and stances are listed in `src/sim/flags.js` and `src/sim/stances.js`.
- **Stance and gear:** a stance that doesn't suit the gear chosen falls back to one that does.
- **Mirror matches:** the right corner is shown lighter or darker, never re-hued.

## Fighting styles (src/agents/reactive.js `PERSONALITIES`)

A style is how the fight engine pilots a fighter: temperament (aggression, caution, footwork, feints, grappling), behaviour levers (`STYLE_DEFAULTS` explains each one) and gear and stance tastes. Both corners still choose from the same catalog and budget.

| Style | How it fights | Gear it likes |
|---|---|---|
| Duelist | Even-tempered: measured distance, some feints | balanced |
| Bruiser | Presses, grapples, trades hits | big two-handers, heavy armor |
| Fencer | Light feet, many feints, waits for openings | long blades, light armor |
| Counterpuncher | Waits just outside reach, rarely starts, punishes every miss | sword/spear + heater |
| Berserker | Never stops swinging; crowds in, barely blocks, breathes only when spent | axes, round shield |
| Trickster | Feints constantly, switches direction, varies its lines | sword/hatchet + heater |
| Grappler | Walks through the weapon to grab, shove, throw; pins people on the fence | short weapons, buckler, heavy armor |
| Sentinel | Shield up, slow steps; blocks first, bashes the guard open | spear/sword + round shield, heavy armor |
| Skirmisher | Hit and run: one strike, then out of reach before the answer | spear/sword + heater, light feet |

- **Unchanged originals:** Duelist, Bruiser and Fencer set no levers, so they fight exactly as before.
- **Shown on screen:** the HUD subtitle, intro card and armory card show the style. "Its own pick" appears only when the AI itself chose it.
- **Saved:** replays (version 5) record each corner's style.
- **Measured** (12 bouts each, vs a Duelist):
  - Grappler: about 5 grabs a minute (others near 0).
  - Trickster: about 4 feints a minute (Duelist 1.8).
  - Skirmisher: about 6 step-outs a minute (Duelist 2).
  - Sentinel: the fewest attacks.
  - Berserker: fights the closest.
  - Wins against the Duelist range from 4/12 to 9/12. The original Bruiser still goes 0/12, as before.

## Gear and materials (src/sim/catalog.js, src/rules/baseline.js)

- **MMA (no weapon, no shield):** a fighter who picks bare fists and no shield fights MMA. They slip 70% of the blows and shots that would land on the body, and their punches are 5× faster than the lightest weapon (the dagger). Their clinch throws come easier, and their kicks go for the legs, slowing the target's feet to 75% for 2.5 s. MMA has one mechanic of its own, the **chokehold**. When an MMA counter lands up close, the MMA fighter takes the foe's back and chokes, draining 5 health and 6 stamina a second. The foe tries to escape once every 0.9 s, and each try is a 50/50 coin flip. Escaping staggers the choker; failing leaves the choke on. Claude fights MMA.
- **Weapons:** one-handed MMA (bare fists), knuckles, dagger, hatchet, sword, axe, mace and spear; two-handed staff, longsword, greataxe, maul and halberd.
- **Shields:** buckler, round, heater and tower. The tower shield covers knee to crown and is always up, so it never needs raising, but it is heavy and slow. Shield break is on by default: blocks wear the shield and can splinter it. Blocking never costs the blocker stamina, with a shield or a weapon.
- **Armour materials** (head, torso, legs): leather, emerald, sapphire, iron, bronze, gold, ruby, diamond and netherite. Each trades protection, weight, stamina and durability. Durability is how slowly a piece wears; leather is the lowest, diamond second highest and netherite the highest.
- **Blade materials:** a weapon is forged from the fighter's most-worn metal 60% of the time, otherwise from any metal (steel, iron, bronze, gold, emerald, sapphire, ruby, diamond, netherite; never leather). Each metal scales cut, pierce and blunt damage and armour bite. Obsidian is razor sharp but fragile and only goes on edged weapons; diamond is fragile too. The weapon's metal parts are drawn in that material.
- **One-handed swords:** cutlass, horseman's sabre, falchion, rapier and short sword join the arming sword.
- **Enchantments:** about 1 weapon in 8 is flaming (burns 1.2 health/s for 2.5 s) and 1 in 8 frost-bound (target moves at 80% and acts at 88% for 2 s). Custom corners can force one with `gear.element`.
- **Armour soaks first:** a hit wears down the armour piece it lands on before any health goes. Leather soaks the least; netherite swallows everything, even the blow that breaks it.
- **Hard armour lasts:** every material above leather has ten times the armour points of before (`TOUGH` in `src/rules/baseline.js`). The material ratios still apply on top, so netherite still outlasts gold.
- **Ancestry sizes (size only, no stats):** dwarves stand at 0.78 of human height, so they get under guards and go for the legs. Elves are human-width but tall (1.09). Orcs are the biggest: 1.12 tall and 1.24 wide. Hit volumes, reach and the pose all scale with the frame. The two corners never share an ancestry.
- **Head movement:** fighters can slip or duck a strike late, with their feet planted, and then counter (the `slip` action, 5 stamina). Each style weighs this differently (`slipBias`).
- **Enchantments:** fire (burns), frost (chills), storm (25% chance to stun on a hit), thorns (bites straight into armour) and venom (poisons the flesh). About two fighters in five carry one.
- **New metals and armour:** mithril (light and keen), briarwood (thorned armour that wears down the attacker's own armour), stormsteel (charged plate that can jolt and stun an attacker) and bone blades.
- **Ranged shots (`RANGED` in `src/sim/catalog.js`):** beside the melee weapon each fighter picks a shield *or* a ranged weapon (bow, crossbow or revolver), never both. Magic is a shield-bearer's spell, drawn from a Final Fantasy-style spellbook: fireball (burns), iceball (chills), lightning, hail (a falling volley of ice shards), aero (a gust that shoves), bio (poisons), quake (drains stamina and staggers), holy, meteor (slow, but knocks down) and drain (heals the caster by half the damage it does): it can only be cast once the shield breaks, and at most once every 12 s. They are real projectiles that fly, drop and can be blocked by a shield (no shield wear), parried or swatted back. Arrows barely scratch anything harder than leather. Shots cost 6 stamina.
- **Bleeding:** cuts and piercing hits of 3 or more damage open a wound that bleeds health over time. It clots on its own (`BLEED` in `src/sim/world.js`).
- **Hitboxes:** bodies collide limb against limb (capsules for arms, legs, torso and head), plus the shield and weapon. There is no ground circle. Press D to see the colliders.
- **Blood (web/blood.js, view only):** blood sprays along the blow, drips from the wound while the fighter bleeds, and leaves splats on the sand. Skin and hose darken as the wounds add up.
- **Fighters (web/fighter.js):** original procedural models: bare, muscled torsos (painted relief, not a borrowed mesh), coloured hose, a sash with cloth hanging fore and aft, and helmets and armour drawn over the top. Metal reflects a baked studio environment.
- **Combat effects (web/fx.js, view only):** slash trails in the blade's metal or enchantment colour, hit flashes and cut marks (sparks when armour held), shockwave rings on blocks, a star on parries, and clash bursts when blades meet.
- **Arenas:** the painted ring is only on Dust Coliseum.

## Sound (web/sound.js)

Recorded takes in `web/sfx/` play where they exist: kicks, weapon hits, shield blocks, parries and shield breaks (`kick1.ogg`, `hit2.ogg` and so on). That folder is local only and gitignored, so a fresh clone falls back to sounds synthesized in the browser with WebAudio. Everything else is always synthesized: clangs on metal, swing whooshes, shots, knockdowns and the KO. Browsers only start audio after the first click or key press. M mutes.

The score is off by default (`music=1` turns it on). It is original and generated live in WebAudio, with no recordings: a detuned low drone, a slow minor choir pad and wind under everything. In a fight, war drums and a bowed string ostinato come in and thicken as blows land (`music.heat`). The killing blow hits one huge drum, then the drums drop out for a breath. Heavy hits add a sub-bass thump under the recorded strike.

`web/gallery.html` is a dev page that lines up every weapon model (`?only=sword,axe`, `ang=`, `element=`, `spin=0`).

## Website (docs/, tools/build-site.js)

The public site is at https://buddyboy2007.github.io/steel-duel/ (GitHub Pages). It includes the playable game and the AI standings, rules, and arsenal. The hosted game saves characters and the latest series in the current browser. The desktop server provides the OBS live feed and local replay archive.

- Rebuild standings from local replays with `node tools/build-site.js`. The Pages workflow publishes the committed standings and playable game together.
- Locally, the menu's **Rankings site** button (or http://localhost:8780/docs/index.html) opens the same page.

## Weapons, spacing and overlap

- **Strike zones:** only the business end of a weapon is a real hit: an axe's head, a spear's point, a sword's last two thirds (`STRIKE` in `src/sim/catalog.js`). Contact nearer the hand is a haft hit: slow and blunt. Fighters try to keep the distance that puts their strike zone on target. Press D in a match to see it (bright yellow is the strike zone).
- **No overlap with the fighter's own shield:** a weapon in guard is never drawn through its owner's shield, in any stance.
- **Name tags:** the two floating name tags slide apart sideways when the fighters stand close, so they never cover each other.
- **No overlap with the opponent:** a weapon that is not mid-swing turns aside, or draws in at body contact, instead of passing through the opponent's weapon, shield or body. This is part of the deterministic sim (`f.deflect`), so replays match.

## Animation (view only: the sim and replay hashes never see it)

Each frame's pose goes through a chain of view-only layers before it is drawn:

1. **Motion clips (`web/kenshi-motion.js`):** where a local motion pack is installed, stances, swings, dodges and blocks play retargeted clips chosen per weapon family. The pack lives in `assets/packs/kenshi-local/`, is built from the user's own install with `tools/export-kenshi-poses.mjs`, and is never committed. Without it the game uses its own poses.
2. **Heft (`web/heft.js`):** per-weapon-family windups and follow-through, guard drift, and stagger recoil. A shield rides the shoulder and turns with the trunk.
3. **Flow (`web/flow.js`):** every joint follows its target through a critically damped spring, so motion carries through a change of action instead of snapping. The hips lead and the chest, neck and head trail slightly behind. Elbows roll to a new side instead of flipping, arms ease into full extension, and idle fighters breathe and shift their weight over planted feet. Bone lengths always come from the game's own pose, so a retargeted clip can never stretch a limb. Weapons ride the smoothed hand, a two-handed grip stays on the grip, and a shield stays strapped to the forearm.

The pace and timing of the motion were tuned against recordings of AI-vs-AI fights from other games and against Kenshi and Skyrim combat-animation mods. These were references only: no assets from them are in this repository.

## Finishers and highlights

- **Finishers (`web/gore.js`):** an armed killing blow severs at the zone it lands on (head, waist, an arm or a leg). Unarmed kills leave the body whole. On by default; `?gore=0` turns it off.
- **Highlight reel:** after a round, three highlights replay (a shield shattering, armour giving way, a big hit), then the finishing blow. The final hit plays without motion blur.
- **Knockdowns are rare:** a heavy hit knocks a fighter down only 1 time in 40 (`KNOCKDOWN_ODDS` in `src/sim/world.js`); otherwise it is a stagger.
- **Built-in AIs never pick leather.** When Grok picks its own gear it is the boss tank: a full netherite set and a netherite maul, whatever the gear budget. Scenarios that force a loadout, such as the default hatchet-and-shield vs polearm test, still override this.

## Defeat ragdoll (web/ragdoll.js)

When a fighter is beaten, the viewer swaps the sim's instant lying pose for a Verlet ragdoll:

- **How it falls:** it starts from their last standing pose. The finishing blow shoves it in the hit's direction, hardest at the struck part. The knees buckle, it drops under gravity, and the weapon falls out of the hand.
- **Where it stays:** the ring paint holds the body in as it falls, and it cannot fall through the winner.
- **View only:** the sim and replay hashes never see it.
- **Same fall every time:** it steps at a fixed 120 Hz on sim time, so the key-moment replay falls exactly like the live round and frame rate changes nothing.
- **Knockdowns:** they use the ragdoll too, but the fighter keeps hold of the weapon.

## Checks

- `npm test`: the test suite
- `npm run shield`: shield-coverage tables
- `npm run duel`: a headless series in the terminal

Series replays are saved to `replays/`. Custom matchups carry their own scenario inside the replay.
