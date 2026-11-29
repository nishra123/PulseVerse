// LightDirector: turns music into lighting cues.
//
// Technique (standard music-information-retrieval approach, as used by
// browser onset detectors such as Web-Onset and audiojs/beat):
//   STFT magnitude -> log compression -> positive frame-to-frame difference
//   summed per band (spectral flux) -> adaptive threshold (median of the last
//   ~0.5 s) -> peak picking with a refractory gap = onsets.
// Bands map to fixtures like a lighting console's "sound-to-light" mode:
//   kick 35-150 Hz -> blinders / subs / crowd, snare 1.5-5 kHz -> lasers / strobes,
//   hats 7-16 kHz -> shimmer. A loudness follower with automatic gain gives the
//   overall level; a quiet stretch followed by a loud kick is detected as a drop.
//
// Sources, best first:
//   'notes' - the synth reports each kick/clap/hat it schedules (sample-exact)
//   'audio' - live analysis of audio we can read (synth, hosted music files)
//   'grid'  - beat grid only (YouTube songs: browsers can't read that audio)

const BANDS = { kick: [35, 150], snare: [1500, 5000], hat: [7000, 16000] };
const DECAY = { kick: 0.13, snare: 0.1, hat: 0.05 };      // envelope time constants (s)
const GAP = { kick: 0.2, snare: 0.15, hat: 0.07 };        // min time between onsets (s)

export class LightDirector {
  constructor() {
    this.env = { kick: 0, snare: 0, hat: 0 };
    this.hist = { kick: [], snare: [], hat: [] };
    this.lastOnset = { kick: 0, snare: 0, hat: 0 };
    this.prevFlux = { kick: 0, snare: 0, hat: 0 };
    this.queue = [];
    this.levelShort = 0.5; this.levelLong = 0.5; this.peak = 1e-3;
    this.quietFor = 0; this.build = 0; this.dropAge = 99; this.lastBeatIdx = -1;
    this.lastNotes = -1e9;
    this.onsetCount = { kick: 0, snare: 0, hat: 0 };
  }

  /** Analyse an AnalyserNode connected to audio we are allowed to read. */
  setAnalyser(an) {
    this.an = an;
    if (!an) return;
    an.fftSize = 2048; an.smoothingTimeConstant = 0;
    this.freq = new Float32Array(an.frequencyBinCount);
    this.time = new Float32Array(an.fftSize);
    this.prev = new Float32Array(an.frequencyBinCount);
    const binHz = an.context.sampleRate / an.fftSize;
    this.bins = Object.fromEntries(Object.entries(BANDS).map(([k, [lo, hi]]) => [k, [Math.max(1, Math.floor(lo / binHz)), Math.min(an.frequencyBinCount - 1, Math.ceil(hi / binHz))]]));
  }

  /** Phrase map from offline analysis (hosted tracks): exact drops and build-ups by song position. */
  setStructure(structure, positionFn) { this.structure = structure; this.posFn = positionFn; this.lastPos = null; this.ptr = {}; }

  /** Fire pre-computed onsets that fall between the last and current song position (frame-rate independent). */
  playCueTrack(pos, now) {
    const cues = this.structure.cues;
    const jumped = this.lastPos == null || pos < this.lastPos || pos - this.lastPos > 2.5; // a seek, not a slow frame
    for (const band of ['kick', 'snare', 'hat']) {
      const list = cues[band];
      let i = this.ptr[band] ?? 0;
      if (jumped) { i = 0; while (i < list.length && list[i] <= pos) i++; } // seek: skip past events
      else while (i < list.length && list[i] <= pos) { if (list[i] > this.lastPos) this.trigger(band, 1, now); i++; }
      this.ptr[band] = i;
    }
  }

  /** Exact cue from the synth: `type` fires after `delay` seconds (when the sound reaches the speakers). */
  noteEvent(type, delay) {
    this.queue.push({ type, at: performance.now() + Math.max(0, delay) * 1000 });
    this.lastNotes = performance.now();
  }

  trigger(type, strength = 1, now = performance.now() / 1000) {
    this.env[type] = Math.max(this.env[type], Math.min(1, strength));
    this.lastOnset[type] = now;
    this.onsetCount[type]++;
    if (type === 'kick') this.onKick(now);
  }

  onKick() {
    // drop = first strong kick after a quiet stretch (breakdown / build-up)
    if (this.quietFor > 3 && this.levelShort > this.levelLong * 0.85) { this.dropAge = 0; this.dropNow = true; this.quietFor = 0; this.build = 0; }
  }

  analyse(dt, now) {
    const an = this.an;
    an.getFloatFrequencyData(this.freq);
    const notes = performance.now() - this.lastNotes < 2000; // exact synth cues available
    for (const [band, [lo, hi]] of Object.entries(this.bins)) {
      let flux = 0;
      for (let k = lo; k <= hi; k++) {
        const mag = Math.log1p(100 * Math.pow(10, this.freq[k] / 20)); // log-compressed magnitude
        const d = mag - this.prev[k];
        if (d > 0) flux += d;
      }
      flux /= (hi - lo + 1);
      const h = this.hist[band];
      h.push(flux); if (h.length > 30) h.shift();
      const sorted = [...h].sort((a, b) => a - b), median = sorted[Math.floor(sorted.length / 2)];
      const thr = 1.5 * median + 0.02;
      const isPeak = flux > thr && flux >= this.prevFlux[band] && now - this.lastOnset[band] > GAP[band];
      this.prevFlux[band] = flux;
      if (isPeak && !notes) this.trigger(band, flux / (thr * 1.6), now);
    }
    for (let k = 0; k < this.freq.length; k++) this.prev[k] = Math.log1p(100 * Math.pow(10, this.freq[k] / 20));
    // loudness with automatic gain (works for quiet and loud sources alike)
    an.getFloatTimeDomainData(this.time);
    let sum = 0; for (let i = 0; i < this.time.length; i++) sum += this.time[i] * this.time[i];
    const rms = Math.sqrt(sum / this.time.length);
    this.peak = Math.max(rms, this.peak * Math.exp(-dt / 20));
    return Math.min(1, rms / this.peak);
  }

  /** Returns cues for this frame. `show` provides the beat clock (for downbeats and the grid fallback). */
  update(dt, show) {
    const now = performance.now() / 1000;
    // fire exact synth cues that are due
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].at <= now * 1000) { this.trigger(this.queue[i].type, 1, now); this.queue.splice(i, 1); }

    const beatIdx = Math.floor(show.beat), ph = show.beat % 1, sec = show.section;
    let level, source;
    const trackPos = this.structure?.cues && this.posFn ? this.posFn() : null;
    if (trackPos != null) {
      // hosted track with an analysed cue track: exact onsets + pre-computed loudness
      source = 'track';
      this.playCueTrack(trackPos, now);
      const lv = this.structure.level;
      level = lv[Math.min(lv.length - 1, Math.floor(trackPos * 10))] ?? 0.5;
      if (this.an) this.an.getFloatFrequencyData(this.freq); // keep the analyser drained
    } else if (this.an) { level = this.analyse(dt, now); source = performance.now() - this.lastNotes < 2000 ? 'notes' : 'audio'; }
    else {
      // grid mode: virtual kick / clap / hats on the beat grid, level from the show program
      source = 'grid';
      if (beatIdx !== this.lastBeatIdx) { this.trigger('kick', 1, now); if (beatIdx % 2) this.trigger('snare', 0.8, now); }
      if ((show.beat * 2) % 1 < (this.lastHalf ?? 1)) this.trigger('hat', 0.6, now);
      this.lastHalf = (show.beat * 2) % 1;
      level = Math.min(1, sec.energy);
      if (sec.drop && show.bar - sec.from < 1 && this.dropAge > 8) { this.dropAge = 0; this.dropNow = true; }
    }
    if (source === 'notes' && sec.drop && show.bar - sec.from < 1 && this.dropAge > 8) { this.dropAge = 0; this.dropNow = true; }
    this.levelShort += (level - this.levelShort) * Math.min(1, dt / 0.35);
    this.levelLong += (level - this.levelLong) * Math.min(1, dt / 8);
    if (this.levelShort < this.levelLong * 0.72) this.quietFor += dt; else if (this.levelShort > this.levelLong) this.quietFor = Math.max(0, this.quietFor - dt * 2);
    // build-up: rising level during a quiet stretch, plus busier hats
    const rising = this.quietFor > 2 ? Math.max(0, this.levelShort - this.levelLong * 0.5) / Math.max(0.05, this.levelLong) : 0;
    this.build += (Math.min(1, rising) - this.build) * Math.min(1, dt / 0.8);

    // analysed song structure overrides live guesses
    if (this.structure && this.posFn) {
      const pos = this.posFn();
      if (pos != null) {
        if (this.lastPos != null && pos >= this.lastPos && pos - this.lastPos < 2.5) for (const d of this.structure.drops) if (this.lastPos < d && d <= pos) { this.dropAge = 0; this.dropNow = true; }
        const b = this.structure.builds.find(([a, e]) => pos >= a && pos < e);
        this.build = b ? (pos - b[0]) / (b[1] - b[0]) : this.build * Math.exp(-dt / 0.5);
        this.lastPos = pos;
      }
    }
    if (beatIdx !== this.lastBeatIdx) { this.lastBeatIdx = beatIdx; this.dropAge++; }
    for (const k in this.env) this.env[k] *= Math.exp(-dt / DECAY[k]);

    const drop = !!this.dropNow; this.dropNow = false;
    return {
      kick: this.env.kick, snare: this.env.snare, hat: this.env.hat,
      level: Math.min(1.3, this.levelShort * 1.15 + (sec.energy > 1 ? 0.1 : 0)),
      build: this.build, drop, dropAge: this.dropAge,
      downbeat: beatIdx % 4 === 0 && ph < 0.12, phrase: beatIdx % 32 === 0 && ph < 0.12,
      source,
    };
  }
}
