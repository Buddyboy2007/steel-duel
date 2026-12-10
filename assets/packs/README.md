# Optional vanity packs

The game ships with original names and procedural placeholder art only. A pack can add **looks** (a display
name, an icon, a model) for weapons and shields. It can never change how anything plays: every pack item points
at an existing gameplay profile from `src/sim/catalog.js`, and the rules never see the pack.

**Do not add art you do not have permission to use.** Ripped or extracted game assets are not allowed, whoever
made the original. If you want items that look like ones from another game, you need written permission from the
rights holder, or a licensed substitute.

## Layout

```
assets/packs/<pack-id>/pack.json
assets/packs/<pack-id>/icons/...      (optional, png/svg)
assets/packs/<pack-id>/models/...     (optional, .glb/.gltf; model loading is not wired up yet)
```

## pack.json

```json
{
  "id": "my-pack",
  "license": {
    "holder": "Who owns the art",
    "terms": "CC-BY-4.0, or 'written permission dated ...'",
    "proof": "URL or file in this folder showing the permission",
    "permission": true
  },
  "items": [
    { "id": "oak-hatchet", "kind": "weapon", "profile": "hatchet", "name": "Oak hatchet", "icon": "icons/oak-hatchet.png" },
    { "id": "oak-board",   "kind": "shield", "profile": "round",   "name": "Oak board shield" }
  ]
}
```

`validatePack()` in `src/sim/vanity.js` rejects a pack that has no license block, points at a profile that does
not exist, or tries to carry its own stats (`damage`, `dps`, `rarity`, `itemLevel`, `stats`). Two items may share a
profile; the picker shows the profile's class, hands, shield rule, stamina cost and reach, never pack numbers.
