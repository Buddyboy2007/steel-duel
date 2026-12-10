// Seeded PRNG (mulberry32). Every random choice in the sim and the bundled agents
// goes through one of these, so a seed reproduces a fight exactly.
export function makeRng(seed) {
  let a = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    // Weighted pick over [[item, weight], ...]
    weighted: (pairs) => {
      let total = 0;
      for (const [, w] of pairs) total += Math.max(0, w);
      if (total <= 0) return pairs[0][0];
      let x = next() * total;
      for (const [item, w] of pairs) { x -= Math.max(0, w); if (x <= 0) return item; }
      return pairs[pairs.length - 1][0];
    },
  };
}

// Derive independent child seeds from one match seed.
export function childSeed(seed, salt) {
  let h = (seed ^ 0x85ebca6b) >>> 0;
  for (let i = 0; i < salt.length; i++) h = Math.imul(h ^ salt.charCodeAt(i), 0x9e3779b1) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
