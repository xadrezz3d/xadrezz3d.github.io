// Efeitos sonoros sintetizados com WebAudio (sem arquivos externos)
let ctx = null, enabled = true;
export function setSoundEnabled(v) { enabled = v; }
export function isSoundEnabled() { return enabled; }
function ac() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function knock(t0, { freq = 180, decay = 0.08, gain = 0.6, noise = 0.5 } = {}) {
  const c = ac();
  const out = c.createGain(); out.gain.value = gain; out.connect(c.destination);
  // ruído filtrado (impacto de madeira)
  const len = Math.floor(c.sampleRate * decay * 1.5);
  const buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource(); src.buffer = buf;
  const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq * 6; bp.Q.value = 1.2;
  const ng = c.createGain(); ng.gain.value = noise;
  src.connect(bp).connect(ng).connect(out); src.start(t0);
  // corpo tonal
  const o = c.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(freq * 1.6, t0); o.frequency.exponentialRampToValueAtTime(freq, t0 + decay);
  const og = c.createGain(); og.gain.setValueAtTime(0.0001, t0); og.gain.exponentialRampToValueAtTime(0.9, t0 + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  o.connect(og).connect(out); o.start(t0); o.stop(t0 + decay + 0.02);
}
function tone(t0, freq, dur, gain = 0.15, type = 'sine') {
  const c = ac();
  const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.05);
}
export function play(kind) {
  if (!enabled) return;
  try {
    const c = ac(), t = c.currentTime + 0.01;
    switch (kind) {
      case 'move': knock(t, { freq: 170, decay: 0.07, gain: 0.55 }); break;
      case 'capture': knock(t, { freq: 230, decay: 0.09, gain: 0.75, noise: 0.9 }); knock(t + 0.045, { freq: 160, decay: 0.06, gain: 0.35 }); break;
      case 'castle': knock(t, { freq: 170, decay: 0.07, gain: 0.5 }); knock(t + 0.11, { freq: 190, decay: 0.07, gain: 0.5 }); break;
      case 'check': knock(t, { freq: 200, decay: 0.07, gain: 0.5 }); tone(t + 0.02, 880, 0.18, 0.08, 'triangle'); tone(t + 0.1, 1175, 0.22, 0.07, 'triangle'); break;
      case 'promote': knock(t, { freq: 180, decay: 0.07, gain: 0.5 }); tone(t + 0.03, 660, 0.15, 0.07); tone(t + 0.1, 990, 0.25, 0.07); break;
      case 'illegal': tone(t, 140, 0.18, 0.12, 'square'); break;
      case 'start': tone(t, 523, 0.18, 0.08); tone(t + 0.12, 784, 0.3, 0.08); break;
      case 'end': tone(t, 523, 0.5, 0.08); tone(t + 0.15, 659, 0.5, 0.07); tone(t + 0.3, 784, 0.8, 0.07); break;
      case 'lowtime': tone(t, 1000, 0.08, 0.06, 'square'); break;
    }
  } catch (e) { /* áudio indisponível */ }
}
