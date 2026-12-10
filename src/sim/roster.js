// The AI roster: each corner fights under the name of one AI model, in that model's chosen colour,
// under its chosen flag, in its chosen stance. Pure data and helpers, no I/O.
//
// HONESTY: the fighters are piloted by Steel Duel's own fight engine (src/agents/reactive.js) until a
// model bridge exists. The names say whose corner it is; they never claim the model is steering.
// Picks are only marked as the model's own (`by: 'self'` or 'submitted') when they really came from
// that model. Everything else is a STAND-IN chosen by the game and labelled `by: 'stand-in'`, so it can
// be replaced the moment the model answers (POST /api/picks/<id>, see scripts/serve.js).
import { FLAGS } from './flags.js';
import { STANCES } from './stances.js';
import { PERSONALITIES } from '../agents/reactive.js';

export const ROSTER = [
  { id: 'chatgpt',  name: 'ChatGPT',  maker: 'OpenAI' },
  { id: 'gemini',   name: 'Gemini',   maker: 'Google' },
  { id: 'grok',     name: 'Grok',     maker: 'xAI' },
  { id: 'claude',   name: 'Claude',   maker: 'Anthropic' },
  { id: 'codex',    name: 'Codex',    maker: 'OpenAI' },
  { id: 'llama',    name: 'Llama',    maker: 'Meta' },
  { id: 'mistral',  name: 'Mistral',  maker: 'Mistral AI' },
  { id: 'deepseek', name: 'DeepSeek', maker: 'DeepSeek' },
  { id: 'qwen',     name: 'Qwen',     maker: 'Alibaba' },
  { id: 'copilot',  name: 'Copilot',  maker: 'Microsoft' },
];
export const ROSTER_BY_ID = Object.fromEntries(ROSTER.map((r) => [r.id, r]));

// Claude's entry is Claude's own choice (made while building this). Every other entry is a stand-in:
// a muted colour from the game's palette and the maker's home country, until the model sends its own.
export const DEFAULT_PICKS = {
  claude:   { color: '#c8693f', flag: 'US', stance: 'highfists', style: 'counter', by: 'self', note: 'Claude: clay orange, the US flag where I was made, MMA with high fists, and a counterpuncher\'s patience — slip it, answer, take the back.' },
  chatgpt:  { color: '#5e9c76', flag: 'US', stance: null, by: 'stand-in' },
  gemini:   { color: '#4f74c4', flag: 'US', stance: null, by: 'stand-in' },
  grok:     { color: '#c9a227', flag: 'US', stance: null, by: 'stand-in' },
  codex:    { color: '#7c5cc4', flag: 'US', stance: null, by: 'stand-in' },
  llama:    { color: '#3f9ca8', flag: 'US', stance: null, by: 'stand-in' },
  mistral:  { color: '#e07b28', flag: 'FR', stance: null, by: 'stand-in' },
  deepseek: { color: '#2f6f9f', flag: 'CN', stance: null, by: 'stand-in' },
  qwen:     { color: '#b0446a', flag: 'CN', stance: null, by: 'stand-in' },
  copilot:  { color: '#6a8f2a', flag: 'US', stance: null, by: 'stand-in' },
};

export function validatePicks(p) {
  const errors = [];
  if (!p || typeof p !== 'object') return { ok: false, errors: ['picks must be an object'] };
  if (!/^#[0-9a-f]{6}$/i.test(p.color ?? '')) errors.push('color: #rrggbb');
  if (!FLAGS[p.flag]) errors.push(`flag: one of ${Object.keys(FLAGS).join(', ')}`);
  if (p.stance != null && !STANCES[p.stance]) errors.push(`stance: null or one of ${Object.keys(STANCES).join(', ')}`);
  if (p.style != null && !PERSONALITIES[p.style]) errors.push(`style: null or one of ${Object.keys(PERSONALITIES).join(', ')}`);
  if (p.note != null && (typeof p.note !== 'string' || p.note.length > 200)) errors.push('note: text, 200 characters at most');
  return { ok: errors.length === 0, errors };
}

// Merge stored submissions over the defaults. Bad entries are ignored, never half-applied.
export function mergePicks(stored = {}) {
  const out = {};
  for (const r of ROSTER) {
    const s = stored?.[r.id];
    out[r.id] = s && validatePicks(s).ok ? { color: s.color.toLowerCase(), flag: s.flag, stance: s.stance ?? null, style: s.style ?? null, by: 'submitted', note: s.note ?? null, at: s.at ?? null } : { note: null, ...DEFAULT_PICKS[r.id] };
  }
  return out;
}

// ---- colour helpers: keep any pick readable on the dark HUD, and keep two corners apart ----
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgb2hex = (c) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hsl2rgb([h, s, l]) {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const withL = (hex, lo, hi) => { const [h, s, l] = rgb2hsl(hex2rgb(hex)); return rgb2hex(hsl2rgb([h, s, Math.max(lo, Math.min(hi, l))])); };
const shiftL = (hex, dl) => { const [h, s, l] = rgb2hsl(hex2rgb(hex)); return rgb2hex(hsl2rgb([h, s, Math.max(0.2, Math.min(0.85, l + dl))])); };
const dist = (a, b) => { const x = hex2rgb(a), y = hex2rgb(b); return Math.hypot((x[0] - y[0]) * 0.9, (x[1] - y[1]) * 1.2, (x[2] - y[2]) * 0.7) * 255; };

// What a colour looks like on screen: `main` for stripes and rings, `hi` for text on the dark panels.
export function teamColors(hex) {
  const main = withL(hex, 0.36, 0.62);
  return { pick: hex, main, hi: withL(main, 0.62, 0.78) };
}

// Two corners with near-identical picks: the second is shown lighter or darker (never re-hued),
// and the feed says so.
export function cornerColors(redHex, blueHex) {
  const r = teamColors(redHex);
  let b = teamColors(blueHex), adjusted = false;
  if (dist(r.main, b.main) < 60) {
    const [, , lr] = rgb2hsl(hex2rgb(r.main));
    b = teamColors(shiftL(blueHex, lr > 0.5 ? -0.24 : 0.24)); b.pick = blueHex; adjusted = true;
  }
  return { red: r, blue: { ...b, adjusted } };
}

// A corner's identity for the scenario: who, which colour, which flag, which stance, and who chose them.
// The picks in force for this page/process. The game page loads them from /api/picks before building
// a scenario; tests and the server start from the defaults.
let active = null;
export function setActivePicks(stored) { active = mergePicks(stored ?? {}); return active; }
export function activePicks() { return active ?? mergePicks(); }

export function identityOf(aiId, picks = activePicks()) {
  const r = ROSTER_BY_ID[aiId] ?? ROSTER_BY_ID.claude;
  const p = picks[r.id] ?? DEFAULT_PICKS[r.id];
  return { ai: r.id, name: r.name, maker: r.maker, color: p.color, flag: p.flag, stance: p.stance ?? null, style: p.style ?? null, picksBy: p.by, note: p.note ?? null };
}
