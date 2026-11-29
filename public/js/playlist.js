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
          width: 200, height: 200,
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
