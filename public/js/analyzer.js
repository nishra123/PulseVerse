// Offline track analysis for hosted music (pure JS, no dependencies).
// Produces a beat grid and a "phrase map" so the light show can follow a real
// song the way DJ lighting tools do (beat grid + phrase/drop detection):
//   1. onset envelope: positive log-energy change of the low band (kick) and full band, 10 ms hops
//   2. tempo: autocorrelation of the onset envelope (80-180 BPM) with harmonic reinforcement
//   3. phase: comb filter over all beat offsets, pick the best-aligned offset
//   4. bars: per-bar loudness of the low and full band, normalised
//   5. drops: a loud low-band bar after a quieter stretch; build-ups: the bars leading into it

function biquad(x, sr, type, f0, q = 0.707) {
  const w = 2 * Math.PI * f0 / sr, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0; } else { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; }
  const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha;
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** Onset times in one band: log-energy flux + adaptive threshold (median of +-0.5 s) + peak picking. */
function bandOnsets(energy, hopSec, minGap, k = 1.5, delta = 0.08) {
  const n = energy.length, flux = new Float32Array(n), out = [];
  let max = 0; for (let t = 0; t < n; t++) if (energy[t] > max) max = energy[t];
  const floor = max * 1e-3 + 1e-12; // near-silence must not create onsets
  for (let t = 1; t < n; t++) flux[t] = Math.max(0, Math.log(energy[t] + floor) - Math.log(energy[t - 1] + floor));
  const w = Math.round(0.5 / hopSec);
  let last = -1e9;
  for (let t = 1; t < n - 1; t++) {
    if (flux[t] < flux[t - 1] || flux[t] < flux[t + 1]) continue;
    const win = Array.from(flux.subarray(Math.max(0, t - w), Math.min(n, t + w))).sort((a, b) => a - b);
    const thr = k * win[Math.floor(win.length / 2)] + delta;
    if (flux[t] > thr && t * hopSec - last >= minGap) { out.push(+((t - 0.5) * hopSec).toFixed(3)); last = t * hopSec; }
  }
  return out;
}

/** Mean power per hop, measured over a window of `win` hops centred on the hop (smooths low-frequency ripple). */
function frameEnergy(x, hop, win = 1) {
  const n = Math.floor(x.length / hop), e = new Float32Array(n);
  const sq = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) sq[i + 1] = sq[i] + x[i] * x[i];
  const half = Math.floor((win * hop) / 2);
  for (let f = 0; f < n; f++) {
    const c = f * hop + (hop >> 1), a = Math.max(0, c - half), b = Math.min(x.length, c + half + (win === 1 ? hop - 2 * half : 0));
    e[f] = (sq[b] - sq[a]) / Math.max(1, b - a);
  }
  return e;
}

/** Keep only onsets that land on the beat grid (subdiv per beat); returns the exact grid times. */
function onGrid(onsets, P, offset, subdiv, tol) {
  const step = P / subdiv, out = [];
  for (const t of onsets) {
    const k = Math.round((t - offset) / step), g = offset + k * step;
    if (k >= 0 && Math.abs(t - g) <= tol && (!out.length || g - out[out.length - 1] > step / 2)) out.push(+g.toFixed(3));
  }
  return out;
}

/**
 * @param {Float32Array} mono  audio samples
 * @param {number} sr          sample rate
 * @returns {{bpm:number, offset:number, duration:number, bars:{low:number, full:number}[], drops:number[], builds:[number,number][]}}
 */
export function analyzeTrack(mono, sr) {
  const hopSec = 0.01, hop = Math.round(sr * hopSec);
  const low = frameEnergy(biquad(mono, sr, 'lowpass', 150), hop);
  const full = frameEnergy(mono, hop);
  const n = low.length;
  const onset = new Float32Array(n);
  for (let t = 1; t < n; t++) {
    const dl = Math.log(low[t] + 1e-9) - Math.log(low[t - 1] + 1e-9), df = Math.log(full[t] + 1e-9) - Math.log(full[t - 1] + 1e-9);
    onset[t] = Math.max(0, dl) + 0.5 * Math.max(0, df);
  }
  // remove slow trend so autocorrelation sees rhythm, not loudness
  const mean = onset.reduce((a, b) => a + b, 0) / n;
  const o = onset.map(v => v - mean);

  // tempo by autocorrelation (+ half the value at double lag to favour the true beat)
  const minLag = Math.floor(60 / 180 / hopSec), maxLag = Math.ceil(60 / 80 / hopSec);
  const acf = new Float32Array(maxLag * 2 + 2);
  for (let lag = minLag; lag <= maxLag * 2 + 1 && lag < n; lag++) { let s = 0; for (let t = lag; t < n; t++) s += o[t] * o[t - lag]; acf[lag] = s / (n - lag); }
  let best = minLag, bestVal = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) { const v = acf[lag] + 0.5 * (acf[lag * 2] || 0); if (v > bestVal) { bestVal = v; best = lag; } }
  // parabolic interpolation for sub-hop precision
  const y0 = acf[best - 1], y1 = acf[best], y2 = acf[best + 1];
  const lagF = best + (y0 - y2) / (2 * (y0 - 2 * y1 + y2) || 1);
  let bpm = 60 / (lagF * hopSec);
  if (Math.abs(bpm - Math.round(bpm)) < 0.6) bpm = Math.round(bpm); // dance music uses whole-number tempos
  const P = 60 / bpm;

  // phase: comb over candidate offsets (1 ms resolution) using the raw onset envelope
  let bestOff = 0, bestScore = -Infinity;
  for (let off = 0; off < P; off += 0.001) {
    let s = 0;
    for (let t = off; t < n * hopSec; t += P) { const f = t / hopSec, i = Math.floor(f), a = f - i; s += (onset[i] || 0) * (1 - a) + (onset[i + 1] || 0) * a; }
    if (s > bestScore) { bestScore = s; bestOff = off; }
  }
  // energy rises within the hop, so the onset frame lags the true attack by ~half a hop
  const offset = ((bestOff - hopSec / 2) % P + P) % P;

  // per-bar loudness (low band = kick/bass, full = everything)
  const barLen = 4 * P, bars = [];
  for (let b = 0, t0 = offset; t0 + barLen <= n * hopSec; b++, t0 += barLen) {
    let sl = 0, sf = 0, c = 0;
    for (let f = Math.floor(t0 / hopSec); f < Math.floor((t0 + barLen) / hopSec); f++) { sl += low[f]; sf += full[f]; c++; }
    bars.push({ t: t0, low: Math.sqrt(sl / c), full: Math.sqrt(sf / c) });
  }
  const maxL = Math.max(...bars.map(b => b.low)) || 1, maxF = Math.max(...bars.map(b => b.full)) || 1;
  for (const b of bars) { b.low /= maxL; b.full /= maxF; }

  // drops: a loud low-end bar right after >= 4 noticeably quieter bars
  const drops = [], builds = [];
  for (let i = 4; i < bars.length; i++) {
    const prev = bars.slice(i - 4, i).reduce((a, b) => a + b.low, 0) / 4;
    if (bars[i].low > 0.6 && prev < 0.55 && bars[i].low > prev * 1.6 && (!drops.length || bars[i].t - drops[drops.length - 1] > 8 * barLen)) {
      drops.push(+bars[i].t.toFixed(3));
      // build-up: walk back while the bars were getting louder
      let j = i - 1; while (j > 0 && i - j < 16 && bars[j - 1].full <= bars[j].full + 0.02) j--;
      if (i - j >= 2) builds.push([+bars[j].t.toFixed(3), +bars[i].t.toFixed(3)]);
    }
  }
  // pre-computed cue track (like a lighting "autoscript"): per-band onsets + loudness every 100 ms
  const mid = frameEnergy(biquad(biquad(mono, sr, 'highpass', 1500), sr, 'lowpass', 5000), hop);
  const high = frameEnergy(biquad(mono, sr, 'highpass', 7000), hop);
  const lowS = frameEnergy(biquad(mono, sr, 'lowpass', 150), hop, 4); // 40 ms window > one bass cycle
  const cues = {
    kick: onGrid(bandOnsets(lowS, hopSec, 0.12, 1.5, 0.25), P, offset, 1, 0.07),   // kicks sit on beats
    snare: onGrid(bandOnsets(mid, hopSec, 0.1, 1.6, 0.3), P, offset, 2, 0.06),     // claps/snares on beats and half-beats
    hat: onGrid(bandOnsets(high, hopSec, 0.05, 1.4, 0.3), P, offset, 4, 0.04),     // hats on 16ths
  };
  const level = [];
  const maxFull = Math.max(...full);
  for (let f = 0; f < n; f += 10) { let s = 0, c = 0; for (let i = f; i < Math.min(n, f + 10); i++) { s += full[i]; c++; } level.push(+Math.sqrt(s / c / maxFull).toFixed(3)); }

  return { bpm: +bpm.toFixed(2), offset: +offset.toFixed(3), duration: +(mono.length / sr).toFixed(2), cues, level, bars: bars.map(b => ({ low: +b.low.toFixed(3), full: +b.full.toFixed(3) })), drops, builds };
}
