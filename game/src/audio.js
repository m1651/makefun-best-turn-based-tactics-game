// Tiny WebAudio sound effects, synthesised on the fly — no audio files,
// no network. The context is created lazily on the first user gesture so
// browsers do not block it, and every cue is a short oscillator blip with
// a pitch envelope. Muting is a single flag the UI toggles.

let ctx = null;
let muted = false;

export function setMuted(value) {
  muted = value;
}
export function isMuted() {
  return muted;
}

function ensureContext() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function blip(freqFrom, freqTo, seconds, type = 'square', gain = 0.05, delay = 0) {
  const ac = ensureContext();
  if (!ac || muted) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqFrom, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), t0 + seconds);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
  osc.connect(amp).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + seconds + 0.02);
}

/** Named cues used across the game. Unknown names are silently ignored. */
export function playCue(name) {
  if (muted) return;
  switch (name) {
    case 'select': blip(660, 880, 0.07, 'triangle', 0.04); break;
    case 'move': blip(300, 420, 0.1, 'sine', 0.035); break;
    case 'hit': blip(220, 70, 0.16, 'sawtooth', 0.07); break;
    case 'miss': blip(900, 500, 0.12, 'sine', 0.03); break;
    case 'heal': blip(520, 780, 0.18, 'sine', 0.05); blip(780, 1040, 0.2, 'sine', 0.04, 0.1); break;
    case 'ko': blip(400, 60, 0.35, 'square', 0.07); break;
    case 'turn': blip(440, 440, 0.09, 'triangle', 0.05); blip(587, 587, 0.12, 'triangle', 0.05, 0.1); break;
    case 'enemyTurn': blip(330, 262, 0.14, 'triangle', 0.05); blip(262, 196, 0.16, 'triangle', 0.05, 0.12); break;
    case 'win': [523, 659, 784, 1047].forEach((f, i) => blip(f, f, 0.22, 'triangle', 0.06, i * 0.13)); break;
    case 'lose': [392, 330, 262, 196].forEach((f, i) => blip(f, f, 0.26, 'triangle', 0.06, i * 0.16)); break;
    default: break;
  }
}
