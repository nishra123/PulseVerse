import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildAvatar, nameTag, animateAvatar, playEmote, randomAvatar, OPTIONS, COLORS } from './avatar.js';
import { Stage } from './stage.js';
import { Music, showState, BAR } from './show.js';

const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------------------------------------------------------------------------
// Networking + clock sync
// ---------------------------------------------------------------------------
const clock = { offset: 0, epoch: Date.now(), samples: [] };
// ?t=<seconds> shifts this client's show clock (dev tool to preview any section)
const devShift = Number(new URLSearchParams(location.search).get('t')) || 0;
const showTime = () => (Date.now() + clock.offset - clock.epoch) / 1000 + devShift;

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
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
camera.position.set(0, 8, 40);
const stage = new Stage(scene);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 0.35);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const music = new Music(showTime);

// ---------------------------------------------------------------------------
// Lobby: username + avatar customiser with live 3D preview
// ---------------------------------------------------------------------------
let look = store.get('pulseverse.avatar') || randomAvatar();
const previewCanvas = $('preview');
const pr = new THREE.WebGLRenderer({ canvas: previewCanvas, antialias: true, alpha: true });
pr.setPixelRatio(Math.min(devicePixelRatio, 2));
const ps = new THREE.Scene();
ps.add(new THREE.HemisphereLight('#ffffff', '#3a2a80', 1.4));
const key = new THREE.DirectionalLight('#ffffff', 1.4); key.position.set(2, 3, 4); ps.add(key);
const pcam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
pcam.position.set(0, 1.25, 4.6); pcam.lookAt(0, 0.95, 0);
let previewAvatar;
function rebuildPreview() {
  if (previewAvatar) ps.remove(previewAvatar);
  previewAvatar = buildAvatar(look);
  ps.add(previewAvatar);
  store.set('pulseverse.avatar', look);
  document.querySelectorAll('[data-key]').forEach(el => {
    [...el.children].forEach(b => b.classList.toggle('on', b.dataset.v === look[el.dataset.key]));
  });
}
document.querySelectorAll('.chips').forEach(el => {
  for (const v of OPTIONS[el.dataset.key]) {
    const b = document.createElement('button'); b.textContent = v; b.dataset.v = v;
    b.onclick = () => { look[el.dataset.key] = v; rebuildPreview(); playEmote(previewAvatar, 'wave'); };
    el.append(b);
  }
});
document.querySelectorAll('.swatches').forEach(el => {
  for (const v of COLORS[el.dataset.key]) {
    const b = document.createElement('button'); b.style.background = v; b.dataset.v = v; b.title = v;
    b.onclick = () => { look[el.dataset.key] = v; rebuildPreview(); };
    el.append(b);
  }
});
$('randomize').onclick = () => { look = randomAvatar(); rebuildPreview(); playEmote(previewAvatar, 'spin'); };
rebuildPreview();

// username availability (debounced)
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
  music.start(); // must happen inside a user gesture for browsers to allow audio
  send({ t: 'join', name: nameInput.value.trim(), avatar: look });
}
handlers['join-error'] = m => { $('join-error').textContent = m.reason; checkName(); };

// ---------------------------------------------------------------------------
// In-show state
// ---------------------------------------------------------------------------
let me = null;        // { id, avatar(Object3D), vel, onGround }
const others = new Map();
let arenaRadius = 48;

function spawnAvatar(p, isMe) {
  const obj = buildAvatar(p.avatar);
  obj.add(nameTag(p.name, isMe ? '#4dffa6' : '#ffffff'));
  obj.position.set(p.x, p.y, p.z);
  obj.rotation.y = p.ry;
  scene.add(obj);
  return obj;
}

handlers.welcome = m => {
  store.set('pulseverse.name', nameInput.value.trim());
  arenaRadius = m.arenaRadius;
  me = { id: m.id, obj: spawnAvatar(m.self, true), vy: 0, anim: 'idle' };
  for (const p of m.players) addOther(p);
  $('room-id').textContent = m.room;
  updateCount();
  $('lobby').hidden = true; $('hud').hidden = false;
  pr.dispose();
  addChat(null, `Welcome, ${m.self.name}! You're on Stage ${m.room}.`, true);
  camYaw = Math.atan2(me.obj.position.x, me.obj.position.z + 32);
};

function addOther(p) {
  const obj = spawnAvatar(p, false);
  others.set(p.id, { obj, name: p.name, target: new THREE.Vector3(p.x, p.y, p.z), ry: p.ry, anim: p.anim });
}
handlers['player-joined'] = m => { addOther(m.player); updateCount(); };
handlers['player-left'] = m => { const o = others.get(m.id); if (o) scene.remove(o.obj); others.delete(m.id); updateCount(); };
handlers.state = m => {
  for (const [id, x, y, z, ry, anim] of m.s) {
    const o = others.get(id);
    if (o) { o.target.set(x, y, z); o.ry = ry; o.anim = anim; }
  }
};
handlers.emote = m => {
  const o = m.id === me?.id ? null : others.get(m.id);
  if (o) { playEmote(o.obj, m.e); popEmoji(o.obj, m.e); }
};
handlers.chat = m => addChat(m.name, m.text, m.system);
const updateCount = () => { $('player-count').textContent = others.size + 1; };

// chat
function addChat(name, text, system) {
  const li = document.createElement('li');
  if (system) li.className = 'sys';
  if (name) { const b = document.createElement('b'); b.textContent = name; li.append(b); }
  li.append(document.createTextNode(text)); // textContent only: no HTML injection
  const log = $('chat-log');
  log.append(li);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
const chatInput = $('chat-input');
chatInput.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const text = chatInput.value.trim();
    if (text) { send({ t: 'chat', text }); addChat(nameInput.value.trim(), text); }
    chatInput.value = ''; chatInput.blur();
  }
  if (e.key === 'Escape') chatInput.blur();
});

// emotes
const EMOJI = { dance: '💃', wave: '👋', cheer: '🙌', heart: '❤️', spin: '🌀' };
const floaters = [];
function popEmoji(obj, e) {
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d'); g.font = '72px serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(EMOJI[e], 48, 54);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  s.scale.setScalar(0.8); s.position.set(0, 2.8, 0);
  obj.add(s);
  floaters.push({ s, obj, life: 1.6 });
}
function emote(e) {
  if (!me) return;
  playEmote(me.obj, e); popEmoji(me.obj, e);
  send({ t: 'emote', e });
}
document.querySelectorAll('[data-emote]').forEach(b => b.onclick = () => emote(b.dataset.emote));

let muted = false;
$('mute').onclick = () => { muted = !muted; music.setMuted(muted); $('mute').textContent = muted ? '🔇' : '🔊'; };

// ---------------------------------------------------------------------------
// Input + camera
// ---------------------------------------------------------------------------
const keys = new Set();
addEventListener('keydown', e => {
  if (!me || document.activeElement === chatInput) return;
  if (e.key === 'Enter') { chatInput.focus(); e.preventDefault(); return; }
  const n = '12345'.indexOf(e.key);
  if (n >= 0) emote(Object.keys(EMOJI)[n]);
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

let camYaw = 0, camPitch = 0.28, dragging = null;
canvas.addEventListener('pointerdown', e => { dragging = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  camYaw -= (e.clientX - dragging.x) * 0.005;
  camPitch = Math.min(1.2, Math.max(0.05, camPitch + (e.clientY - dragging.y) * 0.004));
  dragging = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', () => { dragging = null; });

// ---------------------------------------------------------------------------
// Main loop
// ---------------------------------------------------------------------------
let last = performance.now(), lastSent = 0, lastSentPos = '', lastSection = null;
const tmp = new THREE.Vector3();

function bannerFor(sec) {
  const el = $('banner');
  el.textContent = sec.name.toUpperCase();
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2600);
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = showTime();
  const show = showState(t);
  const energy = music.energy() || show.section.energy * 0.5;

  stage.update(dt, show, energy, t);
  bloom.strength = 0.45 + Math.pow(1 - (show.beat % 1), 2) * 0.35 * show.section.energy;

  if (show.section !== lastSection) {
    if (me && lastSection) bannerFor(show.section);
    lastSection = show.section;
    $('section-name').textContent = show.section.name;
  }
  const cd = $('countdown');
  if (show.section.intermission) cd.textContent = `Next show in ${Math.ceil(show.untilNextShow)}s`;
  else if (show.section.riser) cd.textContent = `Drop in ${Math.ceil((show.section.to * BAR) - show.songT)}s`;
  else cd.textContent = '';

  if (me) {
    updateMe(dt, show);
    for (const o of others.values()) {
      o.obj.position.lerp(o.target, Math.min(1, dt * 10));
      let d = o.ry - o.obj.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      o.obj.rotation.y += d * Math.min(1, dt * 10);
      animateAvatar(o.obj, dt, show.beat, o.anim === 'walk', show.section.energy);
    }
    // third-person camera
    const p = me.obj.position;
    const dist = 9;
    tmp.set(p.x + Math.sin(camYaw) * Math.cos(camPitch) * dist, p.y + 1.5 + Math.sin(camPitch) * dist, p.z + Math.cos(camYaw) * Math.cos(camPitch) * dist);
    camera.position.lerp(tmp, Math.min(1, dt * 6));
    camera.lookAt(p.x, p.y + 1.6, p.z);
  } else {
    // cinematic lobby fly-around
    const a = t * 0.06;
    camera.position.set(Math.sin(a) * 38, 9 + Math.sin(t * 0.2) * 3, 8 + Math.cos(a) * 30);
    camera.lookAt(0, 8, -28);
    if (previewAvatar) {
      previewAvatar.rotation.y += dt * 0.6;
      animateAvatar(previewAvatar, dt, show.beat, false, 0.8);
      const w = previewCanvas.clientWidth, h = previewCanvas.clientHeight;
      if (previewCanvas.width !== Math.floor(w * pr.getPixelRatio())) { pr.setSize(w, h, false); pcam.aspect = w / h; pcam.updateProjectionMatrix(); }
      pr.render(ps, pcam);
    }
  }

  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt; f.s.position.y += dt * 1.2; f.s.material.opacity = Math.min(1, f.life);
    if (f.life <= 0) { f.obj.remove(f.s); floaters.splice(i, 1); }
  }

  composer.render();
  requestAnimationFrame(frame);
}

function updateMe(dt, show) {
  const o = me.obj;
  const fwd = (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown'));
  const side = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'));
  const moving = fwd || side;
  if (moving) {
    const ang = Math.atan2(side, -fwd) + camYaw; // relative to camera
    const speed = 7;
    o.position.x += Math.sin(ang) * speed * dt;
    o.position.z += Math.cos(ang) * speed * dt;
    let d = ang - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    o.rotation.y += d * Math.min(1, dt * 12);
  }
  // keep inside the arena and off the stage
  const r = Math.hypot(o.position.x, o.position.z);
  if (r > arenaRadius) o.position.multiplyScalar(arenaRadius / r).setY(o.position.y);
  const sd = Math.hypot(o.position.x, o.position.z + 32);
  if (sd < 24 && o.position.z > -32) { const k = 24 / sd; o.position.x *= k; o.position.z = (o.position.z + 32) * k - 32; }

  // jump / zero gravity
  const floating = show.section.float;
  const ground = floating ? 2.5 + Math.sin(performance.now() / 900) * 1 : 0;
  const gravity = floating ? 4 : 22;
  if (keys.has('Space') && o.position.y <= ground + 0.05) me.vy = floating ? 5 : 8;
  me.vy -= gravity * dt;
  o.position.y += me.vy * dt;
  if (o.position.y < ground) { o.position.y = floating ? o.position.y + (ground - o.position.y) * dt * 3 : ground; if (!floating) me.vy = 0; else me.vy = Math.max(me.vy, 0); }

  const anim = floating ? 'float' : o.position.y > 0.05 ? 'jump' : moving ? 'walk' : 'idle';
  animateAvatar(o, dt, show.beat, moving, show.section.energy);

  const now = performance.now();
  const pos = `${o.position.x.toFixed(2)},${o.position.y.toFixed(2)},${o.position.z.toFixed(2)},${o.rotation.y.toFixed(2)},${anim}`;
  if (now - lastSent > 100 && (pos !== lastSentPos || now - lastSent > 2000)) {
    send({ t: 'move', x: o.position.x, y: o.position.y, z: o.position.z, ry: o.rotation.y, anim });
    lastSent = now; lastSentPos = pos;
  }
}

connect();
requestAnimationFrame(frame);
window.__pulse = { showTime, showState, clock };
