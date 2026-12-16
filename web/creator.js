import { listCharacters, saveCharacter, deleteCharacter } from './storage.js';
import rules from '../src/rules/index.js';
import { COUNTRIES } from '../src/sim/countries.js';
import { EMPIRES, empireFor } from '../src/sim/empires.js';
import { PERSONALITIES } from '../src/agents/reactive.js';
import { ANCESTRIES, WEAPONS, SHIELDS, BLADES, SHIELD_MATS, RANGED, SPELL_IDS, shieldDurability, weaponCard } from '../src/sim/catalog.js';
import { createPreview } from './creator-preview.js';

const $ = selector => document.querySelector(selector);
const desc = rules.describe();
const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const gameUrl = params => 'index.html?' + new URLSearchParams(params);

// Custom fighters are saved separately from the AI roster. Their selected style remains fixed.
let savedCharacters = [];
let editingId = null;
async function customRead() {
  try { savedCharacters = await listCharacters(); }
  catch { savedCharacters=[]; }
  return savedCharacters;
}
const choices = (el, entries, first) => { el.innerHTML = first + entries; };
const optionList = (obj) => Object.entries(obj).map(([id, x]) => `<option value="${esc(id)}">${esc(x.name ?? x)}</option>`).join('');
const editor = $('#custom-editor'), roster = $('#custom-roster');
choices($('#cc-race'), Object.keys(ANCESTRIES).map(id=>`<option value="${id}">${esc(id)}</option>`).join(''), '');
choices($('#cc-empire'), optionList(EMPIRES), '<option value=>No empire</option>');
choices($('#cc-country'), optionList(COUNTRIES), '<option value="">No country</option>');
choices($('#cc-style'), Object.entries(PERSONALITIES).map(([id,p])=>`<option value="${id}">${esc(p.name)}</option>`).join(''), '');
choices($('#cc-weapon'), optionList(WEAPONS), '');
choices($('#cc-shield'), optionList(SHIELDS), '');
choices($('#cc-material'), optionList(BLADES), '');
choices($('#cc-shieldmat'), optionList(SHIELD_MATS), '');
choices($('#cc-spell'), SPELL_IDS.map(id=>`<option value="${id}">${esc(id)}</option>`).join(''), '<option value="">No spell</option>');
for (const slot of ['head','torso','legs']) choices($(`#cc-${slot}`), optionList(desc.materials), '<option value="">None</option>');
const percent = value => Math.round(value * 100) + '%';
const damage = values => Object.entries(values ?? {}).map(([type, amount]) => `${type} ×${amount}`).join(', ');
const details = {
  empire: id => EMPIRES[id]?.era ?? 'No historical emblem or sash.',
  country: id => COUNTRIES[id]?.fact ?? 'No country selected.',
  race: id => { const r = ANCESTRIES[id]; return `${r.name} · Height ${percent(r.body.h)}, width ${percent(r.body.w)} of human scale.`; },
  hair: id => ({ none: 'Shaved scalp.', short: 'Short cropped hair.', long: 'Loose shoulder-length hair.', braid: 'Hair tied up.' })[id],
  style: id => { const p = PERSONALITIES[id]; return `${p.blurb} Aggression ${percent(p.aggression)}, caution ${percent(p.caution)}, footwork ${percent(p.footwork)}.`; },
  weapon: id => { const w = WEAPONS[id], card = weaponCard(id, rules); return `${card.class} · ${w.hands} hand(s), ${card.reach} m reach, ${w.mass} kg. Attack costs ${card.stamina.attack} stamina. Base windup ${w.windup} s, recovery ${w.recovery} s. Damage factors: ${damage(w.damage)}.`; },
  material: id => { const m = BLADES[id]; return `Weapon damage multipliers: cut ×${m.cut}, blunt ×${m.blunt}, pierce ×${m.pierce}.${m.edgedOnly ? ' Requires an edged weapon.' : ''}`; },
  shield: id => { const sh = SHIELDS[id]; return sh.radius ? `Intercepts incoming attacks when facing them. Coverage radius ${sh.radius} m, mass ${sh.mass} kg.${sh.fixed ? ' Always raised.' : ''}` : 'Free off hand. No shield coverage.'; },
  shieldmat: id => { const shield = $('#cc-shield').value; return shield === 'none' ? 'Equip a shield to use this material.' : `Durability multiplier ×${SHIELD_MATS[id].dur}. Total durability ${Number(shieldDurability(shield, id).toFixed(2))}.`; },
  spell: id => { const r = RANGED[id]; return r ? `${r.blurb} Windup ${r.windup} s, recovery ${r.recovery} s.${r.dmg ? ' Damage factors: ' + damage(r.dmg) + '.' : ''}` : 'No spell assigned.'; },
};
for (const slot of ['head', 'torso', 'legs']) details[slot] = id => {
  const m = desc.materials[id];
  return m ? `Protection: cut ${percent(m.protect.cut)}, blunt ${percent(m.protect.blunt)}, pierce ${percent(m.protect.pierce)}. Material mass ${m.mass} kg, durability ×${m.durability}.` : 'This slot stays unarmored.';
};
const descriptions = Object.entries(details).map(([key, describe]) => {
  const select = $(`#cc-${key}`), note = document.createElement('small');
  note.id = `cc-${key}-description`;
  note.style.display = 'block';
  select.setAttribute('aria-describedby', note.id);
  select.after(note);
  return () => { note.textContent = describe(select.value); };
});
function refreshCreator() {
  const shield = $('#cc-shield');
  shield.disabled = WEAPONS[$('#cc-weapon').value].hands === 2;
  if (shield.disabled) shield.value = 'none';
  $('#cc-shieldmat').disabled = shield.value === 'none';
  descriptions.forEach(update => update());
  refreshModel();
}
editor.addEventListener('change', event => {
  if (event.target.id === 'cc-country') $('#cc-empire').value = empireFor(event.target.value)?.id ?? '';
  refreshCreator();
});

const countryGrid = $('#country-grid');
for (const [code, country] of Object.entries(COUNTRIES)) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.country = code;
  const flag = document.createElement('img');
  flag.src = `assets/flags/${code.toLowerCase()}.png`;
  flag.alt = '';
  flag.loading = 'lazy';
  button.append(flag, country.name);
  countryGrid.append(button);
}
countryGrid.addEventListener('click', event => {
  const button = event.target.closest('[data-country]');
  if (!button) return;
  const select = $('#cc-country');
  select.value = button.dataset.country;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  countryGrid.closest('details').open = false;
  select.focus();
});

async function renderCustom() {
  const chars=await customRead();
  roster.innerHTML=chars.length?chars.map(c=>`<span>${esc(c.name)} · ${esc(c.race)} · ${esc(c.weapon)}</span> <button class="ghost small" data-edit-custom="${esc(c.id)}">Edit</button> <button class="ghost small" data-delete-custom="${esc(c.id)}">Delete</button>`).join('<br>'):'<p>Create two characters to begin a custom bout.</p>';
  roster.querySelectorAll('[data-edit-custom]').forEach(button => button.onclick = () => {
    const character = chars.find(c => c.id === button.dataset.editCustom);
    editingId = character.id;
    for (const [field, value] of Object.entries({
      ...character, shieldmat: character.shieldMat, ...character.armor,
      empire: character.empire ?? empireFor(character.country)?.id,
    })) {
      const control = document.getElementById('cc-' + field);
      if (control && (control.tagName !== 'SELECT' || [...control.options].some(o => o.value === (value ?? '')))) {
        control.value = value ?? '';
      }
    }
    editor.hidden = false;
    refreshCreator();
    $('#cc-name').focus();
  });
  roster.querySelectorAll('[data-delete-custom]').forEach(b=>b.onclick=async()=>{try { await deleteCharacter(b.dataset.deleteCustom); await renderCustom(); } catch (error) { $('#custom-pair').textContent = error.message; }});
}
$('#custom-new').onclick = () => {
  editingId = null;
  for (const select of editor.querySelectorAll('select')) select.selectedIndex = 0;
  $('#cc-name').value = 'New Fighter';
  editor.hidden = false;
  refreshCreator();
  $('#cc-name').focus();
};
$('#custom-cancel').onclick=()=>{editor.hidden=true;};
const save = $('#custom-save');
save.onclick = async () => {
  const status = $('#character-save-status');
  status.textContent = '';
  const read = field => $(`#cc-${field}`).value;
  const character = {
    id: editingId ?? crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''),
    name: read('name').trim() || 'Fighter',
    race: read('race'), country: read('country'), empire: read('empire'),
    hair: read('hair'), style: read('style'), weapon: read('weapon'),
    shield: read('shield'), material: read('material'), shieldMat: read('shieldmat'),
    spell: read('spell') || null,
    armor: Object.fromEntries(['head', 'torso', 'legs'].map(slot => [slot, read(slot) || null])),
  };
  const weapon = WEAPONS[character.weapon];
  if (weapon.hands === 2) character.shield = 'none';
  if (BLADES[character.material]?.edgedOnly && !weapon.damage.cut && !weapon.damage.pierce) {
    status.textContent = 'Choose a different material for this weapon.';
    return;
  }
  save.disabled = true;
  try {
    await saveCharacter(character);
    editingId = character.id;
    status.textContent = 'Character saved.';
    await renderCustom();
  } catch (error) { status.textContent = error.message; }
  finally { save.disabled = false; }
};
function startCustomAuto() {
  location.href = gameUrl({ custom: 1, auto: 1, practice: 0, bestOf: 3, armor: 'modern', motion: 'modern', anim: 'er', garb: 1 });
}
$('#custom-start').onclick = startCustomAuto;
if (new URLSearchParams(location.search).has('customError')) {
  $('#custom-pair').textContent = new URLSearchParams(location.search).get('customError') === 'roster'
    ? 'Save at least two characters to start Custom Auto Battles.'
    : 'The game could not load your character roster. Try starting again.';
}
renderCustom();


let preview;
try { preview = createPreview($('#character-model'), $('#model-angle'), $('#model-focus')); }
catch { $('#preview-status').textContent = '3D preview requires WebGL. You can still save characters.'; }
function refreshModel() {
  $('#preview-range-label').hidden = WEAPONS[$('#cc-weapon').value].category !== 'whip';
  $('#preview-spell').disabled = !$('#cc-spell').value || $('#cc-shield').value !== 'none';
  preview?.setFighter({
    ancestry: $('#cc-race').value, inspiration: 'rome', weapon: $('#cc-weapon').value,
    shield: $('#cc-shield').value, blade: $('#cc-material').value, shieldMat: $('#cc-shieldmat').value,
    armor: Object.fromEntries(['head', 'torso', 'legs'].map(slot => [slot, $(`#cc-${slot}`).value || null])),
  }, { hair: $('#cc-hair').value, empire: $('#cc-empire').value, flag: $('#cc-country').value });
}
$('#preview-action').onclick = () => preview?.attack($('#preview-style').value, Number($('#preview-range').value));
$('#preview-spell').onclick = () => preview?.cast($('#cc-spell').value);
refreshCreator();
