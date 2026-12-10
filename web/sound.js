// Sound effects: recorded takes from web/sfx/ where present, otherwise synthesized with WebAudio.
// Every effect is a short noise burst or a decaying tone, shaped by a gain envelope. The context only
// starts after the first click or key press (browsers block audio before a user gesture). M toggles mute.
// the wider spellbook borrows the nearest of the three spell voices
const SPELL_SOUND = { hail: 'iceball', meteor: 'fireball', holy: 'lightning', quake: 'fireball', drain: 'iceball', bio: 'fireball', aero: 'iceball' };
let ctx = null, master = null, muted = false, noiseBuf = null;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}
const unlock = () => { ensure(); if (ctx?.state === 'suspended') ctx.resume(); };
addEventListener('pointerdown', unlock, { once: false });
addEventListener('keydown', (e) => { unlock(); if (e.key === 'm' || e.key === 'M') toggleMute(); });

export const isMuted = () => muted;
export function toggleMute() { muted = !muted; if (master) master.gain.value = muted ? 0 : 0.55; return muted; }

// noise burst through a band-pass filter: the body of a strike, a clang, a scrape
function burst({ dur = 0.12, freq = 1200, q = 1, vol = 0.5, attack = 0.002, sweep = 0 } = {}) {
  if (!ensure() || muted) return;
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
  if (!ensure() || muted) return;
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
const SPELLS = ['fireball', 'iceball', 'lightning', 'hail', 'aero', 'bio', 'quake', 'holy', 'meteor', 'drain'];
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
  if (!ensure() || muted) return true;
  loadSamples();
  const takes = buffers[name];
  if (!takes?.length) return false;
  const src = ctx.createBufferSource(); src.buffer = takes[Math.floor(Math.random() * takes.length)];
  src.playbackRate.value = 1 + (Math.random() * 2 - 1) * spread;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(g); g.connect(master); src.start();
  return true;
}
addEventListener('pointerdown', () => { ensure(); loadSamples(); }, { once: true });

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
    if (sample('hit', Math.min(1, 0.55 + (damage || 10) / 40), 0.08)) return;
    const k = Math.min(1.6, 0.6 + (damage || 10) / 20);
    burst({ dur: 0.1, freq: 900 * k, q: 1.2, vol: 0.5 });
    tone({ f0: 160 / k, f1: 55, dur: 0.18, vol: 0.25 });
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
  ko() { tone({ f0: 90, f1: 45, dur: 1.4, vol: 0.5, type: 'triangle' }); burst({ dur: 0.5, freq: 400, q: 0.6, vol: 0.35 }); },
};
