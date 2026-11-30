import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildAvatar, nameTag, animateAvatar, playEmote, randomAvatar, normalizeAvatar, SCHEMA } from './avatar.js';
import { Stage } from './stage.js';
import { Music, makeShow, GENRES } from './show.js';
import { SyncedPlaylist, HostedPlaylist, hostedTracks } from './playlist.js';
import { initEmotes, animFor } from './emotes.js';
import { setTextureQuality } from './textures.js';
import { LightDirector } from './director.js';
import { Graphics, TIERS, TIER_INFO } from './graphics.js';
import { ShowFX } from './fx.js';
import { RUNWAY } from './stadium.js';

/** A dark concert "room" with coloured stage glow and white rig lights, pre-filtered for PBR reflections. */
function concertEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color('#05030a');
  const panel = (color, w, h, pos, look, k = 1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(...look); env.add(m);
  };
  panel('#ff3df2', 30, 12, [0, 6, -20], [0, 0, 0], 2.5);   // LED wall glow
  panel('#00e5ff', 12, 4, [-18, 10, -12], [0, 0, 0], 2);
  panel('#00e5ff', 12, 4, [18, 10, -12], [0, 0, 0], 2);
  panel('#ffffff', 40, 3, [0, 22, 0], [0, 0, 0], 3);       // rig lights overhead
  panel('#ffd2a0', 20, 6, [0, 8, 24], [0, 0, 0], 0.8);     // front-of-house
  panel('#2a1f55', 80, 20, [0, -6, 0], [0, 10, 0], 1);      // floor bounce
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(env, 0.04);
  pm.dispose();
  return rt.texture;
}

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// ---------------------------------------------------------------------------
// Device profile: touch controls + quality tier
// ---------------------------------------------------------------------------
const isTouch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && !matchMedia('(pointer: fine)').matches);
const isMobile = isTouch || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
if (isTouch) document.body.classList.add('touch');
// Graphics mode: ?q=ultra|high|medium|battery|auto (for testing) or the saved ⚙️ setting
const savedGfx = new URLSearchParams(location.search).get('q') || store.get('pulseverse.gfx') || 'auto';

// ---------------------------------------------------------------------------
// Networking + clock sync
// ---------------------------------------------------------------------------
const clock = { offset: 0, epoch: Date.now(), samples: [] };
// ?t=<seconds> shifts this client's show clock (dev tool to preview any section)
const devShift = Number(new URLSearchParams(location.search).get('t')) || 0;
const freezeAt = new URLSearchParams(location.search).has('at') ? Number(new URLSearchParams(location.search).get('at')) : null; // dev: freeze the show for screenshots
const showTime = () => freezeAt ?? (Date.now() + clock.offset - clock.epoch) / 1000 + devShift;

let ws;
const handlers = {};
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => { for (let i = 0; i < 6; i++) setTimeout(() => send({ t: 'ping', c: Date.now() }), i * 150); setInterval(() => send({ t: 'ping', c: Date.now() }), 10000); };
  ws.onmessage = e => { const m = JSON.parse(e.data); handlers[m.t]?.(m); };
  ws.onclose = () => { if (me) addChat(null, 'Disconnected — refresh to rejoin', true); else setTimeout(connect, 1500); };
}
const send = m => ws?.readyState === 1 && ws.send(JSON.stringify(m));

handlers.pong = m => {
  const now = Date.now(), rtt = now - m.c;
  clock.epoch = m.e;
  clock.samples.push({ rtt, off: m.s + rtt / 2 - now });
  clock.samples.sort((a, b) => a.rtt - b.rtt);
  clock.samples = clock.samples.slice(0, 5);
  clock.offset = clock.samples[0].off; // lowest-latency sample is the most accurate
};

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
setTextureQuality({ size: isMobile && savedGfx !== 'ultra' ? 256 : 512, anisotropy: Math.min(isMobile ? 8 : 16, renderer.capabilities.getMaxAnisotropy()), floor: isMobile ? 512 : 1024 });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
camera.position.set(0, 8, 40);
scene.environment = concertEnvironment(renderer); // reflections on metal, gloss and leather
const stage = new Stage(scene, { npcs: isMobile ? 10 : 24, mobile: isMobile });
const fx = new ShowFX(scene, { mobile: isMobile, stage, stadium: stage.stadium });

// Rendering pipeline with quality tiers (effects scale down before resolution does)
const gfx = new Graphics(renderer, scene, camera, { mobile: isMobile, onTier: (tier, spec) => stage.setQuality(spec, renderer) });
gfx.setMode(savedGfx);

function resize() {
  const w = innerWidth, h = innerHeight;
  gfx.resize();
  camera.aspect = w / h; camera.fov = w < h ? 75 : 62; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------------------------------------------------------------------------
// Lobby: username, vibe and avatar customiser with live 3D preview
// ---------------------------------------------------------------------------
let genre = GENRES[store.get('pulseverse.genre')] ? store.get('pulseverse.genre') : 'playlist';
let show = makeShow(genre);
const music = new Music(showTime, genre);
const director = new LightDirector();
music.onNote = (type, delay) => director.noteEvent(type, delay);

for (const [id, g] of Object.entries(GENRES)) {
  const b = el('button', { type: 'button' }, el('b', { textContent: g.emoji }), el('span', { textContent: g.label }), el('small', { textContent: g.playlist ? g.tagline : `${g.bpm} BPM` }));
  b.dataset.v = id;
  b.onclick = () => { genre = id; show = makeShow(id); music.setGenre(id); store.set('pulseverse.genre', id); markVibe(); };
  $('vibes').append(b);
}
const markVibe = () => [...$('vibes').children].forEach(b => b.classList.toggle('on', b.dataset.v === genre));
markVibe();
// "Your music" only appears when tracks are listed in /music/tracks.json
const myMusicBtn = $('vibes').querySelector('[data-v=mymusic]');
myMusicBtn.hidden = true;
hostedTracks().then(t => { myMusicBtn.hidden = !t.length; if (!t.length && genre === 'mymusic') myMusicBtn.nextElementSibling?.click(); });

let look = normalizeAvatar(store.get('pulseverse.avatar2') || randomAvatar());
const previewCanvas = $('preview');
const pr = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: true });
pr.setPixelRatio(Math.min(devicePixelRatio, 2));
pr.toneMapping = THREE.ACESFilmicToneMapping;
const ps = new THREE.Scene();
ps.add(new THREE.HemisphereLight('#dcd6ff', '#2a1f55', 1.3));
const key = new THREE.DirectionalLight('#fff2e6', 2.2); key.position.set(1.5, 2.5, 3); ps.add(key);
const rim = new THREE.DirectionalLight('#ff3df2', 1.6); rim.position.set(-2, 1.5, -2); ps.add(rim);
const pcam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
const camFull = { pos: new THREE.Vector3(0, 1.0, 4.9), look: new THREE.Vector3(0, 0.98, 0) };
const camFace = { pos: new THREE.Vector3(0, 1.7, 1.25), look: new THREE.Vector3(0, 1.66, 0) };
let camTarget = camFull;
pcam.position.copy(camFull.pos); pcam.lookAt(camFull.look);
let previewAvatar, activeTab = 'Body', previewYaw = 0, previewDrag = null;
previewCanvas.style.touchAction = 'none';
previewCanvas.addEventListener('pointerdown', e => { previewDrag = e.clientX; previewCanvas.setPointerCapture(e.pointerId); });
previewCanvas.addEventListener('pointermove', e => { if (previewDrag === null) return; previewYaw += (e.clientX - previewDrag) * 0.012; previewDrag = e.clientX; });
previewCanvas.addEventListener('pointerup', () => { previewDrag = null; });
const label = k => SCHEMA.labels[k] || k.charAt(0).toUpperCase() + k.slice(1);
function rebuildPreview() {
  const rot = previewAvatar?.rotation.y || 0;
  if (previewAvatar) ps.remove(previewAvatar);
  previewAvatar = buildAvatar(look);
  previewAvatar.rotation.y = rot;
  ps.add(previewAvatar);
  store.set('pulseverse.avatar2', look);
  renderCustomizer();
}
function renderCustomizer() {
  const tabs = $('custom-tabs'), panel = $('custom-panel');
  tabs.replaceChildren(...SCHEMA.tabs.map(t => el('button', { type: 'button', role: 'tab', className: t.name === activeTab ? 'on' : '', textContent: t.name, onclick: () => { activeTab = t.name; camTarget = t.name === 'Face' || t.name === 'Hair' ? camFace : camFull; renderCustomizer(); } })));
  const tab = SCHEMA.tabs.find(t => t.name === activeTab);
  panel.replaceChildren(...tab.keys.map(k => {
    const row = el('div', { className: SCHEMA.colors[k] ? 'swatches' : 'chips' });
    if (SCHEMA.colors[k]) for (const v of SCHEMA.colors[k]) {
      const b = el('button', { type: 'button', title: v, className: look[k] === v ? 'on' : '', onclick: () => { look[k] = v; rebuildPreview(); } });
      b.style.background = v; row.append(b);
    } else for (const v of SCHEMA.options[k]) {
      row.append(el('button', { type: 'button', className: look[k] === v ? 'on' : '', textContent: label(v), onclick: () => { look[k] = v; rebuildPreview(); playEmote(previewAvatar, 'wave'); } }));
    }
    return el('div', { className: 'group' }, el('span', { textContent: label(k) }), row);
  }));
}
$('randomize').onclick = () => { look = randomAvatar(); rebuildPreview(); playEmote(previewAvatar, 'spin'); };
rebuildPreview();

const nameInput = $('username'), nameStatus = $('name-status'), joinBtn = $('join');
nameInput.value = store.get('pulseverse.name') || '';
let checkTimer, nameOk = false;
function checkName() {
  const v = nameInput.value.trim();
  nameOk = false; joinBtn.disabled = true;
  nameStatus.className = '';
  if (!/^[A-Za-z0-9_]{3,16}$/.test(v)) { nameStatus.textContent = '3–16 letters, numbers or _'; if (v) nameStatus.className = 'bad'; return; }
  nameStatus.textContent = 'Checking…';
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    try {
      const r = await (await fetch('/api/check-name?name=' + encodeURIComponent(v))).json();
      if (nameInput.value.trim() !== v) return;
      nameOk = r.ok;
      nameStatus.textContent = r.ok ? `✓ ${v} is available` : r.reason;
      nameStatus.className = r.ok ? 'ok' : 'bad';
      joinBtn.disabled = !r.ok;
    } catch { nameStatus.textContent = 'Server unreachable'; }
  }, 250);
}
nameInput.addEventListener('input', checkName);
nameInput.addEventListener('keydown', e => { if (e.key === 'Enter' && nameOk) join(); });
if (nameInput.value) checkName();
joinBtn.onclick = () => join();

function join() {
  if (!nameOk) return;
  $('join-error').textContent = '';
  music.unlock(); // inside the tap/click: required by iOS, Android and Safari
  send({ t: 'join', name: nameInput.value.trim(), avatar: look, genre });
}
handlers['join-error'] = m => { $('join-error').textContent = m.reason; checkName(); };

// ---------------------------------------------------------------------------
// In-show state
// ---------------------------------------------------------------------------
let me = null;
const others = new Map();
const blocked = new Set();
let arenaRadius = 48;
let myName = '';

function spawnAvatar(p) {
  const obj = buildAvatar(p.avatar);
  obj.position.set(p.x, p.y, p.z);
  obj.rotation.y = p.ry;
  obj.userData.playerId = p.id;
  scene.add(obj);
  return obj;
}
function setTag(entry, isMe) {
  if (entry.tag) entry.obj.remove(entry.tag);
  entry.tag = nameTag(entry.name + (entry.social ? ' 🔗' : ''), isMe ? '#4dffa6' : '#ffffff');
  entry.obj.add(entry.tag);
}

async function keepAwake() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) keepAwake(); });

handlers.welcome = m => {
  myName = m.self.name;
  store.set('pulseverse.name', myName);
  arenaRadius = m.arenaRadius;
  if (m.genre !== genre) { genre = m.genre; show = makeShow(genre); music.setGenre(genre); }
  startAudio(m);
  me = { id: m.id, name: myName, social: false, obj: spawnAvatar(m.self), vy: 0 };
  setTag(me, true);
  for (const p of m.players) addOther(p);
  $('room-id').textContent = m.room;
  $('vibe-name').textContent = `${GENRES[genre].emoji} ${GENRES[genre].label}`;
  updateCount();
  $('lobby').hidden = true; $('hud').hidden = false;
  if (document.fullscreenEnabled && isTouch) $('fullscreen').hidden = false;
  pr.dispose();
  keepAwake();
  addChat(null, `Welcome, ${myName}! You're on ${GENRES[genre].label} Stage ${m.room}.`, true);
  camYaw = Math.atan2(me.obj.position.x, me.obj.position.z + 32);
  if (savedSocial().on) setSocial(true);
};

function addOther(p) {
  const entry = { id: p.id, obj: spawnAvatar(p), name: p.name, social: p.social, target: new THREE.Vector3(p.x, p.y, p.z), ry: p.ry, anim: p.anim };
  setTag(entry, false);
  others.set(p.id, entry);
}
handlers['player-joined'] = m => { addOther(m.player); updateCount(); };
handlers['player-left'] = m => { const o = others.get(m.id); if (o) scene.remove(o.obj); others.delete(m.id); updateCount(); };
handlers['player-social'] = m => { const o = others.get(m.id); if (o) { o.social = m.on; setTag(o, false); renderPeople(); } };
handlers.state = m => {
  for (const [id, x, y, z, ry, anim] of m.s) {
    const o = others.get(id);
    if (o) { o.target.set(x, y, z); o.ry = ry; o.anim = anim; }
  }
};
handlers.emote = m => {
  const o = m.id === me?.id ? null : others.get(m.id);
  if (o) { playEmote(o.obj, animFor(m.e)); popEmoji(o.obj, m.e); }
};
handlers.chat = m => { if (!blocked.has(m.id)) addChat(m.name, m.text, m.system); };
const updateCount = () => { $('player-count').textContent = others.size + 1; renderPeople(); };

// ---------------------------------------------------------------------------
// Chat, emotes, buttons
// ---------------------------------------------------------------------------
function addChat(name, text, system) {
  const li = el('li', { className: system ? 'sys' : '' });
  if (name) li.append(el('b', { textContent: name }));
  li.append(document.createTextNode(text)); // text only: no HTML injection
  const log = $('chat-log');
  log.append(li);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
const chatInput = $('chat-input');
let lastChatSent = { text: '', at: 0 };
chatInput.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.isComposing || e.keyCode === 229) return; // mobile keyboards: ignore Enter while composing a word
  if (e.key === 'Enter') {
    e.preventDefault();
    const text = chatInput.value.trim();
    const now = Date.now();
    // The message is shown only when the server echoes it back (once, after contact redaction),
    // and an identical message within 1s is treated as an accidental double-send.
    if (text && !(text === lastChatSent.text && now - lastChatSent.at < 1000)) { send({ t: 'chat', text }); lastChatSent = { text, at: now }; }
    chatInput.value = ''; chatInput.blur();
    document.body.classList.remove('chat-open');
  }
  if (e.key === 'Escape') { chatInput.blur(); document.body.classList.remove('chat-open'); }
});
$('chat-toggle').onclick = () => {
  const open = document.body.classList.toggle('chat-open');
  if (open) chatInput.focus(); else chatInput.blur();
};

const floaters = [];
const emojiTex = new Map();
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif';
function popEmoji(obj, e) {
  if (!emojiTex.has(e)) {
    const c = el('canvas', { width: 128, height: 128 });
    const g = c.getContext('2d'); g.font = `96px ${EMOJI_FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, 64, 72);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    emojiTex.set(e, tex);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: emojiTex.get(e), transparent: true, depthTest: false }));
  s.scale.setScalar(0.9); s.position.set((Math.random() - 0.5) * 0.4, 2.6, 0);
  s.renderOrder = 11;
  obj.add(s);
  floaters.push({ s, obj, life: 1.8 });
}
function emote(emoji, anim = animFor(emoji)) {
  if (!me) return;
  playEmote(me.obj, anim); popEmoji(me.obj, emoji);
  send({ t: 'emote', e: emoji });
}
const emotes = initEmotes({ bar: $('emote-bar'), picker: $('emoji-picker'), onEmote: (e, anim) => emote(e, anim) });

let muted = false, synthOn = false;
const applyMute = () => { music.setMuted(muted || !synthOn); playlist?.setMuted(muted); };
$('mute').onclick = () => { muted = !muted; music.unlock(); applyMute(); $('mute').textContent = muted ? '🔇' : '🔊'; };

// ---------------------------------------------------------------------------
// Music: synced YouTube playlist (credits scroll in the stadium) or the synth set
// ---------------------------------------------------------------------------
let playlist = null;
const serverNow = () => Date.now() + clock.offset;
function useSynth(on) {
  synthOn = on;
  if (on) { music.setGenre(GENRES[genre].playlist ? 'edm' : genre); music.start(); director.setAnalyser(music.analyser); }
  else director.setAnalyser(null); // YouTube audio can't be read: lights follow the beat grid
  applyMute();
}
function startAudio(m) {
  if (!GENRES[genre].playlist) { useSynth(true); return; }
  if (GENRES[genre].hosted) { startHosted(m); return; }
  showTile(true); $('tap-btn').hidden = false;
  playlist = new SyncedPlaylist($('yt-mount'), {
    serverNow, send, canStart: () => screenVisible,
    onPlaying: on => stage.setVideoActive(on),
    onTrack: showCredit,
    onNeedTap: need => { $('np-tap').hidden = !need; },
    onStatus: text => {
      if (!playlist?.failed) return;
      showTile(false); $('tap-btn').hidden = true; stage.setVideoActive(false);
      stage.nowPlaying = '';
      toast(text, 6000);
      useSynth(true);
    },
  });
  playlist.init();
  if (m.playlist) playlist.setTrack(m.playlist);
}
handlers['pl-track'] = m => playlist?.setTrack(m);

// Hosted tracks: real audio we can analyse -> live onsets + offline beat grid / phrase map.
function startHosted(m) {
  playlist = new HostedPlaylist({
    serverNow, send,
    audioCtx: () => { music.unlock(); return music.ctx; },
    onTrack: showCredit,
    onNeedTap: need => { $('np-tap').hidden = !need; },
    onStatus: text => { if (playlist?.failed) { toast(text, 5000); useSynth(true); } },
    onAnalysis: (id, a) => {
      if (id !== currentCredit?.videoId) return;
      beatGrid = { bpm: a.bpm, offset: a.offset, synced: true };
      director.setStructure(a, () => playlist?.position());
    },
  });
  playlist.init().then(() => { if (!playlist.failed) director.setAnalyser(playlist.analyser); });
  if (m.playlist) playlist.setTrack(m.playlist);
}
$('np-tap').onclick = () => {
  playlist?.tapToPlay();
  // Some browsers (iOS Safari) only start a video from a tap inside the player itself:
  // let the big screen take taps for a few seconds.
  tile.classList.add('tappable'); setTimeout(() => tile.classList.remove('tappable'), 8000);
};

// Credits are shown only inside the stadium (LED wall + ribbon board).
function showCredit(c) {
  stage.nowPlaying = `${c.song} — ${c.artist}${c.channel ? (playlist instanceof HostedPlaylist ? ` · ${c.channel}` : ` · Music provided by ${c.channel}`) : ''}`;
  currentCredit = c;
  beatGrid = DEFAULT_GRID; $('tap-btn').classList.remove('synced');
  if (!(playlist instanceof HostedPlaylist)) send({ t: 'beat-get', videoId: c.videoId });
  else director.setStructure(null);
}
let currentCredit = null;

// ---------------------------------------------------------------------------
// Beat grid for YouTube songs. Browsers can't read audio from the YouTube
// player, so fans tap along once; the tempo + phase is saved for everyone.
// ---------------------------------------------------------------------------
const DEFAULT_GRID = { bpm: 128, offset: 0, synced: false };
let beatGrid = DEFAULT_GRID;
handlers['beat-grid'] = m => {
  if (m.videoId !== currentCredit?.videoId) return;
  beatGrid = { bpm: m.bpm, offset: m.offset, synced: true };
  $('tap-btn').classList.add('synced'); $('tap-btn').title = `Lights synced${m.by ? ' by ' + m.by : ''} · tap to re-sync`;
  if (m.fresh) toast(`🥁 Lights synced to this song${m.by ? ' by ' + m.by : ''}`, 3500);
};
handlers['beat-none'] = m => { if (m.videoId === currentCredit?.videoId) { beatGrid = DEFAULT_GRID; $('tap-btn').classList.remove('synced'); $('tap-btn').title = 'Tap along to sync the lights to this song'; } };

/** Least-squares fit of tap times to a beat grid. Returns null if the taps are too uneven. */
export function fitBeats(times) {
  if (times.length < 16) return null;
  const iv = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b);
  const med = iv[Math.floor(iv.length / 2)];
  if (!(med > 0.25 && med < 1.5)) return null;
  const k = times.map(x => Math.round((x - times[0]) / med));
  const n = times.length, mk = k.reduce((a, b) => a + b) / n, mt = times.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (k[i] - mk) * (times[i] - mt); sxx += (k[i] - mk) ** 2; }
  let P = sxy / sxx; const c = mt - P * mk;
  const rms = Math.sqrt(times.reduce((a, x, i) => a + (x - (c + P * k[i])) ** 2, 0) / n);
  if (rms > 0.04 || rms / P > 0.08) return null;
  let bpm = 60 / P;
  while (bpm < 80) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  // Dance tracks use whole-number tempos; snapping avoids drift over a 3-4 minute song.
  if (Math.abs(bpm - Math.round(bpm)) < 0.75) bpm = Math.round(bpm);
  P = 60 / bpm;
  // re-anchor the phase on the taps with the exact period
  const kk = times.map(x => Math.round((x - times[0]) / P));
  const phase = Math.atan2(...['sin', 'cos'].map(f => times.reduce((a, x, i) => a + Math[f](2 * Math.PI * (x - kk[i] * P) / P), 0)));
  const offset = (((phase / (2 * Math.PI)) * P) % P + P) % P;
  return { bpm, offset: +offset.toFixed(3) };
}

const tapPad = $('tap-pad');
let taps = [], tapIdle;
$('tap-btn').onclick = () => {
  if (!playlist || playlist.paused || playlist.position() === null) { toast('Start the song first, then tap along.'); return; }
  taps = []; $('tap-count').textContent = 'Tap on every beat (16 taps, ~8 seconds)'; tapPad.hidden = false;
};
$('tap-cancel').onclick = () => { tapPad.hidden = true; };
$('tap-hit').addEventListener('pointerdown', e => {
  e.preventDefault();
  const pos = playlist?.position();
  if (pos == null) return;
  taps.push(pos);
  $('tap-hit').animate([{ transform: 'scale(0.9)' }, { transform: 'scale(1)' }], { duration: 120 });
  $('tap-count').textContent = taps.length < 16 ? `${taps.length} / 16 — keep going` : `${taps.length} taps — stop to finish`;
  clearTimeout(tapIdle);
  if (taps.length >= 32) return finishTaps();
  tapIdle = setTimeout(finishTaps, 1600);
});
function finishTaps() {
  clearTimeout(tapIdle);
  if (taps.length < 16) { tapPad.hidden = true; toast('Need at least 16 taps to sync the lights.'); return; }
  tapPad.hidden = true;
  const grid = fitBeats(taps);
  if (!grid) { toast('Taps were a bit uneven, so the lights weren\'t changed. Try again!'); return; }
  beatGrid = { ...grid, synced: true };
  send({ t: 'beat-tap', videoId: currentCredit?.videoId, ...grid });
}

// YouTube video mapped onto the stadium's centre screen. The player element is
// 640x360 (above YouTube's minimum size); a CSS perspective transform places it on
// the screen's projected corners every frame. Playback only *starts* while the
// screen is at least half on-screen, per YouTube's autoplay rule.
const tile = $('np');
const VW = 640, VH = 360;
let screenVisible = false;
function showTile(on) { tile.hidden = !on; }
/** CSS matrix3d mapping the w x h element rectangle onto quad p = [TL, TR, BR, BL] (Heckbert's square-to-quad). */
function quadMatrix(w, h, p) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / den, hh = (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + g * y1, e = y3 - y0 + hh * y3;
  return `matrix3d(${[a / w, d / w, 0, g / w, b / h, e / h, 0, hh / h, 0, 0, 1, 0, x0, y0, 0, 1].map(v => +v.toFixed(6)).join(',')})`;
}
const _v = new THREE.Vector3();
function placeVideo() {
  if (tile.hidden) { screenVisible = false; return; }
  const pts = [];
  for (const c of stage.videoCorners()) {
    _v.copy(c).applyMatrix4(camera.matrixWorldInverse);
    if (_v.z > -0.5) { tile.style.visibility = 'hidden'; screenVisible = false; return; } // behind the camera
    _v.copy(c).project(camera);
    pts.push([(_v.x + 1) / 2 * innerWidth, (1 - _v.y) / 2 * innerHeight]);
  }
  // how much of the screen is inside the viewport (bounding-box estimate)
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const iw = Math.max(0, Math.min(innerWidth, Math.max(...xs)) - Math.max(0, Math.min(...xs)));
  const ih = Math.max(0, Math.min(innerHeight, Math.max(...ys)) - Math.max(0, Math.min(...ys)));
  screenVisible = bw * bh > 0 && (iw * ih) / (bw * bh) >= 0.5;
  // guard against near-degenerate projections (screen seen almost edge-on) that would stretch the player
  const area = Math.abs(pts.reduce((acc, p, i) => { const q = pts[(i + 1) % 4]; return acc + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const m = quadMatrix(VW, VH, pts);
  const ok = !/NaN|Infinity/.test(m) && area > 400 && area > bw * bh * 0.35 && bw < innerWidth * 3 && bh < innerHeight * 3;
  tile.style.visibility = ok && iw * ih > 0 ? 'visible' : 'hidden';
  if (ok) tile.style.transform = m;
}

// ⚙️ Graphics menu
$('gfx-btn').onclick = () => showModal((card, close) => {
  card.append(el('h2', { textContent: 'Graphics' }), el('p', { className: 'hint', textContent: `Now: ${TIER_INFO[gfx.tier].label} · ${gfx.fps ? Math.round(gfx.fps) + ' fps · ' : ''}${Math.round(innerWidth * gfx.ratio)}×${Math.round(innerHeight * gfx.ratio)} px` }));
  const opts = [['auto', 'Auto (recommended)', 'Best quality your device can keep smooth'], ...[...TIERS].reverse().map(t => [t, TIER_INFO[t].label, TIER_INFO[t].desc])];
  for (const [mode, label, desc] of opts) {
    card.append(el('button', { className: 'btn' + (gfx.mode === mode ? ' go' : ''), onclick: () => { gfx.setMode(mode); store.set('pulseverse.gfx', mode); close(); toast(`Graphics: ${label}`); } },
      el('div', { textContent: label }), el('small', { textContent: desc, style: 'display:block;font-weight:400;opacity:.75' })));
  }
  card.append(el('button', { className: 'btn', textContent: 'Close', onclick: close }));
}, 'gfx');

$('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation?.lock?.('landscape'); }
  } catch {}
};

function toast(text, ms = 3500) {
  const t = el('div', { className: 'toast', textContent: text });
  $('toasts').append(t);
  setTimeout(() => t.remove(), ms);
}

// ---------------------------------------------------------------------------
// Social: consent-based handle exchange
// ---------------------------------------------------------------------------
const HANDLE_RULES = {
  instagram: { re: /^[A-Za-z0-9._]{1,30}$/, label: 'Instagram', icon: '📸', url: h => `https://www.instagram.com/${encodeURIComponent(h)}/` },
  snapchat: { re: /^[A-Za-z][A-Za-z0-9._-]{2,14}$/, label: 'Snapchat', icon: '👻', url: h => `https://www.snapchat.com/add/${encodeURIComponent(h)}` },
  discord: { re: /^[a-z0-9_.]{2,32}$/, label: 'Discord', icon: '🎮', url: null },
};
const normHandle = (k, v) => { v = (v || '').trim().replace(/^@/, ''); return k === 'discord' ? v.toLowerCase() : v; };
function myHandles() {
  const out = {};
  for (const k in HANDLE_RULES) { const v = normHandle(k, $('h-' + k).value); if (v && HANDLE_RULES[k].re.test(v)) out[k] = v; }
  return out;
}
const savedSocial = () => store.get('pulseverse.social') || {};

// restore remembered handles (only if the user opted in to remembering)
(() => {
  const s = savedSocial();
  if (s.handles) for (const k in HANDLE_RULES) $('h-' + k).value = s.handles[k] || '';
  $('remember-handles').checked = !!s.handles;
  $('age-ok').checked = !!s.age;
})();
function persistSocial() {
  if ($('remember-handles').checked) store.set('pulseverse.social', { handles: myHandles(), age: $('age-ok').checked, on: !!me?.social });
  else store.del('pulseverse.social');
}
function validateHandleInputs() {
  const bad = [];
  for (const k in HANDLE_RULES) {
    const v = normHandle(k, $('h-' + k).value);
    const ok = !v || HANDLE_RULES[k].re.test(v);
    $('h-' + k).style.borderColor = ok ? '' : 'var(--bad)';
    if (!ok) bad.push(HANDLE_RULES[k].label);
  }
  $('handle-status').textContent = bad.length ? `That doesn't look like a valid ${bad.join(' / ')} username.` : '';
  $('handle-status').className = bad.length ? 'error' : '';
}
for (const k in HANDLE_RULES) $('h-' + k).addEventListener('input', () => { validateHandleInputs(); persistSocial(); if (me?.social && !Object.keys(myHandles()).length) setSocial(false); });
$('remember-handles').onchange = persistSocial;
$('age-ok').onchange = () => { if (!$('age-ok').checked && me?.social) setSocial(false); persistSocial(); };
$('social-on').onchange = () => setSocial($('social-on').checked);

function setSocial(on) {
  if (on && !$('age-ok').checked) { toast('Please confirm you are 13 or older first.'); on = false; }
  if (on && !Object.keys(myHandles()).length) { toast('Add at least one valid username first.'); on = false; }
  $('social-on').checked = on;
  if (!me) return;
  me.social = on;
  setTag(me, true);
  $('social-dot').hidden = !on;
  send({ t: 'social-optin', on });
  persistSocial();
  renderPeople();
}

// panels
function togglePanel(id) {
  for (const p of ['people-panel', 'social-panel']) $(p).hidden = p === id ? !$(p).hidden : true;
  if (id === 'people-panel') renderPeople();
}
$('people-btn').onclick = () => togglePanel('people-panel');
$('social-btn').onclick = () => togglePanel('social-panel');
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { b.closest('.panel').hidden = true; });

function renderPeople() {
  const list = $('people-list');
  if ($('people-panel').hidden) return;
  list.replaceChildren();
  if (me) list.append(el('li', { className: 'me' }, el('span', { className: 'nm', textContent: `${me.name} (you)${me.social ? ' 🔗' : ''}` })));
  for (const o of others.values()) {
    const li = el('li', {}, el('span', { className: 'nm', textContent: o.name + (o.social ? ' 🔗' : '') + (blocked.has(o.id) ? ' · blocked' : '') }));
    if (o.social && me?.social && !blocked.has(o.id)) li.append(el('button', { className: 'mini go', textContent: 'Connect', onclick: () => requestConnect(o.id) }));
    li.append(el('button', { className: 'mini', textContent: '⋯', title: 'More', onclick: () => openPlayerCard(o.id) }));
    list.append(li);
  }
}

function requestConnect(id) {
  if (!me?.social) { toast('Turn on "Open to connect" in 🔗 Connect first.'); togglePanel('social-panel'); return; }
  send({ t: 'connect-req', to: id });
}

// modal queue so requests never stack on top of each other
const modalQueue = [];
let modalOpen = null;
function showModal(build, key) {
  modalQueue.push({ build, key });
  if (!modalOpen) nextModal();
}
function nextModal() {
  const item = modalQueue.shift();
  if (!item) { modalOpen = null; $('modal').hidden = true; return; }
  modalOpen = item;
  const card = $('modal-card');
  card.replaceChildren();
  item.build(card, nextModal);
  $('modal').hidden = false;
}
function dropModals(key) {
  for (let i = modalQueue.length - 1; i >= 0; i--) if (modalQueue[i].key === key) modalQueue.splice(i, 1);
  if (modalOpen?.key === key) nextModal();
}

function openPlayerCard(id) {
  const o = others.get(id);
  if (!o) return;
  showModal((card, close) => {
    const isBlocked = blocked.has(id);
    card.append(
      el('h2', { textContent: o.name }),
      el('p', { className: 'hint', textContent: o.social ? '🔗 Open to swapping socials' : 'Not sharing socials right now' }),
    );
    const row = el('div', { className: 'row' });
    if (o.social && !isBlocked) row.append(el('button', { className: 'btn go', textContent: 'Request to connect', onclick: () => { close(); requestConnect(id); } }));
    row.append(el('button', { className: 'btn', textContent: '👋 Wave', onclick: () => { close(); emote('👋'); } }));
    card.append(row);
    card.append(el('div', { className: 'row' },
      el('button', { className: 'btn', textContent: isBlocked ? 'Unblock' : '🚫 Block', onclick: () => {
        close();
        if (isBlocked) { blocked.delete(id); send({ t: 'unblock', id }); toast(`${o.name} unblocked`); renderPeople(); }
        else send({ t: 'block', id });
      } }),
      el('button', { className: 'btn', textContent: '⚑ Report', onclick: () => { close(); openReport(id); } }),
    ));
    card.append(el('button', { className: 'btn', textContent: 'Close', onclick: close }));
  }, `card:${id}`);
}

function openReport(id) {
  const o = others.get(id);
  if (!o) return;
  showModal((card, close) => {
    card.append(el('h2', { textContent: `Report ${o.name}` }), el('p', { className: 'hint', textContent: 'What happened? Reports are reviewed by moderators.' }));
    for (const r of ['Harassment or bullying', 'Pressuring me for personal info', 'Inappropriate name or behaviour', 'Spam or scam']) {
      card.append(el('button', { className: 'btn', textContent: r, onclick: () => { send({ t: 'report', id, reason: r }); close(); } }));
    }
    card.append(el('button', { className: 'btn', textContent: 'Cancel', onclick: close }));
  }, `report:${id}`);
}

handlers['connect-error'] = m => toast(m.reason);
handlers['connect-sent'] = m => toast(`Request sent to ${m.name}. They have 45s to respond.`);
handlers['connect-incoming'] = m => {
  showModal((card, close) => {
    card.append(
      el('h2', { textContent: `🔗 ${m.name} wants to connect` }),
      el('p', { className: 'hint', textContent: 'If you accept, you each choose which usernames to share. Nothing is revealed unless you both share.' }),
      el('div', { className: 'row' },
        el('button', { className: 'btn go', textContent: 'Accept', onclick: () => { send({ t: 'connect-resp', from: m.from, accept: true }); close(); } }),
        el('button', { className: 'btn', textContent: 'Not now', onclick: () => { send({ t: 'connect-resp', from: m.from, accept: false }); close(); } }),
      ),
      el('button', { className: 'btn', textContent: '🚫 Block this person', onclick: () => { send({ t: 'block', id: m.from }); close(); } }),
    );
  }, `ex:${m.from}`);
};
handlers['connect-open'] = m => {
  dropModals(`ex:${m.with}`);
  showModal((card, close) => {
    const mine = myHandles();
    card.append(
      el('h2', { textContent: `Share with ${m.name}` }),
      el('p', { className: 'hint', textContent: `Pick what ${m.name} can see. They only see it if they also share with you.` }),
    );
    const boxes = [];
    const shareBtn = el('button', { className: 'btn go', textContent: 'Share selected', disabled: true, onclick: () => {
      const handles = {};
      boxes.filter(b => b.checked).forEach(b => { handles[b.dataset.k] = mine[b.dataset.k]; });
      send({ t: 'connect-share', with: m.with, handles });
      close();
    } });
    for (const [k, v] of Object.entries(mine)) {
      const cb = el('input', { type: 'checkbox' }); cb.dataset.k = k;
      cb.onchange = () => { shareBtn.disabled = !boxes.some(b => b.checked); };
      boxes.push(cb);
      card.append(el('label', { className: 'check' }, cb, `${HANDLE_RULES[k].icon} ${HANDLE_RULES[k].label}: ${k === 'discord' ? '' : '@'}${v}`));
    }
    card.append(el('div', { className: 'row' }, shareBtn, el('button', { className: 'btn', textContent: 'Cancel', onclick: () => { send({ t: 'connect-cancel', with: m.with }); close(); } })));
  }, `ex:${m.with}`);
};
handlers['connect-waiting'] = m => toast(`Waiting for ${m.name} to choose what to share…`, 5000);
handlers['connect-reveal'] = m => {
  dropModals(`ex:${m.with}`);
  addConnection(m.name, m.handles);
  showModal((card, close) => {
    card.append(el('h2', { textContent: `🎉 You're connected with ${m.name}` }), handleChips(m.handles),
      el('p', { className: 'hint', textContent: 'Saved under 🔗 Connect → Connections from this show.' }),
      el('button', { className: 'btn go', textContent: 'Nice!', onclick: close }));
  }, `ex:${m.with}`);
};
handlers['connect-closed'] = m => {
  dropModals(`ex:${m.with}`);
  const msg = { declined: `${m.name} isn't available to connect right now.`, expired: `Connect with ${m.name} timed out.`, cancelled: `Connect with ${m.name} was cancelled.`, left: `${m.name} left the show.` }[m.reason];
  if (msg) toast(msg);
};
handlers.blocked = m => { blocked.add(m.id); toast(`${m.name} is blocked. They can't message or request you.`); renderPeople(); };
handlers.reported = m => toast(`Thanks — your report about ${m.name} was sent.`);

function handleChips(handles) {
  const box = el('div', { className: 'handles' });
  for (const [k, v] of Object.entries(handles || {})) {
    const rule = HANDLE_RULES[k];
    if (!rule || typeof v !== 'string' || !rule.re.test(v)) continue; // never trust what arrives over the wire
    if (rule.url) box.append(el('a', { href: rule.url(v), target: '_blank', rel: 'noopener noreferrer', textContent: `${rule.icon} @${v}` }));
    else box.append(el('span', { textContent: `${rule.icon} ${v}`, title: 'Tap to copy', onclick: () => navigator.clipboard?.writeText(v).then(() => toast('Copied Discord username')) }));
  }
  return box;
}
function addConnection(name, handles) {
  const list = $('connections');
  list.querySelector('.empty')?.remove();
  list.append(el('li', {}, el('b', { textContent: name }), handleChips(handles)));
}

// ---------------------------------------------------------------------------
// Input: keyboard, joystick, touch look/pinch, mouse wheel / trackpad zoom
// ---------------------------------------------------------------------------
const keys = new Set();
const typing = () => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
addEventListener('keydown', e => {
  if (!me || typing() || !$('modal').hidden) return;
  if (e.key === 'Enter') { chatInput.focus(); e.preventDefault(); return; }
  const n = '123456'.indexOf(e.key);
  if (n >= 0 && e.key) emotes.quick(n);
  if (e.key === 'e' || e.key === 'E') emotes.toggle();
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// virtual joystick
const joy = { x: 0, y: 0, id: null };
const stick = $('joystick'), knob = $('knob');
stick.addEventListener('pointerdown', e => { joy.id = e.pointerId; stick.setPointerCapture(e.pointerId); moveJoy(e); e.preventDefault(); });
stick.addEventListener('pointermove', e => { if (e.pointerId === joy.id) moveJoy(e); });
const endJoy = e => { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.y = 0; knob.style.transform = ''; };
stick.addEventListener('pointerup', endJoy); stick.addEventListener('pointercancel', endJoy);
function moveJoy(e) {
  const r = stick.getBoundingClientRect(), max = r.width * 0.38;
  let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  const d = Math.hypot(dx, dy);
  if (d > max) { dx *= max / d; dy *= max / d; }
  knob.style.transform = `translate(${dx}px, ${dy}px)`;
  joy.x = dx / max; joy.y = dy / max;
}
const jumpBtn = $('jump-btn');
jumpBtn.addEventListener('pointerdown', e => { keys.add('Space'); e.preventDefault(); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => jumpBtn.addEventListener(ev, () => keys.delete('Space')));
document.addEventListener('contextmenu', e => { if (isTouch) e.preventDefault(); });

// camera: drag to look, pinch / wheel to zoom, tap a fan to open their card
let camYaw = 0, camPitch = 0.22, camDist = isMobile ? 10 : 9;
const pointers = new Map();
let pinchStart = 0, tap = null;
canvas.addEventListener('pointerdown', e => {
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchStart = Math.hypot(a.x - b.x, a.y - b.y); tap = null; }
  else tap = { x: e.clientX, y: e.clientY, t: performance.now() };
});
canvas.addEventListener('pointermove', e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  if (pointers.size === 2) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 0) camDist = Math.min(18, Math.max(4, camDist * (pinchStart / d)));
    pinchStart = d;
    return;
  }
  const sens = e.pointerType === 'touch' ? 0.008 : 0.005;
  camYaw -= (e.clientX - p.x) * sens;
  camPitch = Math.min(1.2, Math.max(0.05, camPitch + (e.clientY - p.y) * sens * 0.8));
  p.x = e.clientX; p.y = e.clientY;
});
const endPointer = e => {
  pointers.delete(e.pointerId);
  if (tap && e.type === 'pointerup' && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 8 && performance.now() - tap.t < 350) pickFan(e.clientX, e.clientY);
  tap = null;
};
canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('wheel', e => { e.preventDefault(); camDist = Math.min(18, Math.max(4, camDist * Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)))); }, { passive: false });
canvas.addEventListener('gesturestart', e => e.preventDefault()); // Safari: stop page zoom on trackpad pinch

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pickFan(x, y) {
  if (!me) return;
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hits = ray.intersectObjects([...others.values()].map(o => o.obj), true);
  for (const h of hits) {
    let n = h.object;
    while (n && n.userData.playerId === undefined) n = n.parent;
    if (n) return openPlayerCard(n.userData.playerId);
  }
}

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let last = performance.now(), lastSent = 0, lastSentPos = '', lastSection = null;
const tmp = new THREE.Vector3();

function bannerFor(sec) {
  const b = $('banner');
  b.textContent = sec.name.toUpperCase();
  b.classList.add('show');
  setTimeout(() => b.classList.remove('show'), 2600);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = showTime();
  let st = show.state(t);
  // Playlist songs: drive the lights from the song's own beat grid (tempo + first-beat offset)
  if (playlist && !playlist.paused && !playlist.failed) {
    const pos = playlist.position() ?? (playlist.track ? playlist.expectedPos() : null);
    if (pos !== null) { const g = beatGrid; const beat = (pos - g.offset) * g.bpm / 60; st = { ...st, beat: Math.max(0, beat), bar: Math.floor(beat / 4) + st.section.from }; }
  }
  const energy = music.energy() || st.section.energy * (0.45 + Math.pow(1 - (st.beat % 1), 3) * 0.4);

  // frozen dev clock (screenshots): no audio flows, so light from the beat position instead
  const cues = freezeAt != null ? undefined : director.update(dt, st);
  st.barPos = st.songT / show.BAR; st.barSec = show.BAR; // performer walk-outs follow the show clock
  stage.players = me ? [me.obj.position, ...[...others.values()].map(o => o.obj.position)] : [];
  stage.update(dt, st, energy, t, cues);
  for (const ev of stage.events.splice(0)) fx.bstageBurst(ev === 'bstage' ? 1.3 : 0.6); // performer on the B-stage

  if (st.section.name !== lastSection) {
    if (me && lastSection) bannerFor(st.section);
    lastSection = st.section.name;
    $('section-name').textContent = st.section.name;
  }
  const cd = $('countdown');
  if (st.section.intermission) cd.textContent = `Next show in ${Math.ceil(st.untilNextShow)}s`;
  else if (st.section.riser) cd.textContent = `Drop in ${Math.ceil(st.section.to * show.BAR - st.songT)}s`;
  else cd.textContent = '';

  if (me) {
    updateMe(dt, st);
    for (const o of others.values()) {
      o.obj.position.lerp(o.target, Math.min(1, dt * 10));
      let d = o.ry - o.obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      o.obj.rotation.y += d * Math.min(1, dt * 10);
      animateAvatar(o.obj, dt, st.beat, o.anim === 'walk', st.section.energy);
    }
    const p = me.obj.position;
    tmp.set(p.x + Math.sin(camYaw) * Math.cos(camPitch) * camDist, p.y + 1.5 + Math.sin(camPitch) * camDist, p.z + Math.cos(camYaw) * Math.cos(camPitch) * camDist);
    camera.position.lerp(tmp, Math.min(1, dt * 6));
    camera.lookAt(p.x, p.y + 3.4, p.z); // aim a little high so the stage screen stays in view
  } else {
    const a = t * 0.06;
    camera.position.set(Math.sin(a) * 38, 9 + Math.sin(t * 0.2) * 3, 8 + Math.cos(a) * 30);
    camera.lookAt(0, 8, -28);
    if (previewAvatar) {
      if (!previewDrag) previewYaw += (Math.sin(t * 0.5) * 0.25 - previewYaw) * Math.min(1, dt * 1.5); // face front, gentle sway
      previewAvatar.rotation.y = previewYaw;
      pcam.position.lerp(camTarget.pos, Math.min(1, dt * 4));
      pcam.lookAt(camTarget.look);
      animateAvatar(previewAvatar, dt, st.beat, false, 0.8);
      const w = previewCanvas.clientWidth, h = previewCanvas.clientHeight;
      if (w && previewCanvas.width !== Math.floor(w * pr.getPixelRatio())) { pr.setSize(w, h, false); pcam.aspect = w / h; pcam.updateProjectionMatrix(); }
      pr.render(ps, pcam);
    }
  }

  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt; f.s.position.y += dt * 1.2; f.s.material.opacity = Math.min(1, f.life);
    if (f.life <= 0) { f.obj.remove(f.s); floaters.splice(i, 1); }
  }

  const bpm = playlist ? beatGrid.bpm : show.genre.bpm;
  const crowdPos = me ? [me.obj.position, ...[...others.values()].map(o => o.obj.position)] : [];
  fx.update(dt, st, stage.cues, t, stage.colA, stage.colB, bpm, crowdPos);
  stage.renderImag(renderer, scene, st, t);
  gfx.render(t, 0.42 + stage.cues.kick * 0.3 * Math.min(1.2, stage.cues.level));
  placeVideo();
  window.__pulse && window.__pulse.frames++;
  requestAnimationFrame(frame);
}

function updateMe(dt, st) {
  const o = me.obj;
  let fwd = (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown'));
  let side = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'));
  let mag = fwd || side ? 1 : 0;
  if (joy.id !== null && Math.hypot(joy.x, joy.y) > 0.15) { fwd = -joy.y; side = joy.x; mag = Math.min(1, Math.hypot(joy.x, joy.y)); }
  const moving = mag > 0;
  if (moving) {
    const ang = Math.atan2(side, -fwd) + camYaw; // relative to camera
    const speed = 7 * mag;
    o.position.x += Math.sin(ang) * speed * dt;
    o.position.z += Math.cos(ang) * speed * dt;
    let d = ang - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    o.rotation.y += d * Math.min(1, dt * 12);
  }
  const r = Math.hypot(o.position.x, o.position.z);
  if (r > arenaRadius) { o.position.x *= arenaRadius / r; o.position.z *= arenaRadius / r; }
  const sd = Math.hypot(o.position.x, o.position.z + 32);
  if (sd < 24 && o.position.z > -32) { const k = 24 / sd; o.position.x *= k; o.position.z = (o.position.z + 32) * k - 32; }
  // runway and B-stage are fenced off
  const RW = RUNWAY.W + 0.25, bd = Math.hypot(o.position.x, o.position.z - RUNWAY.B_Z), BR = RUNWAY.B_R + 0.25;
  if (Math.abs(o.position.x) < RW && o.position.z > -12 && o.position.z < RUNWAY.B_Z && bd >= BR) o.position.x = Math.sign(o.position.x || 1) * RW;
  if (bd < BR) { const k = BR / (bd || 1); o.position.x *= k; o.position.z = RUNWAY.B_Z + (o.position.z - RUNWAY.B_Z) * k; }

  const floating = st.section.float;
  const ground = floating ? 2.5 + Math.sin(performance.now() / 900) * 1 : 0;
  const gravity = floating ? 4 : 22;
  if (keys.has('Space') && o.position.y <= ground + 0.05) me.vy = floating ? 5 : 8;
  me.vy -= gravity * dt;
  o.position.y += me.vy * dt;
  if (o.position.y < ground) { o.position.y = floating ? o.position.y + (ground - o.position.y) * dt * 3 : ground; me.vy = floating ? Math.max(me.vy, 0) : 0; }

  const anim = floating ? 'float' : o.position.y > 0.05 ? 'jump' : moving ? 'walk' : 'idle';
  animateAvatar(o, dt, st.beat, moving, st.section.energy);

  const now = performance.now();
  const pos = `${o.position.x.toFixed(2)},${o.position.y.toFixed(2)},${o.position.z.toFixed(2)},${o.rotation.y.toFixed(2)},${anim}`;
  if (now - lastSent > 100 && (pos !== lastSentPos || now - lastSent > 2000)) {
    send({ t: 'move', x: o.position.x, y: o.position.y, z: o.position.z, ry: o.rotation.y, anim });
    lastSent = now; lastSentPos = pos;
  }
}

connect();
requestAnimationFrame(frame);
window.__pulse = { frames: 0, place(x, z, yaw, pitch = 0.22) { if (me) { me.obj.position.set(x, 0, z); camYaw = yaw; camPitch = pitch; } }, showTime, clock, get show() { return show; }, get me() { return me && { x: me.obj.position.x, z: me.obj.position.z, social: me.social, emote: me.obj.userData.emote }; }, gfx, get floaters() { return floaters.length; }, get beatGrid() { return beatGrid; }, fitBeats, get nowPlaying() { return stage.nowPlaying; }, stage, fx, director, get cues() { return stage.cues; }, playlistPos: () => playlist?.position?.() ?? null };
