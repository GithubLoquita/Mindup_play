let ctx: AudioContext | null = null;
let muted = false;

function getCtx(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  if (!ctx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    ctx = new AudioCtx();
  }
  if (ctx.state === 'suspended') {
    void ctx.resume();
  }
  return ctx;
}

export function setSoundMuted(val: boolean) {
  muted = val;
}

export function isSoundMuted(): boolean {
  return muted;
}

function playTone(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.08, delay = 0) {
  const c = getCtx();
  if (!c) return;
  const now = c.currentTime + delay;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(c.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function sfxCorrect() {
  playTone(587.33, 0.11, 'triangle', 0.08, 0);
  playTone(880, 0.16, 'triangle', 0.08, 0.07);
}

export function sfxWrong() {
  playTone(210, 0.18, 'sawtooth', 0.05, 0);
  playTone(165, 0.22, 'sawtooth', 0.05, 0.06);
}

export function sfxTap() {
  playTone(520, 0.05, 'sine', 0.05, 0);
}

export function sfxVictory() {
  playTone(523.25, 0.14, 'triangle', 0.09, 0);
  playTone(659.25, 0.14, 'triangle', 0.09, 0.09);
  playTone(783.99, 0.16, 'triangle', 0.09, 0.18);
  playTone(1046.5, 0.28, 'triangle', 0.1, 0.27);
}
