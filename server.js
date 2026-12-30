/* =========================================================
   VALLEY JET SERVER
   Serves the game and runs the online lobbies.
   Start:  npm install && npm start   ->  http://localhost:3000
   ========================================================= */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 5;                                        // size of the start grid
const QUICK_WAIT = Number(process.env.QUICK_WAIT || 30) * 1000;   // then bots take the empty seats
const FILL_WAIT = Number(process.env.FILL_WAIT || 20) * 1000;     // friends room looking for random players
const COUNTDOWN = 4;

/* ---------- Static files: only the game itself, nothing else in the folder ---------- */
const FILES = new Set(['index.html', 'style.css', 'boot.js', 'textures.js', 'clouds.js', 'atmosphere.js',
  'jet.js', 'models.js', 'post.js', 'waves.js', 'particles.js', 'airport.js', 'race.js', 'reflection.js',
  'net.js', 'ui.js', 'script.js']);
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

const server = http.createServer((req, res) => {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (!FILES.has(name)) { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(path.join(__dirname, name), (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)] + '; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

/* ---------- Rooms ---------- */
const rooms = new Map();
let nextId = 1;
const BOT_NAMES = ['COBRA', 'FALCON', 'TIGER', 'EAGLE'];

const send = (p, msg) => { if (p.ws.readyState === 1) p.ws.send(JSON.stringify(msg)); };
const cast = (room, msg, except) => room.players.forEach(p => { if (p !== except) send(p, msg); });
const cleanName = n => String(n || '').replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().slice(0, 14) || 'PILOT';

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 5 }, () => letters[Math.floor(Math.random() * letters.length)]).join(''); }
  while (rooms.has(code));
  return code;
}

function lobbyUpdate(room) {
  const players = [...room.players].map(p => ({ id: p.id, name: p.name }));
  room.players.forEach(p => send(p, {
    t: 'lobby', code: room.code, type: room.type, you: p.id, host: room.host.id, players, max: MAX_PLAYERS,
    searching: room.searching, fill: room.fill,
    wait: room.searching ? Math.max(0, Math.ceil((room.deadline - Date.now()) / 1000)) : null
  }));
}

function createRoom(type) {
  const room = { code: newCode(), type, players: new Set(), host: null, started: false,
    searching: false, fill: true, deadline: 0, timer: null };
  rooms.set(room.code, room);
  return room;
}

function search(room, ms) {
  room.searching = true;
  room.deadline = Date.now() + ms;
  room.timer = setTimeout(() => startRace(room), ms);
}

function addPlayer(room, p) {
  room.players.add(p);
  p.room = room;
  p.finished = false;
  if (!room.host) room.host = p;
  lobbyUpdate(room);
  if (room.searching && room.players.size >= MAX_PLAYERS) startRace(room);
}

function removePlayer(p) {
  const room = p.room;
  if (!room) return;
  p.room = null;
  room.players.delete(p);
  if (!room.players.size) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.host === p) room.host = room.players.values().next().value;
  if (room.started) cast(room, { t: 'left', id: p.id });
  else lobbyUpdate(room);
}

function startRace(room) {
  if (room.started || !room.players.size) return;
  clearTimeout(room.timer);
  room.started = true;
  room.startAt = Date.now() + COUNTDOWN * 1000;

  // Start grid: real players first, then bots on the seats that are left
  const roster = [...room.players].map(p => ({ id: p.id, name: p.name, bot: null }));
  if (room.fill) {
    for (let b = 0; roster.length < MAX_PLAYERS; b++) roster.push({ id: null, name: BOT_NAMES[b], bot: b });
  }
  const seed = Math.random() * 100;
  room.players.forEach(p => send(p, { t: 'start', seed, countdown: COUNTDOWN, roster, you: p.id }));
}

// Friends room: the host presses start
function hostStart(room, fill) {
  room.fill = fill;
  if (!fill || room.players.size >= MAX_PLAYERS) { startRace(room); return; }
  search(room, FILL_WAIT);
  // Take people who are already waiting in quick match
  for (const other of rooms.values()) {
    if (other.type !== 'quick' || other.started) continue;
    for (const p of [...other.players]) {
      if (room.started || room.players.size >= MAX_PLAYERS) break;
      removePlayer(p);
      addPlayer(room, p);
    }
  }
  if (!room.started) lobbyUpdate(room);
}

function quickMatch(p) {
  const open = [...rooms.values()].filter(r => r.searching && !r.started && r.players.size < MAX_PLAYERS);
  let room = open.find(r => r.type === 'friends') || open[0];   // fill friends' rooms first
  if (!room) { room = createRoom('quick'); search(room, QUICK_WAIT); }
  addPlayer(room, p);
}

/* ---------- Messages ---------- */
const num = v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;
const nums = (a, n) => Array.isArray(a) && a.length === n && a.every(num);

const wss = new WebSocketServer({ server, maxPayload: 2048 });
wss.on('connection', ws => {
  const p = { ws, id: nextId++, name: 'PILOT', room: null, finished: false, count: 0 };
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => removePlayer(p));
  ws.on('message', raw => {
    if (++p.count > 60) return;                                // per second limit
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    const room = p.room;

    if (m.t === 'quick' || m.t === 'create' || m.t === 'join') {
      removePlayer(p);
      p.name = cleanName(m.name);
      if (m.t === 'quick') quickMatch(p);
      else if (m.t === 'create') addPlayer(createRoom('friends'), p);
      else {
        const target = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!target) send(p, { t: 'error', msg: 'Ye room code nahi mila.' });
        else if (target.started) send(p, { t: 'error', msg: 'Is room ki race shuru ho chuki hai.' });
        else if (target.players.size >= MAX_PLAYERS) send(p, { t: 'error', msg: 'Room full hai.' });
        else addPlayer(target, p);
      }
    } else if (m.t === 'leave') removePlayer(p);
    else if (!room) return;
    else if (m.t === 'start') {
      if (room.host === p && room.type === 'friends' && !room.started && !room.searching) hostStart(room, m.fill !== false);
    } else if (m.t === 'state' && room.started) {
      if (!nums(m.p, 3) || !nums(m.q, 4) || !num(m.c) || !num(m.v)) return;
      cast(room, { t: 'state', id: p.id, p: m.p, q: m.q, c: m.c, v: m.v, g: !!m.g, down: !!m.down }, p);
    } else if (m.t === 'finish' && room.started && !p.finished) {
      // No race can be shorter than this, so smaller times are not believed
      if (!num(m.time) || Date.now() - room.startAt < 45000) return;
      p.finished = true;
      cast(room, { t: 'finish', id: p.id, time: m.time }, p);
    }
  });
});

setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 15000);
const limits = setInterval(() => rooms.forEach(r => r.players.forEach(p => { p.count = 0; })), 1000);
limits.unref();

server.listen(PORT, () => console.log(`Valley Jet chal raha hai: http://localhost:${PORT}`));
