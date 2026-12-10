// Standing builds: each AI keeps close to one style across every fight (weapons, shield, armour,
// flasks, stance). The choices still roll per seed inside the build, so two fights with the same
// AI are not identical. Each build is a stand-in until that model submits its own (see roster.js).
//   weapons: the first few it reaches for     shield: its shield ('none' = a free hand)
//   armor:   bonus per material (bigger = it wants that metal more)
//   stance:  the guard it leans to            flasks: bonus per flask
// Emerald is in three builds, sapphire in one, so no metal crowds the others out.
export const BUILDS = {
  claude: {
    name: 'MMA counterfighter', weapons: ['unarmed'], shield: 'none', stance: 'highfists', armedStance: 'plow',
    armor: { iron: 0.8, ruby: 0.4 }, flasks: { mending: 1.0, temper: 0.6 },
  },
  chatgpt: {
    name: 'Quick fencer', weapons: ['sword', 'dagger'], blade: 'obsidian', shield: 'buckler', stance: 'hip',
    armor: { emerald: 1.0, leather: 0.5 }, flasks: { haste: 1.0, wind: 0.4 },
  },
  gemini: {
    name: 'Shield bruiser', weapons: ['mace', 'axe'], shield: 'heater', stance: 'wall',
    armor: { gold: 0.9, iron: 0.4 }, flasks: { surge: 1.0, temper: 0.4 },
  },
  grok: {   // heavy: tower shield and netherite, and it will not trade the weight for speed
    name: 'Heavy tower', weapons: ['mace', 'axe'], shield: 'tower', stance: 'roof',
    armor: { netherite: 1.2, diamond: 0.6 }, flasks: { mending: 0.6, temper: 1.0 },
  },
  codex: {
    name: 'Reach and poke', weapons: ['spear', 'hatchet'], shield: 'none', stance: 'longpoint',
    armor: { emerald: 0.9, leather: 0.4 }, flasks: { haste: 0.8, mending: 0.4 },
  },
  llama: {
    name: 'Patient two-hander', weapons: ['greataxe', 'longsword'], shield: 'none', stance: 'ox',
    armor: { diamond: 0.8, iron: 0.4 }, flasks: { mending: 1.0, wind: 0.4 },
  },
  mistral: {
    name: 'Skirmisher', weapons: ['dagger', 'sword', 'hatchet'], shield: 'buckler', stance: 'hip',
    armor: { leather: 1.0, emerald: 0.6 }, flasks: { haste: 1.0, surge: 0.5 },
  },
  deepseek: {
    name: 'Sapphire guard', weapons: ['sword', 'mace'], shield: 'round', stance: 'hanging',
    armor: { sapphire: 0.9, iron: 0.3 }, flasks: { wind: 0.8, temper: 0.5 },
  },
  qwen: {
    name: 'Axe breaker', weapons: ['axe', 'hatchet'], shield: 'none', stance: 'tail',
    armor: { ruby: 0.9, gold: 0.4 }, flasks: { surge: 1.0, haste: 0.3 },
  },
  copilot: {
    name: 'Pragmatist', weapons: ['sword', 'axe'], shield: 'heater', stance: 'plow',
    armor: { gold: 0.8, diamond: 0.4 }, flasks: { mending: 0.7, surge: 0.6 },
  },
};

export function buildFor(aiId) {
  return BUILDS[aiId] ?? null;
}
