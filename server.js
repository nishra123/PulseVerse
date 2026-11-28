// PulseVerse — real-time virtual concert server
// Serves the static client and runs a WebSocket hub that keeps every player
// in a room in sync: positions, avatars, emotes, chat and the shared show clock.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOM_CAPACITY = Number(process.env.ROOM_CAPACITY || 60);
const TICK_HZ = 15;
const ARENA_RADIUS = 48;

// ---- Show clock -------------------------------------------------------------
// Every room shares one show timeline. Clients turn (serverNow - SHOW_EPOCH)
// into a song position, so everyone hears the same beat at the same moment.
const BPM = 128;
const BARS_PER_LOOP = 96;
const LOOP_MS = (BARS_PER_LOOP * 4 * 60000) / BPM; // 180 s
const SHOW_EPOCH = Date.now();

// ---- Static files -----------------------------------------------------------
const PUBLIC = path.join(__dirname, 'public');
const VENDOR = path.join(__dirname, 'node_modules', 'three');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serveFile(res, root, rel) {
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url.pathname === '/api/check-name') {
    const name = url.searchParams.get('name') || '';
    const problem = validateName(name);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: !problem, reason: problem }));
  }
  if (url.pathname === '/api/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ showEpoch: SHOW_EPOCH, players: takenNames.size, rooms: [...rooms.values()].map(r => ({ id: r.id, players: r.players.size })) }));
  }
  if (url.pathname.startsWith('/vendor/three/')) return serveFile(res, VENDOR, url.pathname.slice('/vendor/three/'.length));
  serveFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
});

// ---- Usernames --------------------------------------------------------------
const takenNames = new Set(); // lower-cased, global across rooms
const BLOCKED = ['admin', 'moderator', 'host', 'system'];

function validateName(name) {
  if (typeof name !== 'string') return 'Invalid name';
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return '3–16 letters, numbers or _';
  if (BLOCKED.includes(name.toLowerCase())) return 'That name is reserved';
  if (takenNames.has(name.toLowerCase())) return 'Name already taken';
  return null;
}

// ---- Avatar sanitising ------------------------------------------------------
const AVATAR_OPTIONS = {
  head: ['round', 'cube', 'bean', 'cat'],
  hat: ['none', 'cap', 'crown', 'headphones', 'beanie', 'halo'],
  eyes: ['dots', 'visor', 'happy', 'stars'],
  aura: ['ring', 'none', 'flame', 'sparkle'],
};
const isColor = c => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c);

function cleanAvatar(a = {}) {
  const out = {};
  for (const [k, list] of Object.entries(AVATAR_OPTIONS)) out[k] = list.includes(a[k]) ? a[k] : list[0];
  out.skin = isColor(a.skin) ? a.skin : '#ffd2a8';
  out.outfit = isColor(a.outfit) ? a.outfit : '#7b5cff';
  out.accent = isColor(a.accent) ? a.accent : '#00e5ff';
  return out;
}

// ---- Rooms (horizontal sharding) -------------------------------------------
// One room = one crowd instance. When a room fills up a new one opens, the
// same trick big games use to put millions of fans "at the same show".
const rooms = new Map();
let nextRoomId = 1;
let nextPlayerId = 1;

function findRoom() {
  for (const room of rooms.values()) if (room.players.size < ROOM_CAPACITY) return room;
  const room = { id: nextRoomId++, players: new Map(), dirty: new Set() };
  rooms.set(room.id, room);
  return room;
}

function broadcast(room, msg, except) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(data);
}

const publicPlayer = p => ({ id: p.id, name: p.name, avatar: p.avatar, x: p.x, y: p.y, z: p.z, ry: p.ry, anim: p.anim });

// ---- WebSocket protocol -----------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

wss.on('connection', ws => {
  let player = null;
  let room = null;
  let lastChat = 0;
  let msgBudget = 40; // simple flood guard, refilled every second
  const refill = setInterval(() => { msgBudget = 40; }, 1000);

  const send = msg => ws.readyState === 1 && ws.send(JSON.stringify(msg));

  ws.on('message', raw => {
    if (--msgBudget < 0) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg.t !== 'string') return;

    if (msg.t === 'ping') return send({ t: 'pong', c: msg.c, s: Date.now(), e: SHOW_EPOCH });

    if (msg.t === 'join' && !player) {
      const problem = validateName(msg.name);
      if (problem) return send({ t: 'join-error', reason: problem });
      room = findRoom();
      const angle = Math.random() * Math.PI * 2;
      player = {
        id: nextPlayerId++, ws, name: msg.name, avatar: cleanAvatar(msg.avatar),
        x: Math.cos(angle) * 20, y: 0, z: 10 + Math.sin(angle) * 12, ry: Math.PI, anim: 'idle',
      };
      takenNames.add(player.name.toLowerCase());
      room.players.set(player.id, player);
      send({
        t: 'welcome', id: player.id, room: room.id, serverNow: Date.now(), showEpoch: SHOW_EPOCH,
        bpm: BPM, barsPerLoop: BARS_PER_LOOP, arenaRadius: ARENA_RADIUS,
        self: publicPlayer(player), players: [...room.players.values()].filter(p => p !== player).map(publicPlayer),
      });
      broadcast(room, { t: 'player-joined', player: publicPlayer(player) }, player);
      broadcast(room, { t: 'chat', system: true, text: `${player.name} joined the show` });
      return;
    }

    if (!player) return;

    switch (msg.t) {
      case 'move': {
        const n = v => (typeof v === 'number' && isFinite(v) ? v : 0);
        let x = n(msg.x), z = n(msg.z);
        const d = Math.hypot(x, z);
        if (d > ARENA_RADIUS) { x *= ARENA_RADIUS / d; z *= ARENA_RADIUS / d; }
        player.x = x; player.z = z;
        player.y = Math.max(0, Math.min(30, n(msg.y)));
        player.ry = n(msg.ry);
        player.anim = ['idle', 'walk', 'jump', 'float'].includes(msg.anim) ? msg.anim : 'idle';
        room.dirty.add(player.id);
        break;
      }
      case 'emote': {
        const emotes = ['dance', 'wave', 'cheer', 'heart', 'spin'];
        if (emotes.includes(msg.e)) broadcast(room, { t: 'emote', id: player.id, e: msg.e });
        break;
      }
      case 'chat': {
        const now = Date.now();
        if (now - lastChat < 800) return;
        const text = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 140);
        if (!text) return;
        lastChat = now;
        broadcast(room, { t: 'chat', id: player.id, name: player.name, text });
        break;
      }
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    if (!player) return;
    takenNames.delete(player.name.toLowerCase());
    room.players.delete(player.id);
    room.dirty.delete(player.id);
    broadcast(room, { t: 'player-left', id: player.id });
    broadcast(room, { t: 'chat', system: true, text: `${player.name} left` });
    if (room.players.size === 0 && rooms.size > 1) rooms.delete(room.id);
  });
});

// Batched state snapshots: only players that moved, TICK_HZ times a second.
setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.dirty.size) continue;
    const states = [];
    for (const id of room.dirty) {
      const p = room.players.get(id);
      if (p) states.push([p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.ry.toFixed(2), p.anim]);
    }
    room.dirty.clear();
    broadcast(room, { t: 'state', s: states });
  }
}, 1000 / TICK_HZ);

server.listen(PORT, () => console.log(`PulseVerse running at http://localhost:${PORT}`));
