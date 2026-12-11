// Sound effects: recorded takes from web/sfx/ where present, otherwise synthesized with WebAudio.
// Every effect is a short noise burst or a decaying tone, shaped by a gain envelope. The context only
// starts after the first click or key press (browsers block audio before a user gesture). M toggles mute.
// the wider spellbook borrows the nearest of the three spell voices
const SPELL_SOUND = { hail: 'iceball', meteor: 'fireball', holy: 'lightning', quake: 'fireball', drain: 'iceball', bio: 'fireball', aero: 'iceball', blizzard: 'iceball', eruption: 'fireball', mend: 'holy' };
const gainOn = .66, KEY = 'steel-duel-muted';
let ctx = null, master = null, meter = null, muted = false, noiseBuf = null, resuming = null;
const listeners = new Set();
try { muted = sessionStorage.getItem(KEY) === '1'; } catch {}
function report() { for (const fn of listeners) fn(audioStatus()); }

function ensure() {
  if (ctx && ctx.state !== 'closed') return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = muted ? 0 : gainOn;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -15; limiter.knee.value = 12; limiter.ratio.value = 5; limiter.attack.value = .004; limiter.release.value = .22;
  meter = ctx.createAnalyser(); meter.fftSize = 512;
  master.connect(limiter); limiter.connect(meter); meter.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  ctx.addEventListener('statechange', report);
  return ctx;
}
export const audioStatus = () => ({ state: ctx?.state ?? 'idle', muted });
export function soundLevel() {
  if (!meter || ctx?.state !== 'running') return 0;
  const v = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(v);
  return Math.sqrt(v.reduce((a,b)=>a+b*b,0)/v.length);
}
export function onSoundState(fn) { listeners.add(fn); fn(audioStatus()); return () => listeners.delete(fn); }
export function resumeSound(fromGesture = false) {
  const audio = ensure();
  if(!audio || muted) { report(); return; }
  loadSamples();
  if (audio.state === 'running') { report(); return; }
  if (!resuming || fromGesture) {
    const attempt = audio.resume();
    resuming = attempt;
    void attempt.catch(() => {}).finally(() => { if (resuming === attempt) resuming = null; report(); });
  }
  report();
}
const wake = (e) => { if (e?.isTrusted !== false) resumeSound(true); };
addEventListener('pointerdown',wake);
addEventListener('keydown',(e)=>{ if ((e.key === 'm'||e.key === 'M') && !e.repeat) toggleMute(); else wake(e); });
addEventListener('pageshow',()=>resumeSound());
addEventListener('focus',()=>resumeSound());
document.addEventListener('visibilitychange',()=>{ if (!document.hidden) resumeSound(); });

export const isMuted=()=>muted;
export function toggleMute() {
  muted=!muted;
  try { sessionStorage.setItem(KEY,muted?'1':'0'); } catch {}
  if (master) master.gain.value=muted?0:gainOn;
  if (!muted) resumeSound(true); else report();
  return muted;
}
function ready(){
  const a=ensure();
  if(!a||muted)return false;
  if(a.state==='running')return true;
  resumeSound();return false;
}

// noise burst through a band-pass filter: the body of a strike, a clang, a scrape
function burst({ dur = 0.12, freq = 1200, q = 1, vol = 0.5, attack = 0.002, sweep = 0 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.02);
}
// a tone that falls in pitch: a thud, a low hit, a gong
function tone({ f0 = 180, f1 = 60, dur = 0.25, vol = 0.4, type = 'sine' } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}

// Recorded effects from web/sfx/ (local only, kept out of the public repo). Each name has a few takes, picked
// at random with a small pitch spread so repeats do not sound canned. If a file is missing (the public site), the
// synthesized effect below plays instead.
const SAMPLES = { kick: 3, hit: 3, block: 2, parry: 1, break: 1, mmapunch: 3, mmaheavy: 3, shot: 10 };
const SPELLS = ['fireball', 'iceball', 'lightning', 'hail', 'aero', 'bio', 'quake', 'holy', 'meteor', 'drain', 'blizzard', 'eruption', 'mend'];
const buffers = {};
let loading = false;
function loadSamples() {
  if (loading || !ctx) return; loading = true;
  for (const [name, n] of Object.entries(SAMPLES)) {
    for (let i = 1; i <= n; i++) {
      fetch(new URL(`./sfx/${name}${i}.ogg`, import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => b && ctx.decodeAudioData(b)).then((buf) => { if (buf) (buffers[name] ??= []).push(buf); })
        .catch(() => {});
    }
  }
  // one recorded voice per spell: sfx/spell_<id>.ogg
  for (const id of SPELLS) {
    fetch(new URL(`./sfx/spell_${id}.ogg`, import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((b) => b && ctx.decodeAudioData(b)).then((buf) => { if (buf) buffers[`spell_${id}`] = [buf]; })
      .catch(() => {});
  }
}
function sample(name, vol = 0.9, spread = 0.06) {
  if (!ready()) return true;
  loadSamples();
  const takes = buffers[name];
  if (!takes?.length) return false;
  const src = ctx.createBufferSource(); src.buffer = takes[Math.floor(Math.random() * takes.length)];
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(g); g.connect(master); src.start();
  return true;
}


// the effects the match actually makes
export const sfx = {
  // a kick, punch or shield bash landing on the body
  kick() { if (!sample('kick', 0.85)) this.hit(8); },
  // MMA: a bare-fist punch landing, and the heavy ones (kicks, grapples, throws, the choke going on)
  mmaPunch() { if (!sample('mmapunch', 0.9, 0.08)) this.kick(); },
  mmaHeavy() { if (!sample('mmaheavy', 0.95, 0.05)) this.kick(); },
  // steel meeting steel: a weapon blocked on a weapon
  weaponClash() { if (!sample('hit', 0.8, 0.1)) this.clang(); },
  // a blow on a raised shield
  shieldBlock() { if (!sample('block', 0.9)) this.block(); },
  // a parry, or a counter-strike landing off a block
  parry() { if (!sample('parry', 0.95, 0.04)) this.clang(); },
  // a shield or armour piece gives way
  shatter() { if (!sample('break', 1, 0.03)) this.break(); },
  // a strike that lands: louder and lower the harder it hits
  hit(damage = 10) {
    // a heavy blow lands with weight: a sub-bass thump and a wet crunch under the recorded strike
    if ((damage || 0) >= 14) { tone({ f0: 75, f1: 32, dur: 0.45, vol: Math.min(0.7, 0.3 + damage / 60) }); burst({ dur: 0.14, freq: 420, q: 0.9, vol: 0.35, sweep: 0.5 }); }
    if (sample('hit', Math.min(1, 0.55 + (damage || 10) / 40), 0.08)) return;
    const k = Math.min(1.6, 0.6 + (damage || 10) / 20);
    burst({ dur: 0.1, freq: 900 * k, q: 1.2, vol: 0.5 });
    tone({ f0: 160 / k, f1: 55, dur: 0.18, vol: 0.25 });
  },
  thunder() {
    // Bright crack up front, bass tail underneath, both through the same limiter as the recorded takes.
    burst({dur:.24,freq:2300,q:.56,vol:.48,sweep:.16});
    tone({f0:105,f1:32,dur:.72,vol:.36});
    burst({dur:.84,freq:155,q:.62,vol:.22,sweep:.45,attack:.04});
  },
  groundSlam(power = 1) {
    const k = Math.min(1, Math.max(.2, power));
    tone({ f0: 88, f1: 32, dur: .55, vol: .44 * k });
    tone({ f0: 145, f1: 48, dur: .24, vol: .17 * k, type: 'triangle' });
    burst({ dur:.45, freq:220, q:.8, vol:.23*k, sweep:.35 });
    burst({ dur:.48, freq:1500, q:1.2, vol:.14*k, sweep:.42, attack:.04 });
  },
  // steel on steel: a bright ring
  clang(vol = 0.35) { burst({ dur: 0.35, freq: 2600, q: 6, vol, sweep: 0.7 }); tone({ f0: 900, f1: 700, dur: 0.3, vol: 0.12, type: 'triangle' }); },
  // a blow on a raised shield: a flat knock plus a scrape
  block() { burst({ dur: 0.16, freq: 700, q: 2, vol: 0.45 }); tone({ f0: 240, f1: 120, dur: 0.14, vol: 0.2 }); },
  // a swing or a shove through the air
  whoosh(speed = 1) { burst({ dur: 0.18, freq: 500 * speed, q: 0.8, vol: 0.18, sweep: 2.4, attack: 0.04 }); },
  // a body hits the sand
  knockdown() { tone({ f0: 110, f1: 40, dur: 0.35, vol: 0.5 }); burst({ dur: 0.25, freq: 300, q: 0.7, vol: 0.4 }); },
  // a shield or armour gives way
  break() { burst({ dur: 0.45, freq: 1800, q: 1.5, vol: 0.5, sweep: 0.25 }); },
  // a ranged shot leaving: each kind its own sound
  shot(kind) {
    if (SPELLS.includes(kind) && sample(`spell_${kind}`, 0.9, 0.04)) return;   // the spell's own recorded voice
    if (!SPELLS.includes(kind) && sample('shot', 0.8, 0.07)) return;   // recorded launch takes for bow, crossbow and revolver
    kind = SPELL_SOUND[kind] ?? kind;
    switch (kind) {
      case 'fireball': burst({ dur: 0.45, freq: 260, q: 0.6, vol: 0.4, sweep: 2.2, attack: 0.05 }); tone({ f0: 90, f1: 60, dur: 0.4, vol: 0.18 }); break;
      case 'iceball': burst({ dur: 0.3, freq: 4200, q: 3, vol: 0.22, sweep: 0.5 }); tone({ f0: 1400, f1: 900, dur: 0.25, vol: 0.06, type: 'triangle' }); break;
      case 'lightning': burst({ dur: 0.08, freq: 3500, q: 0.5, vol: 0.6 }); burst({ dur: 0.6, freq: 180, q: 0.5, vol: 0.45, sweep: 0.5, attack: 0.02 }); break;
      case 'arrow': tone({ f0: 330, f1: 260, dur: 0.18, vol: 0.2, type: 'triangle' }); burst({ dur: 0.12, freq: 1600, q: 1, vol: 0.12, sweep: 2 }); break;
      case 'crossbow': burst({ dur: 0.07, freq: 900, q: 1.5, vol: 0.5 }); tone({ f0: 200, f1: 90, dur: 0.12, vol: 0.3, type: 'square' }); break;
      case 'revolver': burst({ dur: 0.05, freq: 2500, q: 0.4, vol: 0.9 }); burst({ dur: 0.5, freq: 220, q: 0.5, vol: 0.6, sweep: 0.4 }); tone({ f0: 120, f1: 40, dur: 0.3, vol: 0.4 }); break;
      default: this.whoosh(1.4);
    }
  },
  // a shot landing on flesh or armour
  shotHit(kind) {
    kind = SPELL_SOUND[kind] ?? kind;
    if (kind === 'fireball') { burst({ dur: 0.4, freq: 300, q: 0.6, vol: 0.5, sweep: 0.4 }); tone({ f0: 100, f1: 40, dur: 0.3, vol: 0.3 }); }
    else if (kind === 'iceball') { burst({ dur: 0.25, freq: 3000, q: 1.2, vol: 0.45, sweep: 0.6 }); tone({ f0: 160, f1: 70, dur: 0.18, vol: 0.25 }); }
    else if (kind === 'lightning') { burst({ dur: 0.35, freq: 2000, q: 0.4, vol: 0.5, sweep: 0.3 }); }
    else this.hit(10);
  },
  // a shot swatted back the way it came
  reflect() { this.clang(0.5); burst({ dur: 0.2, freq: 800, q: 0.8, vol: 0.25, sweep: 3, attack: 0.02 }); },
  // the final blow: a low gong
  ko() { tone({ f0: 90, f1: 45, dur: 1.4, vol: 0.5, type: 'triangle' }); tone({ f0: 55, f1: 24, dur: 2.2, vol: 0.6 }); burst({ dur: 0.5, freq: 400, q: 0.6, vol: 0.35 }); burst({ dur: 1.6, freq: 160, q: 0.4, vol: 0.3, sweep: 0.3, attack: 0.05 }); music.stinger(); },
  // a body hitting the sand throws up grit: a dry hiss after the thud
  dust() { burst({ dur: 0.6, freq: 2200, q: 0.5, vol: 0.12, sweep: 0.4, attack: 0.03 }); },
};

// ---------------------------------------------------------------------------------------------------------------
// The score: original, generated live in WebAudio, no recordings. A low detuned drone and a slow minor choir pad
// hold the mood; war drums and a driving string ostinato come in as a fight heats up; wind blows under all of it.
// music.mode(m): 'calm' (cards, replays), 'build' (versus, countdown), 'fight', 'finale' (the winner), 'off'.
// music.heat(k): push the fight's intensity up (each landed blow); it cools by itself. Off by default; ?music=1 turns it on.
const MUSIC_OFF = new URLSearchParams(location.search).get('music') !== '1';   // off unless asked for
let mus = null;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
// D minor, with the flat second for a darker edge; chord roots move i - VI - iv - V
const PROG = [[38, [50, 53, 57, 62]], [34, [50, 53, 58, 62]], [31, [50, 55, 58, 62]], [33, [49, 52, 57, 61]]];
const OST = [62, 63, 62, 60, 62, 65, 63, 62];   // the ostinato over each chord, transposed by its root
function musicInit() {
  if (mus || !ensure() || MUSIC_OFF) return mus;
  const out = ctx.createGain(); out.gain.value = 0; out.connect(master);
  // a long, dark reverb: decaying noise as an impulse response
  const rv = ctx.createConvolver(), L = ctx.sampleRate * 3.2, ir = ctx.createBuffer(2, L, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < L; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / L) ** 2.6; }
  rv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.55; rv.connect(wet); wet.connect(out);
  const bus = (g) => { const n = ctx.createGain(); n.gain.value = g; n.connect(out); n.connect(rv); return n; };
  const pad = bus(0.0), drone = bus(0.0), drums = bus(0.0), strings = bus(0.0), wind = bus(0.0);
  // drone: two detuned saws an octave apart through a slowly breathing low-pass
  const dF = ctx.createBiquadFilter(); dF.type = 'lowpass'; dF.frequency.value = 160; dF.Q.value = 4; dF.connect(drone);
  const dOsc = [0, 7, -5].map((det, i) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(26 + (i === 2 ? 12 : 0)); o.detune.value = det; const g = ctx.createGain(); g.gain.value = i === 2 ? 0.12 : 0.22; o.connect(g); g.connect(dF); o.start(); return o; });
  const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.05; lfoG.gain.value = 90; lfo.connect(lfoG); lfoG.connect(dF.frequency); lfo.start();
  // wind: noise through a wandering band-pass
  const wsrc = ctx.createBufferSource(); wsrc.buffer = noiseBuf; wsrc.loop = true;
  const wF = ctx.createBiquadFilter(); wF.type = 'bandpass'; wF.frequency.value = 420; wF.Q.value = 0.7; wsrc.connect(wF); wF.connect(wind); wsrc.start();
  const wl = ctx.createOscillator(), wlG = ctx.createGain(); wl.frequency.value = 0.09; wlG.gain.value = 260; wl.connect(wlG); wlG.connect(wF.frequency); wl.start();
  mus = { out, pad, drone, drums, strings, wind, dOsc, mode: 'off', heat: 0, beat: 0, next: 0, bar: 0, chord: 0, bpm: 84 };
  setInterval(musicTick, 60);
  return mus;
}
const ramp = (param, v, t = 1.5) => { const n = ctx.currentTime; param.cancelScheduledValues(n); param.setValueAtTime(param.value, n); param.linearRampToValueAtTime(v, n + t); };
// one choir voice: a few slightly detuned triangles with vibrato, swelling and fading over a bar
function choir(note, t, dur, vol) {
  for (const det of [-9, 0, 8]) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = midi(note); o.detune.value = det;
    const v = ctx.createOscillator(), vg = ctx.createGain(); v.frequency.value = 4.6 + Math.random(); vg.gain.value = 5; v.connect(vg); vg.connect(o.detune);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1300;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.4); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(mus.pad); o.start(t); v.start(t); o.stop(t + dur + 0.05); v.stop(t + dur + 0.05);
  }
}
// a war drum: a falling sine body, a skin slap of noise; big ones are deeper and longer
function drum(t, vol, big = false) {
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(big ? 95 : 140, t); o.frequency.exponentialRampToValueAtTime(big ? 38 : 55, t + (big ? 0.5 : 0.25));
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.9 : 0.4));
  o.connect(g); g.connect(mus.drums); o.start(t); o.stop(t + 1);
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = big ? 600 : 1400;
  const ng = ctx.createGain(); ng.gain.setValueAtTime(vol * 0.5, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  n.connect(f); f.connect(ng); ng.connect(mus.drums); n.start(t); n.stop(t + 0.15);
}
// a bowed string stab: two detuned saws through a filter that opens with the heat
function bow(note, t, dur, vol) {
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700 + mus.heat * 1600; f.Q.value = 2;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const det of [-6, 6]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midi(note); o.detune.value = det; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  f.connect(g); g.connect(mus.strings);
}
function musicTick() {
  if (!mus || ctx.state !== 'running') return;
  const now = ctx.currentTime; if (mus.next < now) mus.next = now + 0.05;
  mus.heat = Math.max(mus.mode === 'fight' ? 0.25 : 0, mus.heat - 0.004);
  const spb = 60 / mus.bpm / 2;   // eighth notes
  while (mus.next < now + 0.25) {
    const t = mus.next, s = mus.beat % 16, [root, ch] = PROG[mus.chord], m = mus.mode, h = mus.heat;
    if (s === 0) {   // a new bar: the pad changes chord, the drone follows the root
      if (m !== 'off') for (const n of ch) choir(n + (m === 'finale' ? 12 : 0), t, spb * 16 * 1.1, m === 'fight' ? 0.035 : 0.05);
      for (const [i, o] of mus.dOsc.entries()) o.frequency.setTargetAtTime(midi(root - 12 + (i === 2 ? 12 : 0)), t, 0.4);
    }
    if (m === 'fight' || m === 'build') {
      // drums: a heavy downbeat, then fills that thicken with the heat
      if (s === 0 || s === 8) drum(t, 0.9, true);
      else if ((s === 6 || s === 14) && h > 0.2) drum(t, 0.55);
      else if ((s % 2 === 1) && h > 0.6 && Math.random() < h - 0.4) drum(t, 0.3);
      else if (m === 'build' && s % 4 === 0) drum(t, 0.4);
    }
    if (m === 'fight' && h > 0.35) bow(OST[s % 8] + (root - 38) - 12, t, spb * 0.9, 0.05 + h * 0.06);
    mus.next += spb; mus.beat++;
    if (mus.beat % 16 === 0) { mus.bar++; if (mus.bar % 2 === 0) mus.chord = (mus.chord + 1) % PROG.length; }
  }
}
export const music = {
  mode(m) {
    if (!musicInit() || m === mus.mode) return; mus.mode = m;
    const lv = { off: [0, 0, 0, 0, 0], calm: [0.9, 0.5, 0, 0, 0.35], build: [0.8, 0.7, 0.8, 0, 0.3], fight: [0.6, 0.6, 1, 1, 0.25], finale: [1.1, 0.7, 0, 0, 0.2] }[m] ?? [0, 0, 0, 0, 0];
    ramp(mus.out.gain, m === 'off' ? 0 : 0.42, 2); ramp(mus.pad.gain, lv[0]); ramp(mus.drone.gain, lv[1]); ramp(mus.drums.gain, lv[2], 0.8); ramp(mus.strings.gain, lv[3]); ramp(mus.wind.gain, lv[4], 3);
    if (m === 'fight') mus.heat = Math.max(mus.heat, 0.3);
    if (m === 'finale') { mus.chord = 0; drum(ctx.currentTime + 0.05, 1, true); }
  },
  heat(k) { if (mus) mus.heat = Math.min(1, mus.heat + k); },
  // the killing blow: one huge drum, then the drums drop out for a breath
  stinger() { if (!mus) return; const t = ctx.currentTime + 0.02; drum(t, 1.2, true); drum(t + 0.09, 0.8, true); mus.heat = 0; ramp(mus.drums.gain, 0, 0.2); setTimeout(() => mus.mode === 'fight' && ramp(mus.drums.gain, 1, 2), 2600); },
};
