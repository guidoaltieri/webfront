#!/usr/bin/env node
'use strict';
/* WebConquest – server senza dipendenze esterne (solo moduli standard di Node).
   - serve il gioco (file statici)
   - account (registrazione, accesso), classifica
   - partite online: stanze e "lockstep" via WebSocket (protocollo scritto a mano, RFC 6455).
     Il server NON calcola la partita: raccoglie i comandi dei giocatori e ogni 133 ms (a velocità normale)
     manda a tutti lo stesso "turno" con i comandi in ordine; ogni dispositivo calcola la stessa partita.
     Le CPU girano dentro la simulazione di ogni dispositivo, quindi si mescolano liberamente con gli umani.
   Avvio:  node server.js            (porta 8090, oppure PORT=3000 node server.js; HOST=0.0.0.0 per la rete)
   Registrazioni: REGISTRATION=open (predefinito) | closed
   Dati:   cartella ./data (utenti, sessioni) – WF_DATA per cambiarla */

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = +process.env.PORT || 8090;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA = process.env.WF_DATA || path.join(ROOT, 'data');
const USERS_FILE = path.join(DATA, 'users.json');
const SESS_FILE = path.join(DATA, 'sessions.json');
const SESSION_DAYS = 30;
const REG = process.env.REGISTRATION === 'closed' ? 'closed' : 'open';
const TICKS = 15, TURN_TICKS = 2;

fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

/* ---------- archivio su file ---------- */
function readJSON(file, def) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return def; } }
async function writeJSON(file, obj) {
  const tmp = file + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify(obj), { mode: 0o600 });
  await fsp.rename(tmp, file);
}
const users = readJSON(USERS_FILE, {});      // id -> { id, username, salt, hash, created, stats }
const sessions = readJSON(SESS_FILE, {});    // sha256(token) -> { uid, exp }
const byName = name => Object.values(users).find(u => u.username.toLowerCase() === name.toLowerCase());
let saveT = null, sessT = null;
const saveUsers = () => { clearTimeout(saveT); saveT = setTimeout(() => writeJSON(USERS_FILE, users).catch(e => console.error(e)), 200); };
const saveSessions = () => { clearTimeout(sessT); sessT = setTimeout(() => writeJSON(SESS_FILE, sessions).catch(() => {}), 200); };

/* ---------- password e sessioni ---------- */
function hashPassword(pw, salt) {
  return new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k.toString('hex'))));
}
const tokenKey = t => crypto.createHash('sha256').update(t).digest('hex');
function newSession(uid) {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions[tokenKey(token)] = { uid, exp: Date.now() + SESSION_DAYS * 864e5 };
  saveSessions();
  return token;
}
function cookieOf(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
function currentUser(req) {
  const t = cookieOf(req, 'wf_session');
  if (!t) return null;
  const s = sessions[tokenKey(t)];
  if (!s || s.exp < Date.now() || !users[s.uid]) return null;
  return users[s.uid];
}
const sessionCookie = (token, maxAge) => `wf_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
const attempts = new Map();
const limited = ip => { const a = attempts.get(ip); return a && a.n >= 8 && a.until > Date.now(); };
const failed = ip => { const a = attempts.get(ip) || { n: 0, until: 0 }; a.n++; a.until = Date.now() + 10 * 60e3; attempts.set(ip, a); };

/* ---------- HTTP ---------- */
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > 65536) { reject(new Error('troppo grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const USER_RE = /^[A-Za-z0-9_.-]{3,20}$/;
const userOut = u => ({ id: u.id, username: u.username, stats: u.stats || null });
const sameOrigin = req => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === req.headers.host; } catch (e) { return false; } };

// impronta dei file del gioco: online si gioca solo con la stessa versione (la simulazione deve coincidere)
let BUILD = '';
function buildId() {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(path.join(ROOT, 'js')).sort()) h.update(fs.readFileSync(path.join(ROOT, 'js', f)));
  return h.digest('hex').slice(0, 10);
}
BUILD = buildId();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
async function serveStatic(req, res, url) {
  let p = decodeURIComponent(url.pathname);
  if (p === '/' || p === '/index.html') {
    let html = await fsp.readFile(path.join(ROOT, 'index.html'), 'utf8');
    html = html.replace(/(src|href)="((?:js|css)\/[^"?]+)"/g, `$1="$2?v=${BUILD}"`).replace('<meta name="wf-build" content="">', `<meta name="wf-build" content="${BUILD}">`);
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' });
    return res.end(html);
  }
  if (!/^\/(js|css|img)\/[A-Za-z0-9_.-]+$/.test(p) && !['/manifest.webmanifest', '/sw.js'].includes(p)) { res.writeHead(404); return res.end('non trovato'); }
  const file = path.join(ROOT, p);
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': url.search ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(data);
  } catch (e) { res.writeHead(404); res.end('non trovato'); }
}

async function api(req, res, url) {
  const ip = req.socket.remoteAddress;
  const route = url.pathname.slice(5);
  if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'Origine non valida' });
  try {
    if (route === 'config' && req.method === 'GET') return send(res, 200, { registration: REG, build: BUILD });
    if (route === 'me' && req.method === 'GET') { const u = currentUser(req); return send(res, 200, { user: u ? userOut(u) : null }); }
    if (route === 'register' && req.method === 'POST') {
      if (REG === 'closed') return send(res, 403, { error: 'Registrazioni chiuse' });
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      const name = String(b.username || '').trim(), pw = String(b.password || '');
      if (!USER_RE.test(name)) return send(res, 400, { error: 'Nome: 3–20 caratteri tra lettere, numeri, _ . -' });
      if (pw.length < 6 || pw.length > 200) return send(res, 400, { error: 'La password deve avere almeno 6 caratteri' });
      if (byName(name)) { failed(ip); return send(res, 409, { error: 'Nome già in uso' }); }
      const id = crypto.randomBytes(8).toString('hex'), salt = crypto.randomBytes(16).toString('hex');
      users[id] = { id, username: name, salt, hash: await hashPassword(pw, salt), created: Date.now(), stats: { games: 0, wins: 0, losses: 0, pts: 0 } };
      saveUsers();
      const token = newSession(id);
      return send(res, 200, { user: userOut(users[id]) }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
    }
    if (route === 'login' && req.method === 'POST') {
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      const u = byName(String(b.username || '').trim());
      if (!u || (await hashPassword(String(b.password || ''), u.salt)) !== u.hash) { failed(ip); return send(res, 401, { error: 'Nome o password sbagliati' }); }
      attempts.delete(ip);
      const token = newSession(u.id);
      return send(res, 200, { user: userOut(u) }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
    }
    if (route === 'logout' && req.method === 'POST') {
      const t = cookieOf(req, 'wf_session'); if (t) { delete sessions[tokenKey(t)]; saveSessions(); }
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (route === 'account/delete' && req.method === 'POST') {
      const u = currentUser(req); if (!u) return send(res, 401, { error: 'Non hai fatto l\'accesso' });
      const b = await readBody(req);
      if ((await hashPassword(String(b.password || ''), u.salt)) !== u.hash) return send(res, 401, { error: 'Password sbagliata' });
      for (const k in sessions) if (sessions[k].uid === u.id) delete sessions[k];
      for (const o of Object.values(users)) for (const k of ['friends', 'reqIn']) if (o[k] && o[k].includes(u.id)) o[k] = o[k].filter(x => x !== u.id);
      delete users[u.id]; saveUsers(); saveSessions();
      for (const c of clients) if (c.uid === u.id) c.sock.destroy(); else if (users[c.uid]) sendSocial(c);
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    if (route === 'ranking' && req.method === 'GET') {
      const rows = Object.values(users).filter(u => u.stats && u.stats.games > 0)
        .map(u => ({ name: u.username, ...u.stats })).sort((a, b) => b.pts - a.pts || b.wins - a.wins).slice(0, 100);
      return send(res, 200, { rows });
    }
    return send(res, 404, { error: 'Richiesta sconosciuta' });
  } catch (e) {
    console.error(e);
    return send(res, 400, { error: 'Richiesta non valida' });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/')) return api(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  serveStatic(req, res, url).catch(() => { res.writeHead(500); res.end(); });
});

/* ---------- WebSocket (RFC 6455, solo testo) ---------- */
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const clients = new Set();
server.on('upgrade', (req, sock) => {
  const url = new URL(req.url, 'http://x');
  const u = currentUser(req);
  if (url.pathname !== '/ws' || (req.headers.upgrade || '').toLowerCase() !== 'websocket' || !sameOrigin(req) || !u) {
    sock.end('HTTP/1.1 ' + (u ? '400 Bad Request' : '401 Unauthorized') + '\r\n\r\n'); return;
  }
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { sock, uid: u.id, name: u.username, buf: Buffer.alloc(0), frag: null, alive: Date.now(), room: null, lobby: false, closed: false };
  clients.add(c);
  sock.on('data', d => { c.buf = Buffer.concat([c.buf, d]); parseFrames(c); });
  sock.on('close', () => drop(c));
  sock.on('error', () => drop(c));
  wsSend(c, { t: 'hello', user: userOut(u), build: BUILD });
  sendSocial(c); presenceSoon();
});
function parseFrames(c) {
  for (;;) {
    const b = c.buf;
    if (b.length < 2) return;
    const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    if (len > 256 * 1024) { c.sock.destroy(); return; }
    if (!masked) { c.sock.destroy(); return; }
    if (b.length < off + 4 + len) return;
    const mask = b.subarray(off, off + 4); off += 4;
    const data = Buffer.from(b.subarray(off, off + len));
    for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
    c.buf = b.subarray(off + len);
    c.alive = Date.now();
    if (op === 8) { try { c.sock.end(Buffer.from([0x88, 0])); } catch (e) { /* ignora */ } drop(c); return; }
    if (op === 9) { wsRaw(c, 0xA, data); continue; }
    if (op === 10) continue;
    if (op === 1 || op === 0) {
      c.frag = c.frag ? Buffer.concat([c.frag, data]) : data;
      if (c.frag.length > 256 * 1024) { c.sock.destroy(); return; }
      if (fin) { const txt = c.frag.toString('utf8'); c.frag = null; let m; try { m = JSON.parse(txt); } catch (e) { continue; } try { onMessage(c, m); } catch (e) { console.error('messaggio', e); } }
    }
  }
}
function wsRaw(c, op, data) {
  if (c.closed) return;
  const len = data.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  try { c.sock.write(Buffer.concat([head, data])); } catch (e) { /* ignora */ }
}
const wsSend = (c, obj) => wsRaw(c, 1, Buffer.from(JSON.stringify(obj)));
setInterval(() => {
  const now = Date.now();
  for (const c of clients) { if (now - c.alive > 60e3) { c.sock.destroy(); drop(c); } else wsRaw(c, 9, Buffer.alloc(0)); }
}, 20e3);

/* ---------- stanze ---------- */
const rooms = new Map();
const ROOM_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAP_TYPES = ['pianura', 'fiume', 'lago', 'valli'], MAP_SIZES = ['piccola', 'media', 'grande'], THEMES = ['temperato', 'deserto', 'inverno'];
const AI_LV = ['facile', 'normale', 'difficile', 'brutale'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
function cleanOpts(o, old) {
  o = o || {}; old = old || {};
  const pick = (v, list, d) => list.includes(v) ? v : d;
  return {
    type: pick(o.type, ['casuale', ...MAP_TYPES], old.type || 'pianura'), size: pick(o.size, MAP_SIZES, old.size || 'media'), theme: pick(o.theme, ['casuale', ...THEMES], old.theme || 'temperato'),
    credits: pick(+o.credits, [2500, 5000, 10000, 20000], old.credits || 5000), crates: o.crates === undefined ? old.crates !== false : !!o.crates,
    sw: o.sw === undefined ? old.sw !== false : !!o.sw, units: pick(o.units, ['mcv', 'base', 'army'], old.units || 'mcv'), fog: o.fog === undefined ? old.fog !== false : !!o.fog,
    speed: pick(+o.speed, [0.75, 1, 1.25, 1.5, 2], old.speed || 1), seed: (o.seed >>> 0) || old.seed || (crypto.randomBytes(4).readUInt32BE(0) >>> 0),
  };
}
const slotOut = s => ({ k: s.k, uid: s.uid || null, name: s.name || '', fac: s.fac, color: s.color, team: s.team, start: s.start, ai: s.ai, ready: !!s.ready, on: s.k !== 'human' || !!s.on });
const roomOut = r => ({ code: r.code, name: r.name, host: r.host, hostName: r.hostName, state: r.state, priv: !!r.priv, opts: r.opts, slots: r.slots.map(slotOut), chat: r.chat.slice(-40) });
const roomSummary = r => ({ code: r.code, name: r.name, hostName: r.hostName, state: r.state, used: r.slots.filter(s => s.k === 'human' || s.k === 'cpu').length, free: r.slots.filter(s => s.k === 'open').length, opts: { type: r.opts.type, size: r.opts.size } });
let lobbyT = null;
function lobbyBroadcast() {
  clearTimeout(lobbyT);
  lobbyT = setTimeout(() => {
    const list = [...rooms.values()].filter(r => r.state === 'lobby' && !r.priv).map(roomSummary);
    for (const c of clients) if (c.lobby) wsSend(c, { t: 'rooms', rooms: list });
    presenceSoon();
  }, 100);
}

/* ---------- amici: ricerca, richieste, presenza, inviti ----------
   In users[id]: friends = [id…] (reciproco), reqIn = [id…] richieste ricevute. Le richieste inviate si ricavano. */
const MAX_FRIENDS = 200, MAX_REQ = 50;
const fl = (u, k) => u[k] || (u[k] = []);
const online = uid => { for (const c of clients) if (c.uid === uid) return c; return null; };
function statusOf(uid) {
  const c = online(uid); if (!c) return { on: false };
  let r = c.room;
  if (!r) for (const c2 of clients) if (c2.uid === uid && c2.room) { r = c2.room; break; }
  if (!r) return { on: true, st: 'menu' };
  if (r.state === 'lobby') return { on: true, st: 'room', code: !r.priv && r.slots.some(s => s.k === 'open') ? r.code : '', room: r.name };   // nelle stanze private si entra solo su invito
  return { on: true, st: r.state === 'play' ? 'play' : 'menu' };
}
function socialOf(u) {
  const person = id => users[id] && { id, name: users[id].username };
  return {
    friends: fl(u, 'friends').map(id => users[id] && Object.assign(person(id), statusOf(id))).filter(Boolean).sort((a, b) => (b.on - a.on) || a.name.localeCompare(b.name)),
    reqIn: fl(u, 'reqIn').map(person).filter(Boolean),
    reqOut: Object.values(users).filter(o => o.reqIn && o.reqIn.includes(u.id)).map(o => ({ id: o.id, name: o.username })),
  };
}
function sendSocial(c) { const u = users[c.uid]; if (u) wsSend(c, Object.assign({ t: 'social' }, socialOf(u))); }
function socialTo(uid, extra) { for (const c of clients) if (c.uid === uid) { sendSocial(c); if (extra) wsSend(c, extra); } }
// la presenza cambia spesso (ingressi, uscite, stanze): si avvisa chi ha amici, al massimo una volta al secondo
let presT = null;
function presenceSoon() {
  if (presT) return;
  presT = setTimeout(() => { presT = null; for (const c of clients) { const u = users[c.uid]; if (u && u.friends && u.friends.length) sendSocial(c); } }, 1000);
}
function socialMessage(c, m) {
  const me = users[c.uid]; if (!me) return;
  const now = Date.now();
  if (now - (c.socT || 0) < 150) return;   // freno
  c.socT = now;
  const other = users[String(m.id || '')];
  switch (m.t) {
    case 'social': sendSocial(c); break;
    case 'find': {
      const q = str(m.q, 20).trim().toLowerCase();
      if (q.length < 2) return wsSend(c, { t: 'found', q, list: [] });
      const list = Object.values(users).filter(u => u.id !== me.id && u.username.toLowerCase().includes(q))
        .sort((a, b) => (b.username.toLowerCase().startsWith(q) - a.username.toLowerCase().startsWith(q)) || a.username.localeCompare(b.username)).slice(0, 20)
        .map(u => ({ id: u.id, name: u.username, on: !!online(u.id), rel: fl(me, 'friends').includes(u.id) ? 'friend' : fl(me, 'reqIn').includes(u.id) ? 'in' : fl(u, 'reqIn').includes(me.id) ? 'out' : '' }));
      wsSend(c, { t: 'found', q, list });
      break;
    }
    case 'fadd': {
      if (!other || other.id === me.id || fl(me, 'friends').includes(other.id)) return;
      if (fl(me, 'reqIn').includes(other.id)) return socialMessage(Object.assign(c, { socT: 0 }), { t: 'facc', id: other.id });   // mi aveva già chiesto: amici
      if (fl(other, 'reqIn').includes(me.id)) return;
      if (fl(me, 'friends').length >= MAX_FRIENDS) return wsSend(c, { t: 'err', m: 'Hai raggiunto il numero massimo di amici.' });
      if (fl(other, 'reqIn').length >= MAX_REQ || Object.values(users).filter(o => o.reqIn && o.reqIn.includes(me.id)).length >= MAX_REQ) return wsSend(c, { t: 'err', m: 'Troppe richieste in sospeso.' });
      other.reqIn.push(me.id); saveUsers();
      sendSocial(c); socialTo(other.id, { t: 'freq', from: me.username });
      break;
    }
    case 'facc': {
      if (!other || !fl(me, 'reqIn').includes(other.id)) return;
      me.reqIn = me.reqIn.filter(x => x !== other.id);
      if (fl(me, 'friends').length >= MAX_FRIENDS || fl(other, 'friends').length >= MAX_FRIENDS) { saveUsers(); sendSocial(c); return wsSend(c, { t: 'err', m: 'Numero massimo di amici raggiunto.' }); }
      if (!me.friends.includes(other.id)) me.friends.push(other.id);
      if (!other.friends.includes(me.id)) other.friends.push(me.id);
      other.reqIn = fl(other, 'reqIn').filter(x => x !== me.id);
      saveUsers(); socialTo(me.id); socialTo(other.id, { t: 'fnew', from: me.username });
      break;
    }
    case 'fdec': if (other && fl(me, 'reqIn').includes(other.id)) { me.reqIn = me.reqIn.filter(x => x !== other.id); saveUsers(); socialTo(me.id); socialTo(other.id); } break;
    case 'fdel': {   // toglie un amico o ritira una richiesta inviata
      if (!other) return;
      me.friends = fl(me, 'friends').filter(x => x !== other.id); other.friends = fl(other, 'friends').filter(x => x !== me.id);
      other.reqIn = fl(other, 'reqIn').filter(x => x !== me.id);
      saveUsers(); socialTo(me.id); socialTo(other.id);
      break;
    }
    case 'invite': {
      const r = c.room;
      if (!r || r.state !== 'lobby') return wsSend(c, { t: 'err', m: 'Crea prima una stanza.' });
      if (!other || !fl(me, 'friends').includes(other.id)) return;
      if (!online(other.id)) return wsSend(c, { t: 'err', m: other.username + ' non è collegato.' });
      if (seatOf(r, other.id)) return;
      if (!r.slots.some(x => x.k === 'open')) return wsSend(c, { t: 'err', m: 'Non ci sono posti liberi: aprine uno.' });
      r.invT = r.invT || {};
      if (now - (r.invT[other.id] || 0) < 10e3) return wsSend(c, { t: 'err', m: 'Invito già mandato: aspetta qualche secondo.' });
      r.invT[other.id] = now;
      for (const o of clients) if (o.uid === other.id) wsSend(o, { t: 'invite', from: me.username, code: r.code, room: r.name });
      wsSend(c, { t: 'invited', name: other.username });
      break;
    }
  }
}
function roomBroadcast(r, msg) { for (const s of r.slots) if (s.k === 'human' && s.c && !s.c.closed) wsSend(s.c, msg); }
function sendRoom(r) { roomBroadcast(r, { t: 'room', room: roomOut(r) }); lobbyBroadcast(); }
function newCode() { let c; do { c = ''; for (let i = 0; i < 5; i++) c += ROOM_ABC[crypto.randomInt(ROOM_ABC.length)]; } while (rooms.has(c)); return c; }
function usedColors(r, except) { return new Set(r.slots.filter(s => s !== except && (s.k === 'human' || s.k === 'cpu')).map(s => s.color)); }
function freeColor(r, s) { const u = usedColors(r, s); for (let i = 0; i < 8; i++) if (!u.has(i)) return i; return 0; }
function seatOf(r, uid) { return r.slots.find(s => s.k === 'human' && s.uid === uid); }

function leaveRoom(c, explicit) {
  const r = c.room; if (!r) return;
  c.room = null;
  const s = seatOf(r, c.uid);
  if (!s) return;
  if (r.state === 'lobby') {
    Object.assign(s, { k: 'open', uid: null, name: '', ready: false, c: null, on: false });
    if (r.host === c.uid) {
      const next = r.slots.find(x => x.k === 'human');
      if (!next) { rooms.delete(r.code); lobbyBroadcast(); return; }
      r.host = next.uid; r.hostName = next.name;
    }
    sysChat(r, c.name + ' è uscito.');
    sendRoom(r);
  } else {
    s.c = null; s.on = false; s.leftAt = Date.now();
    if (explicit && r.state === 'play') { s.gone = true; pushCmd(r, { p: s.pi, c: 'drop' }); sysChat(r, c.name + ' ha lasciato la partita.'); }
    else if (r.state === 'play') sysChat(r, c.name + ' si è disconnesso: può rientrare entro 2 minuti.');
    roomBroadcast(r, { t: 'presence', slots: r.slots.map(slotOut) });
    if (!r.slots.some(x => x.k === 'human' && x.on)) r.emptySince = Date.now();
  }
}
function drop(c) {
  if (c.closed) return;
  c.closed = true; clients.delete(c);
  leaveRoom(c, false);
  presenceSoon();
}
function sysChat(r, m) { const e = { from: '', m, at: Date.now(), sys: 1 }; r.chat.push(e); if (r.chat.length > 100) r.chat.shift(); roomBroadcast(r, { t: 'chat', ...e }); }

function onMessage(c, m) {
  const r = c.room;
  switch (m.t) {
    case 'social': case 'find': case 'fadd': case 'facc': case 'fdec': case 'fdel': case 'invite': socialMessage(c, m); break;
    case 'priv': if (r && r.state === 'lobby' && r.host === c.uid) { r.priv = !!m.v; sendRoom(r); } break;
    case 'lobby': c.lobby = !!m.v; if (c.lobby) wsSend(c, { t: 'rooms', rooms: [...rooms.values()].filter(x => x.state === 'lobby' && !x.priv).map(roomSummary) }); break;
    case 'create': {
      if (r) leaveRoom(c, true);
      if (m.build && m.build !== BUILD) return wsSend(c, { t: 'err', m: 'Versione del gioco vecchia: ricarica la pagina.' });
      const code = newCode();
      const room = { code, name: str(m.name, 40) || ('Partita di ' + c.name), host: c.uid, hostName: c.name, created: Date.now(), state: 'lobby', priv: !!m.priv, opts: cleanOpts(m.opts), chat: [], slots: [] };
      for (let i = 0; i < 8; i++) room.slots.push({ k: i === 0 ? 'human' : i === 1 ? 'cpu' : i < 4 ? 'open' : 'closed', uid: null, name: '', fac: i % 2 ? 'D' : 'C', color: i, team: 0, start: -1, ai: 'normale', ready: false });
      Object.assign(room.slots[0], { uid: c.uid, name: c.name, c, on: true });
      rooms.set(code, room); c.room = room;
      sendRoom(room);
      break;
    }
    case 'join': {
      const room = rooms.get(String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5));
      if (!room) return wsSend(c, { t: 'err', m: 'Partita non trovata.' });
      if (m.build && m.build !== BUILD) return wsSend(c, { t: 'err', m: 'Versione del gioco diversa: ricarica la pagina.' });
      const mine = seatOf(room, c.uid);
      if (room.state !== 'lobby') {
        // rientro in una partita in corso
        if (mine && !mine.gone) { if (r && r !== room) leaveRoom(c, true); resume(c, room, mine); return; }
        return wsSend(c, { t: 'err', m: 'La partita è già iniziata.' });
      }
      if (r && r !== room) leaveRoom(c, true);
      if (!mine) {
        const s = room.slots.find(x => x.k === 'open');
        if (!s) return wsSend(c, { t: 'err', m: 'La partita è piena.' });
        Object.assign(s, { k: 'human', uid: c.uid, name: c.name, c, on: true, ready: false, color: freeColor(room, s) });
        sysChat(room, c.name + ' è entrato.');
      } else Object.assign(mine, { c, on: true });
      c.room = room;
      sendRoom(room);
      break;
    }
    case 'leave': leaveRoom(c, true); wsSend(c, { t: 'left' }); break;
    case 'slot': {
      if (!r || r.state !== 'lobby') return;
      const s = r.slots[m.i | 0]; if (!s) return;
      const host = r.host === c.uid, own = s.k === 'human' && s.uid === c.uid;
      const v = m.set || {};
      if (host && v.k && s.uid !== c.uid && ['open', 'closed', 'cpu'].includes(v.k)) {
        if (s.k === 'human' && s.c) { const kicked = s.c; kicked.room = null; wsSend(kicked, { t: 'kicked' }); }
        Object.assign(s, { k: v.k, uid: null, name: '', c: null, ready: false, on: false });
        if (v.k === 'cpu') s.color = freeColor(r, s);
      }
      if (host || own || (host && s.k === 'cpu')) {
        if (v.fac && ['C', 'D', 'R'].includes(v.fac)) s.fac = v.fac;
        if (v.color != null && v.color >= 0 && v.color < 8 && !usedColors(r, s).has(v.color | 0)) s.color = v.color | 0;
        if (v.team != null) s.team = clampI(v.team, 0, 4);
        if (v.start != null) s.start = clampI(v.start, -1, 7);
        if (v.ai && AI_LV.includes(v.ai) && s.k === 'cpu') s.ai = v.ai;
        if (own && v.ready != null) s.ready = !!v.ready;
      }
      sendRoom(r);
      break;
    }
    case 'opts': if (r && r.state === 'lobby' && r.host === c.uid) { r.opts = cleanOpts(m.opts, r.opts); if (m.name) r.name = str(m.name, 40); for (const s of r.slots) if (s.uid !== r.host) s.ready = false; sendRoom(r); } break;
    case 'chat': if (r) { const e = { from: c.name, m: str(m.m, 200), at: Date.now(), team: !!m.team }; if (!e.m.trim()) return; r.chat.push(e); if (r.chat.length > 100) r.chat.shift(); if (e.team && r.state === 'play') { const me = seatOf(r, c.uid); for (const s of r.slots) if (s.k === 'human' && s.c && (s === me || (me.team && s.team === me.team))) wsSend(s.c, { t: 'chat', ...e }); } else roomBroadcast(r, { t: 'chat', ...e }); } break;
    case 'start': if (r && r.host === c.uid && r.state === 'lobby') startGame(r, c); break;
    case 'cmd': {
      if (!r || r.state !== 'play') return;
      const s = seatOf(r, c.uid); if (!s || s.gone) return;
      const cmd = m.c; if (!cmd || typeof cmd !== 'object' || JSON.stringify(cmd).length > 4000) return;
      cmd.p = s.pi;
      if (cmd.c === 'drop') return;
      pushCmd(r, cmd);
      break;
    }
    case 'hash': if (r && r.state === 'play') checkHash(r, c, m.n | 0, m.h >>> 0); break;
    case 'pause': if (r && r.state === 'play') pauseGame(r, c, !!m.v); break;
    case 'result': if (r && (r.state === 'play' || r.state === 'over')) result(r, c, m); break;
    case 'resume': {
      const room = rooms.get(String(m.code || ''));
      const s = room && seatOf(room, c.uid);
      if (!room || !s || room.state === 'lobby' || s.gone) return wsSend(c, { t: 'err', m: 'Non c\'è più una partita da riprendere.', resume: 1 });
      resume(c, room, s);
      break;
    }
  }
}
const clampI = (v, a, b) => Math.max(a, Math.min(b, v | 0));

/* ---------- partita ---------- */
function startGame(r, c) {
  const playing = r.slots.filter(s => s.k === 'human' || s.k === 'cpu');
  if (playing.length < 2) return wsSend(c, { t: 'err', m: 'Servono almeno due giocatori (anche CPU).' });
  const notReady = playing.filter(s => s.k === 'human' && s.uid !== r.host && !s.ready);
  if (notReady.length) return wsSend(c, { t: 'err', m: 'Non sono tutti pronti: ' + notReady.map(s => s.name).join(', ') });
  // squadre: con tutte le squadre uguali non si può giocare
  const teams = new Set(playing.map((s, i) => s.team || 'p' + i));
  if (teams.size < 2) return wsSend(c, { t: 'err', m: 'Servono almeno due squadre diverse.' });
  const o = r.opts;
  const players = playing.map((s, i) => {
    s.pi = i;
    const fac = s.fac === 'R' ? (crypto.randomInt(2) ? 'D' : 'C') : s.fac;
    return { name: s.k === 'cpu' ? 'CPU ' + s.ai : s.name, faction: fac, color: s.color, team: s.team, start: s.start, ai: s.k === 'cpu' ? s.ai : null, uid: s.uid || null };
  });
  const pickR = (v, list) => list.includes(v) ? v : list[crypto.randomInt(list.length)];   // «Casuale» si decide all'avvio
  r.setup = { seed: o.seed || crypto.randomBytes(4).readUInt32BE(0), map: { type: pickR(o.type, MAP_TYPES), size: o.size, theme: pickR(o.theme, THEMES), players: players.length }, players,
    opts: { credits: o.credits, crates: o.crates, sw: o.sw, units: o.units, fog: o.fog } };
  presenceSoon();
  r.state = 'play'; r.turn = 0; r.log = []; r.pending = []; r.hashes = new Map(); r.results = new Map(); r.paused = null; r.pauses = {}; r.startedAt = Date.now();
  for (const s of playing) if (s.k === 'human') { s.gone = false; s.lost = false; if (s.c) wsSend(s.c, { t: 'start', code: r.code, setup: r.setup, you: s.pi, speed: o.speed }); }
  sysChat(r, 'La partita comincia!');
  lobbyBroadcast();
  const ms = TURN_TICKS * 1000 / (TICKS * o.speed);
  r.timer = setInterval(() => tickRoom(r), ms);
}
function pushCmd(r, cmd) { if (r.pending.length < 400) r.pending.push(cmd); }
function tickRoom(r) {
  if (r.state !== 'play') return;
  const now = Date.now();
  // chi è sparito da più di 2 minuti passa alla CPU
  for (const s of r.slots) if (s.k === 'human' && !s.on && !s.gone && s.leftAt && now - s.leftAt > 120e3) { s.gone = true; pushCmd(r, { p: s.pi, c: 'drop' }); }
  if (r.emptySince && !r.slots.some(s => s.k === 'human' && s.on)) { if (now - r.emptySince > 180e3) return closeRoom(r); }
  else r.emptySince = 0;
  if (r.paused) { if (now - r.paused.at > 60e3) { r.paused = null; roomBroadcast(r, { t: 'paused', v: false, by: '' }); } else return; }
  const n = ++r.turn, cmds = r.pending; r.pending = [];
  if (cmds.length) r.log.push([n, cmds]);
  roomBroadcast(r, { t: 'turn', n, c: cmds });
  if (n > 15 * 60 * 120 / TURN_TICKS) closeRoom(r);   // limite di sicurezza: 2 ore
}
function resume(c, r, s) {
  s.c = c; s.on = true; s.leftAt = 0; c.room = r;
  wsSend(c, { t: 'start', code: r.code, setup: r.setup, you: s.pi, speed: r.opts.speed, resume: true, log: r.log, n: r.turn });
  roomBroadcast(r, { t: 'presence', slots: r.slots.map(slotOut) });
  sysChat(r, c.name + ' è rientrato.');
}
function checkHash(r, c, n, h) {
  if (!r.hashes.has(n)) r.hashes.set(n, new Map());
  const m = r.hashes.get(n); m.set(c.uid, h);
  const vals = new Set(m.values());
  if (vals.size > 1 && !r.desync) { r.desync = n; roomBroadcast(r, { t: 'desync', n }); console.error('stanza', r.code, 'partite diverse al turno', n); }
  for (const k of r.hashes.keys()) if (k < n - 300) r.hashes.delete(k);
}
function pauseGame(r, c, v) {
  const s = seatOf(r, c.uid); if (!s) return;
  if (v) {
    if (r.paused) return;
    r.pauses[c.uid] = (r.pauses[c.uid] || 0) + 1;
    if (r.pauses[c.uid] > 3) return wsSend(c, { t: 'err', m: 'Hai già usato le tue 3 pause.' });
    r.paused = { at: Date.now(), by: c.name };
  } else r.paused = null;
  roomBroadcast(r, { t: 'paused', v, by: c.name });
}
function result(r, c, m) {
  if (r.recorded) return;
  const winners = Array.isArray(m.winners) ? m.winners.map(x => x | 0).sort() : [];
  r.results.set(c.uid, JSON.stringify(winners));
  const online = r.slots.filter(s => s.k === 'human' && s.on && !s.gone);
  const counts = {}; for (const v of r.results.values()) counts[v] = (counts[v] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < Math.ceil(online.length / 2)) return;
  presenceSoon();
  r.recorded = true; r.state = 'over';
  clearInterval(r.timer);
  const win = new Set(JSON.parse(best[0]));
  const minutes = (Date.now() - r.startedAt) / 60e3;
  const humans = r.slots.filter(s => s.k === 'human');
  if (minutes >= 2) for (const s of humans) {
    const u = users[s.uid]; if (!u) continue;
    if (!u.stats) u.stats = { games: 0, wins: 0, losses: 0, pts: 0 };
    const won = win.has(s.pi);
    // avversari umani: vale di più; contro sole CPU conta il livello
    const oppHumans = humans.filter(o => o !== s && (o.team === 0 || o.team !== s.team)).length;
    const cpuLv = r.slots.filter(o => o.k === 'cpu' && (o.team === 0 || o.team !== s.team)).map(o => AI_LV.indexOf(o.ai) + 1);
    const base = oppHumans ? 20 + 5 * (oppHumans - 1) : Math.max(...cpuLv, 1) * 3 + 2;
    u.stats.games++;
    if (won) { u.stats.wins++; u.stats.pts += base; } else { u.stats.losses++; u.stats.pts = Math.max(0, u.stats.pts - Math.round(base / 2)); }
  }
  saveUsers();
  roomBroadcast(r, { t: 'recorded', winners: [...win] });
  setTimeout(() => closeRoom(r), 10 * 60e3);
}
function closeRoom(r) {
  clearInterval(r.timer);
  presenceSoon();
  if (rooms.get(r.code) === r) rooms.delete(r.code);
  for (const s of r.slots) if (s.c && s.c.room === r) s.c.room = null;
  lobbyBroadcast();
}
setInterval(() => { const now = Date.now(); for (const r of rooms.values()) if (r.state === 'lobby' && now - r.created > 6 * 3600e3) closeRoom(r); }, 60e3);

server.listen(PORT, HOST, () => console.log(`WebConquest: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/  (versione ${BUILD})`));
