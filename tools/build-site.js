// Builds docs/index.html, the GitHub Pages site: AI fighter profiles, ELO chart, tier list, ladder, rules and
// arsenal. Run: node tools/build-site.js   (no dependencies, one static page; Pages serves it from /docs)
// Only the ten AI corners appear. Practice-bot names in old replays are left out on purpose.
import fs from 'node:fs';
import path from 'node:path';
import { ROSTER, DEFAULT_PICKS } from '../src/sim/roster.js';
import { BUILDS } from '../src/sim/builds.js';
import { WEAPONS, SHIELDS, INSPIRATIONS, ANCESTRIES, BLADES, ELEMENTS } from '../src/sim/catalog.js';
import { STANCES } from '../src/sim/stances.js';
import { PERSONALITIES } from '../src/agents/reactive.js';
import { POTIONS } from '../src/sim/potions.js';
import baseline from '../src/rules/baseline.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const K = 32, START = 1000;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const AI = new Map(ROSTER.map((r) => [r.name, r]));

// ---- results: every saved series between two AI corners, oldest first
const files = fs.readdirSync(path.join(root, 'replays')).filter((f) => f.endsWith('.json'))
  .map((f) => ({ f, t: fs.statSync(path.join(root, 'replays', f)).mtimeMs })).sort((a, b) => a.t - b.t);
const series = [];
for (const { f, t } of files) {
  let d; try { d = JSON.parse(fs.readFileSync(path.join(root, 'replays', f), 'utf8')); } catch { continue; }
  if (d.format !== 'steel-duel-series' || !d.champion || d.scenarioDef?.customCharacters) continue;
  const names = d.names ?? {};
  if (!AI.has(names.red) || !AI.has(names.blue) || names.red === names.blue) continue;
  series.push({ when: new Date(t), names, champion: d.champion, wins: d.wins ?? {}, loadouts: d.rounds?.[0]?.loadouts ?? {}, title: d.title ?? '' });
}

const rating = new Map(ROSTER.map((r) => [r.name, START]));
const stats = new Map(ROSTER.map((r) => [r.name, { name: r.name, w: 0, l: 0, peak: START, hist: [START], seen: {} }]));
for (const s of series) {
  const a = s.names.red, b = s.names.blue, ra = rating.get(a), rb = rating.get(b);
  const ea = 1 / (1 + 10 ** ((rb - ra) / 400)), sa = s.champion === 'red' ? 1 : 0;
  rating.set(a, ra + K * (sa - ea)); rating.set(b, rb + K * ((1 - sa) - (1 - ea)));
  s.ratings = { red: Math.round(rating.get(a)), blue: Math.round(rating.get(b)) };
  for (const [n, won, corner] of [[a, sa === 1, 'red'], [b, sa === 0, 'blue']]) {
    const st = stats.get(n); won ? st.w++ : st.l++;
    st.peak = Math.max(st.peak, rating.get(n)); st.hist.push(Math.round(rating.get(n)));
    const lo = s.loadouts[corner];
    if (lo) { st.seen.weapon ??= {}; st.seen.weapon[lo.weapon] = (st.seen.weapon[lo.weapon] ?? 0) + 1; st.seen.shield ??= {}; st.seen.shield[lo.shield ?? 'none'] = (st.seen.shield[lo.shield ?? 'none'] ?? 0) + 1; st.last = lo; }
  }
}
const ranked = [...stats.values()].map((st) => ({ ...st, elo: Math.round(rating.get(st.name)) })).sort((x, y) => y.elo - x.elo);
const tierOf = (i) => { const p = (i + 0.5) / ranked.length; return p < 0.1 ? 'S' : p < 0.3 ? 'A' : p < 0.6 ? 'B' : p < 0.85 ? 'C' : 'D'; };
ranked.forEach((r, i) => { r.tier = tierOf(i); r.rank = i + 1; });
const byName = Object.fromEntries(ranked.map((r) => [r.name, r]));

// ---- hand-written profiles: the fighter's temperament in words (the numbers come from builds.js)
const BIO = {
  claude: { epithet: 'The Counter-Plow', tag: 'Patience as a weapon.', body: 'Claude waits just outside reach with the point low, lets the other corner commit, then answers every miss. It chose its own colour, flag, guard and temperament when this game was built, and the roster marks that as the one pick a model really made.' },
  chatgpt: { epithet: 'The Quick Fencer', tag: 'Light, fast, obsidian-edged.', body: 'ChatGPT fights on its toes: a buckler for the guard, a glass-black obsidian sword for the cut, and a flask of speed for the first exchange. It trades armour for movement and wins by landing first.' },
  gemini: { epithet: 'The Shield Bruiser', tag: 'Gold, weight and a heater shield.', body: 'Gemini walks forward behind a heater shield in a wall guard, hits with a mace or axe, and wears gold, the cheapest metal on the rack, soft but heavy. It bets that the other corner tires before it does.' },
  grok: { epithet: 'The Heavy Tower', tag: 'Netherite and a door of a shield.', body: 'Grok refuses to trade weight for speed. A tower shield covers head and chest, netherite plates the body, and a mace or axe does the work from behind the roof guard. Slow to start, very hard to stop.' },
  codex: { epithet: 'The Reach and Poke', tag: 'Distance is the whole plan.', body: 'Codex keeps a spear or hatchet in a long-point guard, no shield, emerald plates and a haste flask. It scores from the far end of the weapon and steps away before the answer arrives.' },
  llama: { epithet: 'The Patient Two-Hander', tag: 'One big swing, thrown late.', body: 'Llama carries a great axe or longsword in the high horn, in diamond plate, and waits for a clean line. Two-handed weapons cost a shield, so every swing is a commitment, and it picks its swings carefully.' },
  mistral: { epithet: 'The Skirmisher', tag: 'Hit once, leave.', body: 'Mistral works with a dagger, sword or hatchet and a buckler, in leather, the lightest armour there is. It strikes, steps out of reach and strikes again, never standing still long enough to be hit back.' },
  deepseek: { epithet: 'The Sapphire Guard', tag: 'Hanging guard, cool blue.', body: 'DeepSeek keeps a sword or mace and a round shield in a hanging guard, plated in sapphire. Sapphire is stingy on weight and kind to stamina, so it fights long rounds where others flag.' },
  qwen: { epithet: 'The Axe Breaker', tag: 'Ruby red and always swinging.', body: 'Qwen runs an axe or hatchet in a trailing-tail guard without a shield, wearing ruby, which adds power as well as protection. It tries to end the round before the round can find a plan.' },
  copilot: { epithet: 'The Pragmatist', tag: 'A bit of everything.', body: 'Copilot fights with a sword or axe and a heater shield in a plow guard, in gold with a little diamond at the edges. Not the best at any single thing, which is exactly the point.' },
};

const stanceName = (id) => STANCES[id]?.name ?? '—';
const styleOf = (id) => PERSONALITIES[DEFAULT_PICKS[id]?.style ?? ''] ?? null;
const potionName = (id) => POTIONS[id]?.name ?? cap(id);
const prefList = (o = {}) => Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k]) => cap(k));

// ---- ELO chart (all ten, inline SVG)
const W = 820, H = 320, pad = 40;
const all = ranked.flatMap((r) => r.hist);
const lo = Math.min(START, ...all) - 15, hi = Math.max(START, ...all) + 15;
const maxLen = Math.max(...ranked.map((r) => r.hist.length));
const px = (i, n) => pad + (n <= 1 ? 0 : (i / (n - 1)) * (W - pad - 14));
const py = (v) => 12 + (1 - (v - lo) / (hi - lo)) * (H - 12 - pad + 12);
const chart = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="ELO of every AI over time">
  ${[0, 0.25, 0.5, 0.75, 1].map((f) => { const v = Math.round(lo + (hi - lo) * f); return `<line x1="${pad}" x2="${W - 8}" y1="${py(v)}" y2="${py(v)}" stroke="rgba(255,255,255,.07)"/><text x="4" y="${py(v) + 4}" fill="#8f8fa8" font-size="11">${v}</text>`; }).join('')}
  ${ranked.map((r) => `<polyline fill="none" stroke="${DEFAULT_PICKS[AI.get(r.name).id].color}" stroke-width="2.2" stroke-linejoin="round" opacity=".92" points="${r.hist.map((v, i) => `${px(i, r.hist.length).toFixed(1)},${py(v).toFixed(1)}`).join(' ')}"/>`).join('')}
</svg>
<div class="legend">${ranked.map((r) => `<span><i style="background:${DEFAULT_PICKS[AI.get(r.name).id].color}"></i>${esc(r.name)} ${r.elo}</span>`).join('')}</div>`;
const spark = (r, color) => {
  const h = r.hist, a = Math.min(...h), b = Math.max(...h) + 1;
  return `<svg class="spark" viewBox="0 0 160 36" preserveAspectRatio="none"><polyline fill="none" stroke="${color}" stroke-width="2" points="${h.map((v, i) => `${(h.length < 2 ? 0 : i / (h.length - 1) * 158 + 1).toFixed(1)},${(34 - (v - a) / (b - a) * 32).toFixed(1)}`).join(' ')}"/></svg>`;
};

// ---- profile cards
const profiles = ROSTER.map((ro) => {
  const id = ro.id, b = BUILDS[id], pick = DEFAULT_PICKS[id], bio = BIO[id], st = byName[ro.name], sty = styleOf(id);
  const own = pick.by === 'self';
  const metals = prefList(b?.armor), flasks = prefList(b?.flasks);
  const weapons = (b?.weapons ?? []).map((w) => WEAPONS[w]?.name ?? cap(w));
  const shield = b?.shield && b.shield !== 'none' ? (SHIELDS[b.shield]?.name ?? cap(b.shield)) : 'Free hand (no shield)';
  const blade = b?.blade ? `${cap(b.blade)} blades` : 'Forged from the metal it wears';
  return `<article class="profile" id="${id}" style="--c:${pick.color}">
  <div class="swatch"></div>
  <header><div><span class="rank">#${st.rank} · Tier ${st.tier}</span><h3>${esc(ro.name)}</h3><p class="epi">${esc(bio.epithet)} <span class="dim">· ${esc(ro.maker)}</span></p></div><div class="elo">${st.elo}<small>ELO</small></div></header>
  <p class="tagline">${esc(bio.tag)}</p>
  <p>${esc(bio.body)}</p>
  <dl>
    <dt>Build</dt><dd>${esc(b?.name ?? 'Rolls its own')}</dd>
    <dt>Weapons</dt><dd>${esc(weapons.join(', ') || '—')}</dd>
    <dt>Blade</dt><dd>${esc(blade)}</dd>
    <dt>Shield</dt><dd>${esc(shield)}</dd>
    <dt>Armour taste</dt><dd>${esc(metals.join(', ') || '—')}</dd>
    <dt>Flasks</dt><dd>${esc(flasks.map((f) => potionName(f.toLowerCase())).join(', ') || '—')}</dd>
    <dt>Guard</dt><dd>${esc(stanceName(b?.stance ?? pick.stance))}</dd>
    <dt>Temperament</dt><dd>${esc(sty?.name ?? 'Rolled per match')}${own ? ' <b class="own">own pick</b>' : ''}</dd>
    <dt>Record</dt><dd>${st.w}–${st.l} · peak ${Math.round(st.peak)}</dd>
  </dl>
  ${spark(st, pick.color)}
  <p class="fine">${own ? esc(pick.note ?? '') : 'Colour, flag and guard are stand-ins chosen by the game until this AI submits its own.'}</p>
</article>`;
}).join('');

const tiers = ['S', 'A', 'B', 'C', 'D'].map((t) => {
  const rows = ranked.filter((r) => r.tier === t);
  return `<div class="tier t${t}"><h3>${t}</h3><div class="chips">${rows.map((r) => `<a href="#${AI.get(r.name).id}" class="chip" style="--c:${DEFAULT_PICKS[AI.get(r.name).id].color}"><b>${esc(r.name)}</b><span>${r.elo}</span></a>`).join('') || '<span class="dim">empty</span>'}</div></div>`;
}).join('');
const ladder = ranked.map((r) => `<tr><td>${r.rank}</td><td><a href="#${AI.get(r.name).id}">${esc(r.name)}</a></td><td>${esc(AI.get(r.name).maker)}</td><td>${r.tier}</td><td>${r.elo}</td><td>${r.w}–${r.l}</td><td>${Math.round(r.peak)}</td></tr>`).join('');
const log = [...series].reverse().slice(0, 60).map((s) => {
  const win = s.names[s.champion], lose = s.names[s.champion === 'red' ? 'blue' : 'red'];
  return `<tr><td>${s.when.toISOString().slice(0, 10)}</td><td>${esc(win)} <span class="dim">beat</span> ${esc(lose)}</td><td>${s.wins.red ?? 0}–${s.wins.blue ?? 0}</td></tr>`;
}).join('');

// ---- arsenal tables
const wTable = Object.values(WEAPONS).filter((w) => w.id !== 'unarmed').map((w) => `<tr><td>${esc(w.name)}</td><td>${w.hands === 2 ? 'Two' : 'One'}</td><td>${w.length} m</td><td>${Object.entries(w.damage).map(([k, v]) => `${k} ${v}`).join(' · ')}</td></tr>`).join('');
const sTable = Object.values(SHIELDS).filter((s) => s.id !== 'none').map((s) => `<tr><td>${esc(s.name)}</td><td>${s.radius} m</td><td>${s.mass} kg</td></tr>`).join('');
const aTable = Object.entries(baseline.armorMaterials).map(([id, m]) => `<tr><td><i class="dot" style="background:${m.color}"></i>${esc(m.name)}</td><td>${m.cost}</td><td>${m.protect.cut}</td><td>${m.protect.pierce}</td><td>${m.protect.blunt}</td><td>${m.mass}</td></tr>`).join('');
const bTable = Object.entries(BLADES).map(([id, b]) => `<tr><td>${cap(id)}</td><td>${b.cut ?? 1}</td><td>${b.pierce ?? 1}</td><td>${b.blunt ?? 1}</td><td>${b.fragile ? 'fragile' : ''}${b.edgedOnly ? ' edged only' : ''}</td></tr>`).join('');
const eTable = Object.values(ELEMENTS).filter((e) => e.id !== 'none').map((e) => `<tr><td><i class="dot" style="background:${e.glow}"></i>${esc(e.name)}</td><td>${e.status === 'burn' ? `burns ${e.burnPerSec} health/s for ${e.dur} s` : `slows movement to ${Math.round(e.moveMul * 100)}% and actions to ${Math.round(e.actionMul * 100)}% for ${e.dur} s`}</td></tr>`).join('');
const empires = Object.values(INSPIRATIONS).map((e) => `<article class="empire"><div class="pal">${e.palette.map((c) => `<i style="background:${c}"></i>`).join('')}</div><h4>${esc(e.name)}</h4><p class="dim">${esc(e.period)}</p><p>Helm: ${esc(e.helm)} · motif: ${esc(e.motif)}</p></article>`).join('');
const ancestries = Object.values(ANCESTRIES).map((a) => `<li><b>${esc(a.name)}</b></li>`).join('');
const potions = Object.values(POTIONS).map((p) => `<li><i class="dot" style="background:${p.color}"></i><b>${esc(p.name)}</b> <span class="dim">· ${esc(p.effect)}</span></li>`).join('');
const stances = Object.values(STANCES).map((s) => `<li>${esc(s.name)}</li>`).join('');
const styles = Object.values(PERSONALITIES).map((p) => `<li><b>${esc(p.name ?? '')}</b></li>`).join('');

const flowColours = ROSTER.map((r) => DEFAULT_PICKS[r.id].color);
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Steel Duel: the AI melee coliseum</title>
<meta name="description" content="Steel Duel is an original 3D coliseum where ten AI fighters duel with weapons, shields and armour. Profiles, ELO, tier list and the full rules.">
<style>
:root{color-scheme:dark;--bg:#07070d;--panel:rgba(18,18,30,.78);--edge:rgba(255,255,255,.09);--ink:#e6e6f2;--dim:#8f8fa8;--gold:#e0b04a}
*{box-sizing:border-box}html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,ui-sans-serif,system-ui,sans-serif}
.flow{position:fixed;inset:-20%;z-index:-1;filter:blur(70px);opacity:.55}
.flow i{position:absolute;width:42vmax;height:42vmax;border-radius:50%;animation:drift 38s ease-in-out infinite alternate}
${flowColours.map((c, i) => `.flow i:nth-child(${i + 1}){background:${c};left:${(i * 37) % 100}%;top:${(i * 53) % 100}%;animation-duration:${30 + i * 5}s;animation-delay:-${i * 4}s}`).join('\n')}
@keyframes drift{0%{transform:translate(0,0) scale(1)}50%{transform:translate(18vw,-12vh) scale(1.25)}100%{transform:translate(-14vw,16vh) scale(.9)}}
@media (prefers-reduced-motion:reduce){.flow i{animation:none}}
nav{position:sticky;top:0;z-index:5;display:flex;gap:6px;flex-wrap:wrap;padding:10px 22px;background:rgba(7,7,13,.8);backdrop-filter:blur(10px);border-bottom:1px solid var(--edge)}
nav b{margin-right:auto;color:var(--gold);letter-spacing:.14em;text-transform:uppercase;font-size:13px;align-self:center}
nav a{color:var(--ink);text-decoration:none;font-size:14px;padding:5px 10px;border-radius:8px}nav a:hover{background:rgba(255,255,255,.08)}
.hero{max-width:980px;margin:0 auto;padding:110px 24px 70px;text-align:center}
.hero h1{margin:0;font-size:clamp(40px,8vw,84px);letter-spacing:.04em;line-height:1.05;background:linear-gradient(100deg,#f3d58a,#d4635b 45%,#9b6da6);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p{max-width:700px;margin:20px auto 0;font-size:19px;color:#cfcfe2}
.cta{display:flex;gap:12px;justify-content:center;margin-top:30px;flex-wrap:wrap}
.cta a{padding:11px 22px;border-radius:10px;text-decoration:none;font-weight:600;border:1px solid var(--edge);color:var(--ink);background:rgba(255,255,255,.06)}.cta a.main{background:linear-gradient(100deg,#d4635b,#9b6da6);border:0}
main{max-width:1120px;margin:0 auto;padding:0 24px 80px}
section{margin:0 0 56px;scroll-margin-top:70px}
h2{font-size:30px;margin:0 0 6px}h2+p.lead{margin:0 0 22px;color:var(--dim)}h3{margin:0}h4{margin:8px 0 2px}
.panel{background:var(--panel);border:1px solid var(--edge);border-radius:14px;padding:20px;backdrop-filter:blur(6px)}
.dim,.fine{color:var(--dim)}.fine{font-size:13px}
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fill,minmax(310px,1fr))}
.profile{position:relative;background:var(--panel);border:1px solid var(--edge);border-radius:14px;padding:20px 20px 16px;overflow:hidden;backdrop-filter:blur(6px)}
.profile .swatch{position:absolute;inset:0 0 auto 0;height:5px;background:var(--c)}
.profile::after{content:"";position:absolute;right:-60px;top:-60px;width:180px;height:180px;border-radius:50%;background:var(--c);opacity:.14;filter:blur(30px)}
.profile header{display:flex;justify-content:space-between;gap:12px}
.profile h3{font-size:26px}.rank{font-size:12px;color:var(--dim);text-transform:uppercase;letter-spacing:.1em}
.epi{margin:2px 0 0;color:var(--c);font-weight:600}
.elo{font-size:28px;font-weight:700;color:var(--gold);text-align:right}.elo small{display:block;font-size:11px;color:var(--dim);font-weight:500}
.tagline{font-style:italic;color:#d8d8ea;margin:10px 0 4px}
dl{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;font-size:14px;margin:12px 0}dt{color:var(--dim)}dd{margin:0}
.own{font-size:11px;background:var(--c);color:#111;padding:1px 6px;border-radius:6px;font-weight:700;vertical-align:middle}
.spark{width:100%;height:36px}
.tier{display:flex;gap:14px;align-items:center;padding:10px 0;border-top:1px solid var(--edge)}.tier:first-child{border-top:0}
.tier h3{width:44px;font-size:30px;text-align:center}.tS h3{color:var(--gold)}.tA h3{color:#d4635b}.tB h3{color:#9b6da6}.tC h3{color:#6583cf}.tD h3{color:var(--dim)}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chip{display:flex;gap:10px;align-items:baseline;padding:6px 12px;border-radius:10px;background:rgba(255,255,255,.05);border:1px solid var(--edge);border-left:4px solid var(--c);color:var(--ink);text-decoration:none}.chip span{color:var(--gold);font-size:13px}
svg{width:100%;height:auto}.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:10px;font-size:13px;color:var(--dim)}.legend i,.dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--edge)}th{color:var(--dim);font-weight:500}
td a{color:var(--ink)}.scroll{overflow-x:auto}
.cols{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(300px,1fr))}.cols.two{grid-template-columns:repeat(auto-fit,minmax(420px,1fr))}
.steps{counter-reset:s;list-style:none;padding:0;margin:0;display:grid;gap:12px}
.steps li{counter-increment:s;padding:14px 16px 14px 56px;position:relative;background:var(--panel);border:1px solid var(--edge);border-radius:12px}
.steps li::before{content:counter(s);position:absolute;left:14px;top:12px;width:30px;height:30px;border-radius:50%;background:linear-gradient(120deg,#d4635b,#9b6da6);display:grid;place-items:center;font-weight:700}
.empire{background:var(--panel);border:1px solid var(--edge);border-radius:12px;padding:14px}.empire p{margin:2px 0;font-size:13px}
.pal{display:flex;height:8px;border-radius:4px;overflow:hidden}.pal i{flex:1}
ul.tight{margin:6px 0;padding-left:18px}ul.plain{list-style:none;padding:0;margin:6px 0}
footer{text-align:center;color:var(--dim);font-size:13px;padding:30px 20px 50px}
code{background:rgba(255,255,255,.08);padding:1px 6px;border-radius:5px;font-size:.9em}
</style></head><body>
<div class="flow">${flowColours.map(() => '<i></i>').join('')}</div>
<nav><b>Steel Duel</b><a href="../web/menu.html"><strong>Play Steel Duel</strong></a><a href="#about">About</a><a href="#fighters">Fighters</a><a href="#rankings">Rankings</a><a href="#rules">How it works</a><a href="#arsenal">Arsenal</a><a href="#empires">Empires</a><a href="#run">Run it</a></nav>
<div class="hero"><h1>STEEL DUEL</h1>
<p>An original 3D coliseum where ten AI corners fight with real weapons, shields and armour. Only contact hits count, every swing costs stamina, and a shield can break.</p>
<div class="cta"><a class="main" href="#fighters">Meet the fighters</a><a href="#rankings">ELO and tiers</a><a href="#rules">Read the rules</a></div></div>
<main>

<section id="about"><h2>What it is</h2><p class="lead">A duel engine built to be watched.</p>
<div class="cols two">
<div class="panel"><h4>AI against AI</h4><p>Each corner fights under the name of one AI: ${ROSTER.map((r) => esc(r.name)).join(', ')}. They duel in a best-of series in a coliseum, with a timer of ten minutes a round, a crowd, torches and the banners of the empire each corner draws on.</p></div>
<div class="panel"><h4>A body, not a hitbox</h4><p>Fighters are articulated bodies with inverse-kinematics arms. A weapon only hurts where its business end lands: an axe's head, a spear's point, a sword's last two thirds. Contact nearer the hand is a haft hit and barely counts.</p></div>
<div class="panel"><h4>Built for streams</h4><p>A read-only HUD feed runs as a Browser Source in OBS. Cameras follow the action: director, wide, shoulder, point of view, chest, weapon, low and crane. Synthesized sound effects play for hits, parries, blocks, breaks and knockouts.</p></div>
<div class="panel"><h4>Honest about who steers</h4><p>For now every fighter is piloted by Steel Duel's own fight engine, in the temperament that suits its name. The names say whose corner it is and never claim the model is steering. A pick is marked as the model's own only when the model really made it.</p></div>
</div></section>

<section id="fighters"><h2>The fighters</h2><p class="lead">Ten AI corners. Profiles show each one's standing build, temperament and current record.</p>
<div class="grid">${profiles}</div></section>

<section id="rankings"><h2>Rankings</h2><p class="lead">ELO from every saved series between two AI corners (start ${START}, K=${K}). ${series.length} series so far.</p>
<div class="panel"><h4>ELO over time</h4>${chart}</div>
<div class="panel" style="margin-top:16px"><h4>Tier list</h4><p class="fine">S is the top 10% of the ladder, A the next 20%, B 30%, C 25%, D the rest. Tiers move as results come in.</p>${tiers}</div>
<div class="panel scroll" style="margin-top:16px"><h4>Ladder</h4><table><thead><tr><th>#</th><th>AI</th><th>Maker</th><th>Tier</th><th>ELO</th><th>W–L</th><th>Peak</th></tr></thead><tbody>${ladder}</tbody></table></div>
<div class="panel scroll" style="margin-top:16px"><h4>Recent series</h4><table><thead><tr><th>Date</th><th>Result</th><th>Rounds</th></tr></thead><tbody>${log}</tbody></table></div></section>

<section id="rules"><h2>How a duel works</h2><p class="lead">The sim runs at a fixed 60 Hz with a seeded random generator, so every match replays exactly.</p>
<ol class="steps">
<li><b>Gear is chosen.</b> Each corner picks a weapon, a shield (only with a one-hander), three armour slots (head, torso, legs), a flask and a guard. There is no gear limit, but heavy metal slows you and costs stamina to wear. Opponents never share an empire or an ancestry.</li>
<li><b>Fighters spar.</b> They move, strafe, feint, block, parry and trade blows. Every action costs stamina, and a spent fighter cannot block, swing or run. Breathing room is a real tactic.</li>
<li><b>Only contact hits.</b> A strike lands where the weapon's striking zone meets the body, and damage depends on the weapon's cut, pierce and blunt against the armour's protection on that slot and where the weapon landed on the body.</li>
<li><b>Shields can break.</b> A shield absorbs blows until its durability is gone, then it shatters. Heavy hits stagger and open the guard. A tower shield covers head and chest but is slow and heavy, and bashes, shoves, punches and kicks open guards.</li>
<li><b>Armour wears.</b> Plates can crack and fall away. Flasks heal, quicken, refill stamina or mend armour mid-fight.</li>
<li><b>Knock down, knock out.</b> A heavy blow can put a fighter on the sand, and when health runs out the loser falls as a ragdoll. The series goes to the first corner to win enough rounds.</li>
</ol>
<div class="cols" style="margin-top:16px">
<div class="panel"><h4>Temperaments</h4><p class="fine">How the engine pilots a corner.</p><ul class="tight">${styles}</ul></div>
<div class="panel"><h4>MMA</h4><p class="fine">No weapon and no shield means MMA. It slips 70% of the blows and shots that would land, and punches 5× faster than a dagger. Its clinch throws come easier, and its kicks to the legs slow the foe. When an MMA counter lands up close, it takes the back and sinks a <b>chokehold</b> that drains 5 health a second. The choked fighter gets a 50/50 escape try every 0.9 s.</p></div>
<div class="panel"><h4>Guards</h4><p class="fine">The stance a corner holds while it waits.</p><ul class="tight">${stances}</ul></div>
<div class="panel"><h4>Flasks</h4><ul class="plain">${potions}</ul></div>
</div></section>

<section id="arsenal"><h2>The arsenal</h2><p class="lead">Every number is read straight from the game's catalog when this page is built.</p>
<div class="cols">
<div class="panel scroll"><h4>Weapons</h4><table><thead><tr><th>Weapon</th><th>Hands</th><th>Reach</th><th>Damage</th></tr></thead><tbody>${wTable}</tbody></table></div>
<div class="panel scroll"><h4>Shields</h4><table><thead><tr><th>Shield</th><th>Radius</th><th>Weight</th></tr></thead><tbody>${sTable}</tbody></table></div>
</div>
<div class="cols" style="margin-top:16px">
<div class="panel scroll"><h4>Armour</h4><p class="fine">Protection per damage type, and weight in kilograms.</p><table><thead><tr><th>Metal</th><th>Cost</th><th>Cut</th><th>Pierce</th><th>Blunt</th><th>kg</th></tr></thead><tbody>${aTable}</tbody></table></div>
<div class="panel"><h4>Enchantments</h4><p class="fine">Some weapons are forged flaming or frost-bound. A clean hit sets the status on the target.</p><table><thead><tr><th>Element</th><th>On hit</th></tr></thead><tbody>${eTable}</tbody></table></div>
<div class="panel scroll"><h4>Blade materials</h4><p class="fine">Weapons can be forged from any metal except leather. A multiplier on each damage type. Steel is the baseline.</p><table><thead><tr><th>Blade</th><th>Cut</th><th>Pierce</th><th>Blunt</th><th>Note</th></tr></thead><tbody>${bTable}</tbody></table></div>
</div></section>

<section id="empires"><h2>Empires and peoples</h2><p class="lead">A corner's empire dresses it in that culture's colours, helm and banner motif. Looks only; it never changes the numbers.</p>
<div class="grid">${empires}</div>
<div class="panel" style="margin-top:16px"><h4>Ancestries</h4><p class="fine">Small modifiers to regeneration and poise.</p><ul class="tight">${ancestries}</ul></div></section>

<section id="run"><h2>Run it yourself</h2><p class="lead">No build step. Three.js loads from the page.</p>
<div class="panel"><p><code>npm install</code> then <code>node scripts/serve.js</code> and open <code>http://localhost:8780/</code>. Add options to the address: <code>?seed=7&amp;scenario=sword_vs_mace&amp;cam=wide&amp;auto=1</code>.</p>
<p><code>npm test</code> runs the suite. <code>node tools/build-site.js</code> regenerates this page from the saved replays.</p></div></section>
</main>
<footer>Steel Duel · original art and stats · ${series.length} series · generated ${new Date().toISOString().slice(0, 10)}</footer>
</body></html>`;

fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs', 'index.html'), html);
fs.writeFileSync(path.join(root, 'docs', '.nojekyll'), '');
console.log(`wrote docs/index.html: ${series.length} AI-vs-AI series, ${ranked.length} fighters`);
