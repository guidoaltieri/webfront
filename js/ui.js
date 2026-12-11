'use strict';
/* WebConquest – interfaccia: menù in stile Adwaita (vetro sopra una battaglia dimostrativa), schermaglia contro
   la CPU, lobby e stanze online, replay e salvataggi, classifica, impostazioni; in partita barra laterale
   di costruzione, minimappa, comandi da mouse, tastiera e tocco, chat, pausa e schermata finale. */

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IS_FILE = location.protocol === 'file:';

/* ---------------- preferenze ---------------- */
const prefs = Object.assign({ sfx: 0.8, music: 0.45, voice: 1, zoom: 2, scroll: 1, bars: 'sel', edge: true, name: 'Comandante',
  sk: null, side: true }, JSON.parse(localStorage.getItem('wf.prefs') || '{}'));
const savePrefs = () => localStorage.setItem('wf.prefs', JSON.stringify(prefs));
if (window.matchMedia('(pointer: coarse)').matches && !localStorage.getItem('wf.prefs')) prefs.zoom = 2;
if (!(prefs.zoom >= 1 && prefs.zoom <= 4)) prefs.zoom = 2;   // valore rovinato da versioni precedenti

/* ---------------- stato ---------------- */
const app = { user: null, server: false, config: null, stack: [], game: null, demo: null, room: null, rooms: [], netErr: '', touch: false };
let S = null;   // sessione in corso (partita vera o dimostrativa)

/* ---------------- utilità DOM ---------------- */
function toast(msg, life = 2.6) {
  const t = document.createElement('div'); t.className = 'toast glass'; t.style.setProperty('--life', life + 's'); t.textContent = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), life * 1000 + 400);
}
function dialog(html, opt = {}) {
  const sc = document.createElement('div'); sc.className = 'scrim';
  sc.innerHTML = `<div class="dialog glass ${opt.wide ? 'wide' : ''}">${html}</div>`;
  document.body.appendChild(sc);
  const close = () => sc.remove();
  sc.addEventListener('click', e => { if (e.target === sc && !opt.modal) close(); });
  return { el: sc, close };
}
function confirmBox(title, text, okLabel, fn, danger) {
  const d = dialog(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="actions"><button class="btn pill ${danger ? 'destructive' : 'suggested'}" data-ok>${esc(okLabel)}</button><button class="btn pill" data-no>Annulla</button></div>`);
  d.el.querySelector('[data-ok]').onclick = () => { d.close(); fn(); };
  d.el.querySelector('[data-no]').onclick = d.close;
}
async function api(path, body) {
  const r = await fetch('api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Errore ' + r.status);
  return j;
}
const colorCss = i => { const c = PLAYER_COLORS[i % 8].c; return `rgb(${c[0]},${c[1]},${c[2]})`; };
const fmtTime = ticks => { const s = Math.floor(ticks / TICKS); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const AI_NAMES = { facile: 'Facile', normale: 'Normale', difficile: 'Difficile', brutale: 'Brutale' };
const AI_DESC = { facile: 'Per imparare: la CPU costruisce piano, attacca tardi e con pochi soldati, non usa le superarmi.',
  normale: 'Una partita equilibrata: primo attacco dopo circa 5 minuti, ondate medie.',
  difficile: 'La CPU costruisce in fretta, difende bene la base e attacca presto con ondate grandi.',
  brutale: 'Per esperti: attacchi dopo 3 minuti, ondate enormi e la CPU ricava il 25% in più dal minerale.' };
const sel = (name, opts, val, attrs = '') => `<select class="dropdown small" data-f="${name}" ${attrs}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

/* ---------------- titolo in pixel art ---------------- */
function drawTitle(cv) {
  const G = { W: ['10001', '10001', '10101', '10101', '11011', '10001'], E: ['1111', '1000', '1110', '1000', '1000', '1111'], B: ['1110', '1001', '1110', '1001', '1001', '1110'],
    F: ['1111', '1000', '1110', '1000', '1000', '1000'], R: ['1110', '1001', '1001', '1110', '1010', '1001'], O: ['0110', '1001', '1001', '1001', '1001', '0110'],
    N: ['1001', '1101', '1101', '1011', '1011', '1001'], T: ['11111', '00100', '00100', '00100', '00100', '00100'],
    C: ['0111', '1000', '1000', '1000', '1000', '0111'], Q: ['0110', '1001', '1001', '1001', '1010', '0101'], U: ['1001', '1001', '1001', '1001', '1001', '0110'],
    S: ['0111', '1000', '0110', '0001', '0001', '1110'] };
  const word = 'WEBCONQUEST', P = 7;
  let w = 0; for (const ch of word) w += G[ch][0].length + 1;
  cv.width = (w + 1) * P; cv.height = 8 * P;
  const x = cv.getContext('2d');
  let ox = P;
  for (let i = 0; i < word.length; i++) {
    const gl = G[word[i]];
    for (let r = 0; r < 6; r++) for (let c = 0; c < gl[r].length; c++) if (gl[r][c] === '1') {
      const px = ox + c * P, py = P + r * P;
      x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(px + 3, py + 3, P, P);
      const front = i >= 3;
      x.fillStyle = front ? (r < 3 ? '#e84a32' : '#b8301e') : (r < 3 ? '#5b8fe8' : '#3a6ac0');
      x.fillRect(px, py, P, P);
      x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(px, py, P, 1);
    }
    ox += (gl[0].length + 1) * P;
  }
}

/* ---------------- navigazione dei menù ---------------- */
const screens = {};
function go(name, arg) { app.stack.push({ name, arg }); render(); }
function back() { if (app.stack.length > 1) { const old = app.stack.pop(); if (old.name === 'room') leaveRoom(); render(); } }
function home() { app.stack = [{ name: app.user || IS_FILE || !app.server || app.guest ? 'home' : 'welcome' }]; render(); }
function render() {
  const top = app.stack[app.stack.length - 1];
  const sc = screens[top.name];
  $('#backBtn').hidden = app.stack.length <= 1;
  $('#hbEnd').innerHTML = '';
  $('#subtitle').textContent = '';
  const out = sc(top.arg);
  $('#title').textContent = out.title || 'WebConquest';
  $('#view').innerHTML = `<div class="clamp ${out.wide ? 'wide' : ''}">${out.html}</div>`;
  if (out.bind) out.bind($('#view'));
  $('#view').scrollTop = 0;
  if (app.lobbyOn !== (top.name === 'online')) { app.lobbyOn = top.name === 'online'; if (app.server && app.user) Net.send({ t: 'lobby', v: app.lobbyOn }); }
}
$('#backBtn').onclick = back;

screens.welcome = () => ({
  title: 'WebConquest',
  html: `<div class="hero"><canvas id="logo"></canvas><p>Strategia in tempo reale in pixel art. Costruisci, raccogli, conquista.</p></div>
  <div class="tiles">
    <button class="tile accent" data-a="login"><span class="ti">🔑</span><b>Accedi</b><span>Per giocare online e salire in classifica</span></button>
    <button class="tile" data-a="register"><span class="ti">✍️</span><b>Registrati</b><span>Bastano un nome e una password</span></button>
    <button class="tile" data-a="guest"><span class="ti">🎮</span><b>Gioca come ospite</b><span>Solo contro la CPU, su questo dispositivo</span></button>
  </div>`,
  bind(v) {
    drawTitle(v.querySelector('#logo'));
    v.querySelector('[data-a=login]').onclick = () => go('auth', 'login');
    v.querySelector('[data-a=register]').onclick = () => go('auth', 'register');
    v.querySelector('[data-a=guest]').onclick = () => { app.guest = true; app.stack = [{ name: 'home' }]; render(); };
  },
});
screens.auth = mode => ({
  title: mode === 'login' ? 'Accedi' : 'Registrati',
  html: `<div class="group"><div class="boxed-list">
    <label class="row entry-row"><span class="lbl">Nome</span><input class="entry" id="aU" autocomplete="username" maxlength="20"></label>
    <label class="row entry-row"><span class="lbl">Password</span><input class="entry" id="aP" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}"></label>
  </div><div class="err" id="aErr"></div></div>
  <div class="start-row"><button class="btn pill suggested" id="aGo">${mode === 'login' ? 'Accedi' : 'Crea l\'account'}</button></div>
  <p class="dim center">${mode === 'login' ? 'Non hai un account? <a href="#" id="aSw">Registrati</a>' : 'Hai già un account? <a href="#" id="aSw">Accedi</a>'}</p>`,
  bind(v) {
    const goBtn = v.querySelector('#aGo');
    const doIt = async () => {
      goBtn.disabled = true;
      try {
        const r = await api(mode, { username: v.querySelector('#aU').value, password: v.querySelector('#aP').value });
        app.user = r.user; Net.connect(); app.stack = [{ name: 'home' }]; render(); toast('Benvenuto, ' + r.user.username + '!');
        afterLogin();
      } catch (e) { v.querySelector('#aErr').textContent = e.message; goBtn.disabled = false; }
    };
    goBtn.onclick = doIt;
    v.querySelector('#aP').onkeydown = e => { if (e.key === 'Enter') doIt(); };
    v.querySelector('#aSw').onclick = e => { e.preventDefault(); app.stack.pop(); go('auth', mode === 'login' ? 'register' : 'login'); };
    setTimeout(() => v.querySelector('#aU').focus(), 50);
  },
});
screens.home = () => {
  const online = app.server && app.user;
  return {
    title: 'WebConquest',
    html: `<div class="hero"><canvas id="logo"></canvas><p>${app.user ? 'Comandante <b>' + esc(app.user.username) + '</b>' : 'Ospite su questo dispositivo'}</p></div>
    <div class="tiles">
      <button class="tile accent" data-a="sk"><span class="ti">⚔️</span><b>Schermaglia</b><span>Tu contro la CPU (fino a 7 avversari o alleati)</span></button>
      <button class="tile" data-a="online"><span class="ti">🌐</span><b>Online</b><span>${online ? 'Contro amici e CPU, a squadre o tutti contro tutti' : app.server ? 'Accedi per giocare online' : 'Serve il server del gioco'}</span></button>
      ${online ? `<button class="tile" data-a="friends"><span class="ti">👥 <span class="badge accent" id="frBadge" ${app.social.reqIn.length ? '' : 'hidden'}>${app.social.reqIn.length || ''}</span></span><b>Amici</b><span id="frOn">${friendsLine()}</span></button>` : ''}
      <button class="tile" data-a="saves"><span class="ti">🎞️</span><b>Replay e salvataggi</b><span>Rivedi le battaglie e riprendi le partite</span></button>
      ${app.server ? '<button class="tile" data-a="rank"><span class="ti">🏆</span><b>Classifica</b><span>I migliori comandanti</span></button>' : ''}
      <button class="tile" data-a="tut"><span class="ti">🎓</span><b>Tutorial</b><span>Partita guidata: le prime mosse passo per passo</span></button>
      <button class="tile" data-a="help"><span class="ti">📖</span><b>Come si gioca</b><span>Comandi, economia, fazioni e unità</span></button>
      <button class="tile" data-a="settings"><span class="ti">⚙️</span><b>Impostazioni</b><span>Audio, zoom, comandi</span></button>
    </div>
    ${app.user ? '<div class="center"><button class="btn flat" data-a="logout">Esci dall\'account</button></div>' : app.server ? '<div class="center"><button class="btn flat" data-a="toLogin">Accedi o registrati</button></div>' : ''}`,
    bind(v) {
      drawTitle(v.querySelector('#logo'));
      const on = (a, f) => { const b = v.querySelector(`[data-a=${a}]`); if (b) b.onclick = f; };
      on('sk', () => go('skirmish'));
      on('tut', startTutorial);
      on('friends', () => go('friends'));
      on('online', () => { if (!prefs.tutAsked && app.server && app.user) return askTutorial(() => go('online')); if (!app.server) return toast('Apri il gioco dal server (node server.js) per giocare online'); if (!app.user) return go('auth', 'login'); go('online'); });
      on('saves', () => go('saves')); on('rank', () => go('rank')); on('help', () => go('help')); on('settings', () => go('settings'));
      on('toLogin', () => go('welcome'));
      on('logout', () => confirmBox('Uscire dall\'account?', 'Potrai rientrare quando vuoi.', 'Esci', async () => { await api('logout', {}).catch(() => {}); app.user = null; Net.close(); app.guest = false; home(); }));
    },
  };
};

/* ---------------- schermaglia ---------------- */
function defaultSk() {
  return { map: { type: 'pianura', size: 'media', theme: 'temperato', seed: 0 }, opts: { credits: 5000, units: 'mcv', crates: true, sw: true, fog: true }, speed: 1,
    players: [{ k: 'me', fac: 'C', color: 0, team: 0 }, { k: 'cpu', fac: 'D', color: 1, team: 0, ai: 'normale' }] };
}
const FAC_OPTS = [['C', 'Concordia'], ['D', 'Dominio'], ['R', 'A caso']];
const TEAM_OPTS = [[0, 'Nessuna squadra'], [1, 'Squadra 1'], [2, 'Squadra 2'], [3, 'Squadra 3'], [4, 'Squadra 4']];
function mapOptsHTML(m, o, speed, disabled) {
  const d = disabled ? 'disabled' : '';
  return `<div class="group"><div class="group-title">Mappa</div><div class="boxed-list">
    <div class="row"><div class="row-text">Tipo</div>${sel('type', [['casuale', 'Casuale']].concat(Object.entries(MAP_TYPES).map(([k, v]) => [k, v.name])), m.type, d)}</div>
    <div class="row"><div class="row-text">Dimensione</div>${sel('size', Object.entries(MAP_SIZES).map(([k, v]) => [k, v.name]), m.size, d)}</div>
    <div class="row"><div class="row-text">Ambiente</div>${sel('theme', [['casuale', 'Casuale']].concat(Object.entries(THEMES)), m.theme, d)}</div>
    <div class="row"><div class="row-text">Seme della mappa<div class="row-sub">0 = a caso ogni volta</div></div><input class="dropdown small" style="width:110px;padding-right:8px" data-f="seed" type="number" min="0" value="${m.seed || 0}" ${d}></div>
  </div></div>
  <div class="group"><div class="group-title">Regole</div><div class="boxed-list">
    <div class="row"><div class="row-text">Crediti iniziali</div>${sel('credits', [[2500, '2.500'], [5000, '5.000'], [10000, '10.000'], [20000, '20.000']], o.credits, d)}</div>
    <div class="row"><div class="row-text">Forze iniziali</div>${sel('units', [['mcv', 'Solo mezzo da cantiere'], ['base', 'Piccolo reparto'], ['army', 'Esercito']], o.units, d)}</div>
    <div class="row"><div class="row-text">Velocità</div>${sel('speed', [[0.75, 'Lenta'], [1, 'Normale'], [1.25, 'Veloce'], [1.5, 'Molto veloce'], [2, 'Rapidissima']], speed, d)}</div>
    <div class="row"><div class="row-text">Superarmi</div><button class="switch ${o.sw ? 'on' : ''}" data-sw="sw" ${d}></button></div>
    <div class="row"><div class="row-text">Casse con sorprese</div><button class="switch ${o.crates ? 'on' : ''}" data-sw="crates" ${d}></button></div>
    <div class="row"><div class="row-text">Nebbia di guerra<div class="row-sub">Spenta: ciò che hai esplorato resta visibile</div></div><button class="switch ${o.fog ? 'on' : ''}" data-sw="fog" ${d}></button></div>
  </div></div>`;
}
function bindMapOpts(v, m, o, setSpeed, changed) {
  v.querySelectorAll('[data-f]').forEach(el => {
    const f = el.dataset.f;
    if (!['type', 'size', 'theme', 'seed', 'credits', 'units', 'speed'].includes(f)) return;
    el.onchange = () => {
      if (f === 'credits') o.credits = +el.value; else if (f === 'units') o.units = el.value; else if (f === 'speed') setSpeed(+el.value);
      else if (f === 'seed') m.seed = Math.max(0, Math.floor(+el.value) || 0); else m[f] = el.value;
      changed();
    };
  });
  v.querySelectorAll('[data-sw]').forEach(el => { el.onclick = () => { o[el.dataset.sw] = !o[el.dataset.sw]; el.classList.toggle('on'); changed(); }; });
}
screens.skirmish = () => {
  const sk = prefs.sk || (prefs.sk = defaultSk());
  const used = new Set(sk.players.map(p => p.color));
  const rows = sk.players.map((p, i) => `<div class="prow" data-i="${i}">
    <span class="chip" style="background:${colorCss(p.color)}"></span>
    <span class="who">${p.k === 'me' ? esc(app.user ? app.user.username : prefs.name) + ' <small>(tu)</small>' : 'CPU'}</span>
    <span class="ctl">
      ${p.k === 'cpu' ? sel('ai', Object.entries(AI_NAMES), p.ai) : ''}
      ${sel('fac', FAC_OPTS, p.fac)}
      ${sel('color', PLAYER_COLORS.map((c, j) => [j, c.name]).filter(([j]) => j === p.color || !used.has(j)), p.color)}
      ${sel('team', TEAM_OPTS, p.team)}
      ${p.k === 'cpu' && sk.players.length > 2 ? '<button class="btn flat small" data-del title="Togli">✕</button>' : ''}
    </span></div>`).join('');
  return {
    title: 'Schermaglia',
    html: `${(() => { const lv = [...new Set(sk.players.filter(p => p.k === 'cpu').map(p => p.ai))], cur = lv.length === 1 ? lv[0] : null;
        return `<div class="group"><div class="group-title">Difficoltà della CPU</div>
        <div class="seg diff">${Object.entries(AI_NAMES).map(([k, n]) => `<button data-lv="${k}" class="${k === cur ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="group-desc" style="margin-top:8px">${cur ? AI_DESC[cur] : 'Livelli diversi per ogni CPU: li scegli qui sotto, accanto a ciascuna.'}</div></div>`; })()}
      <div class="group"><div class="group-title">Giocatori <button class="btn small" id="addCpu" ${sk.players.length >= 8 ? 'disabled' : ''}>＋ Aggiungi CPU</button></div>
      <div class="boxed-list">${rows}</div>
      <div class="group-desc" style="margin-top:8px">Stessa squadra = alleati. Le CPU giocano tra loro come giocatori veri.</div></div>
      ${mapOptsHTML(sk.map, sk.opts, sk.speed)}
      <div class="start-row"><button class="btn pill suggested" id="skGo">Inizia la battaglia</button></div>`,
    bind(v) {
      v.querySelectorAll('.prow').forEach(r => {
        const p = sk.players[+r.dataset.i];
        r.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { const f = el.dataset.f; p[f] = f === 'color' || f === 'team' ? +el.value : el.value; savePrefs(); render(); });
        const del = r.querySelector('[data-del]'); if (del) del.onclick = () => { sk.players.splice(+r.dataset.i, 1); savePrefs(); render(); };
      });
      v.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => { for (const p of sk.players) if (p.k === 'cpu') p.ai = b.dataset.lv; savePrefs(); render(); });
      v.querySelector('#addCpu').onclick = () => {
        const used = new Set(sk.players.map(p => p.color)); let c = 0; while (used.has(c)) c++;
        const last = sk.players.filter(p => p.k === 'cpu').pop();   // la nuova CPU prende il livello già scelto
        sk.players.push({ k: 'cpu', fac: sk.players.length % 2 ? 'D' : 'C', color: c, team: 0, ai: last ? last.ai : 'normale' }); savePrefs(); render();
      };
      bindMapOpts(v, sk.map, sk.opts, s => { sk.speed = s; }, savePrefs);
      v.querySelector('#skGo').onclick = () => {
        if (!prefs.tutAsked) return askTutorial(() => v.querySelector('#skGo').onclick());
        const teams = new Set(sk.players.map((p, i) => p.team || 'p' + i));
        if (teams.size < 2) return toast('Servono almeno due squadre diverse');
        const seed = sk.map.seed || ((Math.random() * 4294967295) >>> 0);
        const players = sk.players.map(p => ({ name: p.k === 'me' ? (app.user ? app.user.username : prefs.name) : 'CPU ' + AI_NAMES[p.ai].toLowerCase(), faction: p.fac === 'R' ? (Math.random() < 0.5 ? 'C' : 'D') : p.fac, color: p.color, team: p.team, ai: p.k === 'cpu' ? p.ai : null }));
        const pickR = (v, list) => list.includes(v) ? v : list[Math.floor(Math.random() * list.length)];   // «Casuale»
        const setup = { seed, map: { type: pickR(sk.map.type, Object.keys(MAP_TYPES)), size: sk.map.size, theme: pickR(sk.map.theme, Object.keys(THEMES)), players: players.length }, players, opts: Object.assign({}, sk.opts) };
        startGame({ mode: 'local', setup, me: sk.players.findIndex(p => p.k === 'me'), speed: sk.speed });
      };
    },
  };
};

/* ---------------- online: lobby e stanze ---------------- */
/* ---------------- amici ----------------
   Lista, richieste, ricerca per nome, presenza (chi è collegato e cosa fa) e inviti: tutto via WebSocket. */
app.social = { friends: [], reqIn: [], reqOut: [] };
app.found = null;
const ST_TXT = f => !f.on ? 'Non collegato' : f.st === 'play' ? 'In partita' : f.st === 'room' ? 'In una stanza' + (f.room ? ': ' + f.room : '') : 'Collegato';
const dot = on => `<span class="on-dot ${on ? 'on' : ''}"></span>`;
function inviteFriend(id) {
  if (app.room) Net.send({ t: 'invite', id });
  else { app.pendingInvite = id; const sk = prefs.sk || defaultSk(); Net.send({ t: 'create', priv: true, name: 'Partita di ' + app.user.username, opts: Object.assign({}, sk.map, sk.opts, { speed: sk.speed, seed: sk.map.seed || 0 }), build: app.config && app.config.build }); }
}
function friendsHTML() {
  const s = app.social;
  const reqs = s.reqIn.length ? `<div class="group"><div class="group-title">Richieste di amicizia <span class="badge accent">${s.reqIn.length}</span></div><div class="boxed-list">${s.reqIn.map(u =>
    `<div class="row"><div class="row-text"><b>${esc(u.name)}</b><div class="row-sub">Vuole aggiungerti agli amici</div></div><button class="btn small suggested" data-acc="${u.id}">Accetta</button><button class="btn small" data-dec="${u.id}">Rifiuta</button></div>`).join('')}</div></div>` : '';
  const list = s.friends.length ? s.friends.map(f => `<div class="row">${dot(f.on)}<div class="row-text"><b>${esc(f.name)}</b><div class="row-sub">${esc(ST_TXT(f))}</div></div>
      ${f.on && f.st === 'room' && f.code && !(app.room && app.room.code === f.code) ? `<button class="btn small suggested" data-join="${esc(f.code)}">Unisciti</button>` : ''}
      ${f.on && f.st !== 'play' && !(app.room && app.room.slots.some(x => x.uid === f.id)) ? `<button class="btn small" data-inv="${f.id}">Invita</button>` : ''}
      <button class="btn flat small" data-del="${f.id}" data-name="${esc(f.name)}" title="Togli dagli amici">✕</button></div>`).join('')
    : '<div class="row"><div class="row-text dim">Non hai ancora amici: cercali qui sotto per nome.</div></div>';
  const out = s.reqOut.length ? `<div class="group"><div class="group-title">Richieste inviate</div><div class="boxed-list">${s.reqOut.map(u =>
    `<div class="row"><div class="row-text">${esc(u.name)}<div class="row-sub">In attesa di risposta</div></div><button class="btn small" data-cancel="${u.id}">Annulla</button></div>`).join('')}</div></div>` : '';
  return `${reqs}<div class="group"><div class="group-title">I tuoi amici <span class="badge">${s.friends.filter(f => f.on).length} collegati su ${s.friends.length}</span></div><div class="boxed-list">${list}</div></div>${out}`;
}
function foundHTML() {
  const f = app.found;
  if (!f) return '';
  if (!f.list.length) return '<div class="row"><div class="row-text dim">Nessun giocatore trovato con questo nome.</div></div>';
  const REL = { friend: '<span class="badge ok">amico</span>', out: '<span class="badge">richiesta inviata</span>' };
  return f.list.map(u => `<div class="row">${dot(u.on)}<div class="row-text"><b>${esc(u.name)}</b></div>${REL[u.rel] || `<button class="btn small suggested" data-add="${u.id}">${u.rel === 'in' ? 'Accetta' : 'Aggiungi'}</button>`}</div>`).join('');
}
function bindFriends(v) {
  const on = (a, f) => v.querySelectorAll(`[data-${a}]`).forEach(b => b.onclick = () => f(b.dataset[a], b));
  on('acc', id => Net.send({ t: 'facc', id })); on('dec', id => Net.send({ t: 'fdec', id }));
  on('cancel', id => Net.send({ t: 'fdel', id }));
  on('del', (id, b) => confirmBox('Togliere ' + b.dataset.name + ' dagli amici?', 'Potrete sempre aggiungervi di nuovo.', 'Togli', () => Net.send({ t: 'fdel', id }), true));
  on('inv', id => inviteFriend(id));
  on('join', code => Net.send({ t: 'join', code, build: app.config && app.config.build }));
  on('add', id => { Net.send({ t: 'fadd', id }); const q = $('#fQ'); if (q && q.value.trim().length >= 2) setTimeout(() => Net.send({ t: 'find', q: q.value.trim() }), 250); });
}
screens.friends = () => ({
  title: 'Amici',
  html: `<div id="fLists">${friendsHTML()}</div>
    <div class="group"><div class="group-title">Cerca un giocatore</div><div class="boxed-list">
      <div class="row"><input class="entry" id="fQ" maxlength="20" placeholder="Nome del giocatore (almeno 2 lettere)" autocomplete="off" autocapitalize="off" value="${app.found ? esc(app.found.q) : ''}"><button class="btn small" id="fGo">Cerca</button></div>
      <div id="fFound">${foundHTML()}</div></div>
      <div class="group-desc" style="margin-top:8px">Quando l'altro accetta la richiesta diventate amici: vedi se è collegato e puoi invitarlo a giocare con un tocco.</div></div>`,
  bind(v) {
    bindFriends(v);
    const q = v.querySelector('#fQ'); let t = null;
    const find = () => { const s = q.value.trim(); if (s.length >= 2) Net.send({ t: 'find', q: s }); else { app.found = null; v.querySelector('#fFound').innerHTML = ''; } };
    v.querySelector('#fGo').onclick = find; q.onkeydown = e => { if (e.key === 'Enter') find(); };
    q.oninput = () => { clearTimeout(t); t = setTimeout(find, 350); };
    Net.send({ t: 'social' });
  },
});
// aggiorna le parti a schermo senza toccare la casella di ricerca
function refreshSocial() {
  const top = app.stack[app.stack.length - 1] || {}, v = $('#view');
  if (top.name === 'friends') { const l = $('#fLists'); if (l) { l.innerHTML = friendsHTML(); bindFriends(l); } const f = $('#fFound'); if (f) { f.innerHTML = foundHTML(); bindFriends(f); } }
  if (top.name === 'room') { const l = $('#rFriends'); if (l) { l.innerHTML = roomFriendsHTML(); bindFriends(l); } }
  const b = $('#frBadge'); if (b) { b.textContent = app.social.reqIn.length || ''; b.hidden = !app.social.reqIn.length; }
  const o = $('#frOn'); if (o) o.textContent = friendsLine();
}
const friendsLine = () => { const s = app.social, n = s.friends.filter(f => f.on).length; return s.reqIn.length ? s.reqIn.length + (s.reqIn.length === 1 ? ' richiesta di amicizia' : ' richieste di amicizia') : s.friends.length ? n + (n === 1 ? ' amico collegato' : ' amici collegati') + ' su ' + s.friends.length : 'Cerca gli amici per nome e invitali a giocare'; };
function roomFriendsHTML() {
  const r = app.room, fs = app.social.friends.filter(f => f.on && f.st !== 'play' && !(r && r.slots.some(x => x.uid === f.id)));
  if (!app.social.friends.length) return '<div class="row"><div class="row-text dim">Non hai ancora amici.</div><button class="btn small" data-goto>Cerca amici</button></div>';
  if (!fs.length) return '<div class="row"><div class="row-text dim">Nessun amico collegato da invitare in questo momento.</div></div>';
  return fs.map(f => `<div class="row">${dot(true)}<div class="row-text"><b>${esc(f.name)}</b><div class="row-sub">${esc(ST_TXT(f))}</div></div><button class="btn small suggested" data-inv="${f.id}">Invita</button></div>`).join('');
}
function onInvite(m) {
  SFX.play('radio');
  if (app.game) { logMsg(`<span class="who">${esc(m.from)}</span> ti invita a giocare (codice ${esc(m.code)}).`, true); return; }
  document.querySelectorAll('.scrim[data-invite]').forEach(e => e.remove());
  const d = dialog(`<h2>Invito a giocare</h2><p><b>${esc(m.from)}</b> ti invita nella stanza «${esc(m.room)}».</p>
    <div class="actions"><button class="btn pill suggested" data-ok>Entra</button><button class="btn pill" data-no>No, grazie</button></div>`);
  d.el.dataset.invite = '1';
  d.el.querySelector('[data-ok]').onclick = () => { d.close(); Net.send({ t: 'join', code: m.code, build: app.config && app.config.build }); };
  d.el.querySelector('[data-no]').onclick = d.close;
}

function afterLogin() {
  // link d'invito ?partita=CODICE
  const code = new URLSearchParams(location.search).get('partita');
  if (code && app.user) { history.replaceState(null, '', location.pathname); Net.send({ t: 'join', code, build: app.config && app.config.build }); }
  const res = JSON.parse(localStorage.getItem('wf.resume') || 'null');
  if (res && Date.now() - res.at < 10 * 60e3 && app.user) confirmBox('Partita in corso', 'Eri in una partita online. Vuoi rientrare?', 'Rientra', () => Net.send({ t: 'resume', code: res.code }));
}
screens.online = () => ({
  title: 'Online',
  html: `<div class="group"><div class="group-title">Partite aperte <span class="badge" id="wsState">${esc(Net.status)}</span></div>
    <div class="boxed-list" id="roomList">${roomListHTML()}</div></div>
    <div class="group"><div class="boxed-list">
      <div class="row"><div class="row-text">Entra con un codice</div><input class="dropdown small" id="joinCode" maxlength="5" style="width:96px;text-transform:uppercase;padding-right:8px" placeholder="ABCDE"><button class="btn small" id="joinGo">Entra</button></div>
    </div></div>
    <div class="start-row"><button class="btn pill suggested" id="mkRoom">Crea una partita</button><button class="btn pill" id="mkPriv">Crea una partita privata</button><button class="btn pill" id="toFriends">👥 Amici</button></div>
    <p class="dim center" style="font-size:13px">Nella stanza puoi aggiungere CPU, formare squadre (anche umani + CPU contro altri) e invitare gli amici. Una partita privata non compare in questo elenco: ci entra solo chi inviti o chi ha il codice.</p>`,
  bind(v) {
    const mk = priv => () => { const sk = prefs.sk || defaultSk(); Net.send({ t: 'create', priv, name: 'Partita di ' + app.user.username, opts: Object.assign({}, sk.map, sk.opts, { speed: sk.speed, seed: sk.map.seed || 0 }), build: app.config && app.config.build }); };
    v.querySelector('#mkRoom').onclick = mk(false); v.querySelector('#mkPriv').onclick = mk(true);
    v.querySelector('#toFriends').onclick = () => go('friends');
    const join = () => { const c = v.querySelector('#joinCode').value.trim().toUpperCase(); if (c.length === 5) Net.send({ t: 'join', code: c, build: app.config && app.config.build }); };
    v.querySelector('#joinGo').onclick = join; v.querySelector('#joinCode').onkeydown = e => { if (e.key === 'Enter') join(); };
    v.querySelectorAll('[data-room]').forEach(b => b.onclick = () => Net.send({ t: 'join', code: b.dataset.room, build: app.config && app.config.build }));
  },
});
function roomListHTML() {
  if (!app.rooms.length) return '<div class="row"><div class="row-text dim">Nessuna partita aperta. Creane una!</div></div>';
  return app.rooms.map(r => `<button class="row activatable" data-room="${esc(r.code)}"><span class="row-icon">🗺️</span><div class="row-text"><div>${esc(r.name)}</div>
    <div class="row-sub">${esc(r.hostName)} · ${esc((MAP_TYPES[r.opts.type] || { name: 'Mappa casuale' }).name)} ${esc((MAP_SIZES[r.opts.size] || {}).name || '').toLowerCase()} · ${r.used} giocatori · ${r.free} posti liberi</div></div><span class="chev">›</span></button>`).join('');
}
screens.room = () => {
  const r = app.room;
  if (!r) return { title: 'Stanza', html: '<p class="dim center">Collegamento…</p>' };
  const host = r.host === app.user.id;
  const used = new Set(r.slots.filter(s => s.k === 'human' || s.k === 'cpu').map(s => s.color));
  const rows = r.slots.map((s, i) => {
    const mine = s.k === 'human' && s.uid === app.user.id, can = host || mine;
    const editable = (s.k === 'cpu' && host) || mine;
    let who;
    if (s.k === 'human') who = `${esc(s.name)} ${s.uid === r.host ? '<small>(ospita)</small>' : ''} ${s.ready || s.uid === r.host ? '<span class="badge ok">pronto</span>' : '<span class="badge">non pronto</span>'}`;
    else if (s.k === 'cpu') who = 'CPU';
    else who = `<span class="dim">${s.k === 'open' ? 'Posto libero' : 'Chiuso'}</span>`;
    const kindSel = host && !mine ? sel('k', [['open', 'Aperto'], ['closed', 'Chiuso'], ['cpu', 'CPU'], ...(s.k === 'human' ? [['human', s.name]] : [])], s.k) : '';
    const active = s.k === 'human' || s.k === 'cpu';
    return `<div class="prow" data-i="${i}"><span class="chip" style="background:${active ? colorCss(s.color) : 'transparent'}"></span><span class="who">${who}</span><span class="ctl">
      ${kindSel}
      ${active && s.k === 'cpu' && host ? sel('ai', Object.entries(AI_NAMES), s.ai) : ''}
      ${active ? sel('fac', FAC_OPTS, s.fac, editable && can ? '' : 'disabled') : ''}
      ${active ? sel('color', PLAYER_COLORS.map((c, j) => [j, c.name]).filter(([j]) => j === s.color || !used.has(j)), s.color, editable ? '' : 'disabled') : ''}
      ${active ? sel('team', TEAM_OPTS, s.team, editable || host ? '' : 'disabled') : ''}
      ${mine && !host ? `<button class="btn small ${s.ready ? '' : 'suggested'}" data-ready>${s.ready ? 'Non pronto' : 'Pronto'}</button>` : ''}
    </span></div>`;
  }).join('');
  const link = location.origin + location.pathname + '?partita=' + r.code;
  return {
    title: r.name, wide: true,
    html: `<div class="group center"><div class="dim" style="font-size:13px">Codice della partita</div><div class="code">${esc(r.code)}</div>
      <div class="start-row" style="margin:8px 0 0"><button class="btn small" id="cpLink">Copia il link d'invito</button></div></div>
      <div class="group"><div class="boxed-list"><div class="row"><div class="row-text">Stanza privata<div class="row-sub">${r.priv ? 'Non compare tra le partite aperte: entra solo chi inviti o chi ha il codice' : 'Compare tra le partite aperte: può entrare chiunque'}</div></div><button class="switch ${r.priv ? 'on' : ''}" id="rPriv" ${host ? '' : 'disabled'}></button></div></div></div>
      <div class="group"><div class="group-title">Invita gli amici</div><div class="boxed-list" id="rFriends">${roomFriendsHTML()}</div></div>
      <div class="group"><div class="group-title">Giocatori</div><div class="boxed-list">${rows}</div></div>
      <div class="group"><div class="group-title">Chat</div><div class="boxed-list"><div class="chat" id="rChat">${r.chat.map(chatLine).join('')}</div>
        <div class="row"><input class="entry" id="rMsg" maxlength="200" placeholder="Scrivi…"><button class="btn small" id="rSend">Invia</button></div></div></div>
      ${mapOptsHTML(r.opts, r.opts, r.opts.speed, !host)}
      <div class="start-row">${host ? '<button class="btn pill suggested" id="rStart">Inizia la partita</button>' : ''}<button class="btn pill" id="rLeave">Esci dalla stanza</button></div>`,
    bind(v) {
      v.querySelector('#cpLink').onclick = () => { (navigator.share && app.touch ? navigator.share({ title: 'WebConquest', text: 'Giochiamo a WebConquest!', url: link }) : navigator.clipboard.writeText(link)).then(() => toast('Link copiato')).catch(() => prompt('Copia il link', link)); };
      v.querySelectorAll('.prow').forEach(row => {
        const i = +row.dataset.i;
        row.querySelectorAll('[data-f]').forEach(el => el.onchange = () => {
          const f = el.dataset.f, set = {};
          set[f] = f === 'color' || f === 'team' ? +el.value : el.value;
          Net.send({ t: 'slot', i, set });
        });
        const rb = row.querySelector('[data-ready]'); if (rb) rb.onclick = () => Net.send({ t: 'slot', i, set: { ready: !r.slots[i].ready } });
      });
      const msg = v.querySelector('#rMsg'), sendMsg = () => { if (msg.value.trim()) Net.send({ t: 'chat', m: msg.value }); msg.value = ''; };
      v.querySelector('#rSend').onclick = sendMsg; msg.onkeydown = e => { if (e.key === 'Enter') sendMsg(); };
      const ch = v.querySelector('#rChat'); ch.scrollTop = ch.scrollHeight;
      if (host) {
        const o = Object.assign({}, r.opts);
        bindMapOpts(v, o, o, s => { o.speed = s; }, () => Net.send({ t: 'opts', opts: o }));
        v.querySelector('#rStart').onclick = () => Net.send({ t: 'start' });
      }
      v.querySelector('#rLeave').onclick = () => { leaveRoom(); app.stack.pop(); render(); };
      if (host) v.querySelector('#rPriv').onclick = () => Net.send({ t: 'priv', v: !r.priv });
      bindFriends(v.querySelector('#rFriends'));
      const gf = v.querySelector('[data-goto]'); if (gf) gf.onclick = () => go('friends');
    },
  };
};
const chatLine = c => c.sys ? `<div class="sys">${esc(c.m)}</div>` : `<div><b>${esc(c.from)}:</b>${esc(c.m)}</div>`;
function leaveRoom() { if (app.room) Net.send({ t: 'leave' }); app.room = null; }

Net.on(m => {
  const top = app.stack[app.stack.length - 1] || {};
  switch (m.t) {
    case 'open': case 'close': { const b = $('#wsState'); if (b) b.textContent = Net.status; if (m.t === 'open' && app.lobbyOn) Net.send({ t: 'lobby', v: true }); if (m.t === 'open' && S && S.mode === 'online' && !S.g.over) Net.send({ t: 'resume', code: S.code }); break; }
    case 'rooms': app.rooms = m.rooms; { const l = $('#roomList'); if (l && top.name === 'online') { l.innerHTML = roomListHTML(); l.querySelectorAll('[data-room]').forEach(b => b.onclick = () => Net.send({ t: 'join', code: b.dataset.room, build: app.config && app.config.build })); } } break;
    case 'room': {
      const first = !app.room;
      app.room = m.room;
      if (app.pendingInvite) { Net.send({ t: 'invite', id: app.pendingInvite }); app.pendingInvite = null; }
      if (app.game) break;
      if (top.name !== 'room') { if (first || top.name === 'online' || top.name === 'home') go('room'); }
      else {
        // non ridisegnare mentre si scrive nella chat
        const focus = document.activeElement && document.activeElement.id;
        const txt = focus === 'rMsg' ? $('#rMsg').value : null;
        render();
        if (txt !== null) { $('#rMsg').value = txt; $('#rMsg').focus(); }
      }
      break;
    }
    case 'chat':
      if (app.room) { app.room.chat.push(m); const ch = $('#rChat'); if (ch) { ch.insertAdjacentHTML('beforeend', chatLine(m)); ch.scrollTop = ch.scrollHeight; } }
      if (app.game) logMsg(m.sys ? m.m : `<span class="who">${esc(m.from)}${m.team ? ' (squadra)' : ''}:</span> ${esc(m.m)}`, !m.sys);
      break;
    case 'kicked': app.room = null; toast('Sei stato tolto dalla stanza'); if (top.name === 'room') { app.stack.pop(); render(); } break;
    case 'left': break;
    case 'err': toast(m.m, 3.5); if (m.resume) localStorage.removeItem('wf.resume'); break;
    case 'start': startOnline(m); break;
    case 'turn': if (S && S.mode === 'online') S.onTurn(m.n, m.c); break;
    case 'paused': if (S && S.mode === 'online') { S.paused = m.v; logMsg(m.v ? `Partita in pausa (${esc(m.by)}). Riprende da sola dopo 60 s.` : 'La partita riprende.'); } break;
    case 'presence': if (app.room) app.room.slots = m.slots; break;
    case 'social': app.social = { friends: m.friends || [], reqIn: m.reqIn || [], reqOut: m.reqOut || [] }; refreshSocial(); break;
    case 'found': { const q = $('#fQ'); if (!q || q.value.trim().toLowerCase() === m.q) { app.found = m; refreshSocial(); } break; }
    case 'freq': toast(m.from + ' vuole aggiungerti agli amici', 4); SFX.play('radio'); break;
    case 'fnew': toast(m.from + ' ha accettato: ora siete amici', 4); break;
    case 'invite': onInvite(m); break;
    case 'invited': toast('Invito mandato a ' + m.name); break;
    case 'desync': logMsg('⚠️ Le partite dei giocatori non coincidono più (turno ' + m.n + '). Controllate di avere la stessa versione.'); break;
    case 'recorded': logMsg('Risultato registrato in classifica.'); break;
  }
});

/* ---------------- replay e salvataggi ---------------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('wf.' + k) || '[]'); } catch (e) { return []; } },
  set(k, v) { try { localStorage.setItem('wf.' + k, JSON.stringify(v)); return true; } catch (e) { toast('Spazio pieno: elimina qualche replay'); return false; } },
};
async function saveReplay(s, auto) {
  const g = s.g, list = store.get('replays');
  const rec = Object.assign({}, s.rec, { end: g.tick, names: g.players.map(p => p.name), winners: g.over ? g.over.winners : null });
  const item = { id: Date.now().toString(36), date: Date.now(), name: g.players.map(p => p.name).join(' · '), len: g.tick, map: g.map.type, data: await Net.zip(rec), pin: !auto };
  list.unshift(item);
  // tieni i fissati e gli ultimi 10
  let n = 0; const keep = list.filter(r => r.pin || n++ < 10);
  store.set('replays', keep);
}
async function saveGame(s) {
  const list = store.get('saves');
  const rec = Object.assign({}, s.rec, { tick: s.g.tick, speed: s.speed });
  list.unshift({ id: Date.now().toString(36), date: Date.now(), name: s.g.players.map(p => p.name).join(' · '), tick: s.g.tick, data: await Net.zip(rec) });
  if (store.set('saves', list.slice(0, 8))) toast('Partita salvata');
}
screens.saves = () => {
  const saves = store.get('saves'), reps = store.get('replays');
  const d = t => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return {
    title: 'Replay e salvataggi',
    html: `<div class="group"><div class="group-title">Partite salvate</div><div class="boxed-list">
      ${saves.length ? saves.map(s => `<div class="row"><span class="row-icon">💾</span><div class="row-text"><div>${esc(s.name)}</div><div class="row-sub">${d(s.date)} · ${fmtTime(s.tick)}</div></div>
        <span class="suffix"><button class="btn small suggested" data-load="${s.id}">Riprendi</button><button class="btn small flat" data-dels="${s.id}">✕</button></span></div>`).join('') : '<div class="row"><div class="row-text dim">Nessun salvataggio. In schermaglia: menù ☰ → Salva.</div></div>'}
    </div></div>
    <div class="group"><div class="group-title">Replay</div><div class="group-desc">Le ultime 10 battaglie si salvano da sole; quelle fissate restano.</div><div class="boxed-list">
      ${reps.length ? reps.map(r => `<div class="row"><span class="row-icon">🎞️</span><div class="row-text"><div>${esc(r.name)}</div><div class="row-sub">${d(r.date)} · ${fmtTime(r.len)} · ${esc((MAP_TYPES[r.map] || {}).name || '')}</div></div>
        <span class="suffix"><button class="btn small" data-pin="${r.id}" title="Fissa">${r.pin ? '📌' : '📍'}</button><button class="btn small suggested" data-play="${r.id}">Guarda</button><button class="btn small flat" data-delr="${r.id}">✕</button></span></div>`).join('') : '<div class="row"><div class="row-text dim">Ancora nessun replay.</div></div>'}
    </div></div>`,
    bind(v) {
      v.querySelectorAll('[data-load]').forEach(b => b.onclick = async () => {
        const it = store.get('saves').find(s => s.id === b.dataset.load); if (!it) return;
        const rec = await Net.unzip(it.data);
        startGame({ mode: 'local', setup: rec.setup, me: rec.me, speed: rec.speed || 1, rec, until: rec.tick });
      });
      v.querySelectorAll('[data-dels]').forEach(b => b.onclick = () => { store.set('saves', store.get('saves').filter(s => s.id !== b.dataset.dels)); render(); });
      v.querySelectorAll('[data-delr]').forEach(b => b.onclick = () => { store.set('replays', store.get('replays').filter(s => s.id !== b.dataset.delr)); render(); });
      v.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => { const l = store.get('replays'); const r = l.find(x => x.id === b.dataset.pin); if (r) r.pin = !r.pin; store.set('replays', l); render(); });
      v.querySelectorAll('[data-play]').forEach(b => b.onclick = async () => {
        const it = store.get('replays').find(s => s.id === b.dataset.play); if (!it) return;
        const rec = await Net.unzip(it.data);
        startGame({ mode: 'replay', setup: rec.setup, me: rec.me, speed: 1, rec });
      });
    },
  };
};

/* ---------------- classifica, impostazioni, aiuto ---------------- */
screens.rank = () => ({
  title: 'Classifica',
  html: '<div class="group"><div class="boxed-list" id="rk"><div class="row"><div class="row-text dim">Caricamento…</div></div></div></div><p class="dim center" style="font-size:13px">Vittorie contro umani: +20 (e +5 per ogni avversario umano in più). Contro sole CPU conta il livello. Le sconfitte tolgono metà.</p>',
  bind(v) {
    api('ranking').then(r => {
      v.querySelector('#rk').innerHTML = r.rows.length ? `<table class="tbl"><tr><th>#</th><th>Comandante</th><th>Punti</th><th>Vinte</th><th>Perse</th><th>Partite</th></tr>
        ${r.rows.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.name)}${app.user && x.name === app.user.username ? ' <span class="badge accent">tu</span>' : ''}</td><td><b>${x.pts}</b></td><td>${x.wins}</td><td>${x.losses}</td><td>${x.games}</td></tr>`).join('')}</table>`
        : '<div class="row"><div class="row-text dim">Nessuna partita registrata. Gioca online!</div></div>';
    }).catch(e => { v.querySelector('#rk').innerHTML = `<div class="row"><div class="row-text err">${esc(e.message)}</div></div>`; });
  },
});
screens.settings = () => ({
  title: 'Impostazioni',
  html: `<div class="group"><div class="group-title">Audio</div><div class="boxed-list">
    <div class="row"><div class="row-text">Effetti</div><input type="range" min="0" max="1" step="0.05" data-v="sfx" value="${prefs.sfx}"></div>
    <div class="row"><div class="row-text">Musica</div><input type="range" min="0" max="1" step="0.05" data-v="music" value="${prefs.music}"></div>
    <div class="row"><div class="row-text">Voce degli annunci<div class="row-sub">Usa la sintesi vocale del dispositivo</div></div><input type="range" min="0" max="1" step="0.1" data-v="voice" value="${prefs.voice}"></div>
  </div></div>
  <div class="group"><div class="group-title">Visuale e comandi</div><div class="boxed-list">
    <div class="row"><div class="row-text">Ingrandimento</div>${sel('zoom', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], prefs.zoom)}</div>
    <div class="row"><div class="row-text">Velocità di scorrimento</div>${sel('scroll', [[0.5, 'Lenta'], [1, 'Normale'], [1.6, 'Veloce'], [2.4, 'Velocissima']], prefs.scroll)}</div>
    <div class="row"><div class="row-text">Scorrimento ai bordi dello schermo</div><button class="switch ${prefs.edge ? 'on' : ''}" data-b="edge"></button></div>
    <div class="row"><div class="row-text">Barre dell'energia</div>${sel('bars', [['sel', 'Solo selezionati'], ['all', 'Sempre se danneggiati']], prefs.bars)}</div>
    ${!app.user ? `<label class="row entry-row"><span class="lbl">Nome da ospite</span><input class="entry" data-name value="${esc(prefs.name)}" maxlength="20"></label>` : ''}
  </div></div>
  ${app.user ? '<div class="center"><button class="btn flat destructive-text" id="delAcc">Elimina l\'account</button></div>' : ''}`,
  bind(v) {
    v.querySelectorAll('[data-v]').forEach(el => el.oninput = () => { prefs[el.dataset.v] = +el.value; SFX.setVolume(el.dataset.v, +el.value); savePrefs(); });
    v.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { prefs[el.dataset.f] = el.dataset.f === 'bars' ? el.value : +el.value; savePrefs(); applyPrefs(); });
    v.querySelectorAll('[data-b]').forEach(el => el.onclick = () => { prefs[el.dataset.b] = !prefs[el.dataset.b]; el.classList.toggle('on'); savePrefs(); });
    const nm = v.querySelector('[data-name]'); if (nm) nm.onchange = () => { prefs.name = nm.value.trim().slice(0, 20) || 'Comandante'; savePrefs(); };
    const del = v.querySelector('#delAcc');
    if (del) del.onclick = () => {
      const d = dialog(`<h2>Eliminare l'account?</h2><p>Si perdono punti e statistiche. Scrivi la password per confermare.</p><div class="boxed-list"><label class="row entry-row"><input class="entry" type="password" id="dpw" placeholder="Password"></label></div><div class="actions"><button class="btn pill destructive" id="dok">Elimina</button><button class="btn pill" id="dno">Annulla</button></div>`);
      d.el.querySelector('#dno').onclick = d.close;
      d.el.querySelector('#dok').onclick = async () => { try { await api('account/delete', { password: d.el.querySelector('#dpw').value }); d.close(); app.user = null; Net.close(); toast('Account eliminato'); home(); } catch (e) { toast(e.message); } };
    };
  },
});
function applyPrefs() { Renderer.settings.bars = prefs.bars; if (Renderer.cam.zoom !== prefs.zoom) Renderer.setZoom(prefs.zoom); for (const k of ['sfx', 'music', 'voice']) SFX.setVolume(k, prefs[k]); }
screens.help = () => {
  const unitRow = (t, d) => `<div class="row"><img class="unit-ico" src="${Sprites.iconSrc(t, d.fac === 'D' ? 1 : 0)}"><div class="row-text"><div><b>${esc(d.name)}</b> <span class="dim">· ${d.cost} $ ${d.fac ? '· ' + FACTIONS[d.fac].name : ''}</span></div><div class="row-sub">${esc(d.desc)}</div></div></div>`;
  return {
    title: 'Come si gioca', wide: true,
    html: `<div class="group"><div class="group-title">In breve</div><div class="card" style="line-height:1.55">
      Apri il <b>mezzo da cantiere</b> (selezionalo e premi <span class="keycap">D</span> o cliccaci sopra) per avere il cantiere. Costruisci una <b>centrale</b>, poi una <b>raffineria</b>:
      arriva un raccoglitore che porta il minerale (giallo) e i cristalli (azzurri, valgono il doppio). Con <b>caserma</b> e <b>officina</b> crei l'esercito.
      Tieni d'occhio l'<b>energia</b>: se ne consumi più di quanta ne produci tutto rallenta, il radar si spegne e alcune difese smettono di sparare.
      Vince chi distrugge tutte le unità e gli edifici nemici.</div></div>
      <div class="group"><div class="group-title">Comandi</div><div class="card" style="line-height:1.9">
      <b>Clic sinistro</b> seleziona · <b>trascina</b> per un riquadro · <b>doppio clic</b> = tutte le unità uguali sullo schermo · <span class="keycap">Shift</span> aggiunge<br>
      <b>Clic destro</b> ordina: muovi, attacca, entra, raccogli, cattura (trascinando col destro sposti la visuale)<br>
      <span class="keycap">A</span> + clic: avanza attaccando · <span class="keycap">Ctrl</span> + clic destro: fuoco forzato · <span class="keycap">S</span> stop · <span class="keycap">G</span> guardia · <span class="keycap">X</span> sparpaglia · <span class="keycap">D</span> apri / scarica / posa mina<br>
      <span class="keycap">Ctrl</span>+<span class="keycap">1</span>…<span class="keycap">9</span> crea un gruppo, <span class="keycap">1</span>…<span class="keycap">9</span> lo richiama (due volte: lo inquadra) · <span class="keycap">H</span> torna alla base · <span class="keycap">Spazio</span> va all'ultimo avviso<br>
      <span class="keycap">V</span> vendi · <span class="keycap">R</span> ripara · <span class="keycap">Q</span>/<span class="keycap">E</span> schede della barra · frecce o bordi dello schermo per scorrere · rotella per lo zoom · <span class="keycap">Invio</span> chat · <span class="keycap">Esc</span> menù<br>
      Sulla barra: clic = costruisci (più clic = coda), clic destro = pausa / annulla; un edificio pronto si posa cliccando sulla mappa. Clic destro con una fabbrica selezionata = punto di raccolta.<br>
      Su telefono e tablet: tocca per selezionare e dare ordini, trascina per scorrere, usa i pulsanti in basso.</div></div>
      <div class="group"><div class="group-title">Fazioni</div><div class="boxed-list">
        ${Object.values(FACTIONS).map(f => `<div class="row"><span class="chip" style="background:${f.color}"></span><div class="row-text"><b>${f.name}</b><div class="row-sub">${f.motto}</div></div></div>`).join('')}
      </div></div>
      <div class="group"><div class="group-title">Unità</div><div class="boxed-list">${Object.entries(UNITS).map(([t, d]) => unitRow(t, d)).join('')}</div></div>
      <div class="group"><div class="group-title">Edifici e difese</div><div class="boxed-list">${Object.entries(BUILDINGS).filter(([t, d]) => !d.noBuild || t === 'cantiere' || t === 'pozzo').map(([t, d]) => unitRow(t, d)).join('')}</div></div>
      <div class="group"><div class="group-title">Superarmi</div><div class="boxed-list">${Object.values(SUPERWEAPONS).map(s => `<div class="row"><span class="row-icon">☢️</span><div class="row-text"><b>${s.name}</b> <span class="dim">· carica ${Math.round(s.charge / 60)} min</span><div class="row-sub">${s.desc}</div></div></div>`).join('')}</div></div>`,
  };
};

/* =====================================================================
   PARTITA
   ===================================================================== */
const input = { keys: new Set(), mx: 0, my: 0, inCanvas: false, down: null, rdown: null, lastClick: 0, lastGroup: { n: -1, t: 0 }, alert: null, ctrl: false, shift: false, alt: false };
const ui = Renderer.ui;
let curTab = 'struct', sideCache = '', infoCache = '', swCache = '', lastMini = 0, logEls = [];

function startGame(opt) {
  if (!opt.tutorial) tutEnd();
  stopDemo();
  SFX.unlock();
  S = Net.Session(opt);
  S.onEvents = onEvents;
  app.game = { opt, ended: false };
  Renderer.setGame(S.g, opt.mode === 'replay' ? -1 : opt.me, { reveal: opt.mode === 'replay' });
  applyPrefs();
  document.body.classList.add('in-game');
  $('#hud').hidden = false; $('#menu').hidden = true;
  $('#speedBox').hidden = opt.mode === 'online';
  $('#spdVal').textContent = S.speed + '×';
  $('#chatBox').hidden = true;
  touchSig = ''; updateTouchBar();
  $('#side').classList.toggle('closed', !prefs.side); document.body.classList.toggle('side-closed', !prefs.side);
  $('#log').innerHTML = ''; logEls = [];
  curTab = 'struct'; sideCache = ''; infoCache = ''; swCache = '';
  ui.mode = null; ui.place = null;
  if (opt.mode === 'replay') logMsg('Replay: ' + S.g.players.map(p => p.name).join(', ') + '. Scegli il punto di vista dal menù ☰.');
  else logMsg(opt.mode === 'online' ? 'Partita online: buona fortuna, comandante!' : app.touch ? 'Apri il mezzo da cantiere e costruisci la base.' : 'Apri il mezzo da cantiere (D) e costruisci la base.');
  if (opt.mode === 'online') localStorage.setItem('wf.resume', JSON.stringify({ code: opt.code, at: Date.now() }));
}
function startOnline(m) {
  if (S && S.mode === 'online' && S.code === m.code && !S.g.over) {
    // già in partita: ricollegamento dopo una caduta della linea (i turni persi arrivano nel registro)
    if (m.log) { for (const [n, c] of m.log) if (n >= S.nextTurn) S.turnsIn.set(n, c); S.lastTurn = Math.max(S.lastTurn, m.n || 0); }
    return;
  }
  const opt = { mode: 'online', setup: m.setup, me: m.you, speed: m.speed || 1, code: m.code };
  if (m.resume) { opt.rec = { turns: m.log || [] }; opt.until = (m.n || 0) * TURN_TICKS; }
  startGame(opt);
  if (m.resume) { S.lastTurn = m.n || 0; for (const [n, c] of m.log || []) S.turnsIn.set(n, c); S.rec.turns = []; logMsg('Rientro nella partita…'); }
}
function endGame() {
  tutEnd();
  if (S && S.mode === 'online') { Net.send({ t: 'leave' }); localStorage.removeItem('wf.resume'); app.room = null; }
  S = null; app.game = null;
  document.body.classList.remove('in-game');
  $('#hud').hidden = true; $('#menu').hidden = false;
  document.querySelectorAll('.scrim').forEach(e => e.remove());
  startDemo();
  // si torna al menù principale (o alla lista online)
  while (app.stack.length > 1 && ['room', 'skirmish'].includes(app.stack[app.stack.length - 1].name)) app.stack.pop();
  render();
}

/* ---------- eventi della partita: suoni, voce, messaggi ---------- */
const PLACE_SAY = { swReady: s => SUPERWEAPONS[s].name + ' pronto' };
function onEvents(evs, fast) {
  if (fast) return;
  Renderer.consume(evs);
  if (!app.game) return;
  const me = S.me, mode = S.mode;
  for (const e of evs) {
    if (e.e === 'say' && e.o === me && mode !== 'replay') {
      if (e.m === 'swReady') SFX.say(e.m, PLACE_SAY.swReady(e.s));
      else if (e.m === 'stolen') { SFX.say('stolen'); logMsg('Infiltrato: rubati ' + e.v + ' crediti!'); }
      else SFX.say(e.m);
      if (e.m === 'baseAttack' || e.m === 'unitAttack') { input.alert = { x: e.x, y: e.y }; if (e.m === 'baseAttack') logMsg('La base è sotto attacco! (Spazio per andarci)'); }
    }
    if (e.e === 'nukeLaunch' && mode !== 'replay') SFX.say('nukeLaunch');
    if (e.e === 'capture' && e.from === me && me >= 0) { SFX.say('lostB', 'Edificio catturato dal nemico'); }
    if (e.e === 'capture' && e.o === me) SFX.say('captured');
    if (e.e === 'cant' && e.o === me) { SFX.say('placeNo', 'Non c\'è spazio per aprirsi qui'); }
    if (e.e === 'defeat' || e.e === 'msg') logMsg(esc(e.m));
    if (e.e === 'over') gameOver(e.winners);
  }
}
function logMsg(html, chat) {
  const d = document.createElement('div'); d.innerHTML = html;
  const box = $('#log'); box.appendChild(d); logEls.push(d);
  while (logEls.length > 7) logEls.shift().remove();
  setTimeout(() => d.classList.add('old'), chat ? 14000 : 9000);
  setTimeout(() => { d.remove(); logEls = logEls.filter(x => x !== d); }, chat ? 15500 : 10500);
}
function gameOver(winners) {
  if (!app.game || app.game.ended) return;
  app.game.ended = true;
  const g = S.g, me = S.me;
  const won = me >= 0 && winners.includes(me);
  if (S.mode !== 'replay') {
    SFX.say(won ? 'win' : 'lose');
    if (S.mode === 'online') { Net.send({ t: 'result', winners }); localStorage.removeItem('wf.resume'); }
    saveReplay(S, true);
  }
  setTimeout(() => showEnd(winners), S.mode === 'replay' ? 500 : 2500);
  const b = $('#banner'); b.hidden = false;
  b.innerHTML = `<div class="big">${S.mode === 'replay' ? 'Fine' : won ? 'Vittoria!' : 'Sconfitta'}</div><div class="sub">${winners.map(i => esc(g.players[i].name)).join(', ')} ${winners.length > 1 ? 'vincono' : 'vince'}</div>`;
  setTimeout(() => { b.hidden = true; }, 2400);
}
function statsTable(g) {
  return `<table class="tbl"><tr><th></th><th>Giocatore</th><th>Unità fatte</th><th>Uccisioni</th><th>Perdite</th><th>Edifici distrutti</th><th>Raccolto</th></tr>
    ${g.players.map(p => `<tr><td><span class="chip" style="background:${colorCss(p.color)}"></span></td><td>${esc(p.name)} <span class="dim">${FACTIONS[p.fac].name}${p.team ? ' · sq. ' + p.team : ''}</span>${g.over && g.over.winners.includes(p.i) ? ' 🏆' : ''}</td>
    <td>${p.st.built}</td><td>${p.st.killed}</td><td>${p.st.lost}</td><td>${p.st.bKilled}</td><td>${Math.round(p.st.ore)}</td></tr>`).join('')}</table>`;
}
function showEnd(winners) {
  if (!S) return;
  const g = S.g, won = S.me >= 0 && winners.includes(S.me);
  const d = dialog(`<h2>${S.mode === 'replay' ? 'Fine del replay' : won ? 'Vittoria!' : 'Sconfitta'}</h2><p>Durata ${fmtTime(g.tick)}</p>${statsTable(g)}
    <div class="actions row2">${S.mode !== 'replay' ? '<button class="btn pill" data-k="keep">Fissa il replay</button><button class="btn pill" data-k="watch">Continua a guardare</button>' : ''}<button class="btn pill suggested" data-k="menu">Torna al menù</button></div>`, { wide: true, modal: true });
  d.el.querySelector('[data-k=menu]').onclick = () => { d.close(); endGame(); };
  const keep = d.el.querySelector('[data-k=keep]'); if (keep) keep.onclick = () => { const l = store.get('replays'); if (l[0]) { l[0].pin = true; store.set('replays', l); toast('Replay fissato'); } keep.disabled = true; };
  const watch = d.el.querySelector('[data-k=watch]'); if (watch) watch.onclick = () => { d.close(); S.overSeen = false; Renderer.setReveal(true); };
}

/* ---------- menù di pausa ---------- */
function pauseMenu() {
  if (!S) return;
  const local = S.mode === 'local', rep = S.mode === 'replay';
  if (local || rep) S.paused = true;
  const views = rep ? `<div class="boxed-list" style="margin:8px 0 4px"><div class="row"><div class="row-text">Punto di vista</div>${sel('pov', [[-1, 'Tutta la mappa'], ...S.g.players.map(p => [p.i, p.name])], Renderer.me)}</div></div>` : '';
  const d = dialog(`<h2>${rep ? 'Replay' : 'Pausa'}</h2><p>${S.g.players.map(p => `<span class="pl-dot" style="background:${colorCss(p.color)}"></span>${esc(p.name)}${p.defeated ? ' (sconfitto)' : ''}`).join(' &nbsp; ')}</p>${views}
    <div class="actions">
      <button class="btn pill suggested" data-k="go">${local || rep ? 'Riprendi' : 'Torna alla partita'}</button>
      ${local ? '<button class="btn pill" data-k="save">Salva la partita</button>' : ''}
      ${S.mode === 'online' ? '<button class="btn pill" data-k="pause">Metti in pausa per tutti</button>' : ''}
      <button class="btn pill" data-k="stats">Statistiche</button>
      <button class="btn pill" data-k="opt">Audio e zoom</button>
      ${!rep && !S.g.players[S.me].defeated && !S.g.over ? '<button class="btn pill destructive-text" data-k="sur">Arrenditi</button>' : ''}
      <button class="btn pill destructive-text" data-k="quit">Esci dalla partita</button>
    </div>`);
  const resume = () => { d.close(); if (local || rep) S.paused = false; };
  d.el.addEventListener('click', e => { if (e.target === d.el) resume(); });
  const k = n => d.el.querySelector(`[data-k=${n}]`);
  k('go').onclick = resume;
  if (k('save')) k('save').onclick = () => { saveGame(S); };
  if (k('pause')) k('pause').onclick = () => { Net.send({ t: 'pause', v: !S.paused }); d.close(); };
  k('stats').onclick = () => { const d2 = dialog(`<h2>Statistiche</h2>${statsTable(S.g)}<div class="actions"><button class="btn pill">Chiudi</button></div>`, { wide: true }); d2.el.querySelector('button').onclick = d2.close; };
  k('opt').onclick = () => {
    const d2 = dialog(`<h2>Audio e zoom</h2><div class="boxed-list" style="text-align:left">
      <div class="row"><div class="row-text">Effetti</div><input type="range" min="0" max="1" step="0.05" data-v="sfx" value="${prefs.sfx}"></div>
      <div class="row"><div class="row-text">Musica</div><input type="range" min="0" max="1" step="0.05" data-v="music" value="${prefs.music}"></div>
      <div class="row"><div class="row-text">Voce</div><input type="range" min="0" max="1" step="0.1" data-v="voice" value="${prefs.voice}"></div>
      <div class="row"><div class="row-text">Ingrandimento</div>${sel('zoom', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], prefs.zoom)}</div></div><div class="actions"><button class="btn pill" data-c>Chiudi</button></div>`);
    d2.el.querySelectorAll('[data-v]').forEach(el => el.oninput = () => { prefs[el.dataset.v] = +el.value; SFX.setVolume(el.dataset.v, +el.value); savePrefs(); });
    d2.el.querySelector('[data-f=zoom]').onchange = e => { prefs.zoom = +e.target.value; savePrefs(); applyPrefs(); };
    d2.el.querySelector('[data-c]').onclick = d2.close;
  };
  if (k('sur')) k('sur').onclick = () => confirmBox('Arrendersi?', 'Le tue forze verranno distrutte.', 'Mi arrendo', () => { S.send({ c: 'surrender' }); resume(); }, true);
  k('quit').onclick = () => confirmBox('Uscire dalla partita?', S.mode === 'online' ? 'La CPU prenderà il comando delle tue forze.' : 'La partita non salvata andrà persa.', 'Esci', () => { d.close(); if (S.mode !== 'replay' && !S.g.over) saveReplay(S, true); endGame(); }, true);
  const pov = d.el.querySelector('[data-f=pov]'); if (pov) pov.onchange = () => { const v = +pov.value; Renderer.setPlayer(v); Renderer.setReveal(v < 0); S.me = v; sideCache = ''; };
}
$('#menuBtn').onclick = pauseMenu;
$('#sideBtn').onclick = () => { prefs.side = !prefs.side; savePrefs(); $('#side').classList.toggle('closed', !prefs.side); document.body.classList.toggle('side-closed', !prefs.side); };
$('#spdDown').onclick = () => { S.speed = Math.max(0.5, +(S.speed - 0.25).toFixed(2)); $('#spdVal').textContent = S.speed + '×'; };
$('#spdUp').onclick = () => { S.speed = Math.min(S.mode === 'replay' ? 16 : 3, S.mode === 'replay' ? S.speed * 2 : +(S.speed + 0.25).toFixed(2)); $('#spdVal').textContent = S.speed + '×'; };

/* ---------- barra laterale ---------- */
function myPlayer() { return S && S.me >= 0 ? S.g.players[S.me] : null; }
function buildable(p, tab) {
  const g = S.g;
  return BUILD_ORDER[tab].filter(t => {
    const d = UNITS[t] || BUILDINGS[t];
    if (d.fac && d.fac !== p.fac) return false;
    if (BUILDINGS[t] && d.super && !g.opts.sw) return false;
    if (Game.canBuild(g, p, t)) return true;
    return Object.values(p.q).some(q => q.some(x => x.t === t));
  });
}
function updateSide() {
  const p = myPlayer();
  if (!p || S.mode === 'replay' && S.me < 0) { if (sideCache !== 'none') { $('#grid').innerHTML = ''; $('#tabs').innerHTML = ''; $('#swBar').innerHTML = ''; sideCache = 'none'; } updateEco(); return; }
  updateEco();
  // schede
  const avail = TABS.map(t => [t.id, buildable(p, t.id)]);
  const tabSig = avail.map(([id, l]) => id + l.length).join();
  if (!avail.find(([id, l]) => id === curTab && l.length)) { const f = avail.find(([, l]) => l.length); if (f) curTab = f[0]; }
  const busyTabs = new Set(); for (const [id] of avail) { const q = p.q[QUEUE_OF[id]]; if (q.length && q.some(x => (UNITS[x.t] ? UNITS[x.t].cat : (BUILDINGS[x.t].def ? 'def' : 'struct')) === id)) busyTabs.add(id); }
  const sig = tabSig + '|' + curTab + '|' + [...busyTabs].join() + '|' + p.color;
  if (sig !== sideCache) {
    sideCache = sig;
    $('#tabs').innerHTML = avail.map(([id, l]) => `<button data-tab="${id}" class="${id === curTab ? 'on' : ''}" ${l.length ? '' : 'disabled'}>${TABS.find(t => t.id === id).name}${busyTabs.has(id) && id !== curTab ? '<span class="dot"></span>' : ''}</button>`).join('');
    $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => { curTab = b.dataset.tab; SFX.play('tab'); sideCache = ''; });
    const list = avail.find(([id]) => id === curTab)[1];
    $('#grid').innerHTML = list.map(t => { const d = UNITS[t] || BUILDINGS[t]; return `<button class="bb" data-t="${t}" title="${esc(d.name)} – ${d.cost} $\n${esc(d.desc)}"><img src="${Sprites.iconSrc(t, p.color)}" alt=""><span class="ov"></span><span class="cost">${d.cost}</span><span class="cnt"></span><span class="st"></span><span class="nm">${esc(d.name)}</span></button>`; }).join('');
    $('#grid').querySelectorAll('.bb').forEach(b => {
      b.onclick = e => buildClick(b.dataset.t, e.shiftKey ? 5 : 1);
      b.oncontextmenu = e => { e.preventDefault(); S.send({ c: 'cancel', t: b.dataset.t }); SFX.play('click'); };
    });
  }
  // avanzamento
  $('#grid').querySelectorAll('.bb').forEach(b => {
    const t = b.dataset.t, d = UNITS[t] || BUILDINGS[t], q = p.q[BUILDINGS[t] ? 'struct' : d.cat];
    const items = q.filter(x => x.t === t), first = q[0] && q[0].t === t ? q[0] : null;
    const pr = first ? first.prog / Game.buildTime(t) : 0;
    b.querySelector('.ov').style.setProperty('--p', (first ? pr * 100 : 100) + '%');
    b.querySelector('.ov').style.display = first ? '' : 'none';
    b.querySelector('.cnt').textContent = items.length > 1 ? items.length : '';
    const ready = first && first.done && BUILDINGS[t];
    b.classList.toggle('ready', !!ready);
    b.querySelector('.st').textContent = ready ? 'PRONTO' : first && first.hold ? 'PAUSA' : '';
    b.classList.toggle('na', !Game.canBuild(S.g, p, t) && !items.length);
  });
  // superarmi
  const sws = Object.entries(p.sw);
  const swSig = sws.map(([k, s]) => k + (s.ready ? 'R' : Math.floor(s.t / TICKS / 5))).join();
  if (swSig !== swCache) {
    swCache = swSig;
    $('#swBar').innerHTML = sws.map(([k, s]) => { const tot = SUPERWEAPONS[k].charge * TICKS; return `<button class="swb ${s.ready ? 'ready' : ''}" data-sw="${k}" title="${esc(SUPERWEAPONS[k].desc)}"><i style="width:${(1 - s.t / tot) * 100}%"></i><span>${SUPERWEAPONS[k].name}${s.ready ? ' – PRONTO' : ' ' + fmtTime(s.t)}</span></button>`; }).join('');
    $('#swBar').querySelectorAll('.swb').forEach(b => b.onclick = () => armSuper(b.dataset.sw));
  }
}
function updateEco() {
  const p = myPlayer();
  if (!p) { $('#cash').textContent = '—'; return; }
  $('#cash').textContent = Math.floor(p.credits).toLocaleString('it-IT');
  const max = Math.max(p.power, p.drain, 100);
  $('#pprod').style.width = (p.power / max * 100) + '%';
  $('#pdrain').style.width = (p.drain / max * 100) + '%';
  $('#ptext').textContent = `Energia ${p.power} / ${p.drain}`;
  $('.power').classList.toggle('low', p.low);
}
function buildClick(t, n) {
  const p = myPlayer(); if (!p || p.defeated) return;
  SFX.unlock();
  if (BUILDINGS[t] && p.ready === t) { ui.mode = 'place'; ui.place = { t, x: 0, y: 0, ok: false }; placeStartTouch(); SFX.play('click'); return; }
  if (!Game.canBuild(S.g, p, t) && !Object.values(p.q).some(q => q.some(x => x.t === t && x.hold))) { SFX.play('deny'); return; }
  for (let i = 0; i < n; i++) S.send({ c: 'build', t });
  SFX.play('click');
}
function armSuper(k) {
  const p = myPlayer(); if (!p || !p.sw[k] || !p.sw[k].ready) { SFX.play('deny'); return; }
  if (k === 'teleport') {
    const ids = [...ui.sel].map(id => S.g.byId.get(id)).filter(u => u && u.k === 'u' && u.o === S.me && u.d.cat === 'veh').slice(0, 5).map(u => u.id);
    if (!ids.length) { toast('Seleziona prima fino a 5 veicoli da teletrasportare'); return; }
    ui.mode = 'sw'; ui.sw = { k, ids };
  } else { ui.mode = 'sw'; ui.sw = { k }; }
  SFX.say('select');
}
$('#sellBtn').onclick = () => setMode(ui.mode === 'sell' ? null : 'sell');
$('#repBtn').onclick = () => setMode(ui.mode === 'repair' ? null : 'repair');
function setMode(m) { ui.mode = m; ui.place = null; $('#sellBtn').classList.toggle('on', m === 'sell'); $('#repBtn').classList.toggle('on', m === 'repair'); }

// pannello della selezione
function updateInfo() {
  const g = S.g;
  for (const id of [...ui.sel]) { const e = g.byId.get(id); if (!e || e.dead) ui.sel.delete(id); }
  const es = [...ui.sel].map(id => g.byId.get(id));
  let sig = es.length + ':' + es.slice(0, 6).map(e => e.id + '/' + Math.round(e.hp / e.mhp * 20) + (e.cargo ? e.cargo.length : '') + (e.rep ? 'r' : '')).join();
  if (sig === infoCache) return;
  infoCache = sig;
  const box = $('#info');
  if (!es.length) { box.innerHTML = '<span class="dim">Nessuna selezione</span>'; return; }
  const mine = es.filter(e => e.o === S.me);
  if (es.length === 1) {
    const e = es[0], d = e.d, own = e.o === S.me;
    let cmds = '';
    if (own && e.k === 'b') {
      cmds = `<button data-c="sell">Vendi</button><button data-c="repair">${e.rep ? 'Smetti di riparare' : 'Ripara'}</button>${d.factory && d.factory !== 'struct' ? '<button data-c="primary">Primario</button>' : ''}`;
    } else if (own) cmds = unitCmds(es);
    box.innerHTML = `<div class="ttl"><span class="pl-dot" style="background:${e.o >= 0 ? colorCss(g.players[e.o].color) : '#999'}"></span>${esc(d.name)}</div>
      <div class="dim">${Math.ceil(e.hp)}/${e.mhp} ${e.cargo ? '· a bordo ' + e.cargo.length + '/' + d.cap : ''}${e.hv ? ' · carico ' + Math.round(e.hv.load / HARV_CAP * 100) + '%' : ''}${e.ammo !== undefined && d.ammo ? ' · munizioni ' + e.ammo + '/' + d.ammo : ''}${d.mines ? ' · mine ' + e.mines : ''}${e.o < 0 ? ' · neutrale' : ''}</div><div class="cmds">${cmds}</div>`;
  } else {
    const cnt = {}; for (const e of mine) cnt[e.t] = (cnt[e.t] || 0) + 1;
    box.innerHTML = `<div class="ttl">${mine.length} unità</div><div class="dim">${Object.entries(cnt).map(([t, n]) => n + '× ' + esc((UNITS[t] || BUILDINGS[t]).name)).join(', ')}</div><div class="cmds">${unitCmds(mine)}</div>`;
  }
  box.querySelectorAll('[data-c]').forEach(b => b.onclick = () => command(b.dataset.c));
}
function unitCmds(es) {
  const us = es.filter(e => e.k === 'u');
  if (!us.length) return '';
  const dep = us.some(u => u.d.deploy || (u.cargo && u.cargo.length) || u.d.mines);
  return `<button data-c="stop">Stop</button><button data-c="guard">Guardia</button><button data-c="scatter">Sparpaglia</button>${dep ? '<button data-c="deploy">' + (us.some(u => u.d.deploy) ? 'Apri' : us.some(u => u.d.mines) ? 'Posa mina' : 'Scarica') + '</button>' : ''}<button data-c="amove">Avanza attaccando</button>`;
}
function selIds(filter) { return [...ui.sel].map(id => S.g.byId.get(id)).filter(e => e && !e.dead && e.o === S.me && e.k === 'u' && (!filter || filter(e))).map(e => e.id); }
function command(c) {
  const g = S.g;
  if (c === 'amove') { ui.mode = 'amove'; return; }
  if (['stop', 'guard', 'scatter', 'deploy'].includes(c)) { const ids = selIds(); if (ids.length) { S.send({ c, ids }); SFX.play('click'); } return; }
  const b = [...ui.sel].map(id => g.byId.get(id)).find(e => e && e.k === 'b' && e.o === S.me);
  if (!b) return;
  if (c === 'sell') S.send({ c: 'sell', t: b.id });
  if (c === 'repair') S.send({ c: 'repair', t: b.id });
  if (c === 'primary') S.send({ c: 'primary', t: b.id });
  SFX.play('click');
}

/* ---------- comandi sul campo ---------- */
const canvas = $('#game');
// l'oggetto sotto il puntatore: lo cerca la grafica, che sa dove stanno gli sprite sullo schermo
function entityAt(wx, wy) { return Renderer.pick(wx, wy); }
// cosa succede col clic destro in un punto: { c: comando, t: bersaglio, cur: cursore }
function contextAt(wx, wy) {
  const g = S.g, me = S.me;
  const us = [...ui.sel].map(id => g.byId.get(id)).filter(e => e && !e.dead && e.o === me && e.k === 'u');
  const selB = [...ui.sel].map(id => g.byId.get(id)).find(e => e && e.k === 'b' && e.o === me);
  const t = entityAt(wx, wy);
  const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL);
  if (!us.length) {
    if (selB && selB.d.factory && selB.d.factory !== 'struct') return { c: 'rally', cur: 'move' };
    return null;
  }
  if (input.ctrl) return t && t.k ? { c: 'attack', t, f: 1, cur: 'attack' } : { c: 'fire', cur: 'fire' };
  if (t) {
    const enemy = t.o >= 0 && Game.isEnemy(g, me, t.o), neutral = t.o < 0;
    if ((enemy || neutral) && t.k === 'b') {
      if (us.some(u => u.d.eng) && !t.d.wall) return { c: 'enter', t, cur: 'capture', only: u => u.d.eng };
      if (us.some(u => u.d.spy) && enemy) return { c: 'enter', t, cur: 'spy', only: u => u.d.spy };
      if (us.some(u => u.d.c4) && enemy) return { c: 'enter', t, cur: 'c4', only: u => u.d.c4 };
    }
    if (enemy && us.some(u => Game.canHitAny(g, u, t))) return { c: 'attack', t, cur: 'attack' };
    if (t.o === me && t.k === 'u') {
      if (us.length === 1 && us[0] === t) {
        if (t.d.deploy || (t.cargo && t.cargo.length)) return { c: 'deploy', cur: 'deploy', self: 1 };
      }
      if (t.d.cap && us.some(u => u !== t && (u.d.cat === 'inf' || (t.d.carryVeh && u.d.cat === 'veh' && !u.d.cap)))) return { c: 'enter', t, cur: 'enter', only: u => u !== t && (u.d.cat === 'inf' || (t.d.carryVeh && u.d.cat === 'veh')) };
      if (us.some(u => u.d.w.some(w => WEAPONS[w].heal)) && t.d.cat === 'inf' && t.hp < t.mhp) return { c: 'attack', t, cur: 'repair' };
    }
    if (t.o === me && t.k === 'b') {
      if (t.t === 'raffineria' && us.some(u => u.hv)) return { c: 'enter', t, cur: 'enter', only: u => u.hv };
      if (t.d.repair && us.some(u => u.d.cat === 'veh')) return { c: 'enter', t, cur: 'repair', only: u => u.d.cat === 'veh' };
      if (t.d.dock && us.some(u => u.d.cat === 'air')) return { c: 'enter', t, cur: 'enter', only: u => u.d.cat === 'air' };
      if (us.some(u => u.d.eng) && t.hp < t.mhp) return { c: 'enter', t, cur: 'repair', only: u => u.d.eng };
    }
  }
  const k = cy * g.W + cx;
  if (cx >= 0 && cy >= 0 && cx < g.W && cy < g.H && g.ore[k] && Renderer.seen[k] && us.some(u => u.hv)) return { c: 'harvest', cur: 'harvest' };
  if (ui.mode === 'amove' || input.alt) return { c: 'amove', cur: 'amove' };
  return { c: 'move', cur: 'move' };
}
function issue(ctx, wx, wy) {
  const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL), q = input.shift;
  if (ctx.c === 'rally') { const b = [...ui.sel].map(id => S.g.byId.get(id)).find(e => e && e.k === 'b'); S.send({ c: 'rally', t: b.id, x: cx, y: cy }); marker(wx, wy, '#8f8'); return; }
  const ids = selIds(ctx.only);
  if (!ids.length) return;
  switch (ctx.c) {
    case 'attack': S.send({ c: 'attack', ids, t: ctx.t.id, f: ctx.f, q }); marker(wx, wy, '#f55'); break;
    case 'fire': S.send({ c: 'fire', ids, x: cx, y: cy, q }); marker(wx, wy, '#f55'); break;
    case 'enter': S.send({ c: 'enter', ids, t: ctx.t.id, q }); marker(wx, wy, '#6cf'); break;
    case 'deploy': S.send({ c: 'deploy', ids }); break;
    case 'harvest': S.send({ c: 'harvest', ids: selIds(u => u.hv), x: cx, y: cy }); { const rest = selIds(u => !u.hv); if (rest.length) S.send({ c: 'move', ids: rest, x: cx, y: cy, q }); } marker(wx, wy, '#fd6'); break;
    case 'amove': S.send({ c: 'amove', ids, x: cx, y: cy, q }); marker(wx, wy, '#f84'); break;
    default: S.send({ c: 'move', ids, x: cx, y: cy, q }); marker(wx, wy, '#8f8');
  }
  if (tut) tut.moved = true;
  SFX.play('click');
}
function marker(x, y, col) { ui.marker = { x, y, col, t: performance.now() / 1000 }; }
function clickSelect(wx, wy, add, dbl) {
  const t = entityAt(wx, wy);
  if (!add) ui.sel.clear();
  if (!t) return;
  if (dbl && t.k === 'u' && t.o === S.me) {
    const c = Renderer.cam;
    for (const e of S.g.ents) if (!e.dead && e.k === 'u' && e.o === S.me && e.t === t.t && Renderer.onScreen(e.x, e.y, 0)) ui.sel.add(e.id);
    return;
  }
  if (add && ui.sel.has(t.id)) ui.sel.delete(t.id); else ui.sel.add(t.id);
  if (t.o === S.me) SFX.play('click');
}
function boxSelect(b, add) {
  // il riquadro è un rettangolo sullo schermo: si confrontano le posizioni proiettate
  const A = Renderer.toS(b.x0, b.y0), B = Renderer.toS(b.x1, b.y1);
  const x0 = Math.min(A.x, B.x), x1 = Math.max(A.x, B.x), y0 = Math.min(A.y, B.y), y1 = Math.max(A.y, B.y);
  const inBox = e => { const p = Renderer.toS(e.x, e.y, (e.z || 0) + 4); return p.x >= x0 - 3 && p.x <= x1 + 3 && p.y >= y0 - 3 && p.y <= y1 + 3; };
  const found = S.g.ents.filter(e => !e.dead && e.k === 'u' && e.o === S.me && inBox(e));
  // se ci sono unità da combattimento, si lasciano fuori raccoglitori e mezzi da cantiere
  const fight = found.filter(e => !e.hv && !e.d.deploy);
  const pick = fight.length ? fight : found;
  if (!add) ui.sel.clear();
  for (const e of pick) ui.sel.add(e.id);
  if (pick.length) SFX.play('click');
}
function updatePlace(wx, wy) {
  const p = ui.place, d = BUILDINGS[p.t];
  p.x = Math.floor(wx / CELL - d.w / 2 + 0.5); p.y = Math.floor(wy / CELL - d.h / 2 + 0.5);
  p.ok = Game.canPlace(S.g, S.me, p.t, p.x, p.y);
}
function leftAction(wx, wy, e) {
  const g = S.g;
  if (ui.mode === 'place' && ui.place) {
    updatePlace(wx, wy);
    if (ui.place.ok) { S.send({ c: 'place', t: ui.place.t, x: ui.place.x, y: ui.place.y }); ui.mode = null; ui.place = null; }
    else { SFX.play('deny'); SFX.say('placeNo'); }
    return true;
  }
  if (ui.mode === 'sell' || ui.mode === 'repair') {
    const t = entityAt(wx, wy);
    if (t && t.k === 'b' && t.o === S.me) { S.send({ c: ui.mode, t: t.id }); SFX.play(ui.mode === 'sell' ? 'cash' : 'click'); if (!input.shift) setMode(null); }
    else SFX.play('deny');
    return true;
  }
  if (ui.mode === 'sw') {
    S.send({ c: 'sw', s: ui.sw.k, x: Math.floor(wx / CELL), y: Math.floor(wy / CELL), ids: ui.sw.ids }); ui.mode = null; ui.sw = null;
    return true;
  }
  if (ui.mode === 'amove') { issue({ c: 'amove' }, wx, wy); ui.mode = null; return true; }
  return false;
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (!S) return;
  SFX.unlock();
  canvas.setPointerCapture(e.pointerId);
  const w = Renderer.screenToWorld(e.clientX, e.clientY);
  input.ctrl = e.ctrlKey || e.metaKey; input.shift = e.shiftKey; input.alt = e.altKey;
  if (e.pointerType === 'touch') { touchDown(e, w); return; }
  if (e.button === 1) { input.pan = { x: e.clientX, y: e.clientY }; return; }
  if (e.button === 2) { input.rdown = { x: e.clientX, y: e.clientY, moved: false }; return; }
  if (e.button === 0) {
    if (leftAction(w.x, w.y, e)) return;
    input.down = { sx: e.clientX, sy: e.clientY, x: w.x, y: w.y };
  }
});
canvas.addEventListener('pointermove', e => {
  if (!S) return;
  input.mx = e.clientX; input.my = e.clientY; input.inCanvas = true;
  input.ctrl = e.ctrlKey || e.metaKey; input.shift = e.shiftKey; input.alt = e.altKey;
  if (e.pointerType === 'touch') { touchMove(e); return; }
  const z = Renderer.cam.zoom;
  if (input.pan) { Renderer.pan(-(e.clientX - input.pan.x) / z, -(e.clientY - input.pan.y) / z); input.pan = { x: e.clientX, y: e.clientY }; return; }
  if (input.rdown) {
    const dx = e.clientX - input.rdown.x, dy = e.clientY - input.rdown.y;
    if (input.rdown.moved || Math.hypot(dx, dy) > 6) { input.rdown.moved = true; Renderer.pan(-dx / z, -dy / z); input.rdown.x = e.clientX; input.rdown.y = e.clientY; }
    return;
  }
  if (input.down) {
    const w = Renderer.screenToWorld(e.clientX, e.clientY);
    if (ui.box || Math.hypot(e.clientX - input.down.sx, e.clientY - input.down.sy) > 5) ui.box = { x0: input.down.x, y0: input.down.y, x1: w.x, y1: w.y };
  }
});
canvas.addEventListener('pointerup', e => {
  if (!S) return;
  if (e.pointerType === 'touch') { touchUp(e); return; }
  const w = Renderer.screenToWorld(e.clientX, e.clientY);
  if (e.button === 1) { input.pan = null; return; }
  if (e.button === 2) {
    const r = input.rdown; input.rdown = null;
    if (r && !r.moved) {
      if (ui.mode) { setMode(null); ui.place = null; return; }
      const ctx = contextAt(w.x, w.y); if (ctx) issue(ctx, w.x, w.y);
      else ui.sel.clear();
    }
    return;
  }
  if (e.button === 0 && input.down) {
    if (ui.box) { boxSelect(ui.box, e.shiftKey); ui.box = null; }
    else {
      const now = performance.now(), dbl = now - input.lastClick < 320;
      input.lastClick = now;
      clickSelect(w.x, w.y, e.shiftKey, dbl);
    }
    input.down = null;
  }
});
canvas.addEventListener('pointerleave', () => { input.inCanvas = false; });
// tocco interrotto dal sistema (gesto, notifica, dito uscito dallo schermo): il dito non deve restare registrato,
// altrimenti il tocco successivo viene preso per un pizzico
canvas.addEventListener('pointercancel', e => { touches.delete(e.pointerId); if (touches.size < 2) input.pinch = null; input.down = null; input.pan = null; input.rdown = null; ui.box = null; });
canvas.addEventListener('wheel', e => { if (!S) return; e.preventDefault(); prefs.zoom = clamp(prefs.zoom + (e.deltaY < 0 ? 1 : -1), 1, 4); savePrefs(); Renderer.setZoom(prefs.zoom); }, { passive: false });

/* tocco, comandi semplificati:
   - un tocco su una propria unità la seleziona (due tocchi: tutte quelle dello stesso tipo sullo schermo);
   - con unità selezionate, un tocco sul terreno le manda lì, su un nemico lo attacca;
   - un dito che scorre sposta la visuale, due dita fanno lo zoom;
   - dito tenuto fermo un attimo e poi trascinato: riquadro di selezione;
   - la barra in basso mostra solo i comandi utili per ciò che è selezionato */
const touches = new Map();
const LONG_MS = 330;
function touchDown(e, w) {
  const t = { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, w, t: performance.now(), moved: false, box: false };
  touches.set(e.pointerId, t);
  if (touches.size === 1 && !ui.mode) t.timer = setTimeout(() => {
    if (touches.get(e.pointerId) === t && touches.size === 1 && !t.moved && !ui.mode) { t.box = true; ui.box = { x0: t.w.x, y0: t.w.y, x1: t.w.x, y1: t.w.y }; if (navigator.vibrate) navigator.vibrate(12); }
  }, LONG_MS);
  if (touches.size === 2) {
    for (const o of touches.values()) { clearTimeout(o.timer); if (o.box) { o.box = false; ui.box = null; } }
    const [a, b] = [...touches.values()]; input.pinch = { d: Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)), z: prefs.zoom };
  }
}
function touchMove(e) {
  const t = touches.get(e.pointerId); if (!t) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y;
  t.x = e.clientX; t.y = e.clientY;
  if (touches.size >= 2 && input.pinch) {
    const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    // dita molto vicine: il rapporto non vale nulla (con distanza zero lo zoom diventava NaN e il campo restava nero)
    const z = clamp(Math.round(input.pinch.z * Math.max(20, d) / input.pinch.d) || prefs.zoom || 2, 1, 4);
    if (z !== prefs.zoom) { prefs.zoom = z; Renderer.setZoom(z); }
    t.moved = true; return;
  }
  if (t.box) { const w = Renderer.screenToWorld(e.clientX, e.clientY); ui.box = { x0: t.w.x, y0: t.w.y, x1: w.x, y1: w.y }; return; }
  if (Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 10) { t.moved = true; clearTimeout(t.timer); }
  if (!t.moved) return;
  if (ui.mode === 'place' && ui.place) { const w = Renderer.screenToWorld(e.clientX, e.clientY); updatePlace(w.x, w.y); return; }
  const z = Renderer.cam.zoom; Renderer.pan(-dx / z, -dy / z);
}
function touchUp(e) {
  const t = touches.get(e.pointerId); touches.delete(e.pointerId);
  if (touches.size < 2) input.pinch = null;
  if (!t) return;
  clearTimeout(t.timer);
  const w = Renderer.screenToWorld(e.clientX, e.clientY);
  if (t.box) {
    if (ui.box && Math.hypot(e.clientX - t.sx, e.clientY - t.sy) > 12) boxSelect(ui.box, false);
    ui.box = null; return;
  }
  if (t.moved) return;
  // posa: il tocco sposta l'anteprima; si conferma con ✓ (o toccando di nuovo lo stesso punto)
  if (ui.mode === 'place' && ui.place) {
    const px = ui.place.x, py = ui.place.y; updatePlace(w.x, w.y);
    if (ui.place.ok && ui.place.tapped && px === ui.place.x && py === ui.place.y) leftAction(w.x, w.y, e); else ui.place.tapped = true;
    return;
  }
  if (leftAction(w.x, w.y, e)) return;
  // tocco breve: su una propria unità seleziona; altrimenti, con unità selezionate, ordina
  const ent = entityAt(w.x, w.y), now = performance.now();
  const hasUnits = selIds().length > 0;
  if (ent && ent.o === S.me && !(hasUnits && ent.k === 'u' && contextAt(w.x, w.y) && ['enter', 'deploy'].includes(contextAt(w.x, w.y).c))) {
    clickSelect(w.x, w.y, false, now - input.lastClick < 350); input.lastClick = now;
  } else if (hasUnits || [...ui.sel].some(id => { const b = S.g.byId.get(id); return b && b.k === 'b' && b.o === S.me; })) {
    const ctx = contextAt(w.x, w.y); if (ctx) issue(ctx, w.x, w.y); else clickSelect(w.x, w.y, false, false);
  } else clickSelect(w.x, w.y, false, false);
}
// la barra dei comandi a tocco: cambia con la selezione e con la modalità in corso
let touchSig = '';
function myBase() { return S.g.blds.find(b => !b.dead && b.o === S.me && b.t === 'cantiere') || S.g.blds.find(b => !b.dead && b.o === S.me) || S.g.units.find(u => !u.dead && u.o === S.me); }
function updateTouchBar() {
  const bar = $('#touchBar');
  if (!app.touch || !S || S.mode === 'replay') { if (!bar.hidden) bar.hidden = true; return; }
  bar.hidden = false;
  const es = [...ui.sel].map(id => S.g.byId.get(id)).filter(e => e && !e.dead && e.o === S.me);
  const us = es.filter(e => e.k === 'u'), b = es.find(e => e.k === 'b');
  let label = '', btns;
  const M = { place: 'Tocca dove posare l\'edificio', sell: 'Tocca un tuo edificio da vendere', repair: 'Tocca un tuo edificio da riparare', sw: 'Tocca il bersaglio', amove: 'Tocca dove avanzare attaccando' };
  if (ui.mode && M[ui.mode]) {
    label = M[ui.mode];
    btns = ui.mode === 'place' ? [['ok', '✓ Posa', ui.place && ui.place.ok ? 'go' : 'off'], ['esc', '✕ Annulla']] : [['esc', '✕ Annulla']];
  } else if (us.length) {
    const cnt = {}; for (const u of us) cnt[u.t] = (cnt[u.t] || 0) + 1;
    label = us.length === 1 ? UNITS[us[0].t].name : us.length + ' unità';
    btns = [['amove', '⚔ Attacca'], ['stop', '■ Stop']];
    if (us.some(u => u.d.deploy || (u.d.cap && u.cargo && u.cargo.length) || (u.d.mines && u.mines > 0))) btns.push(['deploy', us.some(u => u.d.deploy) ? '⬢ Apri' : us.some(u => u.d.cap) ? '⇩ Scarica' : '✱ Mina']);
    btns.push(['all', 'Tutti'], ['none', '✕']);
  } else if (b) {
    label = b.d.name;
    btns = [['repair1', b.rep ? '🔧 Smetti' : '🔧 Ripara'], ['sell1', '$ Vendi']];
    if (b.d.factory && b.d.factory !== 'struct') btns.push(['primary', '★ Principale']);
    btns.push(['none', '✕']);
  } else btns = [['all', 'Seleziona tutti'], ['base', '⌂ Base']];
  const sig = label + '|' + btns.map(x => x.join(':')).join();
  if (sig === touchSig) return;
  touchSig = sig;
  bar.innerHTML = (label ? `<span class="tb-label glass">${esc(label)}</span>` : '') + btns.map(([k, l, c]) => `<button class="glass ${c || ''}" data-k="${k}">${l}</button>`).join('');
  bar.querySelectorAll('button').forEach(el => el.onclick = () => touchCmd(el.dataset.k));
}
function touchCmd(k) {
  SFX.unlock();
  if (k === 'all') { ui.sel.clear(); for (const e of S.g.ents) if (!e.dead && e.k === 'u' && e.o === S.me && !e.hv && !e.d.deploy) ui.sel.add(e.id); if (!ui.sel.size) toast('Non hai ancora unità da combattimento'); }
  else if (k === 'none') ui.sel.clear();
  else if (k === 'base') { const e = myBase(); if (e) Renderer.centerOn(e.x, e.y); }
  else if (k === 'esc') { if (ui.mode === 'sell' || ui.mode === 'repair') setMode(null); else { ui.mode = null; ui.place = null; ui.sw = null; } }
  else if (k === 'ok') { if (ui.place && ui.place.ok) { const d = BUILDINGS[ui.place.t]; leftAction((ui.place.x + d.w / 2) * CELL, (ui.place.y + d.h / 2) * CELL); } else { SFX.play('deny'); toast('Lì non si può costruire: tocca un punto vicino alla base'); } }
  else if (k === 'amove') ui.mode = ui.mode === 'amove' ? null : 'amove';
  else if (k === 'sell1' || k === 'repair1') command(k === 'sell1' ? 'sell' : 'repair');
  else command(k);
  SFX.play('click');
  touchSig = ''; updateTouchBar();
}
// posa a tocco: l'anteprima parte dal centro della zona di gioco visibile
function placeStartTouch() {
  if (!app.touch || !ui.place) return;
  const r = canvas.getBoundingClientRect(), side = $('#side').getBoundingClientRect(), portrait = document.body.classList.contains('portrait');
  const cx = portrait ? r.width / 2 : (r.width - (prefs.side ? side.width + 8 : 0)) / 2, cy = portrait ? (r.height - (prefs.side ? side.height : 0)) / 2 : r.height / 2;
  const w = Renderer.screenToWorld(cx, cy); updatePlace(w.x, w.y);
  // se il centro non va bene cerca il punto valido più vicino (a spirale)
  if (!ui.place.ok) { const x0 = ui.place.x, y0 = ui.place.y, d = BUILDINGS[ui.place.t];
    outer: for (let r2 = 1; r2 < 10; r2++) for (let dy = -r2; dy <= r2; dy++) for (let dx = -r2; dx <= r2; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r2) continue;
      if (Game.canPlace(S.g, S.me, ui.place.t, x0 + dx, y0 + dy)) { updatePlace((x0 + dx + d.w / 2) * CELL, (y0 + dy + d.h / 2) * CELL); break outer; }
    } }
}
function setTouch(on) {
  app.touch = on; document.body.classList.toggle('touch', on);
  const port = () => document.body.classList.toggle('portrait', on && window.innerHeight > window.innerWidth && window.innerWidth < 700);
  port(); if (!setTouch.bound) { setTouch.bound = true; window.addEventListener('resize', port); }
}

// minimappa: clic = sposta la visuale (clic destro = ordine)
const mini = $('#mini');
function miniPos(e) { const r = mini.getBoundingClientRect(); return Renderer.miniToWorld((e.clientX - r.left) * mini.width / r.width, (e.clientY - r.top) * mini.height / r.height); }
mini.addEventListener('contextmenu', e => e.preventDefault());
mini.addEventListener('pointerdown', e => {
  if (!S) return;
  const w = miniPos(e);
  if (e.button === 2) { const ctx = contextAt(w.x, w.y); if (ctx && ctx.c !== 'attack') issue({ c: ctx.c === 'harvest' ? 'harvest' : ctx.c === 'rally' ? 'rally' : 'move' }, w.x, w.y); return; }
  if (ui.mode === 'sw') { leftAction(w.x, w.y, e); return; }
  Renderer.centerOn(w.x, w.y); input.miniDrag = true; mini.setPointerCapture(e.pointerId);
});
mini.addEventListener('pointermove', e => { if (input.miniDrag) { const w = miniPos(e); Renderer.centerOn(w.x, w.y); } });
mini.addEventListener('pointerup', () => { input.miniDrag = false; });
mini.addEventListener('pointercancel', () => { input.miniDrag = false; });

/* ---------- tastiera ---------- */
window.addEventListener('keydown', e => {
  SFX.unlock();
  if (!S) return;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    if (e.key === 'Escape' && document.activeElement.id === 'chatIn') { $('#chatBox').hidden = true; document.activeElement.blur(); }
    return;
  }
  if (document.querySelector('.scrim')) { if (e.key === 'Escape') { const s = document.querySelectorAll('.scrim'); s[s.length - 1].click(); } return; }
  input.keys.add(e.key);
  input.ctrl = e.ctrlKey || e.metaKey; input.shift = e.shiftKey;
  const k = e.key.toLowerCase();
  if (e.key === 'Escape') { if (ui.mode) { setMode(null); ui.place = null; ui.sw = null; } else pauseMenu(); return; }
  if (e.key === 'Enter') { if (S.mode === 'online') { $('#chatBox').hidden = false; $('#chatIn').focus(); } e.preventDefault(); return; }
  if (/^[1-9]$/.test(e.key)) {
    const n = +e.key;
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); ui.groups[n] = [...ui.sel].filter(id => { const x = S.g.byId.get(id); return x && x.o === S.me && x.k === 'u'; }); refreshGroups(); toast('Gruppo ' + n + ' creato', 1.2); return; }
    const ids = (ui.groups[n] || []).filter(id => { const x = S.g.byId.get(id); return x && !x.dead; });
    if (!ids.length) return;
    if (!e.shiftKey) ui.sel.clear();
    for (const id of ids) ui.sel.add(id);
    const now = performance.now();
    if (input.lastGroup.n === n && now - input.lastGroup.t < 400) { const u = S.g.byId.get(ids[0]); Renderer.centerOn(u.x, u.y); }
    input.lastGroup = { n, t: now };
    return;
  }
  switch (k) {
    case 's': command('stop'); break;
    case 'g': command('guard'); break;
    case 'x': command('scatter'); break;
    case 'd': command('deploy'); break;
    case 'a': if (selIds().length) ui.mode = 'amove'; break;
    case 'v': setMode(ui.mode === 'sell' ? null : 'sell'); break;
    case 'r': setMode(ui.mode === 'repair' ? null : 'repair'); break;
    case 'h': { const y = S.g.blds.find(b => b.o === S.me && b.t === 'cantiere') || S.g.ents.find(x => x.o === S.me); if (y) Renderer.centerOn(y.x, y.y); break; }
    case ' ': if (input.alert) Renderer.centerOn(input.alert.x, input.alert.y); e.preventDefault(); break;
    case 'q': case 'e': {
      const p = myPlayer(); if (!p) break;
      const av = TABS.filter(t => buildable(p, t.id).length).map(t => t.id);
      const i = av.indexOf(curTab); curTab = av[(i + (k === 'e' ? 1 : av.length - 1)) % av.length] || curTab; sideCache = ''; SFX.play('tab'); break;
    }
    case '+': case '=': prefs.zoom = Math.min(4, prefs.zoom + 1); Renderer.setZoom(prefs.zoom); savePrefs(); break;
    case '-': prefs.zoom = Math.max(1, prefs.zoom - 1); Renderer.setZoom(prefs.zoom); savePrefs(); break;
    case 'p': if (S.mode !== 'online') S.paused = !S.paused; break;
  }
});
window.addEventListener('keyup', e => { input.keys.delete(e.key); input.ctrl = e.ctrlKey || e.metaKey; input.shift = e.shiftKey; });
window.addEventListener('blur', () => { input.keys.clear(); });
function refreshGroups() { ui.groupOf = {}; for (const n in ui.groups) for (const id of ui.groups[n]) ui.groupOf[id] = n; }
$('#chatIn').addEventListener('keydown', e => {
  if (e.key === 'Enter') {
    const v = e.target.value.trim(); if (v) Net.send({ t: 'chat', m: v, team: $('#chatTo').value === 'team' });
    e.target.value = ''; $('#chatBox').hidden = true; e.target.blur();
  }
});

/* ---------- ciclo principale ---------- */
let lastT = performance.now();
function frame(now) {
  requestAnimationFrame(frame);   // prima di tutto: un errore in un fotogramma non deve fermare il gioco
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  try {
    if (S) {
      S.update(dt * 1000);
      if (app.game) gameFrame(dt);
      else demoFrame(dt);
      Renderer.frame(S.alpha, dt);
    }
    SFX.music(app.game ? 'battle' : 'menu');
  } catch (e) { if (!frame.err) { frame.err = 1; console.error(e); setTimeout(() => { frame.err = 0; }, 5000); } }
}
function gameFrame(dt) {
  const g = S.g;
  // scorrimento: frecce e bordi dello schermo
  const sp = 520 * prefs.scroll * dt / Renderer.cam.zoom * 2;
  let dx = 0, dy = 0;
  if (input.keys.has('ArrowLeft')) dx -= sp; if (input.keys.has('ArrowRight')) dx += sp;
  if (input.keys.has('ArrowUp')) dy -= sp; if (input.keys.has('ArrowDown')) dy += sp;
  if (prefs.edge && input.inCanvas && !app.touch && document.hasFocus() && !document.querySelector('.scrim')) {
    const m = 6, W = window.innerWidth, H = window.innerHeight;
    if (input.mx < m) dx -= sp; if (input.mx > W - m) dx += sp; if (input.my < m) dy -= sp; if (input.my > H - m) dy += sp;
  }
  if (dx || dy) Renderer.pan(dx, dy);
  // cursore e anteprima
  const w = Renderer.screenToWorld(input.mx, input.my);
  ui.cursorPos = w;
  if (ui.mode === 'place' && ui.place && !app.touch) updatePlace(w.x, w.y);
  if (ui.mode === 'place' && myPlayer() && myPlayer().ready !== (ui.place && ui.place.t)) { ui.mode = null; ui.place = null; }
  if (input.inCanvas && !input.pan && !(input.rdown && input.rdown.moved) && !app.touch) {
    const h = entityAt(w.x, w.y); ui.hover = h ? h.id : 0;
    if (ui.mode === 'sell' || ui.mode === 'repair') ui.cursor = h && h.k === 'b' && h.o === S.me ? ui.mode : 'no';
    else if (ui.mode === 'sw') ui.cursor = 'attack';
    else if (ui.mode === 'amove') ui.cursor = 'amove';
    else if (ui.mode === 'place') ui.cursor = null;
    else { const c = contextAt(w.x, w.y); ui.cursor = c && !(h && h.o === S.me && c.c === 'move') ? c.cur : null; }
  } else ui.cursor = null;
  // interfaccia
  $('#clock').textContent = fmtTime(g.tick);
  if (S.mode === 'online') { $('#netInfo').textContent = S.paused ? 'In pausa' : S.waiting ? 'Attendo la rete…' : ''; }
  else if (S.mode === 'replay') $('#netInfo').textContent = 'Replay';
  else $('#netInfo').textContent = S.paused ? 'In pausa' : '';
  $('#waitBox').hidden = !(S.ffTo || (S.mode === 'online' && S.waiting && g.tick > 0));
  $('#waitText').textContent = S.ffTo ? 'Recupero della partita… ' + Math.floor(g.tick / S.ffTo * 100) + '%' : 'In attesa degli altri giocatori…';
  updateSide();
  updateInfo();
  const now = performance.now();
  if (now - lastMini > 200) {
    lastMini = now;
    const p = myPlayer();
    const on = S.mode === 'replay' || !p || p.radar || p.defeated;
    $('#miniOff').hidden = on;
    Renderer.minimap(mini, on);
  }
  if (g.over && !S.overSeen) S.overSeen = true;
  tutTick();
  updateTouchBar();
}

/* ---------------- tutorial: partita guidata ----------------
   Una schermaglia contro una CPU facile; un riquadro in alto spiega un passo alla volta e passa al successivo da solo
   quando il giocatore ha fatto quello che serve (si controlla lo stato della partita, niente comandi finti). */
const TOUCH = () => app.touch;
const own = (t) => S.g.units.filter(u => !u.dead && u.o === S.me && (typeof t === 'function' ? t(u) : u.t === t));
const hasB = t => (myPlayer().cnt[t] || 0) > 0;
const inQueue = t => myPlayer().q.struct.some(x => x.t === t) || hasB(t);
const TUT = [
  { t: 'Benvenuto, comandante!', d: () => `Lo scopo è distruggere tutti gli edifici e le unità del nemico. Ti guido io nelle prime mosse.<br>
      ${TOUCH() ? 'Trascina con un dito per spostare la visuale, avvicina o allarga due dita per lo zoom.' : 'Sposta la visuale con le frecce, portando il mouse ai bordi o trascinando col tasto destro; la rotella cambia lo zoom.'}`, next: true },
  { t: 'Il mezzo da cantiere', d: () => `È il camion grande al centro della tua base: da lì nasce tutto. ${TOUCH() ? 'Toccalo' : 'Cliccalo'} per selezionarlo.`,
    start: () => { const m = own('mcv')[0]; if (m) Renderer.centerOn(m.x, m.y); }, done: () => [...ui.sel].some(id => { const e = S.g.byId.get(id); return e && e.t === 'mcv'; }) || hasB('cantiere') },
  { t: 'Apri il cantiere', d: () => TOUCH() ? 'Tocca il pulsante <b>⬢ Apri</b> in basso: il camion si trasforma nel cantiere.' : 'Premi <b>D</b> (oppure fai doppio clic sul camion): si trasforma nel cantiere.',
    hl: () => TOUCH() ? '#touchBar [data-k=deploy]' : null, done: () => hasB('cantiere') },
  { t: 'L\'energia', d: () => 'Ogni edificio consuma energia. Nella barra a destra, scheda <b>Edifici</b>, tocca <b>Centrale elettrica</b>: la costruzione parte e scala i crediti.',
    hl: () => '.bb[data-t=centrale]', done: () => inQueue('centrale') },
  { t: 'Posa l\'edificio', d: () => `Quando sul pulsante compare <b>PRONTO</b>, ${TOUCH() ? 'toccalo: compare l\'edificio sul terreno. Tocca o trascina per spostarlo, poi premi <b>✓ Posa</b> in basso' : 'cliccalo e poi clicca sul terreno vicino al cantiere'}. Il riquadro verde indica che lì si può costruire.`,
    hl: () => TOUCH() && ui.mode === 'place' ? '#touchBar [data-k=ok]' : '.bb[data-t=centrale]', done: () => hasB('centrale') },
  { t: 'I soldi', d: () => 'Costruisci una <b>Raffineria</b> e posala vicino al cantiere. Arriva con un <b>raccoglitore</b>, che va da solo a prendere il minerale dorato e lo trasforma in crediti.',
    hl: () => '.bb[data-t=raffineria]', done: () => hasB('raffineria') },
  { t: 'La caserma', d: () => 'Ora costruisci e posa una <b>Caserma</b>: serve per addestrare la fanteria.', hl: () => '.bb[data-t=caserma]', done: () => hasB('caserma') },
  { t: 'I primi soldati', d: () => `Apri la scheda <b>Fanteria</b> e addestra <b>3 fanti</b>: ogni ${TOUCH() ? 'tocco' : 'clic'} ne mette uno in coda${TOUCH() ? '' : ' (Maiusc + clic ne mette 5)'}. Escono dalla caserma da soli.`,
    hl: () => document.querySelector('.bb[data-t=fante]') ? '.bb[data-t=fante]' : '#tabs [data-tab=inf]', done: () => own('fante').length >= 3 },
  { t: 'Seleziona la squadra', d: () => TOUCH() ? '<b>Tieni il dito fermo</b> un attimo vicino ai fanti e poi trascinalo: disegni un rettangolo che li seleziona. Oppure tocca <b>Seleziona tutti</b> in basso per prendere l\'intero esercito.'
      : 'Trascina un rettangolo col tasto sinistro intorno ai fanti. Il doppio clic su un soldato seleziona tutti quelli dello stesso tipo sullo schermo.',
    start: () => { const f = own('fante')[0]; if (f) Renderer.centerOn(f.x, f.y); }, hl: () => TOUCH() ? '#touchBar [data-k=all]' : null,
    done: () => [...ui.sel].filter(id => { const e = S.g.byId.get(id); return e && e.o === S.me && e.k === 'u' && e.d.cat === 'inf'; }).length >= 2 },
  { t: 'Muoviti', start: () => { tut.moved = false; }, d: () => `${TOUCH() ? 'Tocca' : 'Clicca col tasto destro'} un punto del terreno: i soldati ci vanno. ${TOUCH() ? 'Toccando' : 'Cliccando col destro su'} un nemico lo attaccano.`, done: () => tut.moved },
  { t: 'I carri armati', d: () => 'Costruisci un\'<b>Officina mezzi</b> e posala: produce i veicoli.', hl: () => '.bb[data-t=officina]', done: () => hasB('officina') },
  { t: 'Il primo carro', d: () => 'Nella scheda <b>Veicoli</b> costruisci un <b>Carro leggero</b>.', hl: () => document.querySelector('.bb[data-t=carroLeggero]') ? '.bb[data-t=carroLeggero]' : '#tabs [data-tab=veh]',
    done: () => own(u => u.d.cat === 'veh' && !u.d.harv && u.t !== 'mcv').length >= 1 },
  { t: 'Energia scarsa', d: () => 'Guarda la barra <b>Energia</b> sotto i crediti: se il consumo supera la produzione tutto va più piano e le difese si spengono. Costruisci un\'altra <b>Centrale elettrica</b>.',
    hl: () => '.bb[data-t=centrale]', start: () => { tut.c0 = myPlayer().cnt.centrale || 0; }, done: () => (myPlayer().cnt.centrale || 0) > tut.c0 },
  { t: 'Il radar', d: () => `Costruisci un <b>Radar</b>: accende la minimappa in alto a destra. ${TOUCH() ? 'Toccandola' : 'Cliccandola'} sposti subito la visuale in quel punto.`,
    hl: () => '.bb[data-t=radar]', done: () => hasB('radar') },
  { t: 'All\'attacco!', d: () => `La base nemica è lontana, nel buio: mandaci un esploratore o un soldato per scoprirla. Quando l'esercito è pronto, selezionalo e usa ${TOUCH() ? '<b>⚔ Attacca</b> e poi tocca il punto da raggiungere' : '<b>A</b> e poi clic'}: i soldati avanzano combattendo contro tutto ciò che incontrano.<br>
      Altri consigli: ${TOUCH() ? '<b>⌂ Base</b> riporta la visuale alla base; toccando un tuo edificio compaiono <b>Ripara</b> e <b>Vendi</b>' : '<b>Ctrl + 1…9</b> crea un gruppo e <b>1…9</b> lo richiama; <b>Ripara</b> e <b>Vendi</b> sono nella barra'}; le casse sparse contengono sorprese. Buona fortuna!`, next: 'Fine', last: true },
];
let tut = null;
function askTutorial(cont) {
  prefs.tutAsked = true; savePrefs();
  const d = dialog(`<h2>È la tua prima partita</h2><p>Vuoi fare il tutorial? È una partita guidata contro una CPU facile che spiega le prime mosse: aprire il cantiere, costruire, fare soldi, addestrare l'esercito e attaccare.</p>
    <div class="actions"><button class="btn pill suggested" data-ok>Sì, fammi vedere</button><button class="btn pill" data-no>No, gioco subito</button></div>`, { modal: true });
  d.el.querySelector('[data-ok]').onclick = () => { d.close(); startTutorial(); };
  d.el.querySelector('[data-no]').onclick = () => { d.close(); cont(); };
}
function startTutorial() {
  const setup = { seed: 20261210, map: { type: 'pianura', size: 'piccola', theme: 'temperato', players: 2 },
    players: [{ name: app.user ? app.user.username : prefs.name, faction: 'C', color: 0, team: 0, ai: null }, { name: 'CPU facile', faction: 'D', color: 1, team: 0, ai: 'facile' }],
    opts: { credits: 10000, units: 'mcv', crates: true, sw: false, fog: true } };
  startGame({ mode: 'local', setup, me: 0, speed: 1, tutorial: true });
  tut = { i: -1, moved: false };
  tutGo(0);
}
function tutGo(i) {
  tut.i = i; const s = TUT[i];
  if (!s) return tutEnd();
  if (s.start) s.start();
  const el = $('#tut'); el.hidden = false;
  el.innerHTML = `<div class="tut-h"><span>Tutorial · ${i + 1} di ${TUT.length}</span><button class="btn flat small" data-skip>${s.last ? 'Chiudi' : 'Salta'}</button></div>
    <b class="tut-t">${s.t}</b><div class="tut-d">${s.d()}</div>${s.next ? `<div class="tut-a"><button class="btn pill suggested small" data-next>${s.next === true ? 'Avanti' : s.next}</button></div>` : ''}
    <div class="tut-p"><i style="width:${i / (TUT.length - 1) * 100}%"></i></div>`;
  el.querySelector('[data-skip]').onclick = () => s.last ? tutEnd() : confirmBox('Saltare il tutorial?', 'La partita continua normalmente. Potrai rifarlo dal menù principale.', 'Salta', tutEnd);
  const nx = el.querySelector('[data-next]'); if (nx) nx.onclick = () => tutGo(i + 1);
  SFX.play('click');
}
function tutEnd() { tut = null; $('#tut').hidden = true; document.querySelectorAll('.tut-hl').forEach(e => e.classList.remove('tut-hl')); }
function tutTick() {
  if (!tut || !S || !app.game || !app.game.opt.tutorial) { if (tut && !app.game) tutEnd(); return; }
  const s = TUT[tut.i];
  // evidenzia il pulsante giusto
  const sel = s.hl && s.hl();
  document.querySelectorAll('.tut-hl').forEach(e => { if (!sel || !e.matches(sel)) e.classList.remove('tut-hl'); });
  if (sel) { const e = document.querySelector(sel); if (e) e.classList.add('tut-hl'); else if (/data-t=/.test(sel)) { const tab = document.querySelector('#tabs [data-tab=struct]'); if (tab && !tab.classList.contains('on')) tab.classList.add('tut-hl'); } }
  if (s.done && s.done()) { SFX.play('crate'); tutGo(tut.i + 1); }
}

/* ---------- battaglia dimostrativa sotto i menù ---------- */
let demoCam = { t: 0, x: 0, y: 0 };
function startDemo() {
  if (S && app.game) return;
  const setup = { seed: (Math.random() * 1e9) | 0, map: { type: ['pianura', 'lago', 'fiume'][Math.floor(Math.random() * 3)], size: 'piccola', theme: ['temperato', 'deserto', 'inverno'][Math.floor(Math.random() * 3)], players: 2 },
    players: [{ name: 'A', faction: 'C', color: Math.floor(Math.random() * 4) * 2, ai: 'brutale' }, { name: 'B', faction: 'D', color: 1 + Math.floor(Math.random() * 4) * 2, ai: 'brutale' }], opts: { credits: 10000, units: 'army', sw: true, crates: false } };
  S = Net.Session({ mode: 'local', setup, me: -1, speed: 1 });
  S.onEvents = (evs) => Renderer.consume(evs);
  // la battaglia parte già avviata
  for (let i = 0; i < 15 * 60 * 3; i++) { Game.step(S.g); S.g.ev.length = 0; }
  Renderer.setGame(S.g, -1, { reveal: true });
  Renderer.setZoom(2);
  demoCam = { t: 0, x: Renderer.cam.x, y: Renderer.cam.y };
}
function stopDemo() { if (S && !app.game) S = null; }
function demoFrame(dt) {
  const g = S.g;
  demoCam.t -= dt;
  if (demoCam.t <= 0) {
    // inquadra dove c'è azione
    const fighters = g.units.filter(u => u.tgt || (u.ord && u.ord.am));
    const pick = fighters.length ? fighters[Math.floor(Math.random() * fighters.length)] : g.ents[Math.floor(Math.random() * g.ents.length)];
    if (pick) { const p = Renderer.toS(pick.x, pick.y); demoCam.x = p.x - Renderer.cam.w / 2; demoCam.y = p.y - Renderer.cam.h / 2; }
    demoCam.t = 7;
  }
  Renderer.cam.x += (demoCam.x - Renderer.cam.x) * dt * 0.6; Renderer.cam.y += (demoCam.y - Renderer.cam.y) * dt * 0.6;
  if (g.over || g.tick > 15 * 60 * 25) startDemo();
}

/* ---------- avvio ---------- */
window.addEventListener('resize', () => Renderer.resize());
['pointerup', 'touchend', 'click', 'keydown'].forEach(ev => window.addEventListener(ev, () => { if (SFX.state() !== 'running') SFX.unlock(); }, { passive: true }));
document.addEventListener('visibilitychange', () => { if (document.hidden && S && S.mode === 'local' && app.game && !document.querySelector('.scrim')) pauseMenu(); });
window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !app.touch) setTouch(true); }, { capture: true });
if (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && window.matchMedia('(hover: none)').matches) setTouch(true);

async function boot() {
  Renderer.init(canvas);
  applyPrefs();
  startDemo();
  requestAnimationFrame(frame);
  if (!IS_FILE) {
    try { app.config = await api('config'); app.server = true; const me = await api('me'); app.user = me.user; } catch (e) { app.server = false; }
  }
  if (app.user) Net.connect();
  home();
  if (app.user) afterLogin();
  else if (new URLSearchParams(location.search).get('partita') && app.server) { toast('Accedi per entrare nella partita a cui sei stato invitato', 4); go('auth', 'login'); }
  if ('serviceWorker' in navigator && !IS_FILE && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
