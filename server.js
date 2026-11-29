// PulseVerse — real-time virtual concert server
// Serves the static client and runs a WebSocket hub that keeps every player
// in a room in sync: positions, avatars, emotes, chat, the shared show clock,
// and consent-based social exchange.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const ROOM_CAPACITY = Number(process.env.ROOM_CAPACITY || 60);
const TICK_HZ = 15;
const ARENA_RADIUS = 48;
const GENRES = ['playlist', 'mymusic', 'edm', 'synthwave', 'lofi', 'hiphop'];

// Every room shares one epoch. Clients turn (serverNow - SHOW_EPOCH) into a
// song position for their vibe, so everyone hears the same beat together.
const SHOW_EPOCH = Date.now();

// ---- Static files -----------------------------------------------------------
const PUBLIC = path.join(__dirname, 'public');
const VENDOR = path.join(__dirname, 'node_modules', 'three');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

function serveFile(res, root, rel) {
  const file = path.normalize(path.join(root, rel));
  if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
    res.end(data);
  });
}

const json = (res, obj) => { res.writeHead(200, { 'Content-Type': 'application/json', ...SECURITY_HEADERS }); res.end(JSON.stringify(obj)); };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (url.pathname === '/api/check-name') {
    const problem = validateName(url.searchParams.get('name') || '');
    return json(res, { ok: !problem, reason: problem });
  }
  if (url.pathname === '/api/emoji') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400', ...SECURITY_HEADERS });
    return res.end(EMOJI_JSON);
  }
  if (url.pathname === '/api/stats') {
    const byGenre = Object.fromEntries(GENRES.map(g => [g, 0]));
    for (const r of rooms.values()) byGenre[r.genre] += r.players.size;
    return json(res, { showEpoch: SHOW_EPOCH, players: takenNames.size, byGenre, rooms: [...rooms.values()].map(r => ({ id: r.id, genre: r.genre, players: r.players.size })) });
  }
  if (url.pathname.startsWith('/vendor/three/')) return serveFile(res, VENDOR, url.pathname.slice('/vendor/three/'.length));
  serveFile(res, PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname);
});

// ---- Emoji (WhatsApp-style categories) ---------------------------------------
// Full Unicode set from unicode-emoji-json (MIT), limited to Emoji 15.0 so every
// recent phone can draw them. Smileys and People are merged like WhatsApp does.
const EMOJI_GROUPS = (() => {
  const raw = require('unicode-emoji-json/data-by-group.json');
  const tabs = [
    { id: 'smileys', icon: '😀', name: 'Smileys & People', from: ['Smileys & Emotion', 'People & Body'] },
    { id: 'animals', icon: '🐻', name: 'Animals & Nature', from: ['Animals & Nature'] },
    { id: 'food', icon: '🍔', name: 'Food & Drink', from: ['Food & Drink'] },
    { id: 'activity', icon: '⚽', name: 'Activity', from: ['Activities'] },
    { id: 'travel', icon: '✈️', name: 'Travel & Places', from: ['Travel & Places'] },
    { id: 'objects', icon: '💡', name: 'Objects', from: ['Objects'] },
    { id: 'symbols', icon: '🔣', name: 'Symbols', from: ['Symbols'] },
    { id: 'flags', icon: '🏳️', name: 'Flags', from: ['Flags'] },
  ];
  return tabs.map(t => ({ id: t.id, icon: t.icon, name: t.name,
    emojis: raw.filter(g => t.from.includes(g.name)).flatMap(g => g.emojis).filter(e => parseFloat(e.emoji_version) <= 15).map(e => [e.emoji, e.name]) }));
})();
const EMOJI_JSON = JSON.stringify(EMOJI_GROUPS);
const ALLOWED_EMOJI = new Set(EMOJI_GROUPS.flatMap(g => g.emojis.map(e => e[0])));

// ---- Usernames --------------------------------------------------------------
const takenNames = new Set(); // lower-cased, global across rooms
const BLOCKED_NAMES = ['admin', 'moderator', 'host', 'system', 'pulseverse', 'support'];

function validateName(name) {
  if (typeof name !== 'string') return 'Invalid name';
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) return '3–16 letters, numbers or _';
  if (BLOCKED_NAMES.includes(name.toLowerCase())) return 'That name is reserved';
  if (takenNames.has(name.toLowerCase())) return 'Name already taken';
  return null;
}

// ---- Avatar sanitising ------------------------------------------------------
// Avatar fields are allow-listed against the same schema the client uses.
const AVATAR_SCHEMA = require('./public/js/avatar-schema.json');
function cleanAvatar(a = {}) {
  const out = {};
  for (const [k, list] of Object.entries(AVATAR_SCHEMA.options)) out[k] = list.includes(a[k]) ? a[k] : list[0];
  for (const [k, list] of Object.entries(AVATAR_SCHEMA.colors)) out[k] = list.includes(a[k]) ? a[k] : list[0];
  return out;
}

// ---- Social handles ---------------------------------------------------------
// Only public usernames, never passwords or login tokens. Handles live in
// memory only for the seconds an exchange is in flight and are never logged.
const HANDLE_RULES = {
  instagram: /^[A-Za-z0-9._]{1,30}$/,
  snapchat: /^[A-Za-z][A-Za-z0-9._-]{2,14}$/,
  discord: /^[a-z0-9_.]{2,32}$/,
};
function cleanHandles(h) {
  const out = {};
  if (!h || typeof h !== 'object') return out;
  for (const [k, re] of Object.entries(HANDLE_RULES)) {
    if (typeof h[k] !== 'string') continue;
    let v = h[k].trim().replace(/^@/, '');
    if (k === 'discord') v = v.toLowerCase();
    if (re.test(v)) out[k] = v;
  }
  return out;
}

// Chat may not carry contact details: that is what the consent flow is for.
const CONTACT_PATTERNS = [
  /\b(?:https?:\/\/|www\.)\S+/gi,                                     // links
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b/g,                                      // emails
  /(^|\s)@[\w.]{2,}/g,                                                 // @handles
  /\+?\d[\d\s().-]{7,}\d/g,                                            // phone numbers
  /\b(?:insta(?:gram)?|snap(?:chat)?|discord|ig|sc)\s*[:=-]\s*\S+/gi,  // "ig: name"
];
function redactContacts(text) {
  let out = text;
  for (const re of CONTACT_PATTERNS) out = out.replace(re, m => (m.match(/^\s/) ? ' ' : '') + '[🔒 use Connect]');
  return out;
}

// ---- Rooms (horizontal sharding per vibe) -----------------------------------
const rooms = new Map();
let nextRoomId = 1;
let nextPlayerId = 1;

function findRoom(genre) {
  for (const room of rooms.values()) if (room.genre === genre && room.players.size < ROOM_CAPACITY) return room;
  const sameGenre = [...rooms.values()].filter(r => r.genre === genre).length;
  const room = { id: nextRoomId++, genre, number: sameGenre + 1, players: new Map(), dirty: new Set(), pl: genre === 'playlist' || genre === 'mymusic' ? newPlaylistState() : null };
  rooms.set(room.id, room);
  return room;
}

function broadcast(room, msg, except) {
  const data = JSON.stringify(msg);
  for (const p of room.players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(data);
}
const sendTo = (p, msg) => p && p.ws.readyState === 1 && p.ws.send(JSON.stringify(msg));
// ---- Synced YouTube playlist --------------------------------------------------
// The playlist ID is fixed in the client, so clients can only ever play videos
// from that playlist. The server just owns the shuffled order and start times
// so everyone in a room hears the same song at the same moment.
const crypto = require('crypto');
const MIN_TRACK_S = 45, MAX_TRACK_S = 20 * 60, START_DELAY_MS = 2000;
const newPlaylistState = () => ({ n: 0, order: [], pos: 0, index: -1, startedAt: 0, duration: 0, timer: null, errors: new Set() });

function shuffled(n, avoidFirst) {
  const a = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  if (n > 1 && a[0] === avoidFirst) [a[0], a[1]] = [a[1], a[0]]; // no immediate repeat across reshuffles
  return a;
}
const trackMsg = pl => ({ t: 'pl-track', index: pl.index, startedAt: pl.startedAt, duration: pl.duration, serverNow: Date.now() });

function playTrack(room, pos) {
  const pl = room.pl;
  clearTimeout(pl.timer);
  if (pos >= pl.order.length) { pl.order = shuffled(pl.n, pl.index); pos = 0; }
  pl.pos = pos;
  pl.index = pl.order[pos];
  pl.startedAt = Date.now() + START_DELAY_MS;
  pl.duration = 0;
  pl.errors = new Set();
  // safety net in case no client reports a duration (e.g. everyone's player is blocked)
  pl.timer = setTimeout(() => playTrack(room, pl.pos + 1), START_DELAY_MS + 6 * 60_000);
  broadcast(room, trackMsg(pl));
}

function handlePlaylist(player, room, msg) {
  const pl = room.pl;
  if (!pl) return;
  if (msg.t === 'pl-info') {
    const n = Math.floor(Number(msg.n));
    if (!(n >= 1 && n <= 500)) return;
    if (!pl.n) { pl.n = n; pl.order = shuffled(n); playTrack(room, 0); }
    else if (n > pl.n) { pl.order.push(...shuffled(n).filter(i => i >= pl.n)); pl.n = n; }
    else if (pl.index >= 0) sendTo(player, trackMsg(pl));
  }
  if (msg.t === 'pl-duration' && msg.index === pl.index) {
    const d = Number(msg.d);
    if (!(d >= MIN_TRACK_S && d <= MAX_TRACK_S) || (pl.duration && Math.abs(d - pl.duration) < 3)) return;
    pl.duration = Math.max(pl.duration, d); // a single client can't shorten a song for everyone
    clearTimeout(pl.timer);
    const endsIn = pl.startedAt + pl.duration * 1000 + 1500 - Date.now();
    pl.timer = setTimeout(() => playTrack(room, pl.pos + 1), Math.max(1000, endsIn));
    broadcast(room, trackMsg(pl));
  }
  if (msg.t === 'pl-error' && msg.index === pl.index) {
    // video unavailable / not embeddable: skip once half the room (min 1) reports it
    pl.errors.add(player.id);
    if (pl.errors.size >= Math.max(1, Math.ceil(room.players.size / 2))) playTrack(room, pl.pos + 1);
  }
}

// ---- Beat grids for playlist songs (crowd-sourced tap-to-sync) -----------------
// Browsers cannot read audio from the YouTube player, so fans tap along once;
// we keep the median of recent submissions per video and persist them to disk.
const BEATS_FILE = path.join(__dirname, 'data', 'beats.json');
const beatGrids = new Map(); // videoId -> { subs: [{bpm, offset, by}], grid }
try { for (const [id, v] of Object.entries(JSON.parse(fs.readFileSync(BEATS_FILE, 'utf8')))) beatGrids.set(id, v); } catch {}
let saveTimer = null;
const saveBeats = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => fs.promises.writeFile(BEATS_FILE, JSON.stringify(Object.fromEntries(beatGrids))).catch(() => {}), 2000); };
const VIDEO_ID = /^[\w-]{11}$/;

function handleBeats(player, room, msg) {
  if (typeof msg.videoId !== 'string' || !VIDEO_ID.test(msg.videoId)) return;
  if (msg.t === 'beat-get') {
    const e = beatGrids.get(msg.videoId);
    return sendTo(player, e ? { t: 'beat-grid', videoId: msg.videoId, ...e.grid } : { t: 'beat-none', videoId: msg.videoId });
  }
  if (msg.t === 'beat-tap') {
    const bpm = Number(msg.bpm), offset = Number(msg.offset);
    if (!(bpm >= 60 && bpm <= 200) || !(offset >= 0 && offset < 60 / bpm + 0.01)) return;
    if (Date.now() - (player.lastBeatTap || 0) < 5000) return;
    player.lastBeatTap = Date.now();
    const e = beatGrids.get(msg.videoId) || { subs: [] };
    e.subs.push({ bpm, offset, by: player.name });
    e.subs = e.subs.slice(-7);
    // median tempo wins; use the most recent submission that agrees with it (within 3%)
    const sorted = [...e.subs].sort((a, b) => a.bpm - b.bpm), med = sorted[Math.floor(sorted.length / 2)].bpm;
    const pick = [...e.subs].reverse().find(s => Math.abs(s.bpm - med) / med < 0.03) || sorted[Math.floor(sorted.length / 2)];
    e.grid = { bpm: pick.bpm, offset: pick.offset, by: pick.by };
    beatGrids.set(msg.videoId, e);
    saveBeats();
    broadcast(room, { t: 'beat-grid', videoId: msg.videoId, ...e.grid, fresh: true });
  }
}

const publicPlayer = p => ({ id: p.id, name: p.name, avatar: p.avatar, x: p.x, y: p.y, z: p.z, ry: p.ry, anim: p.anim, social: p.social });

// ---- Consent-based social exchange -----------------------------------------
// request -> accept -> both pick what to share -> revealed only if BOTH shared.
const exchanges = new Map();     // pairKey -> { from, to, stage, shares, timer }
const pairCooldown = new Map();  // pairKey -> timestamp until which re-requests are refused
const REQUEST_TTL = 45_000, SHARE_TTL = 120_000, DECLINE_COOLDOWN = 5 * 60_000, REQUEST_GAP = 8_000;
const pairKey = (a, b) => (a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`);

function closeExchange(key, reason) {
  const ex = exchanges.get(key);
  if (!ex) return;
  clearTimeout(ex.timer);
  exchanges.delete(key); // handles are dropped from memory here
  sendTo(ex.from, { t: 'connect-closed', with: ex.to.id, name: ex.to.name, reason });
  sendTo(ex.to, { t: 'connect-closed', with: ex.from.id, name: ex.from.name, reason });
}

function handleSocial(player, room, msg) {
  const other = room.players.get(msg.to ?? msg.with ?? msg.from ?? msg.id);
  switch (msg.t) {
    case 'social-optin':
      player.social = !!msg.on;
      if (!player.social) for (const [k, ex] of exchanges) if (ex.from === player || ex.to === player) closeExchange(k, 'cancelled');
      broadcast(room, { t: 'player-social', id: player.id, on: player.social });
      return;

    case 'connect-req': {
      const fail = reason => sendTo(player, { t: 'connect-error', reason });
      if (!player.social) return fail('Turn on "Open to connect" first.');
      if (!other || other === player) return fail('That fan is no longer here.');
      if (!other.social) return fail(`${other.name} isn't open to connecting right now.`);
      if (player.blocked.has(other.id) || other.blocked.has(player.id)) return fail(`${other.name} isn't open to connecting right now.`);
      const key = pairKey(player, other);
      if (exchanges.has(key)) return fail('You already have a request open with them.');
      if ((pairCooldown.get(key) || 0) > Date.now()) return fail(`${other.name} isn't open to connecting right now.`);
      if (Date.now() - player.lastReq < REQUEST_GAP) return fail('Slow down a little — try again in a few seconds.');
      const incoming = [...exchanges.values()].filter(e => e.to === other && e.stage === 'requested').length;
      if (incoming >= 3) return fail(`${other.name} has too many requests — try later.`);
      player.lastReq = Date.now();
      const ex = { from: player, to: other, stage: 'requested', shares: new Map() };
      ex.timer = setTimeout(() => closeExchange(key, 'expired'), REQUEST_TTL);
      exchanges.set(key, ex);
      sendTo(other, { t: 'connect-incoming', from: player.id, name: player.name });
      sendTo(player, { t: 'connect-sent', to: other.id, name: other.name });
      return;
    }

    case 'connect-resp': {
      if (!other) return;
      const key = pairKey(player, other), ex = exchanges.get(key);
      if (!ex || ex.stage !== 'requested' || ex.to !== player) return;
      if (!msg.accept) {
        pairCooldown.set(key, Date.now() + DECLINE_COOLDOWN);
        return closeExchange(key, 'declined');
      }
      ex.stage = 'open';
      clearTimeout(ex.timer);
      ex.timer = setTimeout(() => closeExchange(key, 'expired'), SHARE_TTL);
      sendTo(ex.from, { t: 'connect-open', with: player.id, name: player.name });
      sendTo(player, { t: 'connect-open', with: ex.from.id, name: ex.from.name });
      return;
    }

    case 'connect-share': {
      if (!other) return;
      const key = pairKey(player, other), ex = exchanges.get(key);
      if (!ex || ex.stage !== 'open' || ex.shares.has(player.id)) return;
      const handles = cleanHandles(msg.handles);
      if (!Object.keys(handles).length) return closeExchange(key, 'cancelled');
      ex.shares.set(player.id, handles);
      if (ex.shares.size < 2) return sendTo(player, { t: 'connect-waiting', with: other.id, name: other.name });
      // both sides committed: reveal each to the other only, then forget
      sendTo(player, { t: 'connect-reveal', with: other.id, name: other.name, handles: ex.shares.get(other.id) });
      sendTo(other, { t: 'connect-reveal', with: player.id, name: player.name, handles });
      clearTimeout(ex.timer);
      exchanges.delete(key);
      return;
    }

    case 'connect-cancel':
      if (other) closeExchange(pairKey(player, other), 'cancelled');
      return;

    case 'block':
      if (!other || other === player) return;
      player.blocked.add(other.id);
      closeExchange(pairKey(player, other), 'cancelled');
      sendTo(player, { t: 'blocked', id: other.id, name: other.name });
      return;

    case 'unblock':
      player.blocked.delete(msg.id);
      return;

    case 'report': {
      if (!other || other === player) return;
      const reason = String(msg.reason || '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
      // Production: push to a moderation queue (with chat context) instead of the log.
      console.log(`[REPORT] room=${room.id} reporter=${player.name} target=${other.name} reason=${JSON.stringify(reason)}`);
      sendTo(player, { t: 'reported', name: other.name });
      return;
    }
  }
}

// ---- WebSocket protocol -----------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const PLAYLIST_TYPES = new Set(['pl-info', 'pl-duration', 'pl-error']);
const BEAT_TYPES = new Set(['beat-get', 'beat-tap']);
const SOCIAL_TYPES = new Set(['social-optin', 'connect-req', 'connect-resp', 'connect-share', 'connect-cancel', 'block', 'unblock', 'report']);

wss.on('connection', ws => {
  let player = null;
  let room = null;
  let lastChat = 0;
  let msgBudget = 40; // flood guard, refilled every second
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
      const genre = GENRES.includes(msg.genre) ? msg.genre : 'playlist';
      room = findRoom(genre);
      const angle = Math.random() * Math.PI * 2;
      player = {
        id: nextPlayerId++, ws, name: msg.name, avatar: cleanAvatar(msg.avatar), social: false, blocked: new Set(), lastReq: 0,
        x: Math.cos(angle) * 20, y: 0, z: 10 + Math.sin(angle) * 12, ry: Math.PI, anim: 'idle',
      };
      takenNames.add(player.name.toLowerCase());
      room.players.set(player.id, player);
      send({
        t: 'welcome', id: player.id, room: room.number, genre, serverNow: Date.now(), showEpoch: SHOW_EPOCH, arenaRadius: ARENA_RADIUS,
        playlist: room.pl && room.pl.index >= 0 ? trackMsg(room.pl) : null,
        self: publicPlayer(player), players: [...room.players.values()].filter(p => p !== player).map(publicPlayer),
      });
      broadcast(room, { t: 'player-joined', player: publicPlayer(player) }, player);
      broadcast(room, { t: 'chat', system: true, text: `${player.name} joined the show` });
      return;
    }

    if (!player) return;
    if (SOCIAL_TYPES.has(msg.t)) return handleSocial(player, room, msg);
    if (PLAYLIST_TYPES.has(msg.t)) return handlePlaylist(player, room, msg);
    if (BEAT_TYPES.has(msg.t)) return handleBeats(player, room, msg);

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
        const now = Date.now();
        player.emoteTimes = (player.emoteTimes || []).filter(x => now - x < 1000);
        if (player.emoteTimes.length >= 5) return; // max 5 reactions per second
        if (typeof msg.e === 'string' && ALLOWED_EMOJI.has(msg.e)) { player.emoteTimes.push(now); broadcast(room, { t: 'emote', id: player.id, e: msg.e }); }
        break;
      }
      case 'chat': {
        const now = Date.now();
        if (now - lastChat < 800) return;
        const raw = String(msg.text || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 140);
        if (!raw) return;
        lastChat = now;
        const text = redactContacts(raw);
        const data = JSON.stringify({ t: 'chat', id: player.id, name: player.name, text });
        for (const p of room.players.values()) {
          if (p.blocked.has(player.id) || p.ws.readyState !== 1) continue; // blocked users never see your messages
          p.ws.send(data);
        }
        break;
      }
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    if (!player) return;
    for (const [k, ex] of exchanges) if (ex.from === player || ex.to === player) closeExchange(k, 'left');
    takenNames.delete(player.name.toLowerCase());
    room.players.delete(player.id);
    room.dirty.delete(player.id);
    broadcast(room, { t: 'player-left', id: player.id });
    broadcast(room, { t: 'chat', system: true, text: `${player.name} left` });
    if (room.players.size === 0) { if (room.pl) clearTimeout(room.pl.timer); rooms.delete(room.id); }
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
  const now = Date.now();
  for (const [k, until] of pairCooldown) if (until < now) pairCooldown.delete(k);
}, 1000 / TICK_HZ);

server.listen(PORT, () => console.log(`PulseVerse running at http://localhost:${PORT}`));
