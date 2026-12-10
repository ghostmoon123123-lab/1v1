// Procedural music + sound effects (WebAudio). Everything is synthesised; no files.
export const BPM = 112;
export const BEAT = 60 / BPM;
export const EIGHTH = BEAT / 2;

const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
// a dreamy progression: Dmaj9 - Bm9 - Gmaj7#11 - Asus
const CHORDS = [[50, 57, 61, 64, 66], [47, 54, 57, 61, 62], [43, 50, 54, 59, 61], [45, 52, 57, 59, 64]];
const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83];

export class Audio {
  constructor() {
    this.ctx = null; this.muted = false; this.started = false;
    this.t0 = performance.now() / 1000; this.offset = 0;
    this.nextStep = 0; this.step = 0; this.intensity = 0;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C();
    } catch (e) { this.ctx = null; return; }
    const ctx = this.ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = 0.42; this.music.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 0.9; this.sfxBus.connect(this.master);
    // echo for bells
    this.delay = ctx.createDelay(1); this.delay.delayTime.value = BEAT * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.38; const dl = ctx.createBiquadFilter(); dl.type = 'lowpass'; dl.frequency.value = 2600;
    this.delay.connect(dl); dl.connect(fb); fb.connect(this.delay); dl.connect(this.music);
    // pad filter
    this.padFilter = ctx.createBiquadFilter(); this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 900; this.padFilter.Q.value = 3;
    this.padGain = ctx.createGain(); this.padGain.gain.value = 0.16;
    this.padFilter.connect(this.padGain); this.padGain.connect(this.music);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13; const lg = ctx.createGain(); lg.gain.value = 500;
    lfo.connect(lg); lg.connect(this.padFilter.frequency); lfo.start();
    // noise
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.offset = ctx.currentTime - this.clockFallback();
    this.nextStep = Math.ceil((ctx.currentTime + 0.05) / EIGHTH) * EIGHTH;
  }
  clockFallback() { return performance.now() / 1000 - this.t0; }
  // the musical clock (seconds) everything rhythmic is judged against
  now() {
    if (this.ctx && this.ctx.state === 'running') return this.ctx.currentTime - (this.ctx.baseLatency || 0) - (this.ctx.outputLatency || 0) * 0.5;
    return this.clockFallback();
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.05); }

  // ---------------------------------------------------------------- music
  update(playing) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    this.padFilter.frequency.setTargetAtTime(700 + this.intensity * 1800, ctx.currentTime, 0.3);
    while (this.nextStep < ctx.currentTime + 0.15) {
      this.scheduleStep(this.nextStep, Math.round(this.nextStep / EIGHTH), playing);
      this.nextStep += EIGHTH;
    }
  }
  scheduleStep(t, n, playing) {
    const bar = Math.floor(n / 8), inBar = n % 8, chord = CHORDS[bar % 4];
    if (inBar === 0) this.pad(t, chord);
    if (!playing) { if (inBar % 4 === 0) this.bell(t, SCALE[(bar * 3 + inBar) % SCALE.length], 0.05); return; }
    if (inBar % 2 === 0) this.kick(t);
    else this.hat(t, 0.06);
    if (inBar === 2 || inBar === 6) this.clap(t);
    const bassPat = [0, 0, 12, 0, 7, 0, 12, 10];
    this.bass(t, chord[0] - 12 + bassPat[inBar]);
    if (Math.random() < 0.28 + this.intensity * 0.3) this.bell(t, SCALE[Math.floor(Math.random() * SCALE.length)], 0.07);
  }
  env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
  osc(type, f, t, dur, peak, dest, a = 0.005) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); o.connect(g); g.connect(dest);
    this.env(g, t, a, peak, dur); o.start(t); o.stop(t + a + dur + 0.05); return o;
  }
  noiseHit(t, dur, peak, type, freq, q, dest, a = 0.002) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    const g = this.ctx.createGain(); s.connect(f); f.connect(g); g.connect(dest);
    this.env(g, t, a, peak, dur); s.start(t, Math.random()); s.stop(t + a + dur + 0.05); return f;
  }
  kick(t) { const o = this.osc('sine', 130, t, 0.28, 0.9, this.music); o.frequency.exponentialRampToValueAtTime(42, t + 0.18); }
  hat(t, v) { this.noiseHit(t, 0.04, v * 1.6, 'highpass', 7500, 0.7, this.music); }
  clap(t) { for (let i = 0; i < 3; i++) this.noiseHit(t + i * 0.012, 0.09, 0.25, 'bandpass', 1400, 1.2, this.music); }
  bass(t, n) {
    const o = this.osc('triangle', NOTE(n), t, EIGHTH * 0.8, 0.22, this.music, 0.01);
    o.frequency.setValueAtTime(NOTE(n) * 1.01, t); o.frequency.exponentialRampToValueAtTime(NOTE(n), t + 0.08);
  }
  bell(t, n, v) {
    const g = this.ctx.createGain(); g.connect(this.music); g.connect(this.delay); g.gain.value = 1;
    this.osc('sine', NOTE(n), t, 0.7, v, g, 0.004);
    this.osc('sine', NOTE(n) * 2.01, t, 0.3, v * 0.3, g, 0.004);
  }
  pad(t, chord) {
    const dur = BEAT * 4;
    for (const n of chord) for (const det of [-7, 7]) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = NOTE(n); o.detune.value = det;
      o.connect(g); g.connect(this.padFilter);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.06, t + 0.6); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
      o.start(t); o.stop(t + dur + 0.5);
    }
  }

  // ---------------------------------------------------------------- sfx
  play(name, k = 1) {
    const ctx = this.ctx; if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.005, B = this.sfxBus, r = 0.9 + Math.random() * 0.2;
    switch (name) {
      case 'slap': {
        this.noiseHit(t, 0.07 + k * 0.05, 0.9, 'bandpass', 2400 * r, 0.9, B);
        this.noiseHit(t, 0.03, 0.6, 'highpass', 5000, 0.5, B);
        const o = this.osc('sine', 220 * r, t, 0.12 + k * 0.1, 0.5 + k * 0.3, B); o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
        if (k > 0.8) { const o2 = this.osc('square', 90, t, 0.25, 0.15, B); o2.frequency.exponentialRampToValueAtTime(40, t + 0.25); }
        break;
      }
      case 'block': {
        this.noiseHit(t, 0.08, 0.5, 'lowpass', 900, 1, B);
        this.osc('square', 330 * r, t, 0.05, 0.12, B);
        break;
      }
      case 'parry': {
        for (const [f, v] of [[1320, 0.3], [1980, 0.18], [2640, 0.1]]) this.osc('sine', f, t, 0.9, v, B, 0.002);
        const o = this.osc('triangle', 660, t, 0.4, 0.2, B); o.frequency.exponentialRampToValueAtTime(1320, t + 0.2);
        break;
      }
      case 'guardbreak': {
        this.noiseHit(t, 0.35, 0.7, 'highpass', 3000, 0.5, B);
        const o = this.osc('sawtooth', 600, t, 0.4, 0.25, B); o.frequency.exponentialRampToValueAtTime(80, t + 0.4);
        break;
      }
      case 'whoosh': {
        const f = this.noiseHit(t, 0.12, 0.22 * k, 'bandpass', 500, 2, B, 0.03);
        f.frequency.exponentialRampToValueAtTime(2500, t + 0.14);
        break;
      }
      case 'dash': {
        const f = this.noiseHit(t, 0.16, 0.3, 'bandpass', 1800, 1.5, B, 0.01);
        f.frequency.exponentialRampToValueAtTime(400, t + 0.16);
        break;
      }
      case 'jump': { const o = this.osc('sine', 280, t, 0.14, 0.25, B); o.frequency.exponentialRampToValueAtTime(620, t + 0.1); break; }
      case 'jump2': { const o = this.osc('sine', 420, t, 0.16, 0.22, B); o.frequency.exponentialRampToValueAtTime(900, t + 0.12); break; }
      case 'thud': this.noiseHit(t, 0.15, 0.6, 'lowpass', 400, 1, B); break;
      case 'tech': this.osc('square', 880, t, 0.05, 0.15, B); this.osc('square', 1320, t + 0.05, 0.05, 0.12, B); break;
      case 'feint': this.osc('triangle', 500, t, 0.1, 0.18, B).frequency.exponentialRampToValueAtTime(250, t + 0.1); break;
      case 'full': { const o = this.osc('sine', 600, t, 0.3, 0.25, B); o.frequency.exponentialRampToValueAtTime(1500, t + 0.2); break; }
      case 'phase': {
        const o = this.osc('sine', 200, t, 1.1, 0.35, B, 0.3); o.frequency.exponentialRampToValueAtTime(800, t + 1.0);
        const o2 = this.osc('sine', 303, t, 1.1, 0.2, B, 0.3); o2.frequency.exponentialRampToValueAtTime(1200, t + 1.0);
        break;
      }
      case 'astral': {
        for (const n of [62, 66, 69, 73, 76, 81]) { const o = this.osc('sine', NOTE(n), t, 1.4, 0.09, B, 0.25); o.detune.value = (Math.random() - 0.5) * 20; }
        const o = this.osc('sawtooth', 55, t, 1.0, 0.2, B, 0.2);
        break;
      }
      case 'ringout': { const o = this.osc('sine', 1400, t, 1.3, 0.35, B, 0.01); o.frequency.exponentialRampToValueAtTime(120, t + 1.2); break; }
      case 'ko': {
        for (const [f, v] of [[98, 0.5], [147, 0.3], [196, 0.25], [311, 0.12]]) this.osc('sine', f, t, 2.2, v, B, 0.005);
        this.noiseHit(t, 0.4, 0.6, 'lowpass', 1200, 1, B);
        break;
      }
      case 'count': this.osc('sine', k > 1 ? 1320 : 880, t, 0.25, 0.3, B); break;
      case 'ui': this.osc('sine', 990, t, 0.06, 0.15, B); break;
    }
  }
}
