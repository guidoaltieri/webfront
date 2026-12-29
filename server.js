#!/usr/bin/env node
'use strict';
/* WebFrontline – server senza dipendenze esterne (solo moduli standard di Node).
   - serve il gioco (file statici)
   - account (registrazione, accesso, avatar), giocatori iscritti con presenza e preferiti, sfide, classifica
   - partite online: stanze e "lockstep" via HTTP (`POST api/sync`, la stessa API del plugin WordPress).
     Il server NON calcola la partita: raccoglie i comandi dei giocatori e li mette in "turni" di 133 ms
     (a velocità normale) uguali per tutti; ogni dispositivo calcola la stessa partita.
     Le CPU girano dentro la simulazione di ogni dispositivo, quindi si mescolano liberamente con gli umani.
   Avvio:  node server.js            (porta 8090, oppure PORT=3000 node server.js; HOST=0.0.0.0 per la rete)
   Registrazioni: REGISTRATION=open (predefinito) | invite (con INVITE_CODES=ABCD-EFGH,…) | closed
   Email (inviti e recupero password): PUBLIC_URL, SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM
   Donazioni: DONATE_URL (link PayPal, https)
   Collegamento diretto (WebRTC): P2P=0 lo spegne; CF_TURN_KEY_ID + CF_TURN_TOKEN = ponte TURN di Cloudflare; ICE_SERVERS = elenco JSON
   Informativa privacy: PRIVACY_OWNER e PRIVACY_EMAIL (titolare e contatto)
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
const REG = ['closed', 'invite'].includes(process.env.REGISTRATION) ? process.env.REGISTRATION : 'open';
const normInvite = c => { c = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : ''; };
const INVITE_CODES = new Set(String(process.env.INVITE_CODES || '').split(',').map(normInvite).filter(Boolean));
// email: SMTP_HOST, SMTP_PORT, SMTP_SECURE=1, SMTP_USER, SMTP_PASS, SMTP_FROM; MAIL_LOG=1 le scrive solo nel registro (prove)
const PUBLIC_URL = process.env.PUBLIC_URL || `http://localhost:${PORT}/`;
const SMTP = { host: process.env.SMTP_HOST || '', port: +process.env.SMTP_PORT || (process.env.SMTP_SECURE === '1' ? 465 : 587), secure: process.env.SMTP_SECURE === '1',
  user: process.env.SMTP_USER || '', pass: process.env.SMTP_PASS || '', from: process.env.SMTP_FROM || process.env.SMTP_USER || '' };
const MAIL_ON = !!SMTP.host || process.env.MAIL_LOG === '1';
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[A-Za-z]{2,24}$/;
// link per le donazioni (es. https://paypal.me/nome): vuoto = la voce «Sostieni WebFrontline» non compare
const DONATE = /^https:\/\/[^\s"'<>\\]{4,300}$/.test(process.env.DONATE_URL || '') ? process.env.DONATE_URL : '';
const PRIVACY = { owner: String(process.env.PRIVACY_OWNER || ''), email: String(process.env.PRIVACY_EMAIL || ''),
  p2p: process.env.P2P !== '0', turn: !!(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_TOKEN) || /turn/.test(process.env.ICE_SERVERS || ''), cloudflare: !!(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_TOKEN) };
const TICKS = 15, TURN_TICKS = 2;
// collegamento diretto tra i giocatori (WebRTC): P2P=0 lo spegne. Server STUN/TURN: ICE_SERVERS in JSON, oppure il
// ponte TURN di Cloudflare con CF_TURN_KEY_ID e CF_TURN_TOKEN (credenziali temporanee, come in WebSoccer)
const P2P = process.env.P2P !== '0';
const DEFAULT_ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
let ICE = DEFAULT_ICE;
try { if (process.env.ICE_SERVERS) ICE = JSON.parse(process.env.ICE_SERVERS); } catch (e) { console.error('ICE_SERVERS non valido: uso il STUN predefinito'); }
const CF_KEY = process.env.CF_TURN_KEY_ID || '', CF_TOKEN = process.env.CF_TURN_TOKEN || '';
let cfIce = null, cfExp = 0;
async function iceForPlayers() {
  if (!CF_KEY || !CF_TOKEN) return ICE;
  if (cfIce && cfExp > Date.now()) return cfIce;
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(CF_KEY)}/credentials/generate-ice-servers`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + CF_TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ ttl: 86400 }), signal: AbortSignal.timeout(8000) });
    const b = await r.json();
    // i browser bloccano la porta 53: si tolgono quegli indirizzi
    const list = (Array.isArray(b.iceServers) ? b.iceServers : b.iceServers ? [b.iceServers] : []).map(x => ({ ...x, urls: [].concat(x.urls).filter(u => !/:53(\?|$)/.test(u)) })).filter(x => x.urls.length);
    if (!r.ok || !list.length) throw new Error('risposta ' + r.status);
    cfIce = list; cfExp = Date.now() + 12 * 3600e3;
    return cfIce;
  } catch (e) { console.error('Cloudflare TURN non disponibile:', e.message); return ICE; }
}

fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const SAVES = path.join(DATA, 'saves'), SAVE_KEYS = ['current', 'slots'], SAVE_MAX = 1500000;
fs.mkdirSync(SAVES, { recursive: true, mode: 0o700 });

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
function readBody(req, max = 65536) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > max) { reject(new Error('troppo grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
const USER_RE = /^[A-Za-z0-9_.-]{3,20}$/;
const AV_RE = /^[a-z0-9_-]{1,20}$/;
const userOut = u => ({ id: u.id, username: u.username, avatar: u.avatar || null, rank: !u.rankHidden, online: !u.hideOnline, mail: !u.mailOff, stats: u.stats || null });
// solo per il proprio profilo: anche l'email (inviti e recupero della password)
const meOut = u => ({ ...userOut(u), email: u.email || '', lang: u.lang || '' });

/* ---------- email (inviti e recupero della password): client SMTP minimo con i soli moduli standard ---------- */
function sendMail(to, subject, text, html) {
  if (!SMTP.host) { console.log(`[email per ${to}] ${subject}\n${text}${html ? `\n[html ${html.length} caratteri]` : ''}`); return Promise.resolve(); }
  const net = require('node:net'), tls = require('node:tls');
  const b64 = x => Buffer.from(x, 'utf8').toString('base64');
  const part = x => b64(x).replace(/.{1,76}/g, '$&\r\n');
  const bound = 'wf' + crypto.randomBytes(12).toString('hex');
  // con l'HTML: due versioni dello stesso messaggio (testo semplice e grafica), il programma di posta sceglie
  const content = !html ? ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', part(text)]
    : [`Content-Type: multipart/alternative; boundary="${bound}"`, '', `--${bound}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', part(text),
      `--${bound}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', part(html), `--${bound}--`, ''];
  const msg = [`From: WebFrontline <${SMTP.from}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomBytes(12).toString('hex')}@${SMTP.from.split('@')[1] || 'webfrontline'}>`, 'MIME-Version: 1.0',
    ...content].join('\r\n');
  return new Promise((resolve, reject) => {
    let sock = SMTP.secure ? tls.connect(SMTP.port, SMTP.host, { servername: SMTP.host }) : net.connect(SMTP.port, SMTP.host);
    let buf = '', waiting = null;
    const timer = setTimeout(() => { sock.destroy(); reject(new Error('SMTP: tempo scaduto')); }, 20000);
    const onData = d => { buf += d.toString(); const lines = buf.split('\r\n'); const last = lines[lines.length - 2]; if (last && /^\d{3} /.test(last) && waiting) { const w = waiting; waiting = null; const all = buf; buf = ''; w(all); } };
    const read = () => new Promise(r => { waiting = r; });
    const cmd = async (line, ok) => { if (line != null) sock.write(line + '\r\n'); const r = await read(); if (!ok.test(r.slice(-200).split('\r\n').filter(Boolean).pop() || '')) throw new Error('SMTP: ' + r.trim().split('\r\n').pop()); return r; };
    sock.on('data', onData);
    sock.on('error', e => { clearTimeout(timer); reject(e); });
    (async () => {
      await cmd(null, /^220/);
      let ehlo = await cmd('EHLO webfrontline', /^250/);
      if (!SMTP.secure && /STARTTLS/i.test(ehlo)) {
        await cmd('STARTTLS', /^220/);
        sock.removeListener('data', onData);
        sock = tls.connect({ socket: sock, servername: SMTP.host });
        sock.on('data', onData); sock.on('error', e => { clearTimeout(timer); reject(e); });
        await new Promise(r => sock.once('secureConnect', r));
        ehlo = await cmd('EHLO webfrontline', /^250/);
      }
      if (SMTP.user) { await cmd('AUTH LOGIN', /^334/); await cmd(b64(SMTP.user), /^334/); await cmd(b64(SMTP.pass), /^235/); }
      await cmd(`MAIL FROM:<${SMTP.from}>`, /^250/);
      await cmd(`RCPT TO:<${to}>`, /^25[01]/);
      await cmd('DATA', /^354/);
      await cmd(msg.replace(/\r\n\./g, '\r\n..') + '\r\n.', /^250/);
      sock.write('QUIT\r\n'); sock.end();
      clearTimeout(timer); resolve();
    })().catch(e => { clearTimeout(timer); sock.destroy(); reject(e); });
  });
}

/* ---------- email degli inviti: stesso testo e stessa grafica nel plugin (wcq_invite_mail) ---------- */
const escH = x => String(x).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// testi delle email nelle lingue del gioco (i18n/mail.json, lo stesso file che usa il plugin): ognuno riceve nella sua
const MAIL_TX = JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n', 'mail.json'), 'utf8'));
const LANGS = Object.keys(MAIL_TX);
const mailTx = (lang, k, v = {}) => String((MAIL_TX[lang] || MAIL_TX.it)[k] || MAIL_TX.it[k]).replace(/\{(\w+)\}/g, (_, n) => (v[n] == null ? '' : v[n]));
function inviteMail(from, room, code, lang) {
  const base = PUBLIC_URL.replace(/\/?$/, '/');
  const link = base + '?partita=' + code;
  const tx = (k, v) => mailTx(lang, k, v);
  const title = tx('title', { from }), line = tx('line', { room }), how = tx('how'), btn = tx('btn'), why = tx('why');
  const text = `${title}\n\n${from} ${line}\n${how}\n\n${link}\n\n--\n${why}\n`;
  const font = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const html = `<!DOCTYPE html><html lang="${LANGS.includes(lang) ? lang : 'it'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escH(title)}</title></head>
<body style="margin:0;padding:0;background:#e6e9ee">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e6e9ee"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.12)">
<tr><td align="center" bgcolor="#1f2a3a" style="padding:34px 20px 28px;background:#1f2a3a;background-image:repeating-linear-gradient(135deg,#223046 0,#223046 26px,#1c2636 26px,#1c2636 52px);border-bottom:4px solid #e84a32">
<img src="${escH(base)}img/icon-192.png" width="72" height="72" alt="" style="display:block;border:0;border-radius:16px;margin:0 auto 14px;image-rendering:pixelated">
<div style="font-family:'Courier New',Courier,monospace;font-size:30px;line-height:34px;font-weight:bold;letter-spacing:4px;text-shadow:3px 3px 0 #0d131c"><span style="color:#5b8fe8">WEB</span><span style="color:#e84a32">FRONTLINE</span></div>
<div style="${font};font-size:12px;line-height:18px;letter-spacing:2px;text-transform:uppercase;color:#c3cede;margin-top:8px">${escH(tx('tag'))}</div></td></tr>
<tr><td align="center" style="padding:30px 28px 8px;${font};color:#1e1e22">
<div style="font-size:13px;line-height:18px;letter-spacing:1.5px;text-transform:uppercase;color:#c0392b;font-weight:bold">&#9876; ${escH(tx('kicker'))}</div>
<h1 style="margin:10px 0 12px;font-size:23px;line-height:30px;font-weight:800;color:#1e1e22">${escH(title)}</h1>
<p style="margin:0 0 6px;font-size:16px;line-height:24px;color:#3d3d44"><b>${escH(from)}</b> ${escH(line)}</p>
<p style="margin:0;font-size:15px;line-height:23px;color:#6b6b73">${escH(how)}</p></td></tr>
<tr><td align="center" style="padding:22px 28px 8px"><a href="${escH(link)}" style="display:inline-block;background:#3a6ac0;color:#ffffff;${font};font-size:16px;line-height:20px;font-weight:bold;text-decoration:none;padding:14px 34px;border-radius:999px">${escH(btn)} &rarr;</a></td></tr>
<tr><td align="center" style="padding:6px 28px 28px;${font};font-size:13px;line-height:20px;color:#6b6b73">${escH(tx('code'))} <b style="font-family:'Courier New',Courier,monospace;font-size:15px;letter-spacing:2px;color:#1e1e22">${escH(code)}</b></td></tr>
<tr><td align="center" style="padding:16px 28px 22px;background:#f5f6f8;border-top:1px solid #e1e4e9;${font};font-size:12px;line-height:18px;color:#8a8a92">${escH(why)}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: 'WebFrontline: ' + title, text, html };
}
// manda l'avviso se chi riceve ha un'email, non l'ha spento e non ha il gioco aperto; pochi messaggi: uno all'ora dalla
// stessa persona, 6 al giorno a testa, 30 l'ora per chi invita
const mailLog = new Map();   // chiave -> orari degli invii
const mailCount = (k, ms) => { const now = Date.now(), l = (mailLog.get(k) || []).filter(t => now - t < ms); mailLog.set(k, l); return l.length; };
const mailMark = k => { const l = mailLog.get(k) || []; l.push(Date.now()); mailLog.set(k, l); };
function notifyInvite(from, to, room, code) {
  if (!MAIL_ON || !to || !to.email || to.mailOff) return false;
  if (Date.now() - (seen.get(to.id) || 0) < ONLINE_MS) return false;
  const k = 'ch:' + from.id + '>' + to.id;
  if (mailCount(k, 3600e3) || mailCount('to:' + to.id, 86400e3) >= 6 || mailCount('from:' + from.id, 3600e3) >= 30) return false;
  mailMark(k); mailMark('to:' + to.id); mailMark('from:' + from.id);
  const m = inviteMail(from.username, room, code, to.lang);
  sendMail(to.email, m.subject, m.text, m.html).catch(e => console.error('Email non inviata:', e.message));
  return true;
}
const STATS0 = () => ({ games: 0, wins: 0, losses: 0, pts: 0 });
const rankRow = u => Object.assign({ id: u.id, username: u.username, avatar: u.avatar || null }, STATS0(), u.stats || {});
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
  if (p === '/favicon.ico') p = '/img/favicon.ico';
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
    if (route === 'config' && req.method === 'GET') return send(res, 200, { registration: REG, build: BUILD, privacy: PRIVACY, donate: DONATE, mail: MAIL_ON, p2p: P2P });
    if (route === 'me' && req.method === 'GET') { const me = currentUser(req); return send(res, 200, { user: me ? meOut(me) : null }); }
    if (route === 'register' && req.method === 'POST') {
      if (REG === 'closed') return send(res, 403, { error: 'Registrazioni chiuse' });
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      const name = String(b.username || '').trim(), pw = String(b.password || '');
      if (!USER_RE.test(name)) return send(res, 400, { error: 'Nome: 3–20 caratteri tra lettere, numeri, _ . -' });
      const inv = normInvite(b.invite);
      if (REG === 'invite' && !INVITE_CODES.has(inv)) { failed(ip); return send(res, 403, { error: 'Codice di invito non valido, scaduto o già usato.' }); }
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'La password deve avere almeno 8 caratteri.' });
      if (byName(name)) { failed(ip); return send(res, 409, { error: 'Questo nome utente è già in uso.' }); }
      if (!b.privacy) return send(res, 400, { error: 'Per registrarti devi accettare l’informativa privacy e le regole d’uso.' });
      const email = String(b.email || '').trim().slice(0, 254);
      if (email && !EMAIL_RE.test(email)) return send(res, 400, { error: 'Indirizzo email non valido (puoi anche lasciarlo vuoto).' });
      const id = crypto.randomBytes(8).toString('hex'), salt = crypto.randomBytes(16).toString('hex');
      users[id] = { id, username: name, salt, hash: await hashPassword(pw, salt), created: Date.now(), privacy: new Date().toISOString(), avatar: AV_RE.test(String(b.avatar || '')) ? b.avatar : null, stats: STATS0(), ...(email ? { email } : {}) };
      saveUsers();
      const token = newSession(id);
      return send(res, 200, { user: meOut(users[id]) }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
    }
    if (route === 'login' && req.method === 'POST') {
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      const u = byName(String(b.username || '').trim());
      if (!u || (await hashPassword(String(b.password || ''), u.salt)) !== u.hash) { failed(ip); return send(res, 401, { error: 'Nome o password sbagliati' }); }
      attempts.delete(ip);
      const token = newSession(u.id);
      return send(res, 200, { user: meOut(u) }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
    }
    // password dimenticata: se l'account ha un'email arriva un link valido 1 ora (la risposta è sempre la stessa)
    if (route === 'password/forgot' && req.method === 'POST') {
      if (!MAIL_ON) return send(res, 404, { error: 'Il recupero della password non è disponibile su questo sito.' });
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      failed(ip);   // conta come tentativo: niente raffiche di email
      const u = byName(String(b.username || '').trim());
      if (u && u.email) {
        const token = crypto.randomBytes(32).toString('base64url');
        u.reset = { hash: tokenKey(token), exp: Date.now() + 3600e3 };
        saveUsers();
        const link = PUBLIC_URL.replace(/\/?$/, '/') + '?reset=' + token;
        const lang = LANGS.includes(b.lang) ? b.lang : u.lang;   // lingua della pagina da cui si chiede, altrimenti quella dell'account
        sendMail(u.email, mailTx(lang, 'resetSubject'), mailTx(lang, 'resetText', { name: u.username, link }))
          .catch(e => console.error('Email non inviata:', e.message));
      }
      return send(res, 200, { ok: true });
    }
    if (route === 'password/reset' && req.method === 'POST') {
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      const b = await readBody(req);
      const key = tokenKey(String(b.token || '')), pw = String(b.password || '');
      const u = Object.values(users).find(x => x.reset && x.reset.hash === key && x.reset.exp > Date.now());
      if (!u) { failed(ip); return send(res, 400, { error: 'Il link non è valido o è scaduto: chiedine uno nuovo.' }); }
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'La password deve avere almeno 8 caratteri.' });
      u.salt = crypto.randomBytes(16).toString('hex'); u.hash = await hashPassword(pw, u.salt); delete u.reset;
      for (const k in sessions) if (sessions[k].uid === u.id) delete sessions[k];   // fuori da tutti i dispositivi
      saveUsers(); saveSessions();
      return send(res, 200, { ok: true, username: u.username });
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
      for (const o of Object.values(users)) if (o.favs && o.favs.includes(u.id)) o.favs = o.favs.filter(x => x !== u.id);
      const r = rooms.get(userRoom.get(u.id)), seat = r && seatOf(r, u.id);
      if (seat) leaveSeat(r, seat, true, Date.now());
      seen.delete(u.id); invites.delete(u.id); declined.delete(u.id);
      fs.rm(path.join(SAVES, u.id + '.json'), () => {});
      delete users[u.id]; saveUsers(); saveSessions();
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    // da qui in poi serve un account
    const u = currentUser(req);
    if (!u) return send(res, 401, { error: 'Serve un account: accedi o registrati.' });
    if (route === 'sync' && req.method === 'POST') return send(res, 200, sync(u, await readBody(req, 262144)));
    if (route === 'ice' && req.method === 'GET') return send(res, 200, { ice: P2P ? await iceForPlayers() : [] });
    // salvataggi sull'account: la partita in corso («current») e gli slot («slots»); vince la copia più recente
    if (route === 'data') {
      const file = path.join(SAVES, u.id + '.json');
      const cur = readJSON(file, {});
      if (req.method === 'GET') return send(res, 200, { data: cur });
      let b; try { b = await readBody(req, SAVE_MAX + 1024); } catch (e) { return send(res, 413, { error: 'Salvataggio troppo grande' }); }
      if (!SAVE_KEYS.includes(b.key) || !(b.at > 0)) return send(res, 400, { error: 'Richiesta non valida' });
      if (cur[b.key] && cur[b.key].at > b.at) return send(res, 200, { ok: false, data: { [b.key]: cur[b.key] } });   // sul server c'è una copia più nuova
      cur[b.key] = { at: Math.floor(b.at), v: b.v === undefined ? null : b.v };
      await writeJSON(file, cur);
      return send(res, 200, { ok: true });
    }
    if (route === 'players' && req.method === 'GET') {
      const favs = new Set(u.favs || []);
      const players = Object.values(users).map(x => {
        const on = x.hideOnline && x.id !== u.id ? null : isOnline(x.id);
        return Object.assign({ id: x.id, username: x.username, avatar: x.avatar || null, online: on, me: x.id === u.id, fav: favs.has(x.id) }, on ? statusOf(x.id) : {});
      }).sort((a, b) => a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1);
      return send(res, 200, { players });
    }
    if (route === 'ranking' && req.method === 'GET') {
      const rows = Object.values(users).filter(x => x.stats && x.stats.games > 0 && !x.rankHidden)
        .map(rankRow).sort((a, b) => b.pts - a.pts || b.wins - a.wins || (a.username.toLowerCase() < b.username.toLowerCase() ? -1 : 1)).slice(0, 500);
      return send(res, 200, { rows, me: Object.assign(rankRow(u), { hidden: !!u.rankHidden }) });
    }
    if (req.method !== 'POST') return send(res, 404, { error: 'Richiesta sconosciuta' });
    const b = await readBody(req);
    if (route === 'profile') {
      if (typeof b.avatar === 'string' && AV_RE.test(b.avatar)) u.avatar = b.avatar;
      if (typeof b.rank === 'boolean') u.rankHidden = !b.rank;
      if (typeof b.online === 'boolean') u.hideOnline = !b.online;
      if (typeof b.mail === 'boolean') u.mailOff = !b.mail;
      if (typeof b.lang === 'string' && LANGS.includes(b.lang)) u.lang = b.lang;
      saveUsers();
      return send(res, 200, { user: meOut(u) });
    }
    // schermaglia contro la CPU finita: vale come una partita online contro sole CPU (conta il livello più alto).
    // Il risultato lo dichiara il dispositivo, quindi ci sono dei limiti: almeno 2 minuti di gioco, una al minuto, 10 al giorno.
    if (route === 'skirmish' && req.method === 'POST') {
      const lv = AI_LV.indexOf(b.lv) + 1, day = Math.floor(Date.now() / 864e5);
      if (!lv || typeof b.won !== 'boolean') return send(res, 400, { error: 'Richiesta non valida' });
      if (!((b.ticks | 0) >= 1800)) return send(res, 200, { delta: 0, why: 'short', user: meOut(u) });
      if (u.skDay !== day) { u.skDay = day; u.skN = 0; }
      if (Date.now() - (u.skAt || 0) < 60e3 || u.skN >= 10) return send(res, 200, { delta: 0, why: 'limit', user: meOut(u) });
      u.skAt = Date.now(); u.skN++;
      if (!u.stats) u.stats = { games: 0, wins: 0, losses: 0, pts: 0 };
      const base = lv * 3 + 2, before = u.stats.pts;
      u.stats.games++;
      if (b.won) { u.stats.wins++; u.stats.pts += base; } else { u.stats.losses++; u.stats.pts = Math.max(0, u.stats.pts - Math.round(base / 2)); }
      saveUsers();
      return send(res, 200, { delta: u.stats.pts - before, user: meOut(u) });
    }
    // email dell'account: facoltativa, si cambia confermando con la password ('' = toglierla)
    if (route === 'account/email') {
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      if ((await hashPassword(String(b.password || ''), u.salt)) !== u.hash) { failed(ip); return send(res, 403, { error: 'Password sbagliata.' }); }
      const email = String(b.email || '').trim().slice(0, 254);
      if (email && !EMAIL_RE.test(email)) return send(res, 400, { error: 'Indirizzo email non valido.' });
      if (email) u.email = email; else delete u.email;
      saveUsers();
      return send(res, 200, { user: meOut(u) });
    }
    if (route === 'friend') {   // preferiti: la stella accanto a un giocatore
      const id = String(b.id || '');
      if (!users[id] || id === u.id) return send(res, 404, { error: 'Giocatore non trovato' });
      u.favs = (u.favs || []).filter(x => x !== id && users[x]);
      if (b.on) { if (u.favs.length >= 200) return send(res, 400, { error: 'Hai raggiunto il numero massimo di amici.' }); u.favs.push(id); }
      saveUsers();
      return send(res, 200, { ok: true, fav: !!b.on });
    }
    if (route === 'account/password') {
      if (limited(ip)) return send(res, 429, { error: 'Troppi tentativi, riprova tra qualche minuto' });
      if ((await hashPassword(String(b.old || ''), u.salt)) !== u.hash) { failed(ip); return send(res, 403, { error: 'Password attuale sbagliata.' }); }
      const pw = String(b.password || '');
      if (pw.length < 8 || pw.length > 200) return send(res, 400, { error: 'La password deve avere almeno 8 caratteri.' });
      u.salt = crypto.randomBytes(16).toString('hex'); u.hash = await hashPassword(pw, u.salt);
      for (const k in sessions) if (sessions[k].uid === u.id) delete sessions[k];   // fuori dagli altri dispositivi
      saveUsers();
      const token = newSession(u.id);
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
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

/* ---------- stanze ----------
   Niente connessioni permanenti: ogni gioco aperto chiama `POST api/sync` (5 volte al secondo in partita, una al
   secondo in una stanza, più di rado nei menù) mandando i propri messaggi e ricevendo quello che è cambiato.
   Il plugin WordPress (wordpress/webfrontline.php) fa esattamente le stesse cose in PHP: SE SI CAMBIA QUI, CAMBIARE ANCHE LÌ.
   I turni non hanno un orologio sul server: il turno chiuso più recente si calcola dall'ora (inizio, durata del turno,
   pause); un comando che arriva entra nel primo turno non ancora chiuso. */
const rooms = new Map();
const userRoom = new Map();   // uid -> codice della stanza in cui ha un posto
const seen = new Map();       // uid -> ultimo segnale (ms)
const invites = new Map();    // uid -> [{ code, from, name, av, room, at }]
const declined = new Map();   // uid -> [{ code, name, at }]
const ONLINE_MS = 70e3, INVITE_MS = 120e3, SEAT_ON_MS = 9e3, LOBBY_OUT_MS = 45e3, GONE_MS = 120e3, EMPTY_MS = 180e3, PAUSE_MS = 60e3;
const ROOM_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAP_TYPES = ['pianura', 'fiume', 'lago', 'valli'], MAP_SIZES = ['piccola', 'media', 'grande'], THEMES = ['temperato', 'deserto', 'inverno'];
const AI_LV = ['facile', 'normale', 'difficile', 'brutale'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const clampI = (v, a, b) => Math.max(a, Math.min(b, v | 0));
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
const isOnline = uid => Date.now() - (seen.get(uid) || 0) < ONLINE_MS;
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
const slotOut = s => ({ pi: s.pi, gone: !!s.gone, k: s.k, uid: s.uid || null, name: s.name || '', av: s.av || null, fac: s.fac, color: s.color, team: s.team, start: s.start, ai: s.ai, ready: !!s.ready, on: s.k !== 'human' || !!s.on });
const roomOut = r => ({ code: r.code, name: r.name, host: r.host, hostName: r.hostName, state: r.state, priv: !!r.priv, opts: r.opts, slots: r.slots.map(slotOut), chat: r.chat.filter(c => !c.team).slice(-40).map(chatOut) });
const roomSummary = r => ({ code: r.code, name: r.name, hostName: r.hostName, state: r.state, used: r.slots.filter(s => s.k === 'human' || s.k === 'cpu').length, free: r.slots.filter(s => s.k === 'open').length, opts: { type: r.opts.type, size: r.opts.size } });
const chatOut = c => ({ from: c.from, m: c.m, at: c.at, sys: c.sys ? 1 : 0, team: !!c.team });
function newCode() { let c; do { c = ''; for (let i = 0; i < 5; i++) c += ROOM_ABC[crypto.randomInt(ROOM_ABC.length)]; } while (rooms.has(c)); return c; }
function usedColors(r, except) { return new Set(r.slots.filter(s => s !== except && (s.k === 'human' || s.k === 'cpu')).map(s => s.color)); }
function freeColor(r, s) { const u = usedColors(r, s); for (let i = 0; i < 8; i++) if (!u.has(i)) return i; return 0; }
function seatOf(r, uid) { return r.slots.find(s => s.k === 'human' && s.uid === uid); }
function addChat(r, e) { e.id = ++r.chatId; r.chat.push(e); if (r.chat.length > 100) r.chat.shift(); }
function sysChat(r, m) { addChat(r, { from: '', m, at: Date.now(), sys: 1 }); }
function closeRoom(r) {
  if (rooms.get(r.code) === r) rooms.delete(r.code);
  for (const s of r.slots) if (s.uid && userRoom.get(s.uid) === r.code) userRoom.delete(s.uid);
}
// stato di un giocatore per l'elenco: nel menù, in una stanza (con il codice se ci si può entrare), in partita
function statusOf(uid) {
  const r = rooms.get(userRoom.get(uid)), s = r && seatOf(r, uid);
  if (!s || !s.on) return { st: 'menu' };
  if (r.state === 'lobby') return { st: 'room', code: !r.priv && r.slots.some(x => x.k === 'open') ? r.code : '', room: r.name };
  return { st: r.state === 'play' && !s.gone ? 'play' : 'menu' };
}

/* ---------- turni ----------
   Di norma i turni li scandisce l'orologio del server. Con il collegamento diretto (WebRTC) li crea invece il
   dispositivo di un giocatore, il «centro» (g.hub), che li manda subito agli altri e li riporta qui: il server tiene
   il registro (g.hubN = ultimo turno chiuso) per chi rientra e per chi non ha il collegamento diretto, e riprende
   lui a scandire i turni se il centro sparisce o rinuncia. */
function lastTurn(r, now) { const g = r.game; return g.hub || g.wait ? g.hubN : Math.max(0, Math.floor(((g.pauseAt || now) - g.t0) / g.ms)); }
function logCmd(g, n, cmd) { const e = g.log[g.log.length - 1]; if (e && e[0] === n) { if (e[1].length < 400) e[1].push(cmd); } else g.log.push([n, [cmd]]); }
function pushCmd(r, cmd, now) {
  const g = r.game;
  if (g.hub || g.wait) { if (g.hq.length < 400) g.hq.push(cmd); return; }   // li mette in un turno il centro (o il server alla ripresa)
  logCmd(g, lastTurn(r, now) + 1, cmd);
}
// chi può fare da centro: chi ospita se è in partita e collegato, altrimenti il primo giocatore collegato
function hubCand(r) {
  if (!P2P) return '';
  const ok = s => s.k === 'human' && s.on && !s.gone;
  const h = r.slots.find(s => ok(s) && s.uid === r.host) || r.slots.find(ok);
  return h ? h.uid : '';
}
// il server riprende a scandire i turni dal turno n
function hubResume(r, n, now) {
  const g = r.game;
  g.hub = ''; g.wait = null; g.hubN = n; g.rs = n; g.hv++;
  g.t0 = (g.pauseAt || now) - n * g.ms;
  const q = g.hq; g.hq = [];
  for (const c of q) logCmd(g, n + 1, c);
}
function hubTouch(r, now) {
  const g = r.game;
  const cand = hubCand(r);
  if (cand !== g.cand) { g.cand = cand; g.hv++; }
  // il centro tace da 4 secondi, o non è più lui il candidato: si chiede a tutti fin dove sono arrivati
  if (g.hub && (now - g.hubSeen > 4000 || g.hub !== cand)) { g.wait = { until: now + 2500, from: g.hubN, max: g.hubN, log: new Map(), got: new Set() }; g.hub = ''; g.hv++; }
  if (g.wait) {
    const need = r.slots.filter(s => s.k === 'human' && s.on && !s.gone);
    if (now >= g.wait.until || need.every(s => g.wait.got.has(s.uid))) {
      const w = g.wait;
      for (const n of [...w.log.keys()].sort((a, b) => a - b)) if (n > g.hubN && n <= w.max) for (const c of w.log.get(n)) logCmd(g, n, c);
      hubResume(r, w.max, now);
    }
  }
}
const okCmds = l => Array.isArray(l) && l.length <= 400 && l.every(c => c && typeof c === 'object' && Number.isInteger(c.p)) && JSON.stringify(l).length < 60000;
function setPause(r, on, by, now) {
  const g = r.game;
  if (on === !!g.pauseAt) return;
  if (on) { g.pauseAt = now; g.pauseBy = by; } else { g.t0 += now - g.pauseAt; g.pauseAt = 0; }
  g.pz++;
}

/* manutenzione di una stanza, fatta ogni volta che qualcuno la tocca (e ogni tanto per tutte):
   chi non si fa più sentire, pause scadute, stanze vuote o troppo vecchie. Restituisce false se la stanza è stata chiusa. */
function touchRoom(r, now) {
  if (r.state === 'lobby') {
    if (now - r.created > 6 * 3600e3) { closeRoom(r); return false; }
    for (const s of r.slots) if (s.k === 'human' && now - s.seen > LOBBY_OUT_MS) leaveSeat(r, s, false, now);
    if (!rooms.has(r.code)) return false;
  }
  for (const s of r.slots) if (s.k === 'human') {
    const on = now - s.seen < SEAT_ON_MS;
    if (on !== !!s.on) {
      s.on = on; r.rev++;
      if (r.state === 'play' && !s.gone) { if (!on) { s.leftAt = s.seen; sysChat(r, s.name + ' si è disconnesso: può rientrare entro 2 minuti.'); } else sysChat(r, s.name + ' è rientrato.'); }
    }
  }
  if (r.state === 'lobby') return true;
  const g = r.game;
  if (r.state === 'play') {
    if (g.pauseAt && now - g.pauseAt > PAUSE_MS) setPause(r, false, '', g.pauseAt + PAUSE_MS);
    for (const s of r.slots) if (s.k === 'human' && !s.on && !s.gone && now - s.seen > GONE_MS) { s.gone = true; r.rev++; pushCmd(r, { p: s.pi, c: 'drop' }, now); }
    if (now - g.startedAt > 2 * 3600e3) { closeRoom(r); return false; }   // limite di sicurezza: 2 ore
    hubTouch(r, now);
  }
  const lastSeen = Math.max(...r.slots.filter(s => s.k === 'human').map(s => s.seen || 0), 0);
  if (now - lastSeen > (r.state === 'over' ? 10 * 60e3 : EMPTY_MS)) { closeRoom(r); return false; }
  return true;
}
setInterval(() => { const now = Date.now(); for (const r of [...rooms.values()]) touchRoom(r, now); }, 5000).unref();

// un giocatore lascia il suo posto (di sua volontà, oppure perché non si fa più sentire)
function leaveSeat(r, s, explicit, now) {
  const uid = s.uid, name = s.name;
  if (r.state === 'lobby') {
    Object.assign(s, { k: 'open', uid: null, name: '', av: null, ready: false, on: false, seen: 0 });
    userRoom.delete(uid);
    if (r.host === uid) {
      const next = r.slots.find(x => x.k === 'human');
      if (!next) return closeRoom(r);
      r.host = next.uid; r.hostName = next.name;
    }
    sysChat(r, name + ' è uscito.'); r.rev++;
  } else {
    userRoom.delete(uid);
    s.on = false; s.seen = 0; r.rev++;
    if (r.state === 'play' && !s.gone) { s.gone = true; pushCmd(r, { p: s.pi, c: 'drop' }, now); sysChat(r, name + ' ha lasciato la partita.'); }
  }
}
function takeSeat(ctx, r, s) {
  const old = rooms.get(userRoom.get(ctx.uid)), os = old && old !== r && seatOf(old, ctx.uid);
  if (os) leaveSeat(old, os, true, ctx.now);
  Object.assign(s, { k: 'human', uid: ctx.uid, name: ctx.name, av: ctx.u.avatar || null, on: true, seen: ctx.now });
  userRoom.set(ctx.uid, r.code); ctx.room = r; r.rev++;
}

/* ---------- messaggi del gioco (dentro api/sync) ---------- */
function onMessage(ctx, m) {
  const r = ctx.room, uid = ctx.uid, now = ctx.now, say = ctx.say;
  switch (m.t) {
    case 'create': {
      if (m.build && m.build !== BUILD) return say({ t: 'err', m: 'Versione del gioco vecchia: ricarica la pagina.' });
      const code = newCode();
      const room = { code, name: str(m.name, 40) || ('Partita di ' + ctx.name), host: uid, hostName: ctx.name, created: now, state: 'lobby', priv: !!m.priv, opts: cleanOpts(m.opts), chat: [], chatId: 0, slots: [], rev: 1, invT: {}, kicked: {} };
      for (let i = 0; i < 8; i++) room.slots.push({ k: i === 1 ? 'cpu' : i < 4 ? 'open' : 'closed', uid: null, name: '', fac: i % 2 ? 'D' : 'C', color: i, team: 0, start: -1, ai: 'normale', ready: false, seen: 0 });
      rooms.set(code, room);
      takeSeat(ctx, room, room.slots[0]);
      break;
    }
    case 'join': case 'resume': {
      const room = rooms.get(normCode(m.code));
      if (!room) return say({ t: 'err', m: m.t === 'resume' ? 'Non c\'è più una partita da riprendere.' : 'Partita non trovata.', resume: m.t === 'resume' ? 1 : 0 });
      if (m.build && m.build !== BUILD) return say({ t: 'err', m: 'Versione del gioco diversa: ricarica la pagina.' });
      const mine = seatOf(room, uid);
      if (room.state !== 'lobby') {
        // rientro in una partita in corso
        if (mine && !mine.gone && room.state === 'play') { takeSeat(ctx, room, mine); ctx.fresh = true; return; }
        return say({ t: 'err', m: m.t === 'resume' ? 'Non c\'è più una partita da riprendere.' : 'La partita è già iniziata.', resume: 1 });
      }
      if (m.t === 'resume') return say({ t: 'err', m: 'Non c\'è più una partita da riprendere.', resume: 1 });
      if (mine) { takeSeat(ctx, room, mine); ctx.fresh = true; return; }
      if (room.kicked[uid]) return say({ t: 'err', m: 'Non puoi rientrare in questa stanza.' });
      const s = room.slots.find(x => x.k === 'open');
      if (!s) return say({ t: 'err', m: 'La partita è piena.' });
      takeSeat(ctx, room, s);
      Object.assign(s, { ready: false, color: freeColor(room, s) });
      sysChat(room, ctx.name + ' è entrato.'); ctx.fresh = true;
      break;
    }
    case 'leave': { if (r) { const s = seatOf(r, uid); if (s) leaveSeat(r, s, true, now); } ctx.room = null; say({ t: 'left' }); break; }
    case 'priv': if (r && r.state === 'lobby' && r.host === uid) { r.priv = !!m.v; r.rev++; } break;
    case 'slot': {
      if (!r || r.state !== 'lobby') return;
      const s = r.slots[m.i | 0]; if (!s) return;
      const host = r.host === uid, own = s.k === 'human' && s.uid === uid;
      const v = m.set || {};
      if (host && v.k && s.uid !== uid && ['open', 'closed', 'cpu'].includes(v.k)) {
        if (s.k === 'human') { r.kicked[s.uid] = 1; userRoom.delete(s.uid); }
        Object.assign(s, { k: v.k, uid: null, name: '', av: null, ready: false, on: false, seen: 0 });
        if (v.k === 'cpu') s.color = freeColor(r, s);
      }
      if (host || own) {
        if (v.fac && ['C', 'D', 'R'].includes(v.fac)) s.fac = v.fac;
        if (v.color != null && v.color >= 0 && v.color < 8 && !usedColors(r, s).has(v.color | 0)) s.color = v.color | 0;
        if (v.team != null) s.team = clampI(v.team, 0, 4);
        if (v.start != null) s.start = clampI(v.start, -1, 7);
        if (v.ai && AI_LV.includes(v.ai) && s.k === 'cpu') s.ai = v.ai;
        if (own && v.ready != null) s.ready = !!v.ready;
      }
      r.rev++;
      break;
    }
    case 'opts': if (r && r.state === 'lobby' && r.host === uid) { r.opts = cleanOpts(m.opts, r.opts); if (m.name) r.name = str(m.name, 40); for (const s of r.slots) if (s.uid !== r.host) s.ready = false; r.rev++; } break;
    case 'chat': {
      if (!r) return;
      const me = seatOf(r, uid), txt = str(m.m, 200);
      if (!me || !txt.trim()) return;
      addChat(r, { from: ctx.name, m: txt, at: now, team: !!m.team && r.state === 'play', uid, tm: me.team });
      break;
    }
    case 'start': if (r && r.host === uid && r.state === 'lobby') startGame(ctx, r); break;
    case 'cmd': {
      if (!r || r.state !== 'play') return;
      const s = seatOf(r, uid); if (!s || s.gone) return;
      const cmd = m.c; if (!cmd || typeof cmd !== 'object' || JSON.stringify(cmd).length > 4000) return;
      cmd.p = s.pi;
      if (cmd.c === 'drop') return;
      pushCmd(r, cmd, now);
      break;
    }
    // --- collegamento diretto: segnali per aprire il canale, e il centro che prende/lascia i turni ---
    case 'sig': {
      if (!P2P || !r || r.state !== 'play' || !seatOf(r, uid)) return;
      const to = String(m.to || ''), t = seatOf(r, to), d = m.d;
      if (!t || to === uid || !d || typeof d !== 'object' || JSON.stringify(d).length > 24000) return;
      const q = r.game.sig[to] || (r.game.sig[to] = []);
      if (q.length < 30) q.push({ from: uid, d });
      break;
    }
    case 'hubOn': {
      if (!r || r.state !== 'play') return;
      const g = r.game;
      hubTouch(r, now);
      if (g.cand !== uid || g.hub || g.wait) return;
      const n = lastTurn(r, now) + 1;   // il turno n si chiude qui: dal successivo li crea il centro
      g.hub = uid; g.hubN = n; g.hubSeen = now; g.hv++;
      say({ t: 'hubGo', n });
      break;
    }
    case 'ht': {
      if (!r || r.state !== 'play') return;
      const g = r.game, to = m.n | 0;
      if (g.hub !== uid) return;
      g.hubSeen = now;
      if (to <= g.hubN || to > g.hubN + 2000) return;
      for (const e of Array.isArray(m.log) ? m.log.slice(0, 2000) : []) {
        if (!Array.isArray(e) || !Number.isInteger(e[0]) || e[0] <= g.hubN || e[0] > to || !okCmds(e[1])) continue;
        for (const c of e[1]) logCmd(g, e[0], c);
      }
      g.hubN = to;
      break;
    }
    case 'hubOff': {
      if (!r || r.state !== 'play' || r.game.hub !== uid) return;
      hubResume(r, r.game.hubN, now);
      break;
    }
    case 'have': {
      if (!r || r.state !== 'play' || !seatOf(r, uid)) return;
      const w = r.game.wait; if (!w) return;
      const n = m.n | 0;
      if (n > w.max && n <= w.from + 2000) w.max = n;
      for (const e of Array.isArray(m.log) ? m.log.slice(0, 2000) : []) if (Array.isArray(e) && Number.isInteger(e[0]) && e[0] > w.from && !w.log.has(e[0]) && okCmds(e[1])) w.log.set(e[0], e[1]);
      w.got.add(uid);
      hubTouch(r, now);
      break;
    }
    case 'hash': {
      if (!r || r.state !== 'play') return;
      const g = r.game, n = m.n | 0, h = m.h >>> 0;
      if (!g.hashes[n]) g.hashes[n] = {};
      g.hashes[n][uid] = h;
      if (new Set(Object.values(g.hashes[n])).size > 1 && !g.desync) { g.desync = n; console.error('stanza', r.code, 'partite diverse al turno', n); }
      for (const k in g.hashes) if (k < n - 300) delete g.hashes[k];
      break;
    }
    case 'pause': {
      if (!r || r.state !== 'play' || !seatOf(r, uid)) return;
      const g = r.game;
      if (m.v) {
        if (g.pauseAt) return;
        if ((g.pauses[uid] || 0) >= 3) return say({ t: 'err', m: 'Hai già usato le tue 3 pause.' });
        g.pauses[uid] = (g.pauses[uid] || 0) + 1;
      }
      setPause(r, !!m.v, ctx.name, now);
      break;
    }
    case 'result': if (r && (r.state === 'play' || r.state === 'over')) result(r, uid, m); break;
    case 'invite': {   // sfida: l'altro la riceve al suo prossimo segnale e può entrare con un tocco
      if (!r || r.state !== 'lobby') return say({ t: 'err', m: 'Crea prima una stanza.' });
      const other = users[String(m.id || '')];
      if (!other || other.id === uid || seatOf(r, other.id)) return;
      if (!r.slots.some(x => x.k === 'open')) return say({ t: 'err', m: 'Non ci sono posti liberi: aprine uno.' });
      if (now - (r.invT[other.id] || 0) < 10e3) return say({ t: 'err', m: 'Invito già mandato: aspetta qualche secondo.' });
      r.invT[other.id] = now; delete r.kicked[other.id];
      const list = (invites.get(other.id) || []).filter(x => x.code !== r.code && now - x.at < INVITE_MS);
      list.push({ code: r.code, from: uid, name: ctx.name, av: ctx.u.avatar || null, room: r.name, at: now });
      invites.set(other.id, list.slice(-5));
      const mailed = notifyInvite(ctx.u, other, r.name, r.code);   // non ha il gioco aperto: lo avvisa l'email (se l'ha collegata)
      say({ t: 'invited', name: other.username, online: other.hideOnline ? null : isOnline(other.id), mail: !other.hideOnline && mailed });
      break;
    }
    case 'decline': {
      const code = normCode(m.code), list = invites.get(uid) || [], inv = list.find(x => x.code === code);
      invites.set(uid, list.filter(x => x.code !== code));
      if (inv) { const d = declined.get(inv.from) || []; d.push({ code, name: ctx.name, at: now }); declined.set(inv.from, d.slice(-5)); }
      break;
    }
  }
}

/* ---------- partita ---------- */
function startGame(ctx, r) {
  const playing = r.slots.filter(s => s.k === 'human' || s.k === 'cpu');
  if (playing.length < 2) return ctx.say({ t: 'err', m: 'Servono almeno due giocatori (anche CPU).' });
  const notReady = playing.filter(s => s.k === 'human' && s.uid !== r.host && !s.ready);
  if (notReady.length) return ctx.say({ t: 'err', m: 'Non sono tutti pronti: ' + notReady.map(s => s.name).join(', ') });
  // squadre: con tutte le squadre uguali non si può giocare
  const teams = new Set(playing.map((s, i) => s.team || 'p' + i));
  if (teams.size < 2) return ctx.say({ t: 'err', m: 'Servono almeno due squadre diverse.' });
  const o = r.opts;
  const players = playing.map((s, i) => {
    s.pi = i;
    const fac = s.fac === 'R' ? (crypto.randomInt(2) ? 'D' : 'C') : s.fac;
    return { name: s.k === 'cpu' ? 'CPU ' + s.ai : s.name, faction: fac, color: s.color, team: s.team, start: s.start, ai: s.k === 'cpu' ? s.ai : null, uid: s.uid || null };
  });
  const pickR = (v, list) => list.includes(v) ? v : list[crypto.randomInt(list.length)];   // «Casuale» si decide all'avvio
  r.setup = { seed: o.seed || crypto.randomBytes(4).readUInt32BE(0), map: { type: pickR(o.type, MAP_TYPES), size: o.size, theme: pickR(o.theme, THEMES), players: players.length }, players,
    opts: { credits: o.credits, crates: o.crates, sw: o.sw, units: o.units, fog: o.fog } };
  for (const s of playing) if (s.k === 'human') { s.gone = false; s.leftAt = 0; }
  // la partita parte fra poco più di un secondo: il tempo che tutti ricevano l'avvio
  r.game = { id: crypto.randomBytes(4).toString('hex'), t0: ctx.now + 1500, ms: Math.round(TURN_TICKS * 1000 / (TICKS * o.speed)), pauseAt: 0, pauseBy: '', pz: 0, pauses: {}, log: [], hashes: {}, results: {}, startedAt: ctx.now, desync: 0, recorded: null,
    hub: '', hubN: 0, hubSeen: 0, hq: [], wait: null, hv: 0, cand: '', rs: 0, sig: {} };
  r.state = 'play'; r.rev++;
  sysChat(r, 'La partita comincia!');
}
function result(r, uid, m) {
  const g = r.game;
  if (g.recorded) return;
  const winners = Array.isArray(m.winners) ? m.winners.map(x => x | 0).sort() : [];
  g.results[uid] = JSON.stringify(winners);
  const online = r.slots.filter(s => s.k === 'human' && s.on && !s.gone);
  const counts = {}; for (const v of Object.values(g.results)) counts[v] = (counts[v] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!best || best[1] < Math.ceil(online.length / 2)) return;
  r.state = 'over'; r.rev++;
  const win = new Set(JSON.parse(best[0]));
  g.recorded = [...win];
  const minutes = (Date.now() - g.startedAt) / 60e3;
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
}

/* ---------- api/sync ---------- */
function sync(u, b) {
  const now = Date.now(), out = [], uid = u.id;
  const ctx = { u, uid, name: u.username, now, say: m => out.push(m), room: null, fresh: false };
  seen.set(uid, now);
  const code = normCode(b.code);
  const mine = rooms.get(userRoom.get(uid));
  if (code) {
    const seat = mine && mine.code === code && seatOf(mine, uid);
    if (seat && !(seat.gone && mine.state !== 'lobby')) ctx.room = mine;
    else { const old = rooms.get(code); out.push({ t: 'gone', kicked: !!(old && old.kicked[uid]) }); }
  }
  for (const m of Array.isArray(b.out) ? b.out.slice(0, 80) : []) if (m && typeof m === 'object') { try { onMessage(ctx, m); } catch (e) { console.error('messaggio', e); } }
  const c0 = b.cur && typeof b.cur === 'object' ? b.cur : {};
  let cur = {};
  const r = ctx.room, s = r && rooms.get(r.code) === r && seatOf(r, uid);
  if (s) {
    s.seen = now;
    if (touchRoom(r, now)) {
      const same = c0.code === r.code && !ctx.fresh;
      cur = { code: r.code, rev: r.rev, chat: r.chatId };
      const chatSince = id => { for (const c of r.chat) if (c.id > id && (!c.team || c.uid === uid || (s.team && c.tm === s.team))) out.push(Object.assign({ t: 'chat' }, chatOut(c))); };
      if (r.state === 'lobby') {
        if (!same || c0.rev !== r.rev || c0.g) out.push({ t: 'room', room: roomOut(r) });
        else chatSince(c0.chat | 0);
      } else {
        const g = r.game, last = lastTurn(r, now);
        Object.assign(cur, { g: g.id, turn: last, pz: g.pz, ds: g.desync ? 1 : 0, rec: g.recorded ? 1 : 0, hv: g.hv });
        if (g.hub === uid) g.hubSeen = now;
        const hubMsg = () => out.push({ t: 'hub', cand: g.cand, hub: g.hub, n: g.hubN, rs: g.rs, wait: g.wait ? g.wait.from : -1 });
        // segnali in arrivo per aprire il canale diretto, e comandi che il centro deve mettere in un turno
        if (g.sig[uid]) { for (const x of g.sig[uid]) out.push({ t: 'sig', from: x.from, d: x.d }); delete g.sig[uid]; }
        if (g.hub === uid && g.hq.length) { out.push({ t: 'pc', c: g.hq }); g.hq = []; }
        if (!same || c0.g !== g.id) {
          // avvio, oppure rientro: tutta la partita fin qui
          out.push({ t: 'start', code: r.code, setup: r.setup, you: s.pi, speed: r.opts.speed, resume: last > 0, log: g.log.filter(e => e[0] <= last), n: last });
          out.push({ t: 'presence', slots: r.slots.map(slotOut) });
          if (g.pauseAt) out.push({ t: 'paused', v: true, by: g.pauseBy });
          hubMsg();
        } else {
          const from = c0.turn | 0;
          let sent = from;
          for (const e of g.log) if (e[0] > from && e[0] <= last) { out.push({ t: 'turn', n: e[0], c: e[1] }); sent = e[0]; }
          if (last > sent) out.push({ t: 'turn', n: last });
          if (c0.rev !== r.rev) out.push({ t: 'presence', slots: r.slots.map(slotOut) });
          chatSince(c0.chat | 0);
          if ((c0.pz | 0) !== g.pz) out.push({ t: 'paused', v: !!g.pauseAt, by: g.pauseBy });
          if (g.desync && !c0.ds) out.push({ t: 'desync', n: g.desync });
          if (g.recorded && !c0.rec) out.push({ t: 'recorded', winners: g.recorded });
          if ((c0.hv | 0) !== g.hv) hubMsg();
        }
      }
    } else out.push({ t: 'gone', kicked: false });
  }
  if (b.lobby) out.push({ t: 'rooms', rooms: [...rooms.values()].filter(x => x.state === 'lobby' && !x.priv).map(roomSummary) });
  // sfide ricevute (valgono due minuti, finché la stanza esiste) e rifiuti delle proprie
  const inv = (invites.get(uid) || []).filter(x => now - x.at < INVITE_MS && rooms.has(x.code) && rooms.get(x.code).state === 'lobby');
  if (inv.length) invites.set(uid, inv); else invites.delete(uid);
  const dc = declined.get(uid) || []; declined.delete(uid);
  let on = 0; for (const [id, t] of seen) { if (now - t >= ONLINE_MS) { if (now - t > 600e3) seen.delete(id); } else if (id !== uid && users[id] && !users[id].hideOnline) on++; }
  return { msgs: out, cur, invites: inv.map(x => ({ code: x.code, from: x.name, av: x.av, room: x.room })), declined: dc.map(x => ({ code: x.code, name: x.name })), online: on };
}

server.listen(PORT, HOST, () => console.log(`WebFrontline: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/  (versione ${BUILD})`));
