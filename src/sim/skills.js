// Skill growth: what each AI keeps from match to match.
//
// Within a series an AI already reviews each round and nudges its temperament (review.js, reactive.js learn()), but
// those nudges died with the series. This is the lasting part. After every finished series each AI grows a little in
// ONE of four skills, chosen by what it already is (its style's leanings) and by what its reviews told it to work on.
// The totals live in data/skills.json on the server (scripts/serve.js), are loaded by the page before a series is
// built, and are added on top of the style's own numbers when the agent is created (reactive.js).
//
// Replays are unaffected: they replay recorded decisions, not the agent.
import { PERSONALITIES } from '../agents/reactive.js';

export const SKILLS = [
  { key: 'aggression', name: 'Aggression', from: ['aggression', 'initiative', 'press'] },
  { key: 'caution', name: 'Caution', from: ['caution', 'blockBias', 'recoverAt'] },
  { key: 'feintRate', name: 'Feints', from: ['feintRate', 'feintWary'] },
  { key: 'footwork', name: 'Footwork', from: ['footwork', 'evadeBias', 'rollBias', 'slipBias', 'strafeKeep'] },
];
export const SKILL_STEP = 0.01;   // one match: +1 on the 0-100 bar
export const SKILL_CAP = 0.30;    // a style can drift at most 30 points from where it started

let table = {};   // { [ai]: { aggression, caution, feintRate, footwork, matches, last } } set by the page
export function setSkillTable(t) { table = t && typeof t === 'object' ? t : {}; }
export function growthFor(ai) {
  const g = table?.[ai];
  if (!g) return null;
  return Object.fromEntries(SKILLS.map(({ key }) => [key, Math.max(0, Math.min(SKILL_CAP, +g[key] || 0))]));
}
// The four bars for a fighter: the style's starting value plus what the AI has grown, as 0-100.
export function skillBars(ai, style) {
  const P = PERSONALITIES[style] ?? PERSONALITIES.duelist, g = growthFor(ai) ?? {}, last = table?.[ai]?.last ?? null;
  return SKILLS.map(({ key, name }) => ({ key, name, base: Math.round((P[key] ?? 0) * 100), grown: Math.round((g[key] ?? 0) * 100),
    value: Math.min(100, Math.round(((P[key] ?? 0) + (g[key] ?? 0)) * 100)), last: last === key }));
}
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 2 ** 32; };

// Which skill this AI grows after a series. lessons: summed review nudges ({ caution: 0.1, initiative: 0.15, ... }).
// Weighted pick: the style's own strengths count, the review's advice counts double, a capped skill is skipped.
export function pickGrowth({ ai, style, lessons = {}, salt = '' }) {
  const P = PERSONALITIES[style] ?? PERSONALITIES.duelist, g = growthFor(ai) ?? {};
  const w = SKILLS.map(({ key, from }) => {
    if ((g[key] ?? 0) >= SKILL_CAP - 1e-9 || (P[key] ?? 0) + (g[key] ?? 0) >= 1) return 0;
    const advice = from.reduce((s, k) => s + Math.max(0, +lessons[k] || 0), 0);
    return 0.15 + (P[key] ?? 0) * 0.6 + Math.min(1.5, advice * 8);
  });
  const total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  let r = hash(`${ai}|${salt}`) * total;
  for (let i = 0; i < SKILLS.length; i++) { r -= w[i]; if (r < 0 && w[i] > 0) return SKILLS[i].key; }
  return SKILLS[w.findLastIndex((x) => x > 0)].key;
}

// Apply a finished series replay to the table. Returns [{ ai, skill, value }] for the log. Pure: returns a new table.
export function growFromSeries(tab, rep, salt) {
  const out = structuredClone(tab ?? {}), grown = [];
  const per = {};   // ai -> { style, lessons }
  for (const r of rep?.rounds ?? []) for (const side of ['red', 'blue']) {
    const ai = r.identity?.[side]?.ai; if (!ai) continue;
    const e = per[ai] ??= { style: r.styles?.[side] ?? null, lessons: {} };
    for (const [k, d] of Object.entries(r.reviews?.[side]?.lessons ?? {})) if (typeof d === 'number') e.lessons[k] = (e.lessons[k] ?? 0) + d;
  }
  const prev = table; table = out;
  try {
    for (const [ai, e] of Object.entries(per)) {
      const key = pickGrowth({ ai, style: e.style, lessons: e.lessons, salt });
      const row = out[ai] ??= { aggression: 0, caution: 0, feintRate: 0, footwork: 0, matches: 0 };
      row.matches = (row.matches ?? 0) + 1;
      row.last = key;
      if (key) row[key] = Math.round(Math.min(SKILL_CAP, (row[key] ?? 0) + SKILL_STEP) * 1000) / 1000;
      grown.push({ ai, skill: key, value: key ? row[key] : null });
    }
  } finally { table = prev; }
  return { table: out, grown };
}
