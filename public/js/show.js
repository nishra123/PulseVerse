// Show timelines + an in-browser synthesizer. Each "vibe" (genre) has its own
// tempo, harmony and drum pattern; every lobby of that vibe hears the same
// track at the same moment because timing comes from the shared server clock.

export const BARS_PER_LOOP = 96;

// i = instruments: k kick, c clap/snare, h hats, b bass, p pad, a arp, l lead, r riser
const BASE_SECTIONS = [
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

const _ = null;
const SYNTH_GENRES = {
  edm: {
    label: 'EDM', emoji: '⚡', bpm: 128, energyScale: 1,
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], // Am F C G
    roots: [33, 29, 36, 31],
    kick: [0, 4, 8, 12], clap: [4, 12], hats: 'offbeat', bassSteps: [2, 6, 10, 14], bassWave: 'sawtooth', bassLen: 1.8,
    padWave: 'sawtooth', arpWave: 'triangle', leadWave: 'square', swing: 0, tone: 20000,
    lead: [
      [76, _, 74, _, 72, _, 74, _, 76, _, _, 79, _, _, 76, _],
      [77, _, 76, _, 72, _, _, _, 69, _, 72, _, 74, _, _, _],
      [76, _, 74, _, 72, _, 74, _, 76, _, 79, _, 81, _, _, _],
      [79, _, _, 77, _, 76, _, 74, _, _, 71, _, 74, _, _, _],
    ],
  },
  synthwave: {
    label: 'Synthwave', emoji: '🌆', bpm: 108, energyScale: 0.95,
    chords: [[64, 67, 71], [60, 64, 67], [55, 59, 62], [62, 66, 69]], // Em C G D
    roots: [28, 24, 31, 26],
    kick: [0, 4, 8, 12], clap: [4, 12], hats: 'eighths', bassSteps: [0, 2, 4, 6, 8, 10, 12, 14], bassWave: 'sawtooth', bassLen: 1.4,
    padWave: 'sawtooth', arpWave: 'sawtooth', leadWave: 'sawtooth', swing: 0, tone: 9000,
    leadSteps: [0, 3, 6, 8, 11, 14],
  },
  lofi: {
    label: 'Lo-fi', emoji: '🌙', bpm: 82, energyScale: 0.7,
    chords: [[62, 65, 69, 72], [55, 59, 62, 65], [60, 64, 67, 71], [57, 60, 64, 67]], // Dm7 G7 Cmaj7 Am7
    roots: [38, 31, 36, 33],
    kick: [0, 10], clap: [4, 12], hats: 'eighths', bassSteps: [0, 10], bassWave: 'sine', bassLen: 5,
    padWave: 'triangle', arpWave: 'sine', leadWave: 'triangle', swing: 0.18, tone: 3200, crackle: true,
    leadSteps: [0, 6, 10],
  },
  hiphop: {
    label: 'Hip-hop', emoji: '🎤', bpm: 90, energyScale: 0.9,
    chords: [[60, 63, 67], [56, 60, 63], [51, 55, 58], [58, 62, 65]], // Cm Ab Eb Bb
    roots: [36, 32, 39, 34],
    kick: [0, 7, 10], clap: [4, 12], hats: 'sixteenths', bassSteps: [0, 7, 10], bassWave: 'sine', bassLen: 3, glide: true,
    padWave: 'square', arpWave: 'triangle', leadWave: 'triangle', swing: 0.08, tone: 12000,
    leadSteps: [0, 2, 8, 11],
  },
};

// "Playlist" plays the synced YouTube playlist; visuals follow an EDM-tempo light show.
export const GENRES = {
  playlist: { ...SYNTH_GENRES.edm, label: 'Playlist', emoji: '🎵', playlist: true, tagline: 'YouTube songs' },
  mymusic: { ...SYNTH_GENRES.edm, label: 'Your music', emoji: '💿', playlist: true, hosted: true, tagline: 'Hosted tracks' },
  ...SYNTH_GENRES,
};

/** Timing helpers + section lookup for one genre. */
export function makeShow(genreId) {
  const g = GENRES[genreId] || GENRES.edm;
  const BEAT = 60 / g.bpm, BAR = BEAT * 4, STEP = BEAT / 4, LOOP = BARS_PER_LOOP * BAR;
  const sections = BASE_SECTIONS.map(s => {
    const out = { ...s, energy: s.energy * g.energyScale };
    if (g.playlist) { out.energy = Math.max(0.9, out.energy); if (out.intermission) Object.assign(out, { name: 'Encore', intermission: false, energy: 1.1 }); }
    return out;
  });
  const state = t => {
    const songT = ((t % LOOP) + LOOP) % LOOP;
    const bar = Math.floor(songT / BAR);
    const section = sections.find(s => bar >= s.from && bar < s.to);
    return { songT, beat: songT / BEAT, bar, section, progress: (songT / BAR - section.from) / (section.to - section.from), untilNextShow: LOOP - songT };
  };
  return { genre: g, BEAT, BAR, STEP, LOOP, sections, state };
}

const midi = n => 440 * Math.pow(2, (n - 69) / 12);

export class Music {
  constructor(clock, genreId) {
    this.clock = clock; // () => show time in seconds
    this.show = makeShow(genreId);
    this.g = this.show.genre;
    this.muted = false;
    this.ctx = null;
  }

  /** Must be called from a user gesture (tap/click) for mobile browsers. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'playback' });
      // iOS/macOS Safari: play a silent buffer inside the gesture to unlock output
      const b = this.ctx.createBufferSource(); b.buffer = this.ctx.createBuffer(1, 1, 22050); b.connect(this.ctx.destination); b.start(0);
    }
    return this.ctx.resume();
  }

  setGenre(genreId) { this.show = makeShow(genreId); this.g = this.show.genre; this.nextStep = null; }

  start() {
    this.unlock();
    if (this.master) return;
    this.buildGraph(this.ctx);
    this.anchor();
    this.nextStep = null;
    this.timer = setInterval(() => this.tick(), 25);
    // phones suspend audio when backgrounded; resume when the tab comes back
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { this.ctx.resume(); this.anchor(); this.nextStep = null; } });
  }

  /** Mixer, reverb and analyser. Also used with an OfflineAudioContext to render tracks. */
  buildGraph(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = this.g.tone;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.freq = new Uint8Array(this.analyser.frequencyBinCount);
    this.filter.connect(comp).connect(this.master).connect(this.analyser).connect(ctx.destination);
    this.verb = ctx.createConvolver();
    const len = ctx.sampleRate * 2.2, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb.buffer = ir;
    this.verbSend = ctx.createGain(); this.verbSend.gain.value = 0.35;
    this.verbSend.connect(this.verb).connect(this.filter);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  }

  /** Render bars [fromBar, toBar) of this genre's set into an AudioBuffer (for demo tracks / tests). */
  async renderOffline(fromBar, toBar, sampleRate = 44100) {
    const steps = (toBar - fromBar) * 16, dur = steps * this.show.STEP + 2.5;
    const off = new OfflineAudioContext(2, Math.ceil(dur * sampleRate), sampleRate);
    this.buildGraph(off);
    for (let i = 0; i < steps; i++) this.playStep(fromBar * 16 + i, i * this.show.STEP + 0.05);
    return off.startRendering();
  }

  anchor() { this.offset = this.clock() - this.ctx.currentTime; }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  energy() {
    if (!this.analyser) return 0;
    this.analyser.getByteFrequencyData(this.freq);
    let s = 0; for (let i = 1; i < 8; i++) s += this.freq[i];
    return s / (7 * 255);
  }

  tick() {
    const ctx = this.ctx;
    if (ctx.state !== 'running') return;
    const drift = this.clock() - (ctx.currentTime + this.offset);
    if (Math.abs(drift) > 0.04) { this.anchor(); this.nextStep = null; }
    const STEP = this.show.STEP;
    const now = ctx.currentTime + this.offset;
    if (this.nextStep === null || this.nextStep * STEP < now - 0.05) this.nextStep = Math.ceil(now / STEP);
    while (this.nextStep * STEP < now + 0.15) {
      const swing = this.nextStep % 2 ? this.g.swing * STEP : 0;
      this.playStep(this.nextStep, this.nextStep * STEP - this.offset + swing);
      this.nextStep++;
    }
  }

  playStep(abs, when) {
    const g = this.g, { BAR, STEP } = this.show;
    const stepsPerLoop = BARS_PER_LOOP * 16;
    const step = ((abs % stepsPerLoop) + stepsPerLoop) % stepsPerLoop;
    const bar = Math.floor(step / 16), s = step % 16;
    const sec = this.show.sections.find(x => bar >= x.from && bar < x.to);
    const has = k => sec.i.includes(k);
    const ci = bar % 4;
    const chord = g.chords[ci];

    if (s === 0 && bar === sec.from) this.filter.frequency.setTargetAtTime(Math.min(g.tone, sec.filter || 20000), when, 0.3);

    // exact light cues: tell the LightDirector when each hit reaches the speakers
    const cue = type => this.onNote?.(type, when - this.ctx.currentTime + (this.ctx.outputLatency || this.ctx.baseLatency || 0));
    if (has('k') && g.kick.includes(s)) { this.kick(when, bar === sec.from && s === 0 && sec.drop ? 1.6 : 1); cue('kick'); }
    if (has('c') && g.clap.includes(s)) { this.clap(when, g.bpm < 100 ? 0.6 : 0.5); cue('snare'); }
    if (has('h')) {
      if (g.hats === 'offbeat' && s % 4 === 2) { this.hat(when, 0.25); cue('hat'); }
      else if (g.hats === 'eighths' && s % 2 === 0) { this.hat(when, s % 4 ? 0.2 : 0.1); if (s % 4) cue('hat'); }
      else if (g.hats === 'sixteenths') { this.hat(when, s % 4 === 2 ? 0.2 : 0.07); if (s % 4 === 2) cue('hat'); }
      if (g.hats === 'offbeat' && sec.energy >= 1 && s % 2 === 1) this.hat(when, 0.08);
    }
    if (has('b') && g.bassSteps.includes(s)) this.bass(midi(g.roots[ci]), when, STEP * g.bassLen);
    if (has('p') && s === 0) this.pad(chord, when, BAR, sec.energy);
    if (has('a')) {
      const arpEvery = g.bpm < 100 ? 2 : 1;
      if (s % arpEvery === 0) this.pluck(midi(chord[(s / arpEvery) % chord.length] + 12), when, sec.name === 'Breakdown' ? 0.06 : 0.08);
    }
    if (has('l')) {
      if (g.lead && g.lead[ci][s]) this.lead(midi(g.lead[ci][s]), when, STEP * 1.8);
      else if (g.leadSteps?.includes(s)) this.lead(midi(chord[(s + bar) % chord.length] + 12), when, STEP * (g.bpm < 100 ? 2.5 : 1.8));
    }
    if (has('r')) {
      if (bar === sec.from && s === 0) this.riser(when, (sec.to - sec.from) * BAR);
      const barsLeft = sec.to - bar;
      if (barsLeft <= 2 && (barsLeft === 1 || s % 2 === 0)) this.clap(when, 0.3 + (1 - barsLeft / 2) * 0.4);
      else if (barsLeft <= 4 && s % 4 === 0) this.clap(when, 0.25);
    }
    if (sec.drop && bar === sec.from && s === 0) this.crash(when);
    if (g.crackle && !sec.intermission && Math.random() < 0.3) this.noiseHit(when + Math.random() * STEP, 'highpass', 3000, 0.5, 0.03, 0.01);
  }

  env(gn, when, a, peak, d) {
    gn.gain.setValueAtTime(0.0001, when);
    gn.gain.exponentialRampToValueAtTime(peak, when + a);
    gn.gain.exponentialRampToValueAtTime(0.0001, when + a + d);
  }
  kick(when, power = 1) {
    const { ctx } = this, o = ctx.createOscillator(), gn = ctx.createGain();
    o.frequency.setValueAtTime(150, when);
    o.frequency.exponentialRampToValueAtTime(42, when + 0.12);
    this.env(gn, when, 0.002, 0.9 * power, 0.35 * power);
    o.connect(gn).connect(this.filter);
    o.start(when); o.stop(when + 0.6 * power);
  }
  noiseHit(when, type, freq, q, vol, dur, send = 0) {
    const { ctx } = this, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
    src.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    this.env(gn, when, 0.001, vol, dur);
    src.connect(f).connect(gn).connect(this.filter);
    if (send) gn.connect(this.verbSend);
    src.start(when, Math.random() * 0.5); src.stop(when + dur + 0.05);
  }
  clap(when, vol = 0.5) { this.noiseHit(when, 'bandpass', 1400, 1.2, vol, 0.16, 1); }
  hat(when, vol) { this.noiseHit(when, 'highpass', 8000, 0.7, vol, 0.04); }
  crash(when) { this.noiseHit(when, 'highpass', 4000, 0.5, 0.5, 2.2, 1); }
  bass(freq, when, dur) {
    const { ctx } = this, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
    o.type = this.g.bassWave;
    if (this.g.glide) { o.frequency.setValueAtTime(freq * 2, when); o.frequency.exponentialRampToValueAtTime(freq, when + 0.06); }
    else o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.setValueAtTime(900, when); f.frequency.exponentialRampToValueAtTime(180, when + dur); f.Q.value = 6;
    this.env(gn, when, 0.005, this.g.bassWave === 'sine' ? 0.7 : 0.45, dur);
    o.connect(f).connect(gn).connect(this.filter);
    o.start(when); o.stop(when + dur + 0.05);
  }
  pad(notes, when, dur, energy) {
    const { ctx } = this, f = ctx.createBiquadFilter(), gn = ctx.createGain();
    f.type = 'lowpass'; f.frequency.value = 600 + energy * 1400;
    gn.gain.setValueAtTime(0.0001, when);
    gn.gain.linearRampToValueAtTime(this.g.padWave === 'sawtooth' ? 0.09 : 0.13, when + 0.3);
    gn.gain.linearRampToValueAtTime(0.0001, when + dur + 0.4);
    f.connect(gn); gn.connect(this.filter); gn.connect(this.verbSend);
    for (const n of notes) for (const det of [-9, 0, 9]) {
      const o = ctx.createOscillator();
      o.type = this.g.padWave; o.frequency.value = midi(n); o.detune.value = det;
      o.connect(f); o.start(when); o.stop(when + dur + 0.5);
    }
  }
  pluck(freq, when, vol) {
    const { ctx } = this, o = ctx.createOscillator(), gn = ctx.createGain();
    o.type = this.g.arpWave; o.frequency.value = freq;
    this.env(gn, when, 0.003, this.g.arpWave === 'sawtooth' ? vol * 0.6 : vol, 0.18);
    o.connect(gn); gn.connect(this.filter); gn.connect(this.verbSend);
    o.start(when); o.stop(when + 0.25);
  }
  lead(freq, when, dur) {
    const { ctx } = this, gn = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 3200;
    this.env(gn, when, 0.01, 0.1, dur);
    gn.connect(f); f.connect(this.filter); f.connect(this.verbSend);
    for (const det of [-12, 12]) {
      const o = ctx.createOscillator();
      o.type = this.g.leadWave; o.frequency.value = freq; o.detune.value = det;
      o.connect(gn); o.start(when); o.stop(when + dur + 0.05);
    }
  }
  riser(when, dur) {
    const { ctx } = this, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), gn = ctx.createGain();
    src.buffer = this.noise; src.loop = true;
    f.type = 'bandpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(300, when); f.frequency.exponentialRampToValueAtTime(9000, when + dur);
    gn.gain.setValueAtTime(0.0001, when); gn.gain.exponentialRampToValueAtTime(0.35, when + dur);
    src.connect(f).connect(gn).connect(this.filter);
    src.start(when); src.stop(when + dur);
  }
}
