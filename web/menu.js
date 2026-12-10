// Main menu: pick both fighters (Exhibition), start the hands-off loop (Auto battles), or get the OBS URL.
// Choices are handed to the game page as URL parameters (see src/sim/custom.js); nothing here touches the sim.
import rules from '../src/rules/index.js';
import { WEAPONS, SHIELDS, GEAR_BUDGET, weaponCard, loadoutCost, validateLoadout } from '../src/sim/catalog.js';
import { PERSONALITIES } from '../src/agents/reactive.js';
import { cleanCorner } from '../src/sim/custom.js';
import { ROSTER, setActivePicks, identityOf, teamColors, cornerColors } from '../src/sim/roster.js';
import { FLAGS, drawFlag } from '../src/sim/flags.js';
import { empireFor } from '../src/sim/empires.js';
import { stanceCard } from '../src/sim/stances.js';

// Each AI's colour/flag/stance picks, as the game will use them (data/picks.json over the defaults).
try { const r = await fetch('/api/picks', { cache: 'no-store' }); if (r.ok) setActivePicks((await r.json()).picks ?? {}); } catch { /* defaults */ }
const flagUrl = (code) => { const c = document.createElement('canvas'); c.width = 60; c.height = 40; drawFlag(c.getContext('2d'), code, 0, 0, 60, 40); return c.toDataURL(); };

const desc = rules.describe();
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));


// ---------------------------------------------------------------- state (remembered between visits)
const saved = (() => { try { return JSON.parse(localStorage.getItem('sd-menu') ?? '{}'); } catch { return {}; } })();
const rollAi = (not) => { let a; do a = ROSTER[(Math.random() * ROSTER.length) | 0].id; while (a === not); return a; };
const DEFAULT = {
  red: { ai: 'claude', personality: PERSONALITIES[identityOf('claude').style] ? identityOf('claude').style : 'duelist', preset: false, gear: { weapon: 'hatchet', shield: 'round', armor: { head: 'iron', torso: null, legs: null } } },
  blue: { ai: 'chatgpt', personality: 'bruiser', preset: false, gear: { weapon: 'halberd', shield: 'none', armor: { head: null, torso: null, legs: null } } },
};
// older saves named fighters freely ("Bot …"); they now pick an AI from the roster instead
const fromSave = (c, d) => (c && ROSTER.some((r) => r.id === c.ai) ? { ...d, ...c } : { ...d, ...(c ? { personality: c.personality ?? d.personality, preset: !!c.preset, gear: c.gear ?? d.gear } : {}) });
const state = { red: fromSave(saved.red, DEFAULT.red), blue: fromSave(saved.blue, DEFAULT.blue) };
const persist = () => localStorage.setItem('sd-menu', JSON.stringify(state));

// ---------------------------------------------------------------- screens
function show(id) {
  $$('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
  const first = $(`#${id} .big, #${id} .ai-chip.on, #${id} .go`);
  first?.focus();
  history.replaceState(null, '', id === 'scr-title' ? location.pathname : `${location.pathname}#${id.slice(4)}`);
}
$$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));
addEventListener('keydown', (e) => {
  const cur = $('.screen.active');
  if (e.key === 'Escape' && cur.id !== 'scr-title') { show('scr-title'); return; }
  if (cur.id === 'scr-title' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    const items = $$('.big', cur), i = items.indexOf(document.activeElement);
    items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1) + (i < 0 ? 1 : 0)) % items.length].focus();
    e.preventDefault();
  }
});

// segmented option buttons
$$('.seg[data-opt]').forEach((seg) => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  $$('button', seg).forEach((x) => x.classList.toggle('on', x === b));
}));
const segVal = (opt) => $(`.seg[data-opt="${opt}"] button.on`)?.dataset.v;

// ---------------------------------------------------------------- corner cards
function cornerHtml(side) {
  const c = state[side];
  const id = identityOf(c.ai);
  const chips = ROSTER.map((r) => {
    const x = identityOf(r.id);
    return `<button class="ai-chip ${c.ai === r.id ? 'on' : ''}" data-ai="${r.id}" style="--team:${teamColors(x.color).main}" title="${esc(`${x.name} (${x.maker}) · ${FLAGS[x.flag]?.name ?? x.flag}${x.picksBy === 'stand-in' ? ' · stand-in picks' : ' · its own picks'}`)}">
      <i class="sw"></i><img class="fl" alt="" src="${flagUrl(x.flag)}"><b>${esc(x.name)}</b></button>`;
  }).join('');
  const st = id.stance ? stanceCard(id.stance) : null;
  const pickNote = id.picksBy === 'stand-in'
    ? `<span class="standin">Stand-in picks</span> ${esc(id.name)} has not sent its colour, flag or stance yet, so these are placeholders.`
    : `<span class="own">Its own picks</span>${id.note ? ' ' + esc(id.note) : ''}`;
  // the AI's own style pick (never a stand-in's placeholder) gets a mark on its button
  const ownStyle = id.picksBy !== 'stand-in' ? id.style : null;
  const styles = Object.entries(PERSONALITIES).map(([sid, p]) => `
    <button class="style ${c.personality === sid ? 'on' : ''}" data-style="${sid}" title="${esc(p.blurb)}">
      <b>${esc(p.name)}</b>${ownStyle === sid ? `<em class="own-style">${esc(id.name)}'s pick</em>` : ''}
    </button>`).join('');
  const sp = PERSONALITIES[c.personality] ?? PERSONALITIES.duelist;
  const styleDetail = `<div class="style-detail"><p>${esc(sp.blurb)}</p>
      <div class="meter"><span>aggression</span><i style="--v:${sp.aggression * 100}%"></i><span>caution</span><i style="--v:${sp.caution * 100}%"></i><span>footwork</span><i style="--v:${sp.footwork * 100}%"></i><span>feints</span><i style="--v:${sp.feintRate * 100}%"></i><span>grappling</span><i style="--v:${sp.grapple * 100}%"></i></div></div>`;
  const opt = (obj, cur, label = (v) => v.name) => Object.entries(obj).map(([id, v]) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${esc(label(v, id))}</option>`).join('');
  const matOpts = (cur) => `<option value="" ${!cur ? 'selected' : ''}>Bare</option>` + opt(desc.materials, cur, (m) => `${m.name} (${m.cost} pt)`);
  const g = c.gear;
  return `
    <div class="c-head" style="--team:${teamColors(id.color).main}"><span class="c-tag">${side === 'red' ? 'Left' : 'Right'} corner</span>
      <img class="c-flag" alt="${esc(FLAGS[id.flag]?.name ?? id.flag)}" src="${flagUrl(id.flag)}"><span class="c-name">${esc(id.name)}</span><span class="c-maker">${esc(id.maker)}</span>${empireFor(id.flag) ? `<span class="c-empire" title="${esc(empireFor(id.flag).era)}">${esc(empireFor(id.flag).name)}</span>` : ''}
      <button class="ghost small" data-act="roll" title="Random AI">⟳</button></div>
    <div><div class="lbl">AI</div><div class="ai-grid">${chips}</div>
      <div class="pick-note">${pickNote}<br><small>Colour ${esc(id.color)} · ${esc(FLAGS[id.flag]?.name ?? id.flag)} · stance: ${st ? `${esc(st.name)} — ${esc(st.blurb)}` : 'chosen in the ring to suit its gear'}</small></div></div>
    <div><div class="lbl">Fighting style <small>how the fight engine pilots it</small></div><div class="styles">${styles}</div>${styleDetail}</div>
    <div><div class="lbl">Gear</div>
      <span class="seg"><button data-preset="0" class="${c.preset ? '' : 'on'}">Fighter picks (fair)</button><button data-preset="1" class="${c.preset ? 'on' : ''}">Test preset</button></span>
      ${c.preset ? `
        <div class="gear-grid">
          <span>Weapon</span><select data-g="weapon">${opt(WEAPONS, g.weapon, (w, id) => `${w.name} · ${w.hands === 2 ? '2h' : '1h'} · ${w.cost} pt`)}</select>
          <span>Shield</span><select data-g="shield" ${WEAPONS[g.weapon]?.hands === 2 ? 'disabled' : ''}>${opt(SHIELDS, g.shield, (s) => s.id === 'none' ? 'No shield' : `${s.name} · ${s.cost} pt`)}</select>
          ${desc.slots.map((sl) => `<span>${sl[0].toUpperCase() + sl.slice(1)}</span><select data-armor="${sl}">${matOpts(g.armor?.[sl])}</select>`).join('')}
        </div>
        <div class="wcard"></div>
        <div class="budget"></div>
        <div class="preset-flag">TEST PRESET: forced gear, labelled as such in the match title</div>`
      : `<div class="fair-note">The fighter chooses its own ancestry, inspiration, weapon, shield and armor from the shared catalog with no gear limit.</div>`}
    </div>`;
}

function refreshGear(side) {
  const el = $(`.corner[data-side="${side}"]`), c = state[side];
  if (!c.preset) return;
  const wc = weaponCard(c.gear.weapon, rules);
  $('.wcard', el).innerHTML = wc ? `<b>${esc(wc.name)}</b> · ${esc(wc.class)}<br>
    Hands: ${wc.hands} · Shield: ${wc.takesShield ? 'allowed' : '<span class="no">not allowed</span>'} · Reach: ${wc.reach} m<br>
    Stamina: attack ${wc.stamina.attack} · feint ${wc.stamina.feint} · counter ${wc.stamina.counter}` : '';
  const lo = { ancestry: 'human', inspiration: 'anglosaxon', weapon: c.gear.weapon, shield: c.gear.shield, armor: c.gear.armor };
  const cost = loadoutCost(lo, rules);
  const b = $('.budget', el);
  b.classList.toggle('over', GEAR_BUDGET != null && cost > GEAR_BUDGET);
  b.innerHTML = `<span>Gear</span><i style="--v:100%"></i><span>${cost} pt · no limit, fighters pick freely</span>`;
}

// each corner wears its AI's colour, as it will in the ring (a mirror match shades the right corner)
function paintCorners() {
  const sh = cornerColors(identityOf(state.red.ai).color, identityOf(state.blue.ai).color);
  for (const side of ['red', 'blue']) {
    const el = $(`.corner[data-side="${side}"]`);
    el.style.setProperty('--team-main', sh[side].main); el.style.setProperty('--team-hi', sh[side].hi);
  }
}

function renderCorner(side) {
  const el = $(`.corner[data-side="${side}"]`);
  el.innerHTML = cornerHtml(side);
  paintCorners();
  refreshGear(side);
  validate();
}

function wireCorner(side) {
  const el = $(`.corner[data-side="${side}"]`), c = () => state[side];
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.g === 'weapon') { c().gear.weapon = t.value; if (WEAPONS[t.value].hands === 2) c().gear.shield = 'none'; persist(); renderCorner(side); return; }
    if (t.dataset.g === 'shield') c().gear.shield = t.value;
    if (t.dataset.armor) c().gear.armor = { ...c().gear.armor, [t.dataset.armor]: t.value || null };
    persist(); refreshGear(side); validate();
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    // choosing an AI that picked its own style (not a stand-in) switches to that style; you can still change it
    const takeOwnStyle = () => { const x = identityOf(c().ai); if (x.style && x.picksBy !== 'stand-in' && PERSONALITIES[x.style]) c().personality = x.style; };
    if (b.dataset.act === 'roll') { c().ai = rollAi(state[side === 'red' ? 'blue' : 'red'].ai); takeOwnStyle(); }
    else if (b.dataset.ai) { c().ai = b.dataset.ai; takeOwnStyle(); }
    else if (b.dataset.style) c().personality = b.dataset.style;
    else if (b.dataset.preset) c().preset = b.dataset.preset === '1';
    else return;
    persist(); renderCorner(side);
  });
}

// ---------------------------------------------------------------- validation + start
function cornerSpec(side) {
  const c = state[side];
  return cleanCorner({ ai: c.ai, personality: c.personality, gear: c.preset ? c.gear : {} }, side === 'red' ? 'claude' : 'chatgpt');
}
function validate() {
  const errs = [];
  for (const side of ['red', 'blue']) {
    const c = state[side];
    if (c.preset) {
      const lo = { ancestry: 'human', inspiration: 'anglosaxon', weapon: c.gear.weapon, shield: c.gear.shield, armor: c.gear.armor };
      const v = validateLoadout(lo, rules);
      if (!v.ok) errs.push(`${side}: ${v.errors.join('; ')}`);
    }
  }
  $('#mirror').textContent = state.red.ai === state.blue.ai ? `Mirror match: both corners are ${identityOf(state.red.ai).name}; the right corner is shown as “${identityOf(state.red.ai).name} II” in a lighter or darker shade.` : '';
  $('#err').textContent = errs.join(' · ');
  $('#start').disabled = errs.length > 0;
  return errs.length === 0;
}

const seedEl = $('#seed');
const newSeed = () => { seedEl.value = (Math.random() * 1e6) | 0; };
newSeed();
$('#seed-roll').addEventListener('click', newSeed);

function gameUrl(params) {
  const p = new URLSearchParams(params);
  return `/web/index.html?${p}`;
}
$('#start').addEventListener('click', () => {
  if (!validate()) return;
  const p = { red: JSON.stringify(cornerSpec('red')), blue: JSON.stringify(cornerSpec('blue')), seed: seedEl.value || 7, bestOf: segVal('bestOf'), practice: segVal('practice') };
  if ($('#opt-fast').checked) p.fast = 1;
  if ($('#opt-clean').checked) p.clean = 1;
  if (!$('#opt-shieldbreak').checked) p.shieldBreak = 0;
  location.href = gameUrl(p);
});
$('#auto-start').addEventListener('click', () => {
  const p = { auto: 1, bestOf: segVal('a-bestOf'), practice: segVal('a-practice'), next: segVal('a-next') };
  if ($('#a-fast').checked) p.fast = 1;
  if ($('#a-clean').checked) p.clean = 1;
  location.href = gameUrl(p);
});
$('#quick-test').addEventListener('click', () => { location.href = gameUrl({ scenario: 'hatchet_vs_polearm', seed: (Math.random() * 1e6) | 0 }); });

const ovUrl = `${location.origin}/web/overlay.html`;
$('#ov-url').textContent = ovUrl;
$('#ov-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(ovUrl); $('#ov-copy').textContent = 'Copied'; } catch { $('#ov-copy').textContent = 'Select & copy'; }
  setTimeout(() => { $('#ov-copy').textContent = 'Copy'; }, 1500);
});

for (const side of ['red', 'blue']) { wireCorner(side); renderCorner(side); }
const startAt = { exhibition: 'scr-exhibition', auto: 'scr-auto', obs: 'scr-obs' }[location.hash.slice(1)];
show(startAt ?? 'scr-title');
