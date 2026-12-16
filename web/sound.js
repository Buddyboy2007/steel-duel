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

// the arena's space: every effect sends some of itself to one shared reverb, so blows ring out across the stone
// (the reference fights tail off over 0.3-0.6 s to -20 dB; the dry synth used to stop dead in 0.1-0.2 s)
let verb = null;
function build(c, out) {
  master = c.createGain(); master.gain.value = muted ? 0 : gainOn;
  const limiter = c.createDynamicsCompressor();
  limiter.threshold.value = -15; limiter.knee.value = 12; limiter.ratio.value = 5; limiter.attack.value = .004; limiter.release.value = .22;
  meter = c.createAnalyser(); meter.fftSize = 512;
  master.connect(limiter); limiter.connect(meter); meter.connect(out);
  noiseBuf = c.createBuffer(1, c.sampleRate * .5, c.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // impulse response: 1.6 s of decaying noise, darkened by a one-pole low-pass so the tail is stone, not tin
  const L = Math.floor(c.sampleRate * 1.6), ir = c.createBuffer(2, L, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const v = ir.getChannelData(ch); let y = 0; for (let i = 0; i < L; i++) { y += ((Math.random() * 2 - 1) - y) * 0.22; v[i] = y * (1 - i / L) ** 3.2 * (i < c.sampleRate * .012 ? i / (c.sampleRate * .012) : 1); } }
  const cv = c.createConvolver(); cv.buffer = ir; verb = c.createGain(); verb.gain.value = 0.9; verb.connect(cv); cv.connect(master);
}
function ensure() {
  if (ctx && ctx.state !== 'closed') return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC(); build(ctx, ctx.destination);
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
let offline = false;
function ready(){
  if(offline)return true;
  const a=ensure();
  if(!a||muted)return false;
  if(a.state==='running')return true;
  resumeSound();return false;
}

const out = (g, send) => { g.connect(master); if (send && verb) { const w = ctx.createGain(); w.gain.value = send; g.connect(w); w.connect(verb); } };
const jit = (x, k = 0.06) => x * (1 + (Math.random() * 2 - 1) * k);
// noise burst through a band-pass filter: the body of a strike, a clang, a scrape
function burst({ dur = 0.12, freq = 1200, q = 1, vol = 0.5, attack = 0.002, sweep = 0, at = 0, send = 0, drive = 0 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = jit(1, .08);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t);
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let head = f;
  if (drive) { const ws = ctx.createWaveShaper(), n = 512, cv = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; cv[i] = Math.tanh(x * (1 + drive * 6)); } ws.curve = cv; f.connect(ws); head = ws; }
  src.connect(f); head.connect(g); out(g, send); src.start(t); src.stop(t + dur + 0.02);
}
// a tone that falls in pitch: a thud, a low hit, a gong
function tone({ f0 = 180, f1 = 60, dur = 0.25, vol = 0.4, type = 'sine', at = 0, send = 0, attack = 0 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain();
  if (attack) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); } else g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); out(g, send); o.start(t); o.stop(t + dur + 0.02);
}
// struck metal: inharmonic partials (the ratios of a thick bar), each dying at its own rate, high ones first
const BAR = [1, 2.76, 5.40, 8.93, 13.34];
function metal({ base = 600, vol = 0.2, decay = 0.6, at = 0, send = 0.5, ratios = BAR, bright = 1 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at, b = jit(base, .05);
  ratios.forEach((r, i) => {
    const f = b * r; if (f > 11000) return;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = (Math.random() * 2 - 1) * 8;
    const g = ctx.createGain(), v = vol * bright ** i / (1 + i * .55), d = decay / (1 + i * .7);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + .0015); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); out(g, send); o.start(t); o.stop(t + d + .02);
  });
}
// the first few milliseconds of any blow: a hard click the ear reads as contact
const crack = (vol = .5, at = 0, freq = 3800) => burst({ dur: .014, freq, q: .7, vol, attack: .0006, at, send: .25 });
// mail and plates jingling as a body is thrown about: a scatter of tiny metal ticks
function clatter(n = 6, span = .25, vol = .06, at = 0) {
  for (let i = 0; i < n; i++) metal({ base: 900 + Math.random() * 1400, vol: vol * (1 - i / n * .5), decay: .07 + Math.random() * .1, at: at + Math.random() * span, send: .3, ratios: [1, 2.76, 5.4], bright: .55 });
}
// air torn by a blade: band-passed noise that rises and falls past the ear; heavier weapons sit lower and last longer
function swish({ mass = 1.5, vol = .2, at = 0 } = {}) {
  if (!ready()) return;
  const k = Math.min(1, Math.max(0, (mass - .5) / 4)), dur = .2 + k * .22, lo = 420 - k * 250, hi = 1500 - k * 800;
  const t = ctx.currentTime + at;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.6 + k;
  f.frequency.setValueAtTime(lo, t); f.frequency.exponentialRampToValueAtTime(hi, t + dur * .55); f.frequency.exponentialRampToValueAtTime(lo * .8, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * .5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); out(g, .3); src.start(t); src.stop(t + dur + .02);
  if (k > .35) tone({ f0: 70 + 40 * k, f1: 45, dur, vol: vol * .9 * k, attack: dur * .45, at, send: .2 });
}

// Recorded effects from web/sfx/ (local only, kept out of the public repo). Each name has a few takes, picked
// at random with a small pitch spread so repeats do not sound canned. If a file is missing (the public site), the
// synthesized effect below plays instead.
const SAMPLES = { kick: 3, hit: 3, block: 2, parry: 1, break: 1, mmapunch: 3, mmaheavy: 3, shot: 10 };
const SPELLS = ['fireball', 'iceball', 'lightning', 'hail', 'aero', 'bio', 'quake', 'holy', 'meteor', 'drain', 'blizzard', 'eruption', 'mend'];
const buffers = {};
const cuePlays = { ref_slash: 0, ref_magic: 0 };
const BRIGHT_SPELLS = new Set(['lightning', 'iceball', 'hail', 'blizzard', 'holy', 'aero']);
// Provide read-only local diagnostics for checking an isolated game window.
export const recordedCueStatus = () => Object.fromEntries(Object.keys(cuePlays)
  .map((key) => [key, { loaded: !!buffers[key]?.length, plays: cuePlays[key] }]));
// Use existing local recorded takes on this PC; keep synthesis elsewhere and whenever a take is absent.
const sfxMode = new URLSearchParams(location.search).get('sfx');
const REC = sfxMode === 'rec' || (sfxMode == null && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
let loading = false;
function loadSamples() {
  if (!REC || loading || !ctx) return; loading = true;
  const audio = ctx;
  const decode = (b) => b && audio.decodeAudioData(b);
  // Begin decoding the featured recordings ahead of the legacy sample bank.
  for (const id of Object.keys(cuePlays)) {
    fetch(new URL(`./sfx/${id}.ogg`, import.meta.url)).then(r => r.ok ? r.arrayBuffer() : null)
      .then(decode).then(b => { if (b) buffers[id] = [b]; }).catch(() => {});
  }
  for (const [name, n] of Object.entries(SAMPLES)) {
    for (let i = 1; i <= n; i++) {
      fetch(new URL(`./sfx/${name}${i}.ogg`, import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : null))
        .then(decode).then((buf) => { if (buf) (buffers[name] ??= []).push(buf); })
        .catch(() => {});
    }
  }
  // one recorded voice per spell: sfx/spell_<id>.ogg
  for (const id of SPELLS) {
    fetch(new URL(`./sfx/spell_${id}.ogg`, import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : null))
      .then(decode).then((buf) => { if (buf) buffers[`spell_${id}`] = [buf]; })
      .catch(() => {});
  }
}
function sample(name, vol = 0.9, spread = 0.06) {
  if (!REC) return false;
  if (!ready()) return true;
  loadSamples();
  const takes = buffers[name];
  if (!takes?.length) return false;
  const src = ctx.createBufferSource(); src.buffer = takes[Math.floor(Math.random() * takes.length)];
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(g); g.connect(master); src.start();
  if (Object.hasOwn(cuePlays, name)) cuePlays[name]++;
  return true;
}


// a scatter of short dry snaps: fire spitting, lightning arcing, ice cracking
function crackle(n = 10, span = .3, freq = 3000, vol = .12, at = 0) {
  for (let i = 0; i < n; i++) burst({ dur: .008 + Math.random() * .02, freq: jit(freq, .35), q: 1.5, vol: vol * (.4 + Math.random() * .6), attack: .0008, at: at + Math.random() ** 1.6 * span, send: .35 });
}
// a low roar of flame: noise through a low-pass that opens and closes, saturated so it sounds thick
function roar({ dur = 1, vol = .35, at = 0, top = 900 } = {}) {
  if (!ready()) return;
  const t = ctx.currentTime + at, src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .9;
  f.frequency.setValueAtTime(140, t); f.frequency.exponentialRampToValueAtTime(top, t + dur * .25); f.frequency.exponentialRampToValueAtTime(120, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * .18); g.gain.exponentialRampToValueAtTime(.0001, t + dur);
  src.connect(f); f.connect(g); out(g, .6); src.start(t); src.stop(t + dur + .02);
}

// the effects the match actually makes
export const sfx = {
  meleeImpact({ power, form, surface, glance, parry, heavy }) {
    if (!ready()) return;
    const metalSurface = ['armor', 'weapon', 'metal', 'gem'].includes(surface);
    const cutting = form === 'edge' || form === 'lash';
    const sharp = parry ? 1.32 : glance ? .78 : 1;
    const weight = (.45 + .55 * power) * (glance ? .63 : 1);
    const attackFreq = metalSurface ? 4600 : surface === 'wood' ? 2400 : cutting ? 3200 : 1900;
    crack(.67 * weight, 0, attackFreq * sharp);
    if (metalSurface) {
      const pitch = surface === 'gem' ? 930 : surface === 'weapon' ? 650 : 420;
      metal({ base: pitch * sharp, vol: (.14 + .15 * power) * weight, decay: glance ? .38 : .58 + .26 * power, send: .38, bright: .86 });
      burst({ dur: .074 + power * .07, freq: 2700, q: .85, vol: .22 * weight, sweep: .46, send: .27 });
    } else {
      const middle = surface === 'wood' ? 360 : cutting ? 930 : 510;
      burst({ dur: .115 + power * .11, freq: middle, q: .84, vol: .59 * weight, sweep: .53, drive: .48, send: .34 });
    }
    if (!glance && !parry) {
      tone({ f0: (cutting ? 173 : 138) - 29 * power, f1: 65 - 24 * power,
        dur: .16 + .30 * power, vol: (metalSurface ? .44 : .58) * weight, send: .27 });
      if (heavy) {
        burst({ dur: .29, freq: 205, q: .66, vol: .37 * weight, sweep: .55, attack: .012, at: .006, send: .46 });
        clatter(4, .14, .039 * weight, .035);
      }
    }
    if (form === 'chain') clatter(3, .12, .065 * weight, .024);
  },
  weaponRelease(weapon, action) {
    const category = weapon?.category;
    if (category === 'whip') {
      const chain = weapon.id === 'chainwhip';
      const span = action.lashMotion === 'lashFlick' ? .032 : action.lashMotion === 'lashReach' ? .09 : .061;
      swish({ mass: chain ? 1.2 : .55, vol: chain ? .24 : .19 });
      burst({ dur: .04, freq: chain ? 2900 : 5200, q: .72, vol: .35, attack: .001, at: span, send: .19 });
      if (chain) clatter(4, .14, .068, .026);
    } else if (action.style === 'thrust') {
      burst({ dur: .14, freq: 1560, q: .85, vol: .26, sweep: .58, attack: .015, send: .28 });
    } else if ((weapon?.mass ?? 0) >= 2.5) {
      swish({ mass: weapon.mass, vol: .34 });
      burst({ dur: .22, freq: 395, q: .66, vol: .25, sweep: .75, attack: .026, send: .24 });
    } else this.swing(weapon?.mass ?? 1.5);
  },
  // a kick, punch or shield bash landing on the body
  kick() {
    if (sample('kick', 0.85)) return;
    crack(.3, 0, 2000);
    tone({ f0: jit(145), f1: 60, dur: .22, vol: .62, send: .45 });   // a boot or a shield rim into a chest
    burst({ dur: .08, freq: jit(320), q: .9, vol: .42, sweep: .6, drive: .3, send: .3 });
    clatter(3, .12, .03, .01);
  },
  // MMA: a bare-fist punch landing, and the heavy ones (kicks, grapples, throws, the choke going on)
  mmaPunch() { if (!sample('mmapunch', 0.9, 0.08)) this.kick(); },
  mmaHeavy() { if (!sample('mmaheavy', 0.95, 0.05)) this.kick(); },
  // steel meeting steel: a weapon blocked on a weapon
  weaponClash() { if (!sample('hit', 0.8, 0.1)) this.clang(); },
  // a blow on a raised shield
  shieldBlock(material = 'wood') {
    if (!sample('block', 0.9)) this.block();
    // The impact transient stays shared, while the facing supplies its own short resonance.
    if (['bronze', 'iron', 'gold', 'steel', 'stormsteel', 'mithril', 'netherite'].includes(material))
      metal({ base: jit(material === 'netherite' ? 340 : 510, .08), vol: .10, decay: .55, send: .35, bright: .8 });
    else if (['emerald', 'sapphire', 'ruby', 'diamond'].includes(material))
      metal({ base: jit(1050, .08), vol: .07, decay: .7, send: .4, bright: 1 });
  },
  // a parry, or a counter-strike landing off a block
  parry() {
    if (sample('parry', 0.95, 0.04)) return;
    crack(.6, 0, 5200);
    metal({ base: jit(820, .08), vol: .2, decay: 1.2, send: .4, bright: .95 });   // the long bright ring of a clean deflection
    burst({ dur: .32, freq: 6200, q: 2.5, vol: .12, sweep: .5, at: .01, send: .5 });
    tone({ f0: 190, f1: 110, dur: .1, vol: .3, send: .3 });
    metal({ base: jit(560), vol: .05, decay: .45, at: .045, send: .35 });   // the blade it turned aside, bouncing off
  },
  // a shield or armour piece gives way
  shatter() { if (!sample('break', 1, 0.03)) this.break(); },
  slashContact(damage, counter = false) {
    // The recorded transient leads rather than competing with a louder full-strength hit.
    if (sample('ref_slash', Math.min(1.15, .92 + (damage || 0) * .009), .035)) {
      if (counter) metal({ base: 780, vol: .07, decay: .52, at: .038, send: .32 });
      else if (damage >= 14) tone({ f0: 101, f1: 42, dur: .24, vol: .14, at: .032, send: .3 });
      return;
    }
    this.hit(damage);
  },
  // a strike that lands. Modelled on the measured shape of the reference fights' blows: a click under 15 ms, a body
  // centred near 100-150 Hz, a wet mid crunch, armour rattling, and a stone-room tail. Harder blows: lower and longer.
  hit(damage = 10) {
    if (sample('hit', Math.min(1, 0.55 + (damage || 10) / 40), 0.08)) return;
    const k = Math.min(1.6, Math.max(.35, (damage || 10) / 14));
    crack(.45 + .2 * k);
    tone({ f0: jit(175), f1: 70, dur: .2 + .1 * k, vol: .5 + .15 * k, send: .55 });
    burst({ dur: .07 + .05 * k, freq: jit(1150), q: 1.1, vol: .38 + .1 * k, sweep: .55, drive: .6, send: .3 });
    burst({ dur: .3, freq: 380, q: .8, vol: .14 * k, sweep: .6, at: .008, send: .6 });
    clatter(3 + Math.round(k * 2), .16, .035 * k, .01);
    if (k >= 1) tone({ f0: 125, f1: 48, dur: .45 + .15 * k, vol: Math.min(.55, .2 + .18 * k), send: .6 });
  },
  thunder() {
    // Original layered thunder: sharp discharge, audible low mids and a rolling stone-room tail.
    crack(.56, 0, 5900);
    burst({dur:.19,freq:2800,q:.58,vol:.43,sweep:.16,send:.25});
    tone({f0:126,f1:43,dur:.66,vol:.42,send:.38});
    burst({dur:.45,freq:250,q:.65,vol:.23,sweep:.52,attack:.033,at:.045,send:.54});
    tone({f0:77,f1:32,dur:.85,vol:.20,attack:.08,at:.14,send:.42});
  },
  groundSlam(power = 1) {
    const k = Math.min(1, Math.max(.2, power));
    tone({ f0: 88, f1: 32, dur: .55, vol: .44 * k });
    tone({ f0: 145, f1: 48, dur: .24, vol: .17 * k, type: 'triangle' });
    burst({ dur:.45, freq:220, q:.8, vol:.23*k, sweep:.35 });
    burst({ dur:.48, freq:1500, q:1.2, vol:.14*k, sweep:.42, attack:.04 });
  },
  // steel on steel: a bright ring
  clang(vol = 0.35) {
    crack(vol * 1.4, 0, 4500);
    metal({ base: jit(540, .1), vol: vol * .5, decay: .8, send: .35, bright: .9 });
    tone({ f0: 160, f1: 95, dur: .12, vol: vol * .7, send: .3 });
    burst({ dur: .26, freq: 5200, q: 3, vol: vol * .28, sweep: .55, at: .006, send: .4 });   // the edges grinding apart
  },
  // a blow on a raised shield: a flat knock plus a scrape
  block() {
    crack(.35, 0, 2600);
    tone({ f0: jit(135), f1: 68, dur: .26, vol: .62, type: 'triangle', send: .5 });   // the boards of the shield
    burst({ dur: .09, freq: jit(480), q: 1.6, vol: .48, sweep: .7, drive: .4, send: .35 });
    metal({ base: jit(310), vol: .1, decay: .4, send: .5, ratios: [1, 2.4, 4.1], bright: .7 });   // the iron rim
    clatter(2, .1, .03, .02);
  },
  // a swing or a shove through the air
  whoosh(speed = 1) { swish({ mass: 3 / Math.max(.5, speed), vol: .2 }); },
  // a weapon coming round on its release: the heavier it is, the deeper and longer the rush of air
  lashSwing() {
    swish({ mass: .55, vol: .18 });
    burst({ dur: .032, freq: 3400, q: .75, vol: .34, attack: .001, at: .055, send: .18 });
  },
  swing(mass = 1.5) { swish({ mass, vol: .24 + Math.min(.1, mass * .02) }); },
  // a body hits the sand
  knockdown() {
    tone({ f0: 105, f1: 38, dur: .45, vol: .6, send: .45 });
    burst({ dur: .28, freq: 280, q: .7, vol: .42, sweep: .6, send: .4 });
    clatter(7, .32, .03, .02);   // the armour landing a beat after the body
    tone({ f0: 80, f1: 40, dur: .25, vol: .16, at: .17, send: .4 });   // and the second bounce
  },
  // a shield or armour gives way
  break() {
    crack(.6, 0, 3000);
    burst({ dur: .4, freq: 1800, q: 1.2, vol: .42, sweep: .25, drive: .8, send: .45 });
    metal({ base: jit(700), vol: .16, decay: .5, send: .6 });
    clatter(10, .45, .055, .04);
  },
  // a ranged shot leaving: each kind its own sound
  shot(kind) {
    if (SPELLS.includes(kind)) {
      // The bright capture suits cold/electric casts; fire, quake, and the others keep their own distinct voice.
      if (BRIGHT_SPELLS.has(kind) && sample('ref_magic', 1.03, .025)) {
        sample(`spell_${kind}`, .24, .04);
        return;
      }
      if (sample(`spell_${kind}`, .9, .04)) return;
      if (sample('ref_magic', .76, .035)) return;   // also cover casts without a recorded named spell
    }   // the spell's own recorded voice
    if (!SPELLS.includes(kind) && sample('shot', 0.8, 0.07)) return;   // recorded launch takes for bow, crossbow and revolver
    kind = SPELL_SOUND[kind] ?? kind;
    switch (kind) {
      // the reference fights' spells sit low and long (fire: 80% of the energy under 500 Hz, a roar that rolls on);
      // lightning is the bright one, spread across the whole range; ice is mid-range with a glassy shimmer on top
      case 'fireball': roar({ dur: .7, vol: .36, top: 1100 }); tone({ f0: 70, f1: 45, dur: .6, vol: .3, attack: .12, send: .4 }); crackle(8, .5, 2600, .08, .05); break;
      case 'iceball': metal({ base: jit(1700), vol: .18, decay: .5, send: .7, ratios: [1, 1.5, 2.76, 4.2] }); burst({ dur: .4, freq: 5200, q: 2, vol: .3, sweep: .6, attack: .05, send: .5 }); tone({ f0: 220, f1: 120, dur: .3, vol: .2, attack: .06, send: .4 }); crackle(6, .3, 6000, .14); break;
      case 'lightning': crackle(14, .14, 5000, .22); tone({ f0: 120, f1: 95, dur: .16, vol: .14, type: 'sawtooth', send: .3 }); burst({ dur: .5, freq: 2400, q: .5, vol: .3, sweep: .35, at: .02, send: .6 }); break;
      case 'arrow': tone({ f0: 330, f1: 260, dur: 0.18, vol: 0.2, type: 'triangle' }); burst({ dur: 0.12, freq: 1600, q: 1, vol: 0.12, sweep: 2 }); break;
      case 'crossbow': burst({ dur: 0.07, freq: 900, q: 1.5, vol: 0.5 }); tone({ f0: 200, f1: 90, dur: 0.12, vol: 0.3, type: 'square' }); break;
      case 'revolver': burst({ dur: 0.05, freq: 2500, q: 0.4, vol: 0.9 }); burst({ dur: 0.5, freq: 220, q: 0.5, vol: 0.6, sweep: 0.4 }); tone({ f0: 120, f1: 40, dur: 0.3, vol: 0.4 }); break;
      default: this.whoosh(1.4);
    }
  },
  // a shot landing on flesh or armour
  shotHit(kind) {
    kind = SPELL_SOUND[kind] ?? kind;
    if (kind === 'fireball') {   // an explosion: a hard crack, a chest-deep thump, then the fireball's roar rolling out
      crack(.6, 0, 2400); tone({ f0: 95, f1: 28, dur: 1.1, vol: .7, send: .7 }); roar({ dur: 1.6, vol: .48, top: 1600 });
      burst({ dur: .35, freq: 420, q: .7, vol: .4, sweep: .4, drive: .9, send: .6 }); crackle(16, 1.2, 2200, .09, .08);
    } else if (kind === 'iceball') {   // ice bursting: a thud, a glassy shatter, splinters tinkling down after
      crack(.5, 0, 6000); tone({ f0: 150, f1: 60, dur: .3, vol: .4, send: .5 }); burst({ dur: .3, freq: 3400, q: 1, vol: .35, sweep: .5, drive: .5, send: .6 });
      for (let i = 0; i < 9; i++) metal({ base: 1800 + Math.random() * 2600, vol: .05, decay: .25 + Math.random() * .3, at: .03 + Math.random() ** 1.5 * .7, send: .6, ratios: [1, 2.3, 3.9], bright: .6 });
    } else if (kind === 'lightning') {   // the strike: a split-second tearing crack, then the thunder rolling through the arena
      crack(.7, 0, 5000); crackle(22, .1, 4500, .45); burst({ dur: .3, freq: 2400, q: .35, vol: .7, sweep: .35, drive: .8, send: .6 });
      tone({ f0: 100, f1: 30, dur: 1.2, vol: .28, at: .06, attack: .05, send: .8 }); burst({ dur: 1.3, freq: 170, q: .5, vol: .22, sweep: .45, attack: .1, at: .08, send: .8 });
    }
    else this.hit(10);
  },
  // a shot swatted back the way it came
  reflect() { this.clang(0.5); burst({ dur: 0.2, freq: 800, q: 0.8, vol: 0.25, sweep: 3, attack: 0.02 }); },
  // the final blow: a low gong
  // the final blow: a body slam that fills the arena, a deep iron toll under it, and a long dark tail
  ko() {
    crack(.7, 0, 2800);
    tone({ f0: 110, f1: 32, dur: 1.3, vol: .75, send: .6 });
    burst({ dur: .5, freq: 340, q: .6, vol: .4, sweep: .4, drive: .5, send: .7 });
    metal({ base: 96, vol: .14, decay: 2.6, send: .5, ratios: [1, 2.0, 2.76, 4.07], bright: .8 });
    burst({ dur: 1.6, freq: 160, q: .4, vol: .2, sweep: .3, attack: .05, send: .5 });
    clatter(8, .5, .03, .12);
    music.stinger();
  },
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
  const out = ctx.createGain(), duck = ctx.createGain(); out.gain.value = 0;
  out.connect(duck); duck.connect(master);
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
  mus = { out, duck, pad, drone, drums, strings, wind, dOsc, mode: 'off', heat: 0, beat: 0, next: 0, bar: 0, chord: 0, bpm: 84 };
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
  duck(power) {
    if (!mus || power < .52 || ctx.state !== 'running') return;
    const t = ctx.currentTime, gain = mus.duck.gain;
    if (typeof gain.cancelAndHoldAtTime === 'function') gain.cancelAndHoldAtTime(t);
    else gain.cancelScheduledValues(t);
    gain.linearRampToValueAtTime(1 - power * .42, t + .008);
    gain.linearRampToValueAtTime(1, t + .24);
  },
  // the killing blow: one huge drum, then the drums drop out for a breath
  stinger() { if (!mus) return; const t = ctx.currentTime + 0.02; drum(t, 1.2, true); drum(t + 0.09, 0.8, true); mus.heat = 0; ramp(mus.drums.gain, 0, 0.2); setTimeout(() => mus.mode === 'fight' && ramp(mus.drums.gain, 1, 2), 2600); },
};

// Render one effect to samples without a live context (used by tools/audio/render-sfx.mjs to measure the synth
// against the reference blows). Returns the mono samples and the sample rate.
export async function renderSfx(name, args = [], secs = 2, rate = 44100) {
  const keep = { ctx, master, meter, noiseBuf, verb };
  const off = new OfflineAudioContext(1, Math.ceil(secs * rate), rate);
  ctx = off; build(off, off.destination); master.gain.value = gainOn; offline = true;
  try { sfx[name](...args); } finally { offline = false; }
  const buf = await off.startRendering();
  ({ ctx, master, meter, noiseBuf, verb } = keep);
  return { rate, data: Array.from(buf.getChannelData(0)) };
}
