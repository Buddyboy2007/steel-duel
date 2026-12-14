import { COUNTRIES } from '../src/sim/countries.js';
// The show HUD: side panels, top and bottom bars, and the full-screen cards (episode intro, how-it-works,
// gear reveal, versus, banners, winner, breakdown). It only ever READS a feed document (src/sim/feed.js),
// so the same code drives the in-game HUD and the standalone OBS Browser Source (web/overlay.html).
//
//   const hud = new Hud(rootElement, { watchdogMs: 1500 });
//   hud.update(feedDoc);          // whenever a document arrives
//   hud.tick(performance.now());  // every animation frame: runs the stale-feed watchdog
//
// The DOM is built once and then updated in place (text and widths only), so OBS never sees a flash.

import { drawFlag } from '../src/sim/flags.js';
import { drawEmblem } from '../src/sim/empires.js';
import { SHIELD_MATS } from '../src/sim/catalog.js';

const el = (tag, cls, parent, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
};
// Vanity names are independent of the facing actually equipped.
const shieldLabel = (s) => s.facing
  ? `${s.name} · Material: ${SHIELD_MATS[s.facing]?.name ?? s.facing}`
  : s.name;
const setText = (e, t) => { t = t == null ? '' : String(t); if (e.textContent !== t) e.textContent = t; };
const setW = (e, f) => { const w = `${Math.max(0, Math.min(1, f)) * 100}%`; if (e.style.width !== w) e.style.width = w; };
const tog = (e, cls, on) => e.classList.toggle(cls, !!on);
const fmtT = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
const fmtMs = (ms) => (ms == null ? '–' : ms < 1 ? `${(ms * 1000).toFixed(0)} µs` : ms < 1000 ? `${ms.toFixed(ms < 10 ? 1 : 0)} ms` : `${(ms / 1000).toFixed(2)} s`);
// 'Mending draught ×2, Quickstep elixir'
const beltName = (fl) => [...new Set(fl.map((b) => b.name))].map((n) => { const k = fl.filter((b) => b.name === n).length; return k > 1 ? `${n} ×${k}` : n; }).join(', ');
const SLOT_LABEL = { head: 'Head', torso: 'Torso', legs: 'Legs', arms: 'Arms', hands: 'Hands', feet: 'Feet', shoulders: 'Shoulders' };
// Who a fighter is: an AI from the roster (src/sim/roster.js). The badge names its maker and whether
// the colour/flag/stance were the AI's own picks or stand-ins; 'Model' and 'Fallback for X' only
// appear when they are true.
const PICKS_LABEL = { self: 'own picks', submitted: 'own picks', 'stand-in': 'stand-in picks' };
const badgeText = (f) => f.kind === 'fallback' && f.fallbackFor ? `Fallback for ${f.fallbackFor}` : f.kind === 'model' ? 'Model' : f.ai ? `${f.ai.maker} · ${PICKS_LABEL[f.ai.picksBy] ?? f.ai.picksBy}` : '';
const badgeClass = (f) => `badge ${f.kind === 'bot' ? `ai ${f.ai?.picksBy === 'stand-in' ? 'standin' : 'own'}` : f.kind}`;
function flagEl(code, parent, w = 30, h = 20) {
  const c = el('canvas', 'flag', parent); c.width = w * 2; c.height = h * 2; c.dataset.code = '';
  if (code) setFlag(c, code);
  return c;
}
function setEmblem(c, id) {
  if (c.dataset.id === (id ?? '')) return;
  c.dataset.id = id ?? '';
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  if (id) drawEmblem(g, id, 0, 0, c.width);
}
function setFlag(c, code) {
  if (c.dataset.code === (code ?? '')) return;
  c.dataset.code = code ?? '';
  const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height);
  if (code) drawFlag(g, code, 0, 0, c.width, c.height);
  if (Object.hasOwn(COUNTRIES, code)) {
    const flag = new Image();
    flag.onload = () => {
      if (c.dataset.code !== code) return;
      const scale = Math.min(c.width / flag.width, c.height / flag.height);
      const width = flag.width * scale, height = flag.height * scale;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(flag, (c.width - width) / 2, (c.height - height) / 2, width, height);
    };
    flag.src = new URL(`./assets/flags/${code.toLowerCase()}.png`, import.meta.url).href;
  }
  c.style.visibility = code ? 'visible' : 'hidden';
}
const INTENT_NICE = (s) => (s || '').replace(/_/g, ' ');

class SidePanel {
  constructor(parent, color) {
    this.color = color;
    const p = this.root = el('section', `side ${color}`, parent);
    const head = el('div', 'sp-head', p);
    const cn = el('span', 'sp-corner', head);
    this.flag = flagEl(null, cn); this.cornerTxt = el('span', null, cn, color === 'red' ? 'Left corner' : 'Right corner');
    this.badge = el('span', 'badge', head);
    this.name = el('div', 'sp-name', p);
    // the historic empire tied to the AI's flag, under its name (cosmetic)
    this.emp = el('div', 'sp-empire', p);
    this.empIcon = el('canvas', 'emblem', this.emp); this.empIcon.width = this.empIcon.height = 48; this.empIcon.dataset.id = '';
    this.empTxt = el('span', null, this.emp);
    this.sub = el('div', 'sp-sub', p);
    this.countryFact = el('div', 'sp-sub', p);

    const vit = el('div', 'sp-block', p);
    const hr = el('div', 'sp-row', vit);
    el('span', 'sp-label', hr, 'Health');
    this.pips = el('span', 'pips', hr);
    this.hp = this.bar(vit, 'hp');
    const sr = el('div', 'sp-row', vit);
    el('span', 'sp-label', sr, 'Stamina');
    this.stTag = el('span', 'sp-tag', sr);
    this.st = this.bar(vit, 'st');
    const br = el('div', 'sp-row', vit);
    el('span', 'sp-label', br, 'Balance');
    this.stateTag = el('span', 'sp-tag', br);
    this.bal = this.bar(vit, 'bal');

    const ar = el('div', 'sp-block', p);
    el('div', 'sp-label', ar, 'Armor');
    this.armorBox = el('div', 'armor', ar);
    this.armorRows = new Map();

    // the round's belt of flasks: picked by the corner's engine pilot (labelled so); the headline one and a pip per flask
    this.flask = el('div', 'sp-block flask', p);
    const fr = el('div', 'sp-row', this.flask);
    el('span', 'sp-label', fr, 'Flask');
    this.flaskTag = el('span', 'sp-tag', fr);
    this.flaskName = el('div', 'fl-name', this.flask);
    this.flaskMeter = el('span', 'fl-meter', this.flask); this.flaskFill = el('i', null, this.flaskMeter);
    this.flaskBelt = el('div', 'fl-belt', this.flask); this.flaskPips = [];

    const lo = el('div', 'sp-block loadout', p);
    el('div', 'sp-label', lo, 'Loadout');
    this.wName = el('div', 'lo-name', lo);
    this.wMeta = el('div', 'lo-meta', lo);
    this.wDamage = el('div', 'lo-meta', lo);
    this.wDamage.title = 'Base: clean swing to a bare torso at standard speed. Last hit: actual health damage after armor.';
    this.sName = el('div', 'lo-name', lo);
    this.sMeta = el('div', 'lo-meta', lo);

    const de = el('div', 'sp-block', p);
    const dr = el('div', 'sp-row', de);
    this.decN = el('span', 'sp-label', dr, 'Decision –');
    this.thought = el('span', 'sp-tag', dr);
    this.intent = el('div', 'intent', de);
    this.reason = el('div', 'reason', de);

    const inp = el('div', 'sp-block input', p);
    el('div', 'sp-label', inp, 'Input');
    const pad = el('div', 'pad', inp);
    const stick = el('div', 'stick', pad); el('i', 'cross', stick); this.stickDot = el('b', null, stick);
    el('div', 'pad-cap', stick, 'move');
    const guard = el('div', 'stick guard', pad); el('i', 'cross', guard); this.guardDot = el('b', null, guard);
    el('div', 'pad-cap', guard, 'guard');
    const btns = el('div', 'pad-btns', pad);
    this.shieldPill = el('span', 'pill', btns, 'shield');
    this.actionPill = el('span', 'pill act', btns, '—');

    const th = el('div', 'sp-block', p);
    const tr = el('div', 'sp-row', th);
    el('span', 'sp-label', tr, 'Thinking time · last 36');
    this.thMax = el('span', 'sp-tag', tr);
    this.hist = el('div', 'hist', th);
    this.histBars = Array.from({ length: 36 }, () => el('i', null, this.hist));

    const rp = el('div', 'sp-block replies', p);
    el('div', 'sp-label', rp, 'Replies this round');
    const g = el('div', 'rgrid', rp);
    const cell = (label) => { const c = el('div', 'rcell', g); el('div', 'rl', c, label); return el('div', 'rv', c, '–'); };
    this.rOk = cell('Answered ok'); this.rBad = cell('Invalid · timeout'); this.rMed = cell('Median'); this.rLong = cell('Longest');
  }

  bar(parent, kind) {
    const b = el('div', `bar ${kind}`, parent);
    const ghost = el('u', null, b), fill = el('i', null, b), label = el('span', null, b);
    return { b, ghost, fill, label, last: 1 };
  }

  setBar(bar, cur, max, text, lowAt = 0.25) {
    const f = max > 0 ? cur / max : 0;
    setW(bar.fill, f);
    // the ghost trails the real value so a big hit reads at a glance
    bar.last = Math.max(f, bar.last - 0.012);
    setW(bar.ghost, bar.last);
    setText(bar.label, text);
    tog(bar.b, 'low', f <= lowAt);
  }

  update(f, doc) {
    if (!f) return;
    setText(this.badge, badgeText(f));
    const bc = badgeClass(f); if (this.badge.className !== bc) this.badge.className = bc;
    setFlag(this.flag, f.ai?.flag);
    setText(this.cornerTxt, f.ai?.flagName || (this.color === 'red' ? 'Left corner' : 'Right corner'));
    this.countryFact.hidden = !f.ai?.countryFact;
    setText(this.countryFact, f.ai?.countryFact ?? '');
    setText(this.name, f.name);
    const E = f.ai?.empire;
    this.emp.style.display = E ? '' : 'none';
    if (E) { setEmblem(this.empIcon, E.id); setText(this.empTxt, E.name); this.emp.title = `${E.name} (${E.era})`; }
    setText(this.sub, `${f.style ? f.style.name + ' · ' : ''}${f.stance ? f.stance.name + ' · ' : ''}${f.ancestry?.name ?? ''} · inspired by ${f.inspiration?.name ?? ''}`);

    const toWin = doc.round?.toWin ?? 1, wins = doc.round?.wins?.[this.color] ?? 0;
    if (this.pips.childElementCount !== toWin) { this.pips.textContent = ''; for (let i = 0; i < toWin; i++) el('i', null, this.pips); }
    [...this.pips.children].forEach((c, i) => tog(c, 'on', i < wins));

    this.setBar(this.hp, f.health.cur, f.health.max, `${Math.ceil(f.health.cur)} / ${f.health.max}`);
    this.setBar(this.st, f.stamina.cur, f.stamina.max, `${Math.round(f.stamina.cur)} / ${Math.round(f.stamina.max)}`, 0.2);
    setText(this.stTag, f.weapon?.stamina != null ? `swing costs ${f.weapon.stamina}` : '');
    this.setBar(this.bal, f.balance, 1, '', 0.4);
    setText(this.stateTag, f.state && f.state !== 'idle' ? INTENT_NICE(f.state) : 'steady');
    tog(this.stateTag, 'warn', /stagger|down|stumble|fall/.test(f.state || ''));

    // armor: one meter per equipped slot; HUD grows with however many slots the rules define
    const seen = new Set();
    for (const a of f.armor ?? []) {
      seen.add(a.slot);
      let r = this.armorRows.get(a.slot);
      if (!r) {
        const row = el('div', 'arow', this.armorBox);
        r = { row, name: el('span', 'an', row), mat: el('span', 'am', row), meter: el('span', 'ameter', row), val: el('span', 'av', row) };
        r.fill = el('i', null, r.meter);
        this.armorRows.set(a.slot, r);
      }
      setText(r.name, SLOT_LABEL[a.slot] ?? a.slot);
      setText(r.mat, a.name);
      setW(r.fill, a.max > 0 ? a.cur / a.max : 0);
      setText(r.val, a.broken ? 'BROKEN' : `${a.cur} / ${a.max}`);
      tog(r.row, 'broken', a.broken);
      tog(r.row, 'worn', !a.broken && a.cur / a.max < 0.35);
    }
    // the shield wears down with the armour, so it sits in the same list (durability as a percentage)
    const sh = f.shield;
    if (sh) {
      seen.add('_shield');
      let r = this.armorRows.get('_shield');
      if (!r) {
        const row = el('div', 'arow shieldrow', this.armorBox);
        r = { row, name: el('span', 'an', row), mat: el('span', 'am', row), meter: el('span', 'ameter', row), val: el('span', 'av', row) };
        r.fill = el('i', null, r.meter);
        this.armorRows.set('_shield', r);
      }
      const c = sh.broken ? 0 : Math.max(0, Math.min(1, sh.condition ?? 1));
      setText(r.name, 'Shield');
      setText(r.mat, SHIELD_MATS[sh.facing]?.name ?? sh.facing ?? sh.name);
      r.row.title = shieldLabel(sh);
      setW(r.fill, c);
      setText(r.val, sh.broken ? 'BROKEN' : `${Math.round(c * 100)}%`);
      tog(r.row, 'broken', !!sh.broken);
      tog(r.row, 'worn', !sh.broken && c < 0.35);
    }
    for (const [slot, r] of this.armorRows) if (!seen.has(slot)) { r.row.remove(); this.armorRows.delete(slot); }
    const anyGear = (f.armor ?? []).length || sh;
    tog(this.armorBox, 'none', !anyGear);
    if (!anyGear) this.armorBox.dataset.empty = 'No armor';

    const po = f.potion;
    tog(this.flask, 'hidden', !po);
    if (po) {
      this.flask.style.setProperty('--pc', po.color);
      setText(this.flaskName, `${po.name} · ${po.effect}`);
      const belt = f.flasks ?? [], corked = belt.filter((b) => !b.drunk).length;
      const state = (!po.drunk ? 'corked' : po.live ? `${Math.ceil(po.left)} s left` : 'empty') + (belt.length > 1 ? ` · ${corked} of ${belt.length} left` : '');
      while (this.flaskPips.length < belt.length) this.flaskPips.push(el('i', 'fl-pip', this.flaskBelt));
      this.flaskPips.forEach((pip, i) => {
        const b = belt[i]; pip.hidden = !b; if (!b) return;
        pip.style.setProperty('--pc', b.color); pip.title = `${b.name} · ${b.effect}`;
        tog(pip, 'live', b.live); tog(pip, 'spent', b.drunk && !b.live);
      });
      setText(this.flaskTag, `${state} · ${po.by === 'forced' ? 'test preset' : po.by === 'agent' ? 'its own pick' : 'engine pilot pick'}`);
      tog(this.flask, 'live', po.live); tog(this.flask, 'spent', po.drunk && !po.live);
      const dur = { mending: 25, haste: 18, wind: 20, temper: 25 }[po.id] ?? 0;
      setW(this.flaskFill, !po.drunk ? 1 : po.live && dur ? po.left / dur : 0);
    }

    const w = f.weapon;
    setText(this.wName, w?.name ?? '');
    setText(this.wMeta, w ? `${w.class} · ${w.hands === 2 ? 'both hands' : 'one hand'} · reach ${w.reach} m${w.takesShield ? '' : ' · no shield'}${w.range ? ' · ' + w.range + ' range' : ''}` : '');
    setText(this.wDamage, w?.baseHit != null
      ? `Base swing: ${w.baseHit} HP${w.lastHit ? ` · Last hit: ${w.lastHit.damage} HP${w.lastHit.armor ? ' (armor held)' : ''}` : ''}`
      : '');
    const s = f.shield;
    const name = s ? shieldLabel(s) : 'No shield';
    setText(this.sName, s?.broken ? `${name} — broken` : s?.condition != null && s.condition < 0.995 ? `${name} · ${Math.round(s.condition * 100)}%` : name);
    setText(this.sMeta, s ? `${s.class} · ${s.raised >= 0.4 ? 'raised' : 'lowered'}` : w?.hands === 2 ? 'two-handed weapon' : 'free hand');
    tog(this.sName, 'dim', !s);

    const R = f.replies;
    setText(this.decN, R ? `Decision ${R.asked}` : 'Decision –');
    setText(this.thought, R ? `thought for ${fmtMs(R.lastMs)}` : '');
    const d = f.decision;
    if (doc.phase === 'fight' || doc.phase === 'practice' || doc.phase === 'replay') {
      setText(this.intent, d ? INTENT_NICE(d.intent) : '—');
      setText(this.reason, d?.reason ? `“${d.reason}”` : '');
    } else {
      setText(this.intent, doc.phase === 'roundend' || doc.phase === 'winner' ? 'between rounds' : 'not fighting yet');
      setText(this.reason, '');
    }

    const inp = f.input;
    const mv = inp?.move ?? [0, 0], gd = inp?.guard ?? [0, 0];
    this.stickDot.style.transform = `translate(${mv[0] * 1.15}rem, ${-mv[1] * 1.15}rem)`;
    this.guardDot.style.transform = `translate(${gd[1] * 1.15}rem, ${-gd[0] * 1.15}rem)`;
    setText(this.shieldPill, s ? `shield ${inp?.shield ?? 'down'}` : 'no shield');
    tog(this.shieldPill, 'on', s && inp?.shield === 'up');
    const act = (f.decisions ?? []).length ? f.decisions[f.decisions.length - 1].action : null;
    setText(this.actionPill, inp?.action ?? act ?? '—');
    tog(this.actionPill, 'on', !!inp?.action);

    const ms = R?.recentMs ?? [];
    const top = Math.max(1, ...ms);
    setText(this.thMax, ms.length ? `top ${fmtMs(top)}` : '');
    this.histBars.forEach((b, i) => {
      const v = ms[i - (36 - ms.length)];
      b.style.height = v == null ? '0' : `${Math.max(4, (v / top) * 100)}%`;
    });
    setText(this.rOk, R ? `${R.ok} of ${R.asked}` : '–');
    setText(this.rBad, R ? `${R.invalid} · ${R.timeout}` : '–');
    setText(this.rMed, R ? fmtMs(R.medianMs) : '–');
    setText(this.rLong, R ? fmtMs(R.longestMs) : '–');
  }
}

const CARD_PHASES = new Set(['intro', 'explain', 'gear', 'versus', 'roundend', 'winner']);
const TRAINING = { aggression:'Press the advantage', caution:'Prioritize defense', feintRate:'Use more feints', footwork:'Improve footwork' };
const ROUND_LESSONS = { rangeBias:'Wait until closer', patience:'Wait for openings', initiative:'Take the initiative',
  aggression:'Press the advantage', caution:'Prioritize defense', blockBias:'Block more often', evadeBias:'Evade more often',
  feintRate:'Use more feints', rollBias:'Roll out sooner', recoverAt:'Recover stamina sooner', ranged:'Cast less often',
  zoneCare:'Get clear of spell zones' };
function learningCard(c, doc) {
  const end = doc.phase === 'winner', data = doc.learning, memory = data?.memory;
  el('div', 'review-label', c, end ? 'Match review · training memory' : 'Round review · what changes next');
  const grid = el('div', 'review-grid', c);
  for (const side of ['red', 'blue']) {
    const f = doc.fighters[side], review = data?.reviews?.[side], pane = el('div', `review-side ${side}`, grid);
    el('strong', null, pane, f.name + (review ? ` · ${review.rating}/10` : ''));
    if (review) {
      const evidence = review.bad.find((v) => !/^(Lost|Got knocked out after)/.test(v)) ?? review.good[0] ?? review.bad[0];
      if (evidence) el('div', 'review-evidence', pane, evidence);
    }
    if (end) {
      const saved = memory?.grown?.find((x) => x.ai === f.ai?.id);
      const text = memory?.state === 'failed' ? 'Training memory could not be saved'
        : memory?.state !== 'saved' ? 'Saving training memory…'
        : saved?.skill ? `Saved: ${TRAINING[saved.skill] ?? saved.skill} (+1) · carries into the next match`
        : saved ? 'No skill gained: training cap reached' : 'No new training entry';
      el('div', 'review-action', pane, text);
    } else {
      const parts = Object.entries(review?.lessons ?? {}).sort((a,b) => Math.abs(b[1])-Math.abs(a[1])).slice(0,2)
        .map(([k,v]) => v < 0 && k === 'aggression' ? 'Conserve aggression' : ROUND_LESSONS[k]).filter(Boolean);
      el('div', 'review-action', pane, parts.length ? parts.join(' · ') : 'Keep the current approach');
    }
  }
}

// The four skill bars: the style's starting number, plus what the AI has grown over past matches (src/sim/skills.js).
// The grown part is drawn brighter, and the skill that grew after the last match is marked with its gain.
function skillBarsEl(f, parent) {
  if (!f.skills?.length) return;
  const box = el('div', 'skills', parent);
  for (const b of f.skills) {
    const r = el('div', `skill${b.last ? ' last' : ''}`, box);
    el('span', 'sk-name', r, b.name);
    const bar = el('span', 'sk-bar', r);
    const base = el('i', 'sk-base', bar); base.style.width = `${Math.min(100, b.base)}%`;
    const grown = el('i', 'sk-grown', bar); grown.style.left = `${Math.min(100, b.base)}%`; grown.style.width = `${Math.max(0, b.value - b.base)}%`;
    el('span', 'sk-num', r, `${b.value}${b.grown ? ` (+${b.grown})` : ''}${b.last ? ' ▲' : ''}`);
  }
}

// Duel bars (in-game only, ?hud=duel): two thin dark-red health bars stacked at bottom centre, each fighter's AI
// name above its bar in the serif face. A pale trailing chunk shows the hit just taken, then drains after a beat.
// The OBS overlay (live: true) never builds these, so the stream's own HUD is untouched.
const DUEL_CSS = `
.duelbars { position: absolute; left: 50%; bottom: calc(var(--bot) + 2.2rem); width: min(46rem, calc(100% - 2 * var(--side) - 4rem)); transform: translateX(-50%); display: flex; flex-direction: column; gap: .7rem; transition: opacity .3s; }
.hud-root.carded .duelbars { opacity: 0; }
.db-row { display: flex; flex-direction: column; gap: .22rem; }
.db-name { font: 500 1.05rem/1 var(--serif); letter-spacing: .04em; color: #e9e1cf; text-shadow: 0 1px 2px #000, 0 0 .5rem rgba(0,0,0,.8); padding-left: .1rem; }
.db-track { position: relative; height: .42rem; background: rgba(8,6,5,.78); border: 1px solid rgba(150,128,96,.55); box-shadow: 0 0 0 1px rgba(0,0,0,.65), 0 .15rem .5rem rgba(0,0,0,.55); }
.db-track i { position: absolute; left: 0; top: 0; bottom: 0; width: 100%; transition: width 50ms linear; }
.db-chunk { background: #d7c48a; opacity: .85; }
.db-fill { background: linear-gradient(180deg, #a3271f 0%, #7a1712 55%, #5a0f0c 100%); }
.db-row.down .db-name { color: #8d8576; }
`;
class DuelBars {
  constructor(root) {
    if (!document.getElementById('duelbars-css')) { const st = document.createElement('style'); st.id = 'duelbars-css'; st.textContent = DUEL_CSS; document.head.appendChild(st); }
    this.wrap = el('div', 'duelbars', root);
    this.rows = {};
    for (const c of ['red', 'blue']) {
      const r = el('div', `db-row ${c}`, this.wrap), name = el('div', 'db-name', r), tr = el('div', 'db-track', r);
      this.rows[c] = { r, name, chunk: el('i', 'db-chunk', tr), fill: el('i', 'db-fill', tr), f: 1, lag: 1, hold: 0, t: 0 };
    }
  }
  update(F, now) {
    for (const c of ['red', 'blue']) {
      const R = this.rows[c], f = F[c]; if (!f) continue;
      setText(R.name, f.name);
      const v = Math.max(0, Math.min(1, f.health.cur / (f.health.max || 1)));
      if (v < R.f - 1e-4) R.hold = now + 650;                      // fresh damage: the chunk waits, then drains
      if (v > R.lag) R.lag = v;                                     // healing (new round, draught) snaps up
      const dt = Math.min(0.1, Math.max(0, (now - (R.t || now)) / 1000)); R.t = now;
      if (now > R.hold) R.lag = Math.max(v, R.lag - dt * 0.55);
      R.f = v; setW(R.fill, v); setW(R.chunk, R.lag); tog(R.r, 'down', v <= 0);
    }
  }
}

export class Hud {
  constructor(root, { watchdogMs = 1500, panels = true, cards = true, live = false } = {}) {
    this.root = root; this.watchdogMs = watchdogMs; this.live = live;
    root.classList.add('hud-root');
    tog(root, 'no-panels', !panels);
    tog(root, 'no-cards', !cards);
    this.red = new SidePanel(root, 'red');
    this.blue = new SidePanel(root, 'blue');

    const top = this.top = el('header', 'topbar', root);
    const tl = el('div', 'tb-l', top); el('div', 'tb-cap', tl, 'Game time'); this.gameT = el('div', 'tb-t', tl, '0:00.0');
    const tc = el('div', 'tb-c', top);
    this.title = el('div', 'tb-title', tc);
    const sc = el('div', 'tb-score', tc);
    this.nRed = el('span', 't-red', sc); this.score = el('span', 'tb-num', sc); this.nBlue = el('span', 't-blue', sc);
    this.tbSub = el('div', 'tb-sub', tc);
    const tr = el('div', 'tb-r', top); el('div', 'tb-cap', tr, 'Real time'); this.realT = el('div', 'tb-t', tr, '0:00');
    this.tag = el('div', 'tb-tag', root);
    this.duel = !live && typeof location !== 'undefined' && /[?&]hud=duel\b/.test(location.search) ? new DuelBars(root) : null;

    this.bottom = el('footer', 'botbar', root);
    this.banner = el('div', 'banner', root);
    this.breakdown = el('div', 'breakdown', root);
    this.bdTitle = el('div', 'bd-title', this.breakdown); this.bdText = el('div', 'bd-text', this.breakdown);

    this.card = el('div', 'card-layer', root);
    this.cardKey = '';
    this.stale = el('div', 'stale', root);
    this.lastSeq = -1; this.lastNewAt = 0; this.doc = null;
    if (live) { tog(root, 'waiting', true); setText(this.stale, 'Waiting for the game feed…'); }
  }

  update(doc, now = performance.now()) {
    if (!doc || doc.source !== 'steel-duel') return;
    if (doc.seq !== this.lastSeq) { this.lastSeq = doc.seq; this.lastNewAt = now; }
    this.doc = doc;
    tog(this.root, 'waiting', false);
    const F = doc.fighters;
    // team colours are each AI's own pick (the feed already separates two near-identical picks)
    for (const c of ['red', 'blue']) {
      const ai = F[c]?.ai, main = ai?.main ?? '', hi = ai?.hi ?? '';
      if (this.root.style.getPropertyValue(`--${c}`) !== main) { if (main) { this.root.style.setProperty(`--${c}`, main); this.root.style.setProperty(`--${c}-hi`, hi); } else { this.root.style.removeProperty(`--${c}`); this.root.style.removeProperty(`--${c}-hi`); } }
    }
    this.red.update(F.red, doc);
    this.blue.update(F.blue, doc);
    this.duel?.update(F, now);

    const ep = doc.episode;
    const rn = doc.round;
    setText(this.title, `${ep?.title ? ep.title + ' · ' : ''}${rn.practice ? 'Practice' : `Round ${rn.n}`}${rn.of > 1 ? ` · best of ${rn.of}` : ''}`);
    setText(this.nRed, F.red.name); setText(this.nBlue, F.blue.name);
    setText(this.score, rn.practice ? 'vs' : `${rn.wins.red} — ${rn.wins.blue}`);
    setText(this.tbSub, rn.practice ? 'unscored practice · same gear as the duel' : `first to ${rn.toWin}${rn.swapped ? ' · corners swapped' : ''}`);
    setText(this.gameT, fmtT(doc.clock.t));
    setText(this.realT, doc.realTime == null ? '–' : fmtT(doc.realTime).replace(/\.\d$/, ''));
    const tagText = doc.phase === 'replay' ? `Replay${doc.replay?.label ? ' · ' + doc.replay.label : ''}` : rn.practice ? 'Practice · unscored' : '';
    setText(this.tag, tagText); tog(this.tag, 'show', !!tagText); tog(this.tag, 'replay', doc.phase === 'replay');
    setText(this.bottom, doc.status || '');

    setText(this.banner, doc.banner || ''); tog(this.banner, 'show', !!doc.banner);
    tog(this.banner, 'round-result', doc.phase === 'roundend');
    tog(this.root, 'result-notes', doc.phase === 'winner');
    const bd = doc.breakdown;
    tog(this.breakdown, 'show', !!bd);
    tog(this.root, 'replay-notes', !!bd);
    if (bd) { setText(this.bdTitle, `${bd.title ?? 'Breakdown'}${bd.speed != null ? (bd.speed === 0 ? ' · frozen' : ` · ${bd.speed}×`) : ''}`); setText(this.bdText, bd.text ?? ''); }

    this.renderCard(doc);
  }

  // Full-screen cards are rebuilt only when their content changes (phase or picks), never per frame.
  renderCard(doc) {
    const phase = CARD_PHASES.has(doc.phase) ? doc.phase : '';
    const key = phase ? `${phase}|${doc.episode?.title}|${doc.fighters.red.name}|${doc.fighters.blue.name}|${doc.fighters.red.weapon.id}|${doc.fighters.blue.weapon.id}|${doc.series?.rounds?.length}|${doc.series?.champion}|${doc.learning?.memory?.state}` : '';
    tog(this.root, 'carded', !!phase);
    if (key === this.cardKey) return;
    this.cardKey = key;
    this.card.textContent = '';
    if (!phase) return;
    const c = el('div', `card ${phase}`, this.card);
    const F = doc.fighters, ep = doc.episode ?? {};
    const who = (f, cls) => {
      const d = el('div', `who ${cls}`, null);
      if (f.ai) { const fl = el('div', 'who-flag', d); flagEl(f.ai.flag, fl, 60, 40); el('span', null, fl, f.ai.flagName); }
      el('div', 'who-name', d, f.name);
      if (f.ai?.empire) { const e = el('div', 'who-empire', d); const ic = el('canvas', 'emblem', e); ic.width = ic.height = 64; drawEmblem(ic.getContext('2d'), f.ai.empire.id, 0, 0, 64); el('span', null, e, `${f.ai.empire.name} · ${f.ai.empire.era}`); }
      el('div', badgeClass(f), d, badgeText(f));
      if (f.style) el('div', 'who-style', d, `${f.style.name} style${f.style.own ? ' (its own pick)' : ''} — ${f.style.blurb}`);
      if (f.stance) el('div', 'who-stance', d, `${f.stance.name} — ${f.stance.blurb}`);
      skillBarsEl(f, d);
      return d;
    };
    if (phase === 'intro') {
      el('div', 'kicker', c, ep.kicker ?? 'Steel Duel');
      el('h1', null, c, ep.title ?? 'Steel Duel');
      if (ep.subtitle) el('div', 'subtitle', c, ep.subtitle);
      const m = el('div', 'matchup', c);
      m.appendChild(who(F.red, 'red')); el('div', 'vs', m, 'vs'); m.appendChild(who(F.blue, 'blue'));
      el('div', 'fineprint', c, `${doc.map?.name ? doc.map.name + ' · ' : ''}Best of ${doc.round.of} · first to ${doc.round.toWin} · same catalog, same budget, same clock`);
      if (F.red.kind === 'bot' || F.blue.kind === 'bot') el('div', 'fineprint pilot', c, 'Both fighters are piloted by the Steel Duel fight engine. Colours and flags are each AI’s own picks except where marked stand-in. Equipped gear sets the guard automatically in new matches.');
    } else if (phase === 'explain') {
      const L = F.red.limits ?? { decisionHz: 10, perceptionDelayMs: 117 };
      el('div', 'kicker', c, 'How it works');
      el('h2', null, c, 'What each fighter can see and control');
      const g = el('div', 'explain-grid', c);
      const col = (title, items) => { const d = el('div', 'ex-col', g); el('h3', null, d, title); const u = el('ul', null, d); for (const t of items) el('li', null, u, t); };
      col('Sees', [
        'Its own body: health, stamina, balance, armor condition per piece',
        `The opponent about ${L.perceptionDelayMs} ms late, like a reaction delay`,
        'A feint looks like a real swing until it is pulled',
        'Both loadouts and the circle’s edge',
      ]);
      col('Controls', [
        'Footwork and facing',
        'Where its guard sits, and whether the shield is up',
        'One action at a time: swing, feint, counter, evade, kick, shove, shield bash, grapple',
        'Nothing else: hits only land where the weapon really touches',
      ]);
      col('Rules', [
        `It decides ${L.decisionHz} times a second; the fight never waits for a slow reply`,
        'Both picked their own gear from the same catalog, with no gear limit',
        'Armor wears down piece by piece and comes back whole next round',
        'Nobody can be pushed out of the circle',
      ]);
    } else if (phase === 'gear') {
      el('div', 'kicker', c, 'The armory');
      el('h2', null, c, 'What each fighter picked');
      const g = el('div', 'gear-grid', c);
      for (const [f, cls] of [[F.red, 'red'], [F.blue, 'blue']]) {
        const k = el('div', `gcard ${cls}`, g);
        const h = el('div', 'gc-head', k); if (f.ai) flagEl(f.ai.flag, h, 36, 24); el('div', 'gc-name', h, f.name); el('div', badgeClass(f), h, badgeText(f));
        const row = (label, value, meta, note) => {
          const r = el('div', 'grow', k); el('span', 'gl', r, label); const v = el('span', 'gv', r, value);
          if (meta) el('span', 'gm', v, meta);
          if (note?.text) {
            const n = el('span', 'gm pick-reason', v);
            el('b', null, n, ({ engine: 'Engine pilot', agent: 'Agent-submitted', forced: 'Test preset' })[note.by] ?? 'Pick note');
            el('span', null, n, ` · ${note.text}`);
          }
        };
        row('Weapon', f.weapon.name, `${f.weapon.class} · ${f.weapon.range ? f.weapon.range + ' range · ' : ''} ${f.weapon.hands === 2 ? 'both hands' : 'one hand'} · reach ${f.weapon.reach} m · swing ${f.weapon.stamina ?? '?'} stamina`, f.gear?.notes?.weapon);
        if (f.style) row('Style', f.style.name, `${f.style.own ? 'its own pick · ' : ''}how the fight engine pilots it`);
        if (f.stance) row('Guard', f.stance.name, f.stance.blurb);
        skillBarsEl(f, k);
        if (f.potion) row(f.flasks?.length > 1 ? 'Flasks' : 'Flask', f.flasks?.length > 1 ? beltName(f.flasks) : f.potion.name, `${f.potion.effect} · ${f.potion.by === 'forced' ? 'test preset' : f.potion.by === 'agent' ? 'its own pick' : 'picked by the engine pilot, not the model'}`);
        if (f.spellbook?.spells?.length) row('Spells', f.spellbook.spells.map((s) => s.name).join(', '),
          f.spellbook.by === 'engine' ? 'picked by the engine pilot for this round' : f.spellbook.by === 'forced' ? 'test preset' : 'picked by the agent');
        row('Shield', f.shield ? shieldLabel(f.shield) : 'None', f.shield ? [f.shield.class, f.shield.unbreakable ? 'unbreakable' : f.shield.wearVsWood ? `${f.shield.wearVsWood}× wood durability` : null].filter(Boolean).join(' · ') : f.weapon.hands === 2 ? 'two-handers cannot take a shield' : 'free hand');
        for (const a of f.armor) row(SLOT_LABEL[a.slot] ?? a.slot, a.name, `${a.max} durability`);
        if (!f.armor.length) row('Armor', 'None', 'no armor protection', f.gear?.notes?.armor);
        else if (f.gear?.notes?.armor) row('Armor plan', 'Why this kit', null, f.gear.notes.armor);
        row('Ancestry', f.ancestry.name, 'same body size for everyone');
        row('Look', f.inspiration.name, `${f.inspiration.period ? f.inspiration.period + ' · ' : ''}cosmetic only`);
        const cost = el('div', 'gc-cost', k); el('span', null, cost, `Gear ${f.gear.cost ?? '?'} pt · no limit`);
        const bar = el('i', null, cost); bar.style.width = `${Math.min(100, ((f.gear.cost ?? 0) / 40) * 100)}%`;
      }
    } else if (phase === 'versus') {
      const m = el('div', 'vs-big', c);
      const side = (f, cls) => { const d = el('div', `vs-side ${cls}`, m); el('div', 'vs-name', d, f.name); el('div', 'vs-gear', d, `${f.weapon.name}${f.shield ? ' + ' + shieldLabel(f.shield) : ''}`); el('div', 'vs-insp', d, `${f.ancestry.name} · ${f.inspiration.name}`); };
      side(F.red, 'red'); el('div', 'vs-mark', m, 'VS'); side(F.blue, 'blue');
      el('div', 'fineprint', c, doc.round.practice ? 'Practice — unscored' : `Round ${doc.round.n}`);
    } else if (phase === 'roundend') {
      learningCard(c, doc);
    } else if (phase === 'winner') {
      const champ = doc.series?.champion ?? doc.winner;
      el('div', 'kicker', c, doc.series?.over ? 'Match result' : `Round ${doc.round.n}`);
      el('h1', `t-${champ ?? 'none'}`, c, champ ? `${F[champ].name} wins` : 'Draw');
      el('div', 'subtitle', c, `${doc.round.wins.red} — ${doc.round.wins.blue}`);
      const rounds = doc.series?.rounds ?? [];
      if (rounds.length) el('div', 'result-rounds', c, rounds.map(r => `R${r.n} ${r.winner ? F[r.winner].name : 'draw'}`).join(' · '));
      learningCard(c, doc);
      const t = el('table', 'wtable', c);
      const hr = el('tr', null, t); for (const h of ['Round', 'Winner', 'How', 'Time']) el('th', null, hr, h);
      for (const r of doc.series?.rounds ?? []) {
        const tr = el('tr', null, t);
        el('td', null, tr, r.n); el('td', `t-${r.winner ?? 'none'}`, tr, r.winner ? F[r.winner].name : 'draw'); el('td', null, tr, r.reason ?? ''); el('td', null, tr, fmtT(r.time));
      }
    }
  }

  // Stale-feed watchdog: if no new document arrives within watchdogMs, say so plainly and dim every value.
  tick(now = performance.now()) {
    if (!this.live) return;
    if (!this.doc) return;
    const age = now - this.lastNewAt;
    const stale = age > this.watchdogMs;
    tog(this.root, 'stale-feed', stale);
    if (stale) setText(this.stale, `Feed lost · last update ${(age / 1000).toFixed(1)} s ago · numbers below are frozen`);
  }
}
