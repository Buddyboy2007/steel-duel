// Sound effects, synthesized with WebAudio so there are no asset files to ship or license.
// Every effect is a short noise burst or a decaying tone, shaped by a gain envelope. The context only
// starts after the first click or key press (browsers block audio before a user gesture). M toggles mute.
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

// the effects the match actually makes
export const sfx = {
  // a strike that lands: louder and lower the harder it hits
  hit(damage = 10) {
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
  // the final blow: a low gong
  ko() { tone({ f0: 90, f1: 45, dur: 1.4, vol: 0.5, type: 'triangle' }); burst({ dur: 0.5, freq: 400, q: 0.6, vol: 0.35 }); },
};
