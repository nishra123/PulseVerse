// The show timeline + an in-browser synthesizer that plays an original track.
// Everything is derived from the shared server clock, so all fans are in sync.

export const BPM = 128;
export const BEAT = 60 / BPM;
export const BAR = BEAT * 4;
export const STEP = BEAT / 4; // 16th note
export const BARS_PER_LOOP = 96;
export const LOOP = BARS_PER_LOOP * BAR;

// i = instruments: k kick, c clap, h hats, b bass, p pad, a arp, l lead, r riser
export const SECTIONS = [
  { from: 0, to: 8, name: 'Intro', energy: 0.3, i: 'p h' },
  { from: 8, to: 16, name: 'Warm Up', energy: 0.6, i: 'p h k b' },
  { from: 16, to: 32, name: 'Groove', energy: 1, i: 'p h k c b a' },
  { from: 32, to: 40, name: 'Breakdown', energy: 0.4, i: 'p a' },
  { from: 40, to: 48, name: 'Zero Gravity', energy: 0.8, i: 'p h k b a l', float: true, filter: 900 },
  { from: 48, to: 56, name: 'The Rise', energy: 0.6, i: 'p h b a r', riser: true },
  { from: 56, to: 72, name: 'THE DROP', energy: 1.3, i: 'p h k c b a l', drop: true },
  { from: 72, to: 80, name: 'Afterglow', energy: 0.8, i: 'p h k b l' },
  { from: 80, to: 88, name: 'Outro', energy: 0.35, i: 'p a' },
  { from: 88, to: 96, name: 'Intermission', energy: 0.1, i: '', intermission: true },
];

export function showState(t) {
  const songT = ((t % LOOP) + LOOP) % LOOP;
  const beat = songT / BEAT;
  const bar = Math.floor(songT / BAR);
  const section = SECTIONS.find(s => bar >= s.from && bar < s.to);
  const progress = (songT / BAR - section.from) / (section.to - section.from);
  return { songT, beat, bar, section, progress, untilNextShow: LOOP - songT };
}

// ---- Music -------------------------------------------------------------------
const CHORDS = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // Am F C G
const ROOTS = [33, 29, 36, 31];
const ARP = [0, 1, 2, 1, 2, 0, 1, 2, 0, 2, 1, 2, 0, 1, 2, 1];
const _ = null;
const LEAD = [
  [76, _, 74, _, 72, _, 74, _, 76, _, _, 79, _, _, 76, _],
  [77, _, 76, _, 72, _, _, _, 69, _, 72, _, 74, _, _, _],
  [76, _, 74, _, 72, _, 74, _, 76, _, 79, _, 81, _, _, _],
  [79, _, _, 77, _, 76, _, 74, _, _, 71, _, 74, _, _, _],
];
const midi = n => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  constructor(clock) {
    this.clock = clock; // () => show time in seconds
    this.muted = false;
    this.ctx = null;
  }

  start() {
    if (this.ctx) return this.ctx.resume();
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 20000;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.filter.connect(comp).connect(this.master).connect(this.analyser).connect(ctx.destination);

    // reverb send (generated impulse)
    this.verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb.buffer = ir;
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.35;
    this.verbSend.connect(this.verb).connect(this.filter);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    this.anchor();
    this.nextStep = null;
    this.timer = setInterval(() => this.tick(), 25);
  }

  /** map show time -> AudioContext time */
  anchor() { this.offset = this.clock() - this.ctx.currentTime; }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** 0..1 low-frequency energy for visuals */
  energy() {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.freq);
    let s = 0; for (let i = 1; i < 8; i++) s += this.freq[i];
    return s / (7 * 255);
  }

  tick() {
    const ctx = this.ctx;
    // drift correction against the network clock
    const drift = this.clock() - (ctx.currentTime + this.offset);
    if (Math.abs(drift) > 0.04) { this.anchor(); this.nextStep = null; }

    const now = ctx.currentTime + this.offset;
    if (this.nextStep === null || this.nextStep * STEP < now - 0.05) this.nextStep = Math.ceil(now / STEP);
    while (this.nextStep * STEP < now + 0.15) {
      const st = this.nextStep * STEP;
      this.playStep(this.nextStep, st - this.offset);
      this.nextStep++;
    }
  }

  playStep(abs, when) {
    const stepsPerLoop = BARS_PER_LOOP * 16;
    const step = ((abs % stepsPerLoop) + stepsPerLoop) % stepsPerLoop;
    const bar = Math.floor(step / 16), s = step % 16;
    const sec = SECTIONS.find(x => bar >= x.from && bar < x.to);
    const has = k => sec.i.includes(k);
    const ci = bar % 4;

    if (s === 0 && bar === sec.from) this.filter.frequency.setTargetAtTime(sec.filter || 20000, when, 0.3);

    if (has('k') && s % 4 === 0) this.kick(when, bar === sec.from && s === 0 && sec.drop ? 1.6 : 1);
    if (has('c') && (s === 4 || s === 12)) this.clap(when);
    if (has('h')) {
      if (s % 4 === 2) this.hat(when, 0.25);
      else if (sec.energy >= 1 && s % 2 === 1) this.hat(when, 0.08);
    }
    if (has('b') && s % 4 === 2) this.bass(midi(ROOTS[ci]), when, STEP * 1.8);
    if (has('p') && s === 0) this.pad(CHORDS[ci], when, BAR, sec.energy);
    if (has('a')) this.pluck(midi(CHORDS[ci][ARP[s]] + 12), when, sec.name === 'Breakdown' ? 0.06 : 0.09);
    if (has('l') && LEAD[ci][s]) this.lead(midi(LEAD[ci][s]), when, STEP * 1.8);
    if (has('r')) {
      if (bar === sec.from && s === 0) this.riser(when, (sec.to - sec.from) * BAR);
      const barsLeft = sec.to - bar;
      if (barsLeft <= 2 && (barsLeft === 1 || s % 2 === 0)) this.clap(when, 0.3 + (1 - barsLeft / 2) * 0.4);
      else if (barsLeft <= 4 && s % 4 === 0) this.clap(when, 0.25);
    }
    if (sec.drop && bar === sec.from && s === 0) this.crash(when);
  }

  // ---- voices ----
  env(g, when, a, peak, d) {
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(peak, when + a);
    g.gain.exponentialRampToValueAtTime(0.0001, when + a + d);
  }
  kick(when, power = 1) {
    const { ctx } = this, o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(150, when);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
    this.env(g, when, 0.002, 0.9 * power, 0.35 * power);
    o.connect(g).connect(this.filter);
    o.start(when); o.stop(when + 0.6 * power);
  }
  noiseHit(when, type, freq, q, vol, dur, send = 0) {
    const { ctx } = this, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    this.env(g, when, 0.001, vol, dur);
    src.connect(f).connect(g).connect(this.filter);
    if (send) g.connect(this.verbSend);
    src.start(when, Math.random() * 0.5); src.stop(when + dur + 0.05);
    return f;
  }
  clap(when, vol = 0.5) { this.noiseHit(when, 'bandpass', 1400, 1.2, vol, 0.16, 1); }
  hat(when, vol) { this.noiseHit(when, 'highpass', 8000, 0.7, vol, 0.04); }
  crash(when) { this.noiseHit(when, 'highpass', 4000, 0.5, 0.5, 2.2, 1); }
  bass(freq, when, dur) {
    const { ctx } = this, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, when); f.frequency.exponentialRampToValueAtTime(180, when + dur); f.Q.value = 6;
    this.env(g, when, 0.005, 0.45, dur);
    o.connect(f).connect(g).connect(this.filter);
    o.start(when); o.stop(when + dur + 0.05);
  }
  pad(notes, when, dur, energy) {
    const { ctx } = this, f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 600 + energy * 1400;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(0.09, when + 0.3);
    g.gain.linearRampToValueAtTime(0.0001, when + dur + 0.4);
    f.connect(g); g.connect(this.filter); g.connect(this.verbSend);
    for (const n of notes) for (const det of [-9, 0, 9]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = midi(n); o.detune.value = det;
      o.connect(f); o.start(when); o.stop(when + dur + 0.5);
    }
  }
  pluck(freq, when, vol) {
    const { ctx } = this, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    this.env(g, when, 0.003, vol, 0.18);
    o.connect(g); g.connect(this.filter); g.connect(this.verbSend);
    o.start(when); o.stop(when + 0.25);
  }
  lead(freq, when, dur) {
    const { ctx } = this, g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 3200;
    this.env(g, when, 0.01, 0.1, dur);
    g.connect(f); f.connect(this.filter); f.connect(this.verbSend);
    for (const det of [-12, 12]) {
      const o = ctx.createOscillator();
      o.type = 'square'; o.frequency.value = freq; o.detune.value = det;
      o.connect(g); o.start(when); o.stop(when + dur + 0.05);
    }
  }
  riser(when, dur) {
    const { ctx } = this, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(300, when); f.frequency.exponentialRampToValueAtTime(9000, when + dur);
    g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(0.35, when + dur);
    src.connect(f).connect(g).connect(this.filter);
    src.start(when); src.stop(when + dur);
  }
}
