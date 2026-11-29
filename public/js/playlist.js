import { analyzeTrack } from './analyzer.js';
// Synced YouTube playlist player (official IFrame Player API).
// The server tells us which playlist index is playing and when it started;
// we keep the embedded player within ~1.5 s of that shared position.

export const PLAYLIST_ID = 'PLRBp0Fe2Gpgn8Y9qI-p0aTxVtw8onBSFj';

let apiPromise = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => reject(new Error('YouTube could not be loaded'));
    document.head.append(s);
    setTimeout(() => reject(new Error('YouTube timed out')), 15000);
  });
  return apiPromise;
}

/** "Alan Walker - Fade [NCS Release]" -> { song: 'Fade', artist: 'Alan Walker' } */
export function parseCredit(title = '', author = '') {
  const clean = title.replace(/\s*[\[(](?:ncs|official|free|no copyright|copyright free|lyrics?|audio|music video|video|release)[^\])]*[\])]/gi, '').replace(/\s+/g, ' ').trim();
  const m = clean.match(/^(.+?)\s+[-–—|]\s+(.+)$/);
  if (m) return { artist: m[1].trim(), song: m[2].trim(), channel: author };
  return { artist: author || 'Unknown artist', song: clean || 'Unknown track', channel: author };
}

export class SyncedPlaylist {
  /**
   * @param {HTMLElement} mount  element the iframe is created in (kept visible while playing)
   * @param {object} hooks       { serverNow(), send(msg), onTrack(credit), onNeedTap(bool), onStatus(text) }
   */
  constructor(mount, hooks) {
    this.mount = mount;
    this.h = hooks;
    this.ids = [];
    this.track = null;      // { index, startedAt, duration }
    this.ready = false;
    this.muted = false;
    this.loadedIndex = -1;
  }

  async init() {
    try {
      const YT = await loadApi();
      this.YT = YT;
      await new Promise(resolve => {
        this.player = new YT.Player(this.mount, {
          width: 640, height: 360,
          playerVars: { listType: 'playlist', list: PLAYLIST_ID, playsinline: 1, rel: 0, modestbranding: 1, controls: 1, origin: location.origin },
          events: {
            onReady: () => resolve(),
            onStateChange: e => this.onState(e.data),
            onError: e => this.onError(e.data),
          },
        });
      });
      this.ready = true;
      this.player.cuePlaylist({ listType: 'playlist', list: PLAYLIST_ID });
      this.pollIds();
      this.syncTimer = setInterval(() => this.correctDrift(), 4000);
    } catch (err) {
      this.failed = true;
      this.h.onStatus?.(`${err.message}. Playing the synth set instead.`);
    }
  }

  // getPlaylist() becomes available once the playlist is cued
  pollIds(tries = 0) {
    const ids = this.player.getPlaylist?.();
    if (ids?.length) {
      this.ids = ids;
      this.h.send({ t: 'pl-info', n: ids.length });
      if (this.track) this.start();
      return;
    }
    if (tries < 40) setTimeout(() => this.pollIds(tries + 1), 250);
    else this.h.onStatus?.('Could not read the playlist.');
  }

  /** Called from the server's pl-track message (and from welcome). */
  setTrack(track) {
    this.track = track;
    if (this.ready && this.ids.length && !this.paused) this.start();
  }

  /** Video hidden by the user: stop YouTube (no audio-only playback allowed). */
  pause() { this.paused = true; clearTimeout(this.startTimer); if (this.ready) this.player.pauseVideo(); }
  resume() { this.paused = false; this.loadedIndex = -1; if (this.ready && this.track && this.ids.length) this.start(); }

  /** Position (s) the listener is actually hearing, for the beat grid. */
  position() {
    if (!this.ready || this.paused || !this.track) return null;
    if (this.player.getPlayerState?.() === 1) return this.player.getCurrentTime();
    return null;
  }
  currentVideoId() { return this.track ? this.ids[this.track.index] : null; }

  expectedPos() { return (this.h.serverNow() - this.track.startedAt) / 1000; }

  start() {
    const t = this.track, id = this.ids[t.index];
    if (!id) return this.h.send({ t: 'pl-error', index: t.index });
    clearTimeout(this.startTimer);
    const pos = this.expectedPos();
    if (pos < 0) { this.startTimer = setTimeout(() => this.start(), -pos * 1000); return; }
    // YouTube: no automatic playback until the player is visible and at least half on screen
    if (this.h.canStart && !this.h.canStart() && this.loadedIndex !== t.index) { this.startTimer = setTimeout(() => this.start(), 400); return; }
    if (this.loadedIndex !== t.index) {
      this.loadedIndex = t.index;
      this.reportedDuration = false;
      this.player.loadVideoById({ videoId: id, startSeconds: pos });
      if (this.muted) this.player.mute(); else this.player.unMute();
      // Some browsers (iOS Safari) block playback without a direct tap.
      clearTimeout(this.tapTimer);
      this.tapTimer = setTimeout(() => {
        const st = this.player.getPlayerState?.();
        this.h.onNeedTap?.(st !== 1 && st !== 3);
      }, 3000);
    } else {
      this.correctDrift(true);
    }
  }

  /** Must be called inside a user tap/click. */
  tapToPlay() {
    if (!this.ready) return;
    this.player.playVideo();
    if (!this.muted) this.player.unMute();
    setTimeout(() => this.correctDrift(true), 500);
    this.h.onNeedTap?.(false);
  }

  correctDrift(force) {
    if (!this.ready || this.paused || !this.track || this.loadedIndex !== this.track.index) return;
    const st = this.player.getPlayerState?.();
    if (st !== 1 && !force) return;
    const want = this.expectedPos();
    const dur = this.player.getDuration?.() || 0;
    if (dur && want > dur) return;
    const have = this.player.getCurrentTime?.() || 0;
    if (Math.abs(have - want) > 1.5) this.player.seekTo(Math.max(0, want), true);
  }

  onState(state) {
    const YTS = this.YT?.PlayerState || { PLAYING: 1 };
    this.h.onPlaying?.(state === YTS.PLAYING || state === 3);
    if (state === YTS.PLAYING) {
      this.h.onNeedTap?.(false);
      clearTimeout(this.tapTimer);
      const d = this.player.getDuration?.();
      if (d && !this.reportedDuration && this.track) { this.reportedDuration = true; this.h.send({ t: 'pl-duration', index: this.track.index, d }); }
      const v = this.player.getVideoData?.() || {};
      const credit = { ...parseCredit(v.title, v.author), title: v.title || '', videoId: v.video_id || this.ids[this.track?.index] };
      if (credit.videoId !== this.lastCreditId) { this.lastCreditId = credit.videoId; this.h.onTrack?.(credit); }
    }
  }

  onError() {
    if (this.track) this.h.send({ t: 'pl-error', index: this.track.index });
  }

  setMuted(m) {
    this.muted = m;
    if (!this.ready) return;
    if (m) this.player.mute(); else this.player.unMute();
  }
}

// ---------------------------------------------------------------------------
// Hosted music (files in /public/music, listed in tracks.json). Unlike YouTube,
// we can read this audio, so the lights get live onsets plus an offline beat
// grid and phrase map (see analyzer.js).
// ---------------------------------------------------------------------------

const MIME = { webm: 'audio/webm; codecs=opus', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac' };

export async function hostedTracks() {
  try { const t = await (await fetch('/music/tracks.json')).json(); return Array.isArray(t) ? t.filter(x => x?.id && x.sources?.length) : []; } catch { return []; }
}

export class HostedPlaylist {
  /** hooks: { serverNow, send, audioCtx(), onTrack(credit), onNeedTap(bool), onStatus(text), onAnalysis(id, analysis) } */
  constructor(hooks) {
    this.h = hooks;
    this.ids = []; this.track = null; this.loadedIndex = -1; this.muted = false;
    this.audio = new Audio(); this.audio.preload = 'auto'; this.audio.crossOrigin = 'anonymous';
  }

  async init() {
    this.tracks = await hostedTracks();
    if (!this.tracks.length) { this.failed = true; this.h.onStatus?.('No hosted tracks found.'); return; }
    this.ids = this.tracks.map(t => t.id);
    const ctx = this.ctx = this.h.audioCtx();
    this.analyser = ctx.createAnalyser();
    this.gain = ctx.createGain();
    ctx.createMediaElementSource(this.audio).connect(this.analyser).connect(this.gain).connect(ctx.destination);
    this.audio.addEventListener('playing', () => this.onPlaying());
    this.audio.addEventListener('error', () => this.track && this.h.send({ t: 'pl-error', index: this.track.index }));
    this.ready = true;
    this.h.send({ t: 'pl-info', n: this.ids.length });
    this.syncTimer = setInterval(() => this.correctDrift(), 4000);
    if (this.track) this.start();
  }

  setTrack(track) { this.track = track; if (this.ready && !this.paused) this.start(); }
  expectedPos() { return (this.h.serverNow() - this.track.startedAt) / 1000; }
  position() { return this.ready && this.track && !this.audio.paused ? this.audio.currentTime : null; }
  currentVideoId() { return this.track ? this.ids[this.track.index] : null; }

  pickSource(info) { return info.sources.find(f => this.audio.canPlayType(MIME[f.split('.').pop()] || '') !== '') || info.sources[0]; }

  start() {
    const t = this.track, info = this.tracks[t.index];
    if (!info) return this.h.send({ t: 'pl-error', index: t.index });
    clearTimeout(this.startTimer);
    const pos = this.expectedPos();
    if (pos < 0) { this.startTimer = setTimeout(() => this.start(), -pos * 1000); return; }
    if (this.loadedIndex === t.index) return this.correctDrift(true);
    this.loadedIndex = t.index; this.reportedDuration = false;
    const url = '/music/' + encodeURIComponent(this.pickSource(info));
    this.audio.src = url;
    this.audio.addEventListener('loadedmetadata', () => { this.audio.currentTime = Math.max(0, this.expectedPos()); this.play(); }, { once: true });
    this.h.onTrack?.({ song: info.title, artist: info.artist, channel: info.credit || '', videoId: info.id, link: info.link });
    this.analyze(info, url);
  }

  play() { this.ctx.resume(); this.audio.play().then(() => this.h.onNeedTap?.(false)).catch(() => this.h.onNeedTap?.(true)); }
  tapToPlay() { if (this.ready) { this.play(); setTimeout(() => this.correctDrift(true), 400); } }

  onPlaying() {
    if (!this.reportedDuration && this.track && isFinite(this.audio.duration)) { this.reportedDuration = true; this.h.send({ t: 'pl-duration', index: this.track.index, d: this.audio.duration }); }
  }

  correctDrift(force) {
    if (!this.ready || this.paused || !this.track || this.loadedIndex !== this.track.index) return;
    if (this.audio.paused && !force) return;
    const want = this.expectedPos();
    if (isFinite(this.audio.duration) && want > this.audio.duration) return;
    if (Math.abs(this.audio.currentTime - want) > 0.25) this.audio.currentTime = Math.max(0, want); // own files can be synced tighter than YouTube
  }

  async analyze(info, url) {
    const key = 'pulseverse.analysis.v2.' + info.id;
    try { const c = JSON.parse(localStorage.getItem(key)); if (c) return this.h.onAnalysis?.(info.id, c); } catch {}
    try {
      const buf = await this.ctx.decodeAudioData(await (await fetch(url)).arrayBuffer());
      const ch = [...Array(buf.numberOfChannels).keys()].map(i => buf.getChannelData(i));
      const mono = new Float32Array(buf.length);
      for (const c of ch) for (let i = 0; i < mono.length; i++) mono[i] += c[i] / ch.length;
      const a = analyzeTrack(mono, buf.sampleRate);
      try { localStorage.setItem(key, JSON.stringify(a)); } catch {}
      this.h.onAnalysis?.(info.id, a);
    } catch (e) { console.warn('track analysis failed', e); }
  }

  setMuted(m) { this.muted = m; if (this.gain) this.gain.gain.value = m ? 0 : 1; }
  pause() { this.paused = true; this.audio.pause(); }
  resume() { this.paused = false; this.loadedIndex = -1; if (this.ready && this.track) this.start(); }
}
