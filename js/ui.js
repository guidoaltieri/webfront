'use strict';
/* WebFrontline – interfaccia: menù in stile Adwaita (vetro sopra una battaglia dimostrativa), schermaglia contro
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
const app = { user: null, server: false, config: null, stack: [], game: null, demo: null, room: null, rooms: [], netErr: '', touch: false, menuOpen: 'play',
  players: null, playersErr: '', online: 0, invites: [], shown: new Set(), ranking: null, rankErr: '', rankOpen: null, q: '' };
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
const AI_DESC = { facile: 'Per imparare: il primo attacco arriva dopo circa 12 minuti, con pochi soldati alla volta. La CPU tiene un esercito piccolo e non usa aerei né superarmi.',
  normale: 'Una partita equilibrata: primo attacco dopo circa 7 minuti, ondate medie.',
  difficile: 'La CPU costruisce in fretta, difende bene la base e attacca presto con ondate grandi.',
  brutale: 'Per esperti: attacchi dopo 3 minuti, ondate enormi e la CPU ricava il 25% in più dal minerale.' };
const sel = (name, opts, val, attrs = '') => `<select class="dropdown small" data-f="${name}" ${attrs}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

/* ---------------- titolo in pixel art ---------------- */
function drawTitle(cv) {
  const G = { W: ['10001', '10001', '10101', '10101', '11011', '10001'], E: ['1111', '1000', '1110', '1000', '1000', '1111'], B: ['1110', '1001', '1110', '1001', '1001', '1110'],
    F: ['1111', '1000', '1110', '1000', '1000', '1000'], R: ['1110', '1001', '1001', '1110', '1010', '1001'], O: ['0110', '1001', '1001', '1001', '1001', '0110'],
    N: ['1001', '1101', '1101', '1011', '1011', '1001'], T: ['11111', '00100', '00100', '00100', '00100', '00100'],
    C: ['0111', '1000', '1000', '1000', '1000', '0111'], Q: ['0110', '1001', '1001', '1001', '1010', '0101'], U: ['1001', '1001', '1001', '1001', '1001', '0110'],
    L: ['1000', '1000', '1000', '1000', '1000', '1111'], I: ['111', '010', '010', '010', '010', '111'],
    S: ['0111', '1000', '0110', '0001', '0001', '1110'] };
  const word = 'WEBFRONTLINE', P = 6;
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
  const out = sc(top.arg);
  $('#hbEnd').innerHTML = out.end || '';
  $('#subtitle').textContent = out.sub || '';
  $('#title').textContent = out.title || 'WebFrontline';
  $('#view').innerHTML = `<div class="clamp ${out.wide ? 'wide' : ''} ${out.narrow ? 'narrow' : ''}">${out.html}</div>`;
  if (out.bind) out.bind($('#view'));
  $('#view').scrollTop = 0;
  if (app.lobbyOn !== (top.name === 'online')) { app.lobbyOn = top.name === 'online'; if (app.server && app.user) Net.send({ t: 'lobby', v: app.lobbyOn }); }
}
$('#backBtn').onclick = back;
const topScreen = () => (app.stack[app.stack.length - 1] || {}).name;
function rerender() { const v = $('#view'), y = v.scrollTop; render(); v.scrollTop = y; }

/* ---------------- righe, voci che si aprono, icone (come in WebSoccer) ---------------- */
const ICON = {
  person: '<svg viewBox="0 0 16 16"><circle cx="8" cy="5" r="2.6"/><path d="M3 14c0-2.8 2.2-4.6 5-4.6s5 1.8 5 4.6"/></svg>',
  people: '<svg viewBox="0 0 16 16"><circle cx="5.5" cy="5.5" r="2.2"/><circle cx="11" cy="5" r="2"/><path d="M1.5 13.5c0-2.4 1.8-4 4-4s4 1.6 4 4M10 9.2c2.3-.3 4.5 1.1 4.5 3.8"/></svg>',
  tv: '<svg viewBox="0 0 16 16"><rect x="1.5" y="3" width="13" height="8.5" rx="1.5"/><path d="M5.5 14h5M8 11.5V14"/></svg>',
  keys: '<svg viewBox="0 0 16 16"><rect x="1" y="4" width="14" height="8.5" rx="1.5"/><path d="M4 7h.01M6.5 7h.01M9 7h.01M11.5 7h.01M5 9.8h6"/></svg>',
  gear: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/></svg>',
  chev: '<svg viewBox="0 0 16 16" class="chev"><path d="M6 3l5 5-5 5"/></svg>',
  trophy: '<svg viewBox="0 0 16 16"><path d="M4.5 2h7v4a3.5 3.5 0 0 1-7 0zM4.5 3.5H2v1a2.5 2.5 0 0 0 2.6 2.5M11.5 3.5H14v1a2.5 2.5 0 0 1-2.6 2.5M8 9.5V12M5 14h6M6 12h4"/></svg>',
  edit: '<svg viewBox="0 0 16 16"><path d="M10.5 2.5l3 3L6 13H3v-3z M9 4l3 3"/></svg>',
  globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c2 2 2 10.4 0 12.4M8 1.8c-2 2-2 10.4 0 12.4"/></svg>',
  login: '<svg viewBox="0 0 16 16"><path d="M9.5 2.5h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3M6.5 5 9.5 8l-3 3M9.5 8H2"/></svg>',
  logout: '<svg viewBox="0 0 16 16"><path d="M6.5 2.5h-3a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3M10.5 5l3 3-3 3M13.5 8H6"/></svg>',
  userplus: '<svg viewBox="0 0 16 16"><circle cx="6.5" cy="5" r="2.6"/><path d="M1.5 14c0-2.8 2.2-4.6 5-4.6 1.4 0 2.6.4 3.5 1.2M12.5 9v5M10 11.5h5"/></svg>',
  star: '<svg viewBox="0 0 16 16"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/></svg>',
  medal: '<svg viewBox="0 0 16 16"><path d="M5 1.5l2 4M11 1.5l-2 4"/><circle cx="8" cy="10" r="4.2"/><path d="M8 8v4"/></svg>',
  play: '<svg viewBox="0 0 16 16"><path d="M4.5 2.8v10.4L13 8z"/></svg>',
  swords: '<svg viewBox="0 0 16 16"><path d="M2.5 2.5l8 8M10 13l3-3M11.5 11.5l2 2M13.5 2.5l-8 8M6 13l-3-3M4.5 11.5l-2 2"/></svg>',
  cap: '<svg viewBox="0 0 16 16"><path d="M1.5 6.5 8 3.5l6.5 3L8 9.5zM4 8v3c1 1.2 2.4 1.8 4 1.8s3-.6 4-1.8V8M14.5 6.5v4"/></svg>',
  help: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.3"/><path d="M6.1 6.2c0-1.1.9-1.9 1.9-1.9s1.9.8 1.9 1.8c0 1.5-1.9 1.6-1.9 3"/><circle cx="8" cy="11.6" r=".35" fill="currentColor"/></svg>',
  book: '<svg viewBox="0 0 16 16"><path d="M8 4c-1.4-1-3.4-1.3-5.5-1v9.5c2.1-.3 4.1 0 5.5 1 1.4-1 3.4-1.3 5.5-1V3C11.400 2.700 9.400 3 8 4zM8 4v9.500"/></svg>',
  heart: '<svg viewBox="0 0 16 16"><path d="M8 13.6S2 9.9 2 6c0-1.9 1.4-3.2 3-3.2 1.2 0 2.3.7 3 1.8.7-1.1 1.8-1.8 3-1.8 1.6 0 3 1.3 3 3.2 0 3.9-6 7.6-6 7.6z"/></svg>',
  lock: '<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>',
};
function row({ icon, accent, tint, title, sub, act, suffix }) {
  return `<button class="row activatable" data-act="${act}">` +
    (icon ? `<span class="row-icon${accent ? ' accent' : ''}${tint ? ' tint tint-' + tint : ''}">${icon}</span>` : '') +
    `<span class="row-text"><span class="row-title">${title}</span>${sub ? `<div class="row-sub">${sub}</div>` : ''}</span>` +
    `<span class="suffix">${suffix || ICON.chev}</span></button>`;
}
// voce del menù che si apre: titolo con freccia, sottovoci rientrate sotto. Una sola aperta alla volta
function expander(id, head, body) {
  const open = app.menuOpen === id;
  return `<div class="exp${open ? ' open' : ''}" data-exp="${id}">
    <button class="row activatable exp-head" aria-expanded="${open}">` +
    `<span class="row-icon${head.accent ? ' accent' : ''}${head.tint ? ' tint tint-' + head.tint : ''}">${head.icon}</span>` +
    `<span class="row-text"><span class="row-title">${head.title}</span>${head.sub ? `<div class="row-sub">${head.sub}</div>` : ''}</span>` +
    `<span class="suffix">${head.suffix || ''}<svg viewBox="0 0 16 16" class="chev exp-chev"><path d="M6 3l5 5-5 5"/></svg></span></button>
    <div class="exp-body"><div class="exp-inner">${body}</div></div></div>`;
}
function bindExpanders(root) {
  root.querySelectorAll('.exp').forEach(el => el.querySelector('.exp-head').addEventListener('click', () => {
    const open = !el.classList.contains('open');
    root.querySelectorAll('.exp.open').forEach(o => { o.classList.remove('open'); o.querySelector('.exp-head').setAttribute('aria-expanded', 'false'); });
    el.classList.toggle('open', open); el.querySelector('.exp-head').setAttribute('aria-expanded', String(open));
    app.menuOpen = open ? el.dataset.exp : null;
    if (open) setTimeout(() => { const r = el.getBoundingClientRect(), V = $('#view'), vr = V.getBoundingClientRect(); if (r.bottom > vr.bottom) V.scrollBy({ top: Math.min(r.bottom - vr.bottom + 12, r.top - vr.top - 8), behavior: 'smooth' }); }, 230);
  }));
}

/* ---------------- avatar ---------------- */
// avatar mostrato: quello scelto (anche da ospite), poi quello del profilo, altrimenti uno fisso legato al nome
function myAvatar() {
  if (app.user && Avatars.valid(app.user.avatar)) return app.user.avatar;
  if (Avatars.valid(prefs.avatar)) return prefs.avatar;
  return Avatars.defaultFor(app.user ? app.user.username : 'ospite');
}
const avatarOf = (id, name) => (Avatars.valid(id) ? id : Avatars.defaultFor(name));
const avImg = (id, cls = 'av-sm') => Avatars.svg(id, 'avatar ' + cls);
function chooseAvatar(id) {
  if (!Avatars.valid(id)) return;
  prefs.avatar = id; savePrefs();
  if (app.user) { app.user.avatar = id; api('profile', { avatar: id }).catch(() => {}); }
}
screens.avatar = arg => ({
  title: 'Il tuo avatar', sub: app.user ? app.user.username : 'Ospite',
  html: (() => { const cur = myAvatar(); return `<div class="av-hero">${avImg(cur, 'av-xl')}<div><div class="av-name">${esc(Avatars.byId(cur).name)}</div>
      <div class="dim">${app.user ? 'Lo vedono anche gli altri giocatori nelle stanze, nell’elenco e in classifica.' : 'Accedendo con un account lo vedranno anche gli altri giocatori.'}</div></div></div>
    ${arg && arg.first ? '<p class="notice">Benvenuto! Scegli un avatar per il tuo profilo: potrai cambiarlo quando vuoi dal tuo nome in alto.</p>' : ''}
    ${Avatars.THEMES.map(([th, label]) => `<div class="group"><div class="group-title">${label}</div><div class="av-grid">
      ${Avatars.LIST.filter(a => a.theme === th).map(a => `<button class="av-tile${a.id === cur ? ' on' : ''}" data-av="${a.id}" title="${esc(a.name)}">${avImg(a.id, 'av-lg')}<span>${esc(a.name)}</span></button>`).join('')}
    </div></div>`).join('')}
    ${arg && arg.first ? '<div class="start-row"><button class="btn pill suggested" id="avDone">Fatto</button></div>' : ''}`; })(),
  bind(v) {
    v.querySelectorAll('[data-av]').forEach(b => b.onclick = () => { chooseAvatar(b.dataset.av); rerender(); });
    const d = v.querySelector('#avDone'); if (d) d.onclick = back;
  },
});

// donazioni: il gioco è gratuito, il link (PayPal) lo sceglie l'amministratore e si apre in una scheda a parte
function donateUrl() { const d = app.config && app.config.donate; return typeof d === 'string' && /^https:\/\/[^\s"'<>\\]{4,300}$/.test(d) ? d : ''; }
function donateDialog() {
  const url = donateUrl(); if (!url) return;
  actionsDialog(`<h2>Sostieni WebFrontline</h2>
    <p>WebFrontline è <b>gratis</b> e resta gratis: si gioca a tutto senza pagare niente.</p>
    <p>Tenerlo online però ha dei costi: il server, il dominio e i servizi che fanno funzionare le partite online. Se il gioco ti diverte e ti va di dare una mano, <b>ogni donazione è ben accetta</b>, anche piccola. Grazie!</p>
    <p class="dim small">«Dona» apre PayPal in un’altra scheda: il pagamento avviene sul sito di PayPal, il gioco non vede e non conserva i dati della tua carta. Donare non dà vantaggi nel gioco.</p>`, [
    { label: `<span class="btn-ico">${ICON.heart}</span> Dona con PayPal`, cls: 'suggested', fn: d => { d.close(); window.open(url, '_blank', 'noopener,noreferrer'); } },
    { label: 'Non ora', fn: d => d.close() },
  ]);
}
const regMode = () => (app.config && app.config.registration) || 'open';
screens.welcome = () => {
  const off = !app.server, closed = regMode() === 'closed';
  const offSub = 'Serve il server del gioco: avvia «node server.js»';
  return {
    title: 'Benvenuto',
    html: `<div class="hero"><canvas id="logo"></canvas><p>Strategia in tempo reale. Costruisci, raccogli, conquista.</p></div>
    <div class="group"><div class="boxed-list">
      ${row({ icon: ICON.login, accent: !off, title: 'Accedi', sub: off ? offSub : 'Per giocare online, sfidare gli amici e salire in classifica', act: 'login' })}
      ${row({ icon: ICON.userplus, title: 'Registrati', sub: off ? offSub : closed ? 'Le registrazioni sono chiuse' : regMode() === 'invite' ? 'Su invito: serve il codice che hai ricevuto' : 'Bastano un nome e una password', act: 'register' })}
      ${row({ icon: ICON.person, accent: off, title: 'Gioca come ospite', sub: 'Solo contro la CPU, su questo dispositivo', act: 'guest' })}
    </div></div>
    <p class="center small"><a href="#" id="privLink">Privacy e regole d’uso</a></p>`,
    bind(v) {
      drawTitle(v.querySelector('#logo'));
      v.querySelector('#privLink').onclick = e => { e.preventDefault(); go('privacy'); };
      v.querySelectorAll('[data-act]').forEach(b => {
        const a = b.dataset.act;
        if (a !== 'guest' && (off || a === 'register' && closed)) { b.disabled = true; b.classList.add('disabled'); return; }
        b.onclick = () => { if (a === 'guest') { app.guest = true; app.stack = [{ name: 'home' }]; render(); } else go('auth', a); };
      });
    },
  };
};
screens.auth = mode => {
  const reg = mode === 'register', needInvite = reg && regMode() === 'invite';
  return {
    title: reg ? 'Registrati' : 'Accedi', narrow: true,
    html: `<div class="auth-head">${avImg(myAvatar(), 'av-lg')}<h2>${reg ? 'Crea il tuo account' : 'Bentornato!'}</h2>
      <p class="dim">${needInvite ? 'Le iscrizioni sono su invito: inserisci il codice che hai ricevuto.' : reg ? 'Con un account giochi online, compari tra i giocatori e in classifica.' : 'Accedi per giocare online e ritrovare i tuoi amici.'}</p></div>
    <form id="authForm" novalidate>
      <div class="boxed-list">
        ${needInvite ? `<label class="row entry-row"><span class="lbl">Codice di invito</span><input class="entry code-entry" name="invite" autocomplete="off" maxlength="9" placeholder="ABCD-EFGH" value="${esc(app.inviteCode || '')}"></label>` : ''}
        <label class="row entry-row"><span class="lbl">Nome utente</span><input class="entry" name="username" autocomplete="username" maxlength="20" autocapitalize="off"></label>
        <label class="row entry-row"><span class="lbl">Password${reg ? ' (almeno 8 caratteri)' : ''}</span><input class="entry" type="password" name="password" autocomplete="${reg ? 'new-password' : 'current-password'}" maxlength="200"></label>
        ${reg ? `<label class="row entry-row"><span class="lbl">Ripeti la password</span><input class="entry" type="password" name="password2" autocomplete="new-password" maxlength="200"></label>
        ${mailOn() ? `<label class="row entry-row"><span class="lbl">Email (facoltativa)</span><input class="entry" type="email" name="email" autocomplete="email" maxlength="254" placeholder="per gli inviti e per recuperare la password"></label>` : ''}
        <label class="row check-row"><input type="checkbox" name="privacy"><span class="row-text">Ho letto l’<a href="#" class="privacy-link">informativa privacy</a>, accetto le <a href="#" class="privacy-link">regole d’uso</a> e ho almeno 14 anni</span></label>` : ''}
      </div>
      <p class="form-error" id="authErr" role="alert"></p>
      <div class="start-row"><button class="btn pill suggested" type="submit" id="authBtn">${reg ? 'Crea account' : 'Accedi'}</button></div>
      <p class="center dim">${reg ? 'Hai già un account?' : 'Non hai un account?'} <a href="#" id="authSwitch">${reg ? 'Accedi' : 'Registrati'}</a></p>
      ${!reg && mailOn() ? '<p class="center dim"><a href="#" id="authForgot">Password dimenticata?</a></p>' : ''}
    </form>`,
    bind(v) {
      const f = v.querySelector('#authForm'), err = v.querySelector('#authErr'), btn = v.querySelector('#authBtn');
      v.querySelectorAll('.privacy-link').forEach(a => a.onclick = e => { e.preventDefault(); go('privacy'); });
      const fg = v.querySelector('#authForgot'); if (fg) fg.onclick = e => { e.preventDefault(); forgotDialog(f.username.value.trim()); };
      v.querySelector('#authSwitch').onclick = e => { e.preventDefault(); app.stack.pop(); go('auth', reg ? 'login' : 'register'); };
      setTimeout(() => (needInvite && !f.invite.value ? f.invite : f.username).focus(), 50);
      if (f.invite) f.invite.oninput = () => { let c = f.invite.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); if (c.length > 4) c = c.slice(0, 4) + '-' + c.slice(4); f.invite.value = c; };
      f.onsubmit = async e => {
        e.preventDefault();
        const username = f.username.value.trim(), password = f.password.value;
        err.textContent = '';
        if (!/^[A-Za-z0-9_.-]{3,20}$/.test(username)) return void (err.textContent = 'Il nome utente deve avere 3–20 caratteri: lettere, numeri, punto, trattino o trattino basso.');
        if (reg && password.length < 8) return void (err.textContent = 'La password deve avere almeno 8 caratteri.');
        if (reg && password !== f.password2.value) return void (err.textContent = 'Le due password non coincidono.');
        if (reg && !f.privacy.checked) return void (err.textContent = 'Per registrarti devi accettare l’informativa privacy e le regole d’uso.');
        const email = reg && f.email ? f.email.value.trim() : '';
        if (email && !EMAIL_RE.test(email)) return void (err.textContent = 'Indirizzo email non valido (puoi anche lasciarlo vuoto).');
        if (!password) return void (err.textContent = 'Inserisci la password.');
        btn.disabled = true;
        try {
          const r = await api(mode, { username, password, invite: needInvite ? f.invite.value : '', privacy: reg ? '1' : undefined, avatar: reg ? myAvatar() : undefined, email: reg ? email : undefined });
          app.user = r.user; syncLang(); app.guest = false; Net.connect(); app.stack = [{ name: 'home' }]; render(); toast('Benvenuto, ' + r.user.username + '!');
          if (reg) go('avatar', { first: true });
          afterLogin();
        } catch (x) { err.textContent = x.message === 'Failed to fetch' ? 'Server non raggiungibile.' : x.message; btn.disabled = false; }
      };
    },
  };
};
screens.privacy = () => {
  const P = (app.config && app.config.privacy) || {};
  return {
    title: 'Privacy e regole d’uso', narrow: true,
    html: `<div class="group"><div class="group-title">Quali dati raccogliamo</div><div class="boxed-list"><div class="row"><div class="row-text">
        Per giocare da ospite non serve nulla: preferenze, replay e salvataggi restano nel tuo browser.<br><br>
        Con un account conserviamo il <b>nome utente</b>, la <b>password in forma cifrata</b>, l’<b>avatar</b> scelto, l’elenco dei tuoi <b>amici</b> (le stelle), l’<b>email</b> se scegli di collegarla (solo per gli inviti alle partite e per recuperare la password: si toglie quando vuoi da Account), i <b>punti in classifica</b> e l’ora dell’ultimo collegamento, che serve a mostrare agli altri se sei online. Durante una partita online il server riceve i comandi che dai alle tue unità e i messaggi della chat della stanza: non vengono conservati dopo la fine della partita.<br><br>
        Usiamo un solo <b>cookie tecnico</b> per tenerti collegato; niente pubblicità, niente tracciamento, niente dati ceduti ad altri.</div></div></div></div>
      ${P.p2p ? `<div class="group"><div class="group-title">Collegamento diretto nelle partite online</div><div class="boxed-list"><div class="row"><div class="row-text">
        Per ridurre il ritardo, durante una partita online i dispositivi dei giocatori si scambiano i comandi direttamente tra loro. ${P.turn
          ? `Quando il collegamento diretto non riesce i dati passano da un ponte${P.cloudflare ? ' gestito da <b>Cloudflare</b>, che li inoltra senza conservarli' : ''}.` : ''}
        Per aprire questo collegamento il tuo <b>indirizzo IP</b> può essere visibile, a livello tecnico, ai dispositivi degli altri giocatori della stessa partita${P.cloudflare ? ' e a Cloudflare' : ''}. Non viene mostrato né conservato dal gioco.</div></div></div></div>` : ''}
      <div class="group"><div class="group-title">Donazioni (facoltative)</div><div class="boxed-list"><div class="row"><div class="row-text">
        Se c’è la voce «Sostieni WebFrontline» e scegli di donare, si apre il sito di PayPal in un’altra scheda. Il pagamento avviene lì, secondo l’informativa di PayPal: il gioco non riceve i dati della tua carta. Il titolare riceve da PayPal i dati della donazione (nome, email, importo), usati solo per la contabilità e non collegati al tuo account di gioco.</div></div></div></div>
      <div class="group"><div class="group-title">I tuoi diritti</div><div class="boxed-list"><div class="row"><div class="row-text">
        Puoi nascondere il tuo stato online e il tuo nome in classifica, e puoi <b>eliminare l’account</b> quando vuoi (menù Giocatori → Account): tutti i dati vengono cancellati subito.
        ${P.owner || P.email ? `<br><br>Titolare del trattamento: <b>${esc(P.owner || '—')}</b>${P.email ? ` · contatto: <b>${esc(P.email)}</b>` : ''}.` : ''}</div></div></div></div>
      <div class="group"><div class="group-title">Regole d’uso</div><div class="boxed-list"><div class="row"><div class="row-text">
        Scegli un nome che non offenda nessuno, in chat comportati come vorresti che gli altri si comportassero con te, non usare trucchi o programmi che alterano le partite. Chi gestisce il sito può rimuovere gli account che non rispettano queste regole. Devi avere almeno 14 anni.</div></div></div></div>`,
  };
};

/* ---------------- account ---------------- */
function actionsDialog(html, list, opt) {
  const d = dialog(`${html}<div class="actions">${list.map((a, i) => `<button class="btn pill ${a.cls || ''}" data-i="${i}">${a.label}</button>`).join('')}</div>`, opt);
  d.el.querySelectorAll('[data-i]').forEach(b => b.onclick = () => list[+b.dataset.i].fn(d));
  return d;
}
async function doLogout() { await api('logout', {}).catch(() => {}); savesForget(); app.user = null; app.players = null; app.ranking = null; app.invites = []; Net.close(); app.guest = false; home(); }
function accountDialog() {
  const u = app.user;
  if (!u) { app.stack = [{ name: 'welcome' }]; render(); return; }
  actionsDialog(`<div class="av-dialog">${avImg(myAvatar(), 'av-xl')}</div><h2>${esc(u.username)}</h2><p>${u.stats && u.stats.games ? `${u.stats.pts} punti · ${u.stats.wins} vinte su ${u.stats.games} partite online` : 'Nessuna partita online giocata finora'}</p>`, [
    { label: 'Chiudi', cls: 'suggested', fn: d => d.close() },
    { label: 'Cambia avatar', fn: d => { d.close(); go('avatar'); } },
    { label: 'Cambia password', fn: d => { d.close(); passwordDialog(); } },
    ...(mailOn() ? [{ label: u.email ? 'Email e avvisi' : 'Collega un’email', fn: d => { d.close(); emailDialog(); } }] : []),
    { label: 'Esci dall’account', fn: d => { d.close(); doLogout(); } },
    { label: 'Elimina account', cls: 'destructive-text', fn: d => { d.close(); deleteAccountDialog(); } },
  ]);
}
// email: serve per gli inviti alle partite (quando non hai il gioco aperto) e per recuperare la password
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[A-Za-z]{2,24}$/;
const mailOn = () => !!(app.config && app.config.mail);
function emailDialog() {
  const u = app.user;
  const d = actionsDialog(`<h2>Email e avvisi</h2><p>L’email è facoltativa: serve per <b>recuperare la password</b> e per avvisarti quando un giocatore ti <b>invita a una partita</b> mentre non hai il gioco aperto. Non la vede nessun altro.</p>
    <div class="boxed-list" style="text-align:left"><label class="row entry-row"><span class="lbl">Email (vuota = nessuna)</span><input class="entry" type="email" id="emNew" autocomplete="email" maxlength="254" value="${esc(u.email || '')}"></label>
    <label class="row entry-row"><span class="lbl">Password, per conferma</span><input class="entry" type="password" id="emPw" autocomplete="current-password"></label>
    <div class="row"><span class="row-text"><span class="row-title">Email per gli inviti</span><div class="row-sub">Un messaggio quando ti invitano e non sei nel gioco: al massimo 6 al giorno</div></span>
      <button class="switch${u.mail === false ? '' : ' on'}" id="emOn" type="button" aria-label="Email per gli inviti"></button></div></div><p class="form-error" id="emErr"></p>`, [
    { label: 'Salva', cls: 'suggested', fn: async dd => {
      const email = $('#emNew').value.trim(), err = $('#emErr');
      if (email && !EMAIL_RE.test(email)) return void (err.textContent = 'Indirizzo email non valido.');
      try {
        if (email !== (u.email || '')) { const r = await api('account/email', { email, password: $('#emPw').value }); app.user = r.user; }
        dd.close(); toast(email ? 'Email salvata' : 'Email tolta'); rerender();
      } catch (e) { err.textContent = e.message; }
    } },
    { label: 'Chiudi', fn: dd => dd.close() },
  ]);
  d.el.querySelector('#emOn').onclick = async e => {
    const b = e.currentTarget, on = !b.classList.contains('on');
    try { const r = await api('profile', { mail: on }); app.user = r.user; b.classList.toggle('on', on); toast(on ? 'Riceverai gli inviti per email' : 'Niente più email per gli inviti'); } catch (x) { toast(x.message); }
  };
}
function forgotDialog(name) {
  const d = actionsDialog(`<h2>Password dimenticata</h2><p>Scrivi il tuo nome utente: se all’account è collegata un’email, ti mandiamo un link per scegliere una nuova password (vale un’ora).</p>
    <div class="boxed-list" style="text-align:left"><label class="row entry-row"><span class="lbl">Nome utente</span><input class="entry" id="fgName" autocomplete="username" maxlength="20" autocapitalize="off" value="${esc(name || '')}"></label></div><p class="form-error" id="fgErr"></p>`, [
    { label: 'Mandami il link', cls: 'suggested', fn: async dd => {
      const n = $('#fgName').value.trim(); if (!n) return void ($('#fgErr').textContent = 'Scrivi il nome utente.');
      try { await api('password/forgot', { username: n, lang: I18n.lang }); dd.close(); actionsDialog('<h2>Controlla la posta</h2><p>Se l’account esiste e ha un’email collegata, il link è in arrivo: guarda anche nella cartella dello spam.</p><p class="dim small">Se non avevi collegato un’email, la password può reimpostarla solo chi gestisce il sito.</p>', [{ label: 'Ho capito', cls: 'suggested', fn: x => x.close() }]); }
      catch (e) { $('#fgErr').textContent = e.message; }
    } },
    { label: 'Annulla', fn: dd => dd.close() },
  ]);
  setTimeout(() => d.el.querySelector('#fgName').focus(), 50);
}
// arrivo dal link dell'email: ?reset=…
function resetDialog(token) {
  const d = actionsDialog(`<h2>Scegli una nuova password</h2><p>Dopo il cambio tutti i dispositivi dovranno accedere di nuovo.</p>
    <div class="boxed-list" style="text-align:left"><label class="row entry-row"><span class="lbl">Nuova password (almeno 8 caratteri)</span><input class="entry" type="password" id="rsNew" autocomplete="new-password" maxlength="200"></label>
    <label class="row entry-row"><span class="lbl">Ripeti la password</span><input class="entry" type="password" id="rsNew2" autocomplete="new-password" maxlength="200"></label></div><p class="form-error" id="rsErr"></p>`, [
    { label: 'Salva la password', cls: 'suggested', fn: async dd => {
      const pw = $('#rsNew').value, err = $('#rsErr');
      if (pw.length < 8) return void (err.textContent = 'La password deve avere almeno 8 caratteri.');
      if (pw !== $('#rsNew2').value) return void (err.textContent = 'Le due password non coincidono.');
      try { await api('password/reset', { token, password: pw }); dd.close(); toast('Password cambiata: ora puoi accedere', 4); app.user = null; Net.close(); app.stack = [{ name: 'welcome' }]; render(); go('auth', 'login'); }
      catch (e) { err.textContent = e.message; }
    } },
    { label: 'Annulla', fn: dd => dd.close() },
  ], { modal: true });
  setTimeout(() => d.el.querySelector('#rsNew').focus(), 50);
}
function passwordDialog() {
  const d = actionsDialog(`<h2>Cambia password</h2><p>Dopo il cambio gli altri dispositivi dovranno accedere di nuovo.</p>
    <div class="boxed-list" style="text-align:left"><label class="row entry-row"><span class="lbl">Password attuale</span><input class="entry" type="password" id="pwOld" autocomplete="current-password"></label>
    <label class="row entry-row"><span class="lbl">Nuova password (almeno 8 caratteri)</span><input class="entry" type="password" id="pwNew" autocomplete="new-password"></label></div><p class="form-error" id="pwErr"></p>`, [
    { label: 'Cambia', cls: 'suggested', fn: async dd => {
      try { await api('account/password', { old: $('#pwOld').value, password: $('#pwNew').value }); dd.close(); toast('Password cambiata'); }
      catch (e) { $('#pwErr').textContent = e.message; }
    } },
    { label: 'Annulla', fn: dd => dd.close() },
  ]);
  setTimeout(() => d.el.querySelector('#pwOld').focus(), 50);
}
function deleteAccountDialog() {
  actionsDialog(`<h2>Eliminare l’account?</h2><p>Nome, avatar, amici e punti in classifica vengono cancellati subito e non si possono recuperare. Replay e salvataggi restano su questo dispositivo.</p>
    <div class="boxed-list" style="text-align:left"><label class="row entry-row"><span class="lbl">Scrivi la password per confermare</span><input class="entry" type="password" id="delPw" autocomplete="current-password"></label></div><p class="form-error" id="delErr"></p>`, [
    { label: 'Elimina per sempre', cls: 'destructive', fn: async d => {
      try { await api('account/delete', { password: $('#delPw').value }); d.close(); savesForget(); app.user = null; Net.close(); app.guest = false; home(); toast('Account eliminato'); }
      catch (e) { $('#delErr').textContent = e.message; }
    } },
    { label: 'Annulla', fn: d => d.close() },
  ]);
}

/* ---------------- menù principale ---------------- */
const canSocial = () => app.server && !!app.user;
function onlineChips(chev) {
  const fr = app.players ? app.players.filter(p => !p.me && p.online && p.fav).length : 0;
  return (app.online ? `<span class="badge"><span class="net-dot on"></span>${app.online} online${fr ? ` · ${fr} ${fr === 1 ? 'amico' : 'amici'}` : ''}</span>` : '') + (chev ? ICON.chev : '');
}
function newRoom(priv) { const sk = prefs.sk || defaultSk(); Net.send({ t: 'create', priv, name: 'Partita di ' + app.user.username, opts: Object.assign({}, sk.map, sk.opts, { speed: sk.speed, seed: sk.map.seed || 0 }), build: app.config && app.config.build }); }
function needOnline(fn) {
  if (!app.server) return toast('Apri il gioco dal server per giocare online');
  if (!app.user) return go('auth', 'login');
  if (!prefs.tutAsked) return askTutorial(fn);
  fn();
}
screens.home = () => {
  const nInv = app.invites.length;
  const invBadge = nInv ? `<span class="badge accent">${nInv} ${nInv === 1 ? 'invito' : 'inviti'}</span>` : '';
  const sub = t => `<div class="exp-sub">${t}</div>`;
  const nSave = slotsGet().filter(Boolean).length, nRep = store.get('replays').length, cur = savesGet('current');
  const lv = (prefs.sk && prefs.sk.players.find(p => p.k === 'cpu') || { ai: 'normale' }).ai;
  return {
    title: 'WebFrontline', sub: app.user ? 'Comandante ' + app.user.username : app.server ? 'Ospite su questo dispositivo' : 'Senza server: solo contro la CPU',
    end: app.user ? `<button class="btn flat acc-btn" id="accBtn" title="Account">${avImg(myAvatar())}<span>${esc(app.user.username)}</span></button>`
      : app.server ? `<button class="btn flat acc-btn" id="accBtn" title="Accedi o registrati">${ICON.login}<span>Accedi</span></button>` : '',
    html: `<div class="hero"><canvas id="logo"></canvas><p>Strategia in tempo reale</p></div>
    ${cur ? `<div class="group"><div class="boxed-list">
      ${row({ icon: ICON.play, tint: 'green', title: 'Continua la partita', sub: curSub(cur), act: 'continue' })}
    </div></div>` : ''}
    ${donateUrl() ? `<div class="group"><div class="boxed-list">
      ${row({ icon: ICON.heart, tint: 'red', title: 'Sostieni WebFrontline', sub: 'Il gioco è gratis: una donazione aiuta a tenerlo online', act: 'donate' })}
    </div></div>` : ''}
    <div class="group"><div class="boxed-list">
      ${expander('play', { icon: ICON.swords, tint: 'blue', title: 'Modalità di gioco', sub: 'Schermaglia contro la CPU e tutorial' }, `
        ${row({ icon: ICON.person, title: 'Schermaglia', sub: 'Tu contro la CPU: fino a 7 avversari o alleati', act: 'sk' })}
        ${row({ icon: ICON.cap, title: 'Tutorial', sub: 'Partita guidata: le prime mosse passo per passo', act: 'tut' })}`)}
      ${expander('online', { icon: ICON.globe, tint: 'green', title: 'Sfida i tuoi amici', sub: 'Partite online, giocatori e classifica', suffix: invBadge + onlineChips(false) }, `
        ${row({ icon: ICON.help, title: 'Come funziona', sub: 'Trova i tuoi amici, invitali e gioca insieme: la guida passo per passo', act: 'howto' })}
        ${app.user || !app.server ? '' : row({ icon: ICON.login, accent: true, title: 'Accedi o registrati', sub: 'Per giocare online serve un account (è gratis)', act: 'account' })}
        ${sub('Gioca')}
        ${row({ icon: ICON.globe, title: 'Partite online', sub: 'Entra in una partita aperta o creane una: umani e CPU, a squadre o tutti contro tutti', act: 'online', suffix: invBadge ? invBadge + ICON.chev : '' })}
        ${row({ icon: ICON.lock, title: 'Partita privata', sub: 'Una stanza solo per chi inviti tu o per chi ha il codice', act: 'priv' })}
        ${sub('Amici e avversari')}
        ${row({ icon: ICON.people, title: 'Cerca giocatori', sub: 'Chi è online, i tuoi amici e le sfide', act: 'players', suffix: onlineChips(true) })}
        ${row({ icon: ICON.medal, title: 'Classifica', sub: 'Punti per le partite vinte, online e contro la CPU', act: 'ranking' })}`)}
      ${expander('players', { icon: ICON.person, tint: 'purple', title: 'Profilo', sub: 'Il tuo avatar e l’account' }, `
        ${row({ icon: avImg(myAvatar(), 'av-row'), title: 'Il tuo avatar', sub: 'Il disegno che ti rappresenta nelle stanze e in classifica', act: 'avatar' })}
        ${row({ icon: app.user ? ICON.person : ICON.login, title: app.user ? 'Account' : 'Accedi o registrati', sub: app.user ? `${esc(app.user.username)} · email, password, esci` : 'Serve un account per giocare online e comparire in classifica', act: 'account' })}`)}
      ${expander('saves', { icon: ICON.edit, tint: 'orange', title: 'Salvataggi e replay', sub: 'Partite da riprendere e battaglie da rivedere', suffix: nSave + nRep ? `<span class="badge">${nSave + nRep}</span>` : '' }, `
        ${row({ icon: ICON.edit, title: 'Salva e carica', sub: nSave ? `${nSave} ${nSave === 1 ? 'slot occupato' : 'slot occupati'} su ${SLOT_N}` : `${SLOT_N} slot per le tue schermaglie`, act: 'saves' })}
        ${row({ icon: ICON.tv, title: 'Replay delle partite', sub: nRep ? `${nRep} ${nRep === 1 ? 'battaglia' : 'battaglie'} da rivedere` : 'Ogni partita finita viene registrata', act: 'replays' })}`)}
      ${expander('settings', { icon: ICON.gear, tint: 'teal', title: 'Impostazioni', sub: `Difficoltà (${AI_NAMES[lv]}), preferenze e guida` }, `
        <div class="row wrap"><span class="row-icon">${ICON.trophy}</span><span class="row-text"><span class="row-title">Difficoltà della CPU</span><div class="row-sub">Vale per le prossime schermaglie</div></span>
          <div class="seg diff" id="homeDiff">${Object.entries(AI_NAMES).map(([k, n]) => `<button data-lv="${k}" class="${k === lv ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        ${row({ icon: ICON.gear, title: 'Preferenze', sub: 'Audio e musica, zoom, barre dell’energia, scorrimento', act: 'settings' })}
        ${row({ icon: ICON.book, title: 'Come si gioca', sub: 'Comandi, economia, fazioni e unità', act: 'help' })}`)}
    </div></div>
    <div class="group-desc" style="text-align:center">2 fazioni · ${Object.keys(UNITS).length} unità · ${Object.keys(BUILDINGS).length} edifici · fino a 8 giocatori tra persone e CPU</div>`,
    bind(v) {
      drawTitle(v.querySelector('#logo'));
      bindExpanders(v);
      const acc = $('#accBtn'); if (acc) acc.onclick = accountDialog;
      v.querySelectorAll('#homeDiff button').forEach(b => b.onclick = () => {
        const sk = prefs.sk || defaultSk(); for (const p of sk.players) if (p.k === 'cpu') p.ai = b.dataset.lv;
        prefs.sk = sk; savePrefs(); rerender();
      });
      v.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
        const a = b.dataset.act;
        if (a === 'donate') donateDialog();
        else if (a === 'continue') continueGame();
        else if (a === 'sk') go('skirmish');
        else if (a === 'tut') startTutorial();
        else if (a === 'online') needOnline(() => go('online'));
        else if (a === 'priv') needOnline(() => newRoom(true));
        else if (a === 'account') accountDialog();
        else go(a);
      });
      savesPull();
      if (canSocial()) loadPlayers().then(ch => { if (ch && topScreen() === 'home' && !app.game) rerender(); });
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
      v.querySelector('#skGo').onclick = (ev, sure) => {
        if (!prefs.tutAsked) return askTutorial(() => v.querySelector('#skGo').onclick());
        if (!sure && savesGet('current')) return confirmBox('Iniziare una nuova battaglia?', 'La partita in corso verrà sostituita. Se vuoi tenerla, salvala prima in uno slot da «Salva e carica».', 'Inizia', () => v.querySelector('#skGo').onclick(null, true));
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
/* ---------------- giocatori iscritti, amici (stelle), sfide ----------------
   Come in WebSoccer: l'elenco di chi è iscritto con chi è online in cima, una stella per tenere gli amici in alto,
   «Sfida» crea una stanza privata e manda l'invito (l'altro lo riceve al prossimo segnale del suo gioco). */
async function loadPlayers() {
  if (!canSocial()) return false;
  const was = JSON.stringify(app.players);
  try { const b = await api('players?t=' + Date.now()); app.players = b.players; app.playersErr = ''; app.online = b.players.filter(p => !p.me && p.online).length; }
  catch (e) { app.playersErr = e.message; }
  return JSON.stringify(app.players) !== was;
}
const PST = { room: 'in una stanza', play: 'in partita' };
const presenceTxt = p => (p.online == null ? '<span class="dim">Stato nascosto</span>' : p.online ? `<span class="net-dot on"></span>Online${PST[p.st] ? ' · ' + PST[p.st] : ''}` : '<span class="net-dot"></span>Non in linea');
function needAccount(what) {
  return { html: `<div class="status-page">${ICON.people}<h2>Serve un account</h2><p class="dim">${app.server ? `Accedi o registrati per ${what}.` : 'Apri il gioco dal server per usare questa parte.'}</p>
    ${app.server ? '<button class="btn pill suggested" id="goLogin">Accedi o registrati</button>' : ''}</div>`,
    bind(v) { const b = v.querySelector('#goLogin'); if (b) b.onclick = () => { app.stack = [{ name: 'welcome' }]; render(); }; } };
}
function challenge(p) {
  if (!p) return;
  const r = app.room;
  if (r && r.state === 'lobby') { Net.send({ t: 'invite', id: p.id }); if (topScreen() === 'players') back(); return; }
  app.pendingInvite = p.id; newRoom(true);
}
screens.players = () => {
  if (!canSocial()) return Object.assign({ title: 'Giocatori', narrow: true }, needAccount('vedere gli altri giocatori e sfidarli'));
  const inRoom = app.room && app.room.state === 'lobby';
  const list = (app.players || []).filter(p => !p.me);
  const ord = (a, b) => (b.online === true) - (a.online === true) || a.username.localeCompare(b.username);
  const fr = list.filter(p => p.fav).sort(ord), rest = list.filter(p => !p.fav).sort(ord);
  const seated = p => inRoom && app.room.slots.some(s => s.uid === p.id);
  const prow = p => `<div class="row pl-row" data-name="${esc(p.username.toLowerCase())}">
      <span class="row-icon av-icon">${avImg(avatarOf(p.avatar, p.username), 'av-row')}</span>
      <span class="row-text"><span class="row-title">${esc(p.username)}</span><div class="row-sub">${presenceTxt(p)}</div></span>
      <span class="suffix pl-acts"><button class="btn flat circular fav${p.fav ? ' on' : ''}" data-fr="${esc(p.id)}" title="${p.fav ? 'Togli dagli amici' : 'Aggiungi agli amici'}">${ICON.star}</button>
      ${p.code && !(inRoom && app.room.code === p.code) ? `<button class="btn pill small" data-join="${esc(p.code)}">Unisciti</button>` : ''}
      ${seated(p) ? '<span class="badge ok">nella stanza</span>' : `<button class="btn pill small${p.online ? ' suggested' : ''}" data-ch="${esc(p.id)}">${ICON.play} ${inRoom ? 'Invita' : 'Sfida'}</button>`}</span></div>`;
  const me = app.user;
  return {
    title: 'Giocatori', sub: inRoom ? 'Invita nella tua stanza' : 'Chi gioca a WebFrontline', narrow: true,
    html: `<div class="group"><div class="boxed-list">
      <label class="row entry-row"><span class="lbl">Cerca</span><input class="entry" id="plQ" type="search" autocomplete="off" placeholder="Nome del giocatore" value="${esc(app.q || '')}"></label>
    </div></div>
    ${app.players === null ? `<div class="group"><div class="boxed-list"><div class="row"><span class="row-text dim">${app.playersErr ? esc(app.playersErr) : 'Caricamento…'}</span></div></div></div>` : `
    <div class="group"><div class="group-title">Amici</div><div class="boxed-list">
      ${fr.map(prow).join('') || '<div class="row"><span class="row-text dim">Tocca la stella accanto a un giocatore per averlo sempre qui in cima.</span></div>'}
    </div></div>
    <div class="group"><div class="group-title">Tutti i giocatori · ${list.length}</div><div class="boxed-list">
      ${rest.map(prow).join('') || '<div class="row"><span class="row-text dim">Nessun altro giocatore.</span></div>'}
    </div></div>`}
    <div class="group"><div class="boxed-list"><div class="row"><span class="row-text"><span class="row-title">Mostra quando sono online</span><div class="row-sub">Se lo spegni gli altri vedono «Stato nascosto»</div></span>
      <button class="switch${me.online === false ? '' : ' on'}" id="plOn" aria-label="Mostra quando sono online"></button></div></div></div>
    <div class="group-desc">«${inRoom ? 'Invita' : 'Sfida'}» ${inRoom ? 'manda l’invito a entrare nella tua stanza' : 'crea una stanza privata e manda l’invito'}: se il giocatore ha il gioco aperto lo vede entro pochi secondi, altrimenti l’invito vale due minuti.</div>`,
    bind(v) {
      const q = v.querySelector('#plQ');
      const filter = () => { app.q = q.value; const t = q.value.trim().toLowerCase(); v.querySelectorAll('.pl-row').forEach(r => { r.hidden = !!t && !r.dataset.name.includes(t); }); };
      q.oninput = filter; filter();
      v.querySelectorAll('[data-fr]').forEach(b => b.onclick = async () => {
        const p = app.players.find(x => x.id === b.dataset.fr); if (!p) return;
        try { await api('friend', { id: p.id, on: !p.fav }); p.fav = !p.fav; toast(p.fav ? 'Aggiunto agli amici' : 'Tolto dagli amici'); rerender(); } catch (e) { toast(e.message); }
      });
      v.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => challenge(app.players.find(p => p.id === b.dataset.ch)));
      v.querySelectorAll('[data-join]').forEach(b => b.onclick = () => Net.send({ t: 'join', code: b.dataset.join, build: app.config && app.config.build }));
      v.querySelector('#plOn').onclick = async () => { try { const r = await api('profile', { online: me.online === false }); Object.assign(app.user, r.user); rerender(); } catch (e) { toast(e.message); } };
      loadPlayers().then(ch => { if (ch && topScreen() === 'players' && !app.game && document.activeElement !== $('#plQ')) rerender(); });
    },
  };
};
// l'elenco si aggiorna da solo mentre è aperto
setInterval(() => { if (topScreen() === 'players' && !app.game && !document.hidden && !document.querySelector('.scrim') && document.activeElement !== $('#plQ')) rerender(); }, 20e3);

function roomFriendsHTML() {
  const r = app.room, fs = (app.players || []).filter(p => !p.me && p.fav && p.online && p.st !== 'play' && !(r && r.slots.some(x => x.uid === p.id)));
  return fs.map(p => `<div class="row"><span class="row-icon av-icon">${avImg(avatarOf(p.avatar, p.username), 'av-row')}</span><div class="row-text"><span class="row-title">${esc(p.username)}</span><div class="row-sub">${presenceTxt(p)}</div></div><button class="btn pill small suggested" data-inv="${esc(p.id)}">Invita</button></div>`).join('')
    + row({ icon: ICON.people, title: 'Scegli dai giocatori iscritti', sub: fs.length ? 'Tutti i giocatori, con chi è online in cima' : 'Nessun amico online in questo momento: invita chi vuoi dall’elenco', act: 'players' });
}
function bindRoomFriends(el) {
  el.querySelectorAll('[data-inv]').forEach(b => b.onclick = () => Net.send({ t: 'invite', id: b.dataset.inv }));
  const g = el.querySelector('[data-act=players]'); if (g) g.onclick = () => go('players');
}
// inviti ricevuti (arrivano a ogni segnale finché valgono): la finestra si mostra una volta sola per stanza
function onInfo(m) {
  const before = app.invites.length + ':' + app.online;
  app.invites = m.invites || []; app.online = m.online | 0;
  for (const d of m.declined || []) toast(d.name + ' ha rifiutato l’invito', 4);
  if (topScreen() === 'home' && !app.game && before !== app.invites.length + ':' + app.online && !document.querySelector('.scrim')) rerender();
  const inv = app.invites.find(x => !app.shown.has(x.code) && !(app.room && app.room.code === x.code));
  if (!inv) return;
  app.shown.add(inv.code);
  SFX.play('radio');
  if (app.game) { logMsg(`<span class="who">${esc(inv.from)}</span> ti invita a giocare (codice ${esc(inv.code)}).`, true); return; }
  if (document.querySelector('.scrim')) { toast(inv.from + ' ti invita a giocare: trovi l’invito in Partite online', 5); return; }
  actionsDialog(`<div class="av-dialog">${avImg(avatarOf(inv.av, inv.from), 'av-lg')}</div><h2>Ti sfidano!</h2><p><b>${esc(inv.from)}</b> ti invita nella stanza «${esc(inv.room)}».</p>`, [
    { label: 'Accetta', cls: 'suggested', fn: d => { d.close(); Net.send({ t: 'join', code: inv.code, build: app.config && app.config.build }); } },
    { label: 'Rifiuta', fn: d => { d.close(); Net.send({ t: 'decline', code: inv.code }); } },
  ]);
}

function afterLogin() {
  // link d'invito ?partita=CODICE
  const code = new URLSearchParams(location.search).get('partita');
  if (code && app.user) { history.replaceState(null, '', location.pathname); Net.send({ t: 'join', code, build: app.config && app.config.build }); }
  const res = JSON.parse(localStorage.getItem('wf.resume') || 'null');
  if (res && Date.now() - res.at < 10 * 60e3 && app.user) confirmBox('Partita in corso', 'Eri in una partita online. Vuoi rientrare?', 'Rientra', () => Net.send({ t: 'resume', code: res.code }));
}
/* ---------- guida «Come funziona» del gioco con gli amici ----------
   Le immagini sono schermate vere del gioco (img/guida-*.jpg, rifatte con tools/make-guide.cjs se i menù cambiano) */
screens.howto = () => {
  const shot = (f, cap) => `<figure class="g-shot"><img src="img/guida-${f}.jpg" loading="lazy" alt="${cap}"><figcaption>${cap}</figcaption></figure>`;
  const steps = a => `<ol class="g-steps">${a.map(x => `<li>${x}</li>`).join('')}</ol>`;
  const sec = (id, icon, title, body) => `<section class="group g-sec" id="g-${id}"><h2 class="g-h">${icon}<span>${title}</span></h2><div class="legal">${body}</div></section>`;
  return {
    title: 'Come funziona', sub: 'Giocare con gli amici', narrow: true,
    html: `<div class="guide">
    <p class="g-intro">Con un <b>account</b> (è gratis) puoi giocare con i tuoi amici, ognuno dal suo PC o telefono, fino a <b>8 giocatori</b> tra persone e CPU: tutti contro tutti oppure a squadre. Le partite si giocano dal vivo, con il gioco aperto per tutti.</p>
    <div class="g-nav">${[['friend', 'Sfida un amico'], ['room', 'La stanza'], ['game', 'In partita'], ['rank', 'Classifica']].map(([id, t]) => `<button class="btn pill small" data-g="${id}">${t}</button>`).join('')}</div>
    ${app.user || !app.server ? '' : `<div class="start-row"><button class="btn pill suggested" id="gLogin">${ICON.login} Accedi o registrati</button></div>`}
    ${sec('friend', ICON.globe, 'Una partita contro un amico', `
      <h3>Trova il tuo amico e sfidalo</h3>
      ${steps([
        'In <b>Sfida i tuoi amici</b> apri <b>Cerca giocatori</b> e scrivi il suo nome nella casella <b>Cerca</b>.',
        'Tocca la <b>stella</b>: finisce tra gli <b>Amici</b>, in cima alla lista, e la prossima volta lo trovi subito.',
        'Guarda il pallino: <b>verde</b> vuol dire che ha il gioco aperto adesso. Tocca <b>Sfida</b>.',
      ])}
      ${shot('cerca', 'Cerca giocatori: il tuo amico è online, tocca «Sfida»')}
      ${steps([
        'Il gioco crea una <b>stanza privata</b> e manda l’invito. Al tuo amico compare la finestra <b>«Ti sfidano!»</b>: gli basta toccare <b>Accetta</b>.',
        'Se non ha il gioco aperto gli arriva un’<b>email</b> con il pulsante per entrare (se ha messo l’email nell’account e non ha spento gli avvisi).',
      ])}
      ${shot('invito', 'Quello che vede il tuo amico')}
      <h3>Oppure mandagli un codice</h3>
      <p>Con <b>Partita privata</b> crei una stanza che non compare nell’elenco pubblico. In alto c’è il <b>codice di cinque lettere</b>: con <b>Copia il link d’invito</b> lo mandi su WhatsApp o dove vuoi (sul telefono si apre il menù di condivisione). Il tuo amico apre il link, oppure va in <b>Partite online</b> e scrive il codice.</p>
      ${shot('codice', 'Il codice e il link da mandare')}`)}
    ${sec('room', ICON.people, 'La stanza: posti, squadre e CPU', `
      ${steps([
        'Chi crea la stanza è l’<b>ospite</b>: per ogni posto decide se è <b>aperto</b> (ci può entrare una persona), <b>chiuso</b> o occupato da una <b>CPU</b>, e a che livello.',
        'Ognuno sceglie la sua <b>fazione</b>, il <b>colore</b> e la <b>squadra</b>: chi ha lo stesso numero di squadra è alleato, «—» vuol dire tutti contro tutti.',
        'L’ospite sceglie <b>mappa</b>, crediti iniziali e le altre regole. Quando tutti hanno segnato <b>pronto</b>, tocca <b>Inizia la partita</b>.',
      ])}
      ${shot('stanza', 'La stanza: due amici e una CPU')}
      <p>Vuoi giocare con sconosciuti? In <b>Partite online</b> trovi l’elenco delle stanze pubbliche con posti liberi: tocca <b>Entra</b>.</p>`)}
    ${sec('game', ICON.swords, 'In partita', `
      <ul>
        <li><b>Chat</b>: scrivi a tutti oppure solo alla tua squadra.</li>
        <li><b>Pausa</b>: vale per tutti i giocatori; chiunque può toglierla.</li>
        <li><b>Collegamento diretto</b>: appena possibile i dispositivi si collegano tra loro e i comandi arrivano subito (lo dice un avviso in partita). Se non riesce, la partita continua passando dal sito, con un piccolo ritardo in più.</li>
        <li><b>Cade il collegamento?</b> La partita aspetta; se chiudi la pagina per sbaglio, riaprendola rientri da dove eri.</li>
        <li>Chi <b>esce</b> o non torna entro due minuti viene sostituito dalla CPU, così la partita continua.</li>
        <li>Si gioca con la stessa versione del gioco: se il gioco lo chiede, ricaricate tutti la pagina.</li>
      </ul>`)}
    ${sec('rank', ICON.medal, 'Classifica e privacy', `
      <ul>
        <li>Vincere contro altri giocatori dà <b>20 punti</b>, più 5 per ogni avversario umano oltre il primo. Contro le CPU conta il livello: da 5 a 14 punti.</li>
        <li>Una sconfitta toglie la metà. Valgono le partite di almeno due minuti.</li>
        <li>Nella schermata <b>Classifica</b> puoi scegliere di non comparire; in <b>Cerca giocatori</b> puoi nascondere quando sei online: gli inviti ti arrivano lo stesso.</li>
      </ul>`)}
    </div>`,
    bind(v) {
      v.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { const el = v.querySelector('#g-' + b.dataset.g); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      const gl = v.querySelector('#gLogin'); if (gl) gl.onclick = accountDialog;
    },
  };
};

screens.online = () => ({
  title: 'Online',
  html: `${app.invites.length ? `<div class="group"><div class="group-title">Inviti ricevuti</div><div class="boxed-list">${app.invites.map(x =>
      `<div class="row"><span class="row-icon av-icon">${avImg(avatarOf(x.av, x.from), 'av-row')}</span><div class="row-text"><span class="row-title">${esc(x.from)}</span><div class="row-sub">Ti invita in «${esc(x.room)}»</div></div><button class="btn pill small suggested" data-invj="${esc(x.code)}">Entra</button></div>`).join('')}</div></div>` : ''}
    <div class="group"><div class="group-title">Partite aperte <span class="badge" id="wsState">${esc(Net.status)}</span></div>
    <div class="boxed-list" id="roomList">${roomListHTML()}</div></div>
    <div class="group"><div class="boxed-list">
      <div class="row"><div class="row-text">Entra con un codice</div><input class="dropdown small" id="joinCode" maxlength="5" style="width:96px;text-transform:uppercase;padding-right:8px" placeholder="ABCDE"><button class="btn small" id="joinGo">Entra</button></div>
    </div></div>
    <div class="start-row"><button class="btn pill suggested" id="mkRoom">Crea una partita</button><button class="btn pill" id="mkPriv">Crea una partita privata</button><button class="btn pill" id="toFriends">Giocatori</button></div>
    <p class="dim center" style="font-size:13px">Nella stanza puoi aggiungere CPU, formare squadre (anche umani + CPU contro altri) e invitare gli amici. Una partita privata non compare in questo elenco: ci entra solo chi inviti o chi ha il codice.</p>`,
  bind(v) {
    v.querySelector('#mkRoom').onclick = () => newRoom(false); v.querySelector('#mkPriv').onclick = () => newRoom(true);
    v.querySelector('#toFriends').onclick = () => go('players');
    v.querySelectorAll('[data-invj]').forEach(b => b.onclick = () => Net.send({ t: 'join', code: b.dataset.invj, build: app.config && app.config.build }));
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
    if (s.k === 'human') who = `${avImg(avatarOf(s.av, s.name), 'av-xs')}${esc(s.name)} ${s.on === false ? '<span class="net-dot off" title="Non collegato"></span>' : ''}${s.uid === r.host ? '<small>(ospita)</small>' : ''} ${s.ready || s.uid === r.host ? '<span class="badge ok">pronto</span>' : '<span class="badge">non pronto</span>'}`;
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
      v.querySelector('#cpLink').onclick = () => { (navigator.share && app.touch ? navigator.share({ title: 'WebFrontline', text: I18n.text('Giochiamo a WebFrontline!'), url: link }) : navigator.clipboard.writeText(link)).then(() => toast('Link copiato')).catch(() => prompt('Copia il link', link)); };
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
      bindRoomFriends(v.querySelector('#rFriends'));
      if (!app.players) loadPlayers().then(() => { const l = $('#rFriends'); if (l && topScreen() === 'room') { l.innerHTML = roomFriendsHTML(); bindRoomFriends(l); } });
    },
  };
};
const chatLine = c => c.sys ? `<div class="sys">${esc(c.m)}</div>` : `<div><b data-raw>${esc(c.from)}:</b><span data-raw>${esc(c.m)}</span></div>`;
function leaveRoom() { if (app.room) Net.send({ t: 'leave' }); app.room = null; }

Net.on(m => {
  const top = app.stack[app.stack.length - 1] || {};
  switch (m.t) {
    case 'open': case 'close': { const b = $('#wsState'); if (b) b.textContent = Net.status; if (m.t === 'close' && Net.status === 'chiuso' && app.user) { app.user = null; toast('Sessione scaduta: accedi di nuovo'); if (!app.game) home(); } break; }
    case 'rooms': app.rooms = m.rooms; { const l = $('#roomList'); if (l && top.name === 'online') { l.innerHTML = roomListHTML(); l.querySelectorAll('[data-room]').forEach(b => b.onclick = () => Net.send({ t: 'join', code: b.dataset.room, build: app.config && app.config.build })); } } break;
    case 'room': {
      const first = !app.room;
      app.room = m.room;
      if (app.pendingInvite) { Net.send({ t: 'invite', id: app.pendingInvite }); app.pendingInvite = null; }
      if (app.game) break;
      if (top.name !== 'room') { if (first || top.name === 'online' || top.name === 'home') { while (topScreen() === 'players' && app.stack.length > 1) app.stack.pop(); go('room'); } }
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
      if (app.game) logMsg(m.sys ? m.m : `<span class="who"><span data-raw>${esc(m.from)}</span>${m.team ? ' (squadra)' : ''}:</span> <span data-raw>${esc(m.m)}</span>`, !m.sys);
      break;
    case 'gone':
      app.room = null;
      if (app.game && S && S.mode === 'online') { if (!S.g.over) logMsg('La partita non è più sul server: non puoi continuarla.'); break; }
      toast(m.kicked ? 'Sei stato tolto dalla stanza' : 'La stanza non esiste più');
      while (['room', 'players'].includes(topScreen()) && app.stack.length > 1) app.stack.pop();
      render();
      break;
    case 'info': onInfo(m); break;
    case 'left': break;
    case 'err': toast(m.m, 3.5); if (m.resume) localStorage.removeItem('wf.resume'); break;
    case 'start': startOnline(m); break;
    case 'turn': if (S && S.mode === 'online') S.onTurn(m.n, m.c); break;
    case 'paused': if (S && S.mode === 'online') { S.paused = m.v; logMsg(m.v ? `Partita in pausa (${esc(m.by)}). Riprende da sola dopo 60 s.` : 'La partita riprende.'); } break;
    case 'presence': if (app.room) app.room.slots = m.slots; Net.p2p.onMsg(m); break;
    case 'hub': case 'hubGo': case 'sig': case 'pc': Net.p2p.onMsg(m); break;
    case 'direct': if (S && S.mode === 'online' && !S.g.over) logMsg(m.v ? 'Collegamento diretto attivo: i comandi arrivano subito.' : 'Collegamento diretto sospeso: si passa dal server.'); break;
    case 'invited': toast(m.mail ? `${m.name} non è online: gli è arrivato l’invito per email` : m.online === false ? `Invito mandato a ${m.name}: non è online, vale due minuti` : 'Invito mandato a ' + m.name, m.mail ? 4 : undefined); break;
    case 'desync': logMsg('⚠️ Le partite dei giocatori non coincidono più (turno ' + m.n + '). Controllate di avere la stessa versione.'); break;
    case 'recorded': logMsg('Risultato registrato in classifica.'); app.ranking = null; api('me').then(r => { if (r.user && app.user) app.user = r.user; }).catch(() => {}); break;
  }
});

/* ---------------- replay e salvataggi ---------------- */
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('wf.' + k) || '[]'); } catch (e) { return []; } },
  set(k, v) { try { localStorage.setItem('wf.' + k, JSON.stringify(v)); return true; } catch (e) { toast('Spazio pieno: elimina qualche replay'); return false; } },
};
async function saveReplay(s, auto) {
  if (s.noReplay) return;
  const g = s.g, list = store.get('replays');
  const rec = Object.assign({}, s.rec, { end: g.tick, names: g.players.map(p => p.name), winners: g.over ? g.over.winners : null });
  const item = { id: Date.now().toString(36), date: Date.now(), ev: Game.V, name: g.players.map(p => p.name).join(' · '), len: g.tick, map: g.map.type, data: await Net.zip(rec), pin: !auto };
  list.unshift(item);
  // tieni i fissati e gli ultimi 10
  let n = 0; const keep = list.filter(r => r.pin || n++ < 10);
  store.set('replays', keep);
}
/* ---------- partita in corso («Continua») e slot di salvataggio, come in WebSoccer ----------
   wf.current = la schermaglia che si sta giocando (si salva da sola); wf.slots = 6 slot scelti dal giocatore.
   Una voce è { title, sub, at, tick, data } con data = registro compresso (setup + comandi + turno raggiunto).
   Con un account le due chiavi si tengono in pari col server (api/data): vince la copia più recente. */
const SLOT_N = 6, SAVE_KEYS = ['current', 'slots'];
const syncInfo = () => { try { return JSON.parse(localStorage.getItem('wf.sync') || '{}') || {}; } catch (e) { return {}; } };
function savesGet(k) { try { return JSON.parse(localStorage.getItem('wf.' + k) || 'null'); } catch (e) { return null; } }
function savesSet(k, v, at) {
  try { localStorage.setItem('wf.' + k, JSON.stringify(v)); } catch (e) { toast('Spazio pieno: elimina qualche replay'); return false; }
  const si = syncInfo(); si[k] = at || Date.now(); if (app.user) si.uid = app.user.id;
  localStorage.setItem('wf.sync', JSON.stringify(si));
  if (!at) savesPush(k);
  return true;
}
const pushT = {};
function savesPush(k, now) {
  if (!app.user) return;
  clearTimeout(pushT[k]);
  pushT[k] = setTimeout(async () => {
    try {
      const r = await api('data', { key: k, at: syncInfo()[k], v: savesGet(k) });
      if (r.ok === false && r.data && r.data[k]) { savesSet(k, r.data[k].v, r.data[k].at); if (!app.game) render(); }   // altrove c'è una copia più nuova
    } catch (e) { /* senza rete o troppo grande: resta sul dispositivo */ }
  }, now ? 0 : 1500);
}
async function savesPull() {
  if (!app.user) return;
  try {
    const r = await api('data'), d = r.data || {};
    let si = syncInfo(), ch = false;
    // salvataggi di un altro account su questo dispositivo: si lasciano i suoi e si prendono quelli di chi è entrato
    if (si.uid && si.uid !== app.user.id) { for (const k of SAVE_KEYS) localStorage.removeItem('wf.' + k); si = {}; ch = true; }
    si.uid = app.user.id; localStorage.setItem('wf.sync', JSON.stringify(si));
    for (const k of SAVE_KEYS) {
      const sv = d[k], mine = si[k] || 0;
      if (sv && sv.at > mine) { savesSet(k, sv.v, sv.at); ch = true; }
      else if (mine > (sv ? sv.at : 0)) savesPush(k, true);
    }
    if (ch && !app.game && ['home', 'saves'].includes(topScreen())) render();
  } catch (e) { /* si riprova al prossimo accesso */ }
}
function savesForget() { const si = syncInfo(); if (si.uid) { for (const k of SAVE_KEYS) localStorage.removeItem('wf.' + k); localStorage.removeItem('wf.sync'); } }
function slotsGet() {
  let s = savesGet('slots');
  if (!Array.isArray(s)) {
    s = [];
    // i salvataggi della vecchia lista finiscono nei primi slot
    const old = store.get('saves');
    if (old.length) { for (const o of old.slice(0, SLOT_N)) s.push({ title: o.name, sub: fmtTime(o.tick), at: o.date, tick: o.tick, data: o.data }); savesSet('slots', s); localStorage.removeItem('wf.saves'); }
  }
  while (s.length < SLOT_N) s.push(null);
  return s.slice(0, SLOT_N);
}
const saveDate = t => new Date(t).toLocaleString(I18n.locale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const playing = () => !!(S && app.game && S.mode === 'local' && !app.game.opt.tutorial && !S.g.over);
async function snap(s) {
  // oltre ai comandi (servono al replay) si salva la fotografia esatta della partita: al caricamento si riparte
  // da lì, senza rigiocare niente, e un aggiornamento delle regole non rovina più i salvataggi
  const g = s.g, c = Renderer.cam, mid = Renderer.screenToWorld(c.w * c.zoom / 2, c.h * c.zoom / 2);
  const rec = Object.assign({}, s.rec, { tick: g.tick, speed: s.speed, st: Game.save(g), seen: Array.from(Renderer.seen), cx: Math.round(mid.x), cy: Math.round(mid.y), nr: s.noReplay ? 1 : 0 });
  const cpu = g.players.filter(p => p.i !== s.me).map(p => p.name);
  return { title: 'Schermaglia contro ' + (cpu.length === 1 ? cpu[0] : cpu.length + ' avversari'),
    sub: `${(MAP_TYPES[g.map.type] || {}).name || 'Mappa'} · ${fmtTime(g.tick)} di gioco`, at: Date.now(), tick: g.tick, ev: Game.V, st: 1, data: await Net.zip(rec) };
}
let autoBusy = false;
async function autoSave() {
  if (!playing() || autoBusy || S.g.tick < 60) return;
  autoBusy = true;
  try { const s = S, e = await snap(s); if (S === s && playing()) savesSet('current', e); } catch (e) { /* si riprova */ }
  autoBusy = false;
}
setInterval(() => { if (playing() && !S.paused) autoSave(); }, 30000);
addEventListener('pagehide', autoSave);
const curSub = c => `${esc(c.title)} · ${esc(c.sub)} · salvata il ${saveDate(c.at)}`;
async function loadEntry(e, n, sure) {
  // salvataggio fatto con regole di gioco precedenti: ricostruendolo la battaglia va in modo diverso
  if (!sure && !e.st && (e.ev || 1) !== Game.V) {
    const d = dialog(`<h2>Salvataggio di una versione precedente</h2><p>«${esc(e.title)}» è stato fatto con una versione precedente del gioco, che salvava solo le mosse. Le unità ora si muovono in modo diverso, quindi questa partita non si può più ricostruire. I salvataggi fatti da adesso in poi non hanno questo problema.</p>
      <div class="actions"><button class="btn pill suggested" data-k="new">Inizia una nuova battaglia</button><button class="btn pill destructive-text" data-k="del">Elimina questo salvataggio</button><button class="btn pill" data-k="no">Annulla</button></div>`);
    const k = x => d.el.querySelector(`[data-k=${x}]`);
    k('no').onclick = d.close;
    k('new').onclick = () => { d.close(); if (app.game) endGame(); go('skirmish'); };
    k('del').onclick = () => { d.close(); const c = savesGet('current'); if (c && c.at === e.at && c.tick === e.tick) savesSet('current', null); const l = slotsGet(), i = l.findIndex(x => x && x.at === e.at && x.tick === e.tick); if (i >= 0) { l[i] = null; savesSet('slots', l); } if (!app.game) render(); toast('Salvataggio eliminato'); };
    return;
  }
  let rec; try { rec = await Net.unzip(e.data); if (!rec || !rec.setup) throw 0; } catch (x) { const d = dialog('<h2>Slot danneggiato</h2><p>Questo salvataggio non si può leggere.</p><div class="actions"><button class="btn pill">Chiudi</button></div>'); d.el.querySelector('button').onclick = d.close; return; }
  if (app.game) endGame();
  savesSet('current', e);
  if (!rec.st) { startGame({ mode: 'local', setup: rec.setup, me: rec.me, speed: rec.speed || 1, rec, until: rec.tick }); if (n) toast('Caricato lo slot ' + n); return; }
  const st = rec.st, seen = rec.seen, old = (e.ev || 1) !== Game.V || rec.nr;
  delete rec.st; delete rec.seen;
  try { startGame({ mode: 'local', setup: rec.setup, me: rec.me, speed: rec.speed || 1, rec, state: st }); }
  catch (x) { console.error(x); if (app.game) endGame(); const d = dialog('<h2>Slot danneggiato</h2><p>Questo salvataggio non si può leggere.</p><div class="actions"><button class="btn pill">Chiudi</button></div>'); d.el.querySelector('button').onclick = d.close; return; }
  S.noReplay = !!old;   // i comandi registrati con altre regole non danno un replay fedele
  if (seen) Renderer.setSeen(seen);
  if (rec.cx != null) Renderer.centerOn(rec.cx, rec.cy);
  if (n) toast('Caricato lo slot ' + n);
}
function continueGame() { const c = savesGet('current'); if (c) loadEntry(c); }
async function slotSave(i, done) {
  const e = playing() ? await snap(S) : savesGet('current');
  if (!e) return;
  if (playing()) savesSet('current', e);
  const s = slotsGet(); s[i] = Object.assign({}, e, { at: Date.now() });
  if (savesSet('slots', s)) { toast(`Salvato nello slot ${i + 1}`); done(); }
}
function slotsHTML() {
  const cur = playing() || savesGet('current');
  return slotsGet().map((s, i) => `<div class="row slot-row"><span class="row-icon${s ? ' accent' : ''}">${ICON.swords}</span>
    <div class="row-text"><div class="row-title">${s ? `Slot ${i + 1} · ${esc(s.title)}` : `Slot ${i + 1} · vuoto`}</div>
      <div class="row-sub">${s ? `${esc(s.sub)} · salvato il ${saveDate(s.at)}` : cur ? 'Libero: puoi salvarci la partita in corso' : 'Libero'}</div></div>
    <span class="slot-actions">${s ? `<button class="btn small suggested" data-sl="${i}">Carica</button>` : ''}
      ${cur ? `<button class="btn small" data-ss="${i}">${s ? 'Sovrascrivi' : 'Salva qui'}</button>` : ''}
      ${s ? `<button class="btn small flat" data-sd="${i}" title="Svuota lo slot">✕</button>` : ''}</span></div>`).join('');
}
function slotsBind(v, done) {
  const cur = () => playing() || savesGet('current');
  v.querySelectorAll('[data-ss]').forEach(b => b.onclick = () => {
    const i = +b.dataset.ss, s = slotsGet()[i];
    if (s) confirmBox(`Sovrascrivere lo slot ${i + 1}?`, `Il salvataggio «${s.title}» del ${saveDate(s.at)} verrà sostituito dalla partita in corso.`, 'Sovrascrivi', () => slotSave(i, done), true);
    else slotSave(i, done);
  });
  v.querySelectorAll('[data-sd]').forEach(b => b.onclick = () => {
    const i = +b.dataset.sd, s = slotsGet()[i]; if (!s) return;
    confirmBox(`Svuotare lo slot ${i + 1}?`, `Il salvataggio «${s.title}» verrà eliminato.`, 'Svuota', () => { const l = slotsGet(); l[i] = null; savesSet('slots', l); done(); }, true);
  });
  v.querySelectorAll('[data-sl]').forEach(b => b.onclick = () => {
    const i = +b.dataset.sl, s = slotsGet()[i]; if (!s) return;
    if (cur()) confirmBox(`Caricare lo slot ${i + 1}?`, 'La partita in corso verrà sostituita da quella salvata. Se vuoi tenerla, salvala prima in uno slot.', 'Carica', () => loadEntry(s, i + 1));
    else loadEntry(s, i + 1);
  });
}
screens.saves = () => {
  const cur = savesGet('current');
  return {
    title: 'Salva e carica',
    html: `<div class="group"><div class="group-desc">${cur ? `Partita in corso: <b>${curSub(cur)}</b>. Si salva da sola mentre giochi; qui puoi metterne una copia in uno slot.` : 'Nessuna partita in corso. Gli slot si riempiono dal menù ☰ → «Salva la partita» durante una schermaglia.'}
      ${app.user ? ' I salvataggi seguono il tuo account su ogni dispositivo.' : app.server ? ' Con un account li ritrovi su ogni dispositivo.' : ''}</div><div class="boxed-list">
      ${cur ? row({ icon: ICON.play, tint: 'green', title: 'Continua la partita', sub: curSub(cur), act: 'continue' }) : ''}
      ${slotsHTML()}</div></div>`,
    bind(v) {
      const c = v.querySelector('[data-act=continue]'); if (c) c.onclick = continueGame;
      slotsBind(v, rerender);
    },
  };
};
// in partita: gli stessi slot in una finestra
function slotsDialog() {
  const d = dialog(`<h2>Salva e carica</h2><p>Scegli lo slot. La partita in corso si salva comunque da sola: la ritrovi con «Continua» nel menù.</p><div class="boxed-list" style="text-align:left" id="slotBox"></div><div class="actions"><button class="btn pill" data-c>Chiudi</button></div>`, { wide: true });
  const box = d.el.querySelector('#slotBox');
  const fill = () => { box.innerHTML = slotsHTML(); slotsBind(box, fill); };
  fill();
  d.el.querySelector('[data-c]').onclick = d.close;
}
screens.replays = () => {
  const reps = store.get('replays');
  const d = t => new Date(t).toLocaleString(I18n.locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return {
    title: 'Replay delle partite',
    html: `<div class="group"><div class="group-desc">Le ultime 10 battaglie si registrano da sole; quelle fissate restano. I replay stanno solo su questo dispositivo.</div><div class="boxed-list">
      ${reps.length ? reps.map(r => `<div class="row"><span class="row-icon">${ICON.tv}</span><div class="row-text"><div>${esc(r.name)}</div><div class="row-sub">${d(r.date)} · ${fmtTime(r.len)} · ${esc((MAP_TYPES[r.map] || {}).name || '')}</div></div>
        <span class="suffix"><button class="btn small" data-pin="${r.id}" title="Fissa">${r.pin ? '📌' : '📍'}</button><button class="btn small suggested" data-play="${r.id}">Guarda</button><button class="btn small flat" data-delr="${r.id}">✕</button></span></div>`).join('') : '<div class="row"><div class="row-text dim">Ancora nessun replay.</div></div>'}
    </div></div>`,
    bind(v) {
      v.querySelectorAll('[data-delr]').forEach(b => b.onclick = () => { store.set('replays', store.get('replays').filter(s => s.id !== b.dataset.delr)); render(); });
      v.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => { const l = store.get('replays'); const r = l.find(x => x.id === b.dataset.pin); if (r) r.pin = !r.pin; store.set('replays', l); render(); });
      v.querySelectorAll('[data-play]').forEach(b => b.onclick = async () => {
        const it = store.get('replays').find(s => s.id === b.dataset.play); if (!it) return;
        const rec = await Net.unzip(it.data);
        if ((it.ev || 1) !== Game.V) toast('Replay di una versione precedente: la battaglia può andare in modo diverso da com’era', 5);
        startGame({ mode: 'replay', setup: rec.setup, me: rec.me, speed: 1, rec });
      });
    },
  };
};

/* ---------------- classifica, impostazioni, aiuto ---------------- */
function rankDetail(r) {
  return `<div class="rk-detail"><div class="rk-cells"><div class="rk-cell"><b>${r.games}</b><span>Partite online</span></div><div class="rk-cell"><b>${r.wins}</b><span>Vinte</span></div><div class="rk-cell"><b>${r.losses}</b><span>Perse</span></div>
    <div class="rk-cell"><b>${r.games ? Math.round(100 * r.wins / r.games) + '%' : '—'}</b><span>Vittorie</span></div></div></div>`;
}
screens.ranking = () => {
  if (!canSocial()) return Object.assign({ title: 'Classifica', narrow: true }, needAccount('entrare in classifica'));
  const R = app.ranking;
  if (!R) return {
    title: 'Classifica', sub: 'Comandanti di WebFrontline', narrow: true,
    html: `<div class="status-page">${ICON.medal}<p class="dim">${app.rankErr ? esc(app.rankErr) : 'Caricamento…'}</p></div>`,
    bind() { if (app.rankErr) return void (app.rankErr = ''); api('ranking?t=' + Date.now()).then(b => { app.ranking = b; }).catch(e => { app.rankErr = e.message; }).then(() => { if (topScreen() === 'ranking' && !app.game) render(); }); },
  };
  const me = R.me, pos = R.rows.findIndex(r => r.id === me.id) + 1;
  const line = (r, i) => `<button class="row activatable rk-row${r.id === me.id ? ' me' : ''}" data-rk="${esc(r.id)}">
      <span class="rk-pos">${i + 1}</span><span class="row-icon av-icon">${avImg(avatarOf(r.avatar, r.username), 'av-row')}</span>
      <span class="row-text"><span class="row-title">${esc(r.username)}</span><div class="row-sub">${r.wins} vinte · ${r.losses} perse · ${r.games} partite</div></span>
      <span class="suffix"><b class="rk-pts">${r.pts}</b></span></button>${app.rankOpen === r.id ? rankDetail(r) : ''}`;
  return {
    title: 'Classifica', sub: 'Comandanti di WebFrontline', narrow: true,
    html: `<div class="group"><div class="rk-me">${avImg(myAvatar(), 'av-lg')}
      <div class="rk-me-text"><div class="rk-me-name">${esc(app.user.username)}</div>
        <div class="dim">${me.hidden ? 'Non compari in classifica' : pos ? `${pos}º posto` : 'Gioca una partita online per entrare in classifica'}</div></div>
      <div class="rk-me-pts"><b>${me.pts}</b><span>punti</span></div></div>
      ${rankDetail(me)}
      <div class="boxed-list"><div class="row"><span class="row-text"><span class="row-title">Mostrami in classifica</span><div class="row-sub">Se lo spegni continui a guadagnare punti, ma gli altri non ti vedono</div></span>
        <button class="switch${me.hidden ? '' : ' on'}" id="rkShow" aria-label="Mostrami in classifica"></button></div></div></div>
    <div class="group"><div class="group-title">Classifica · ${R.rows.length} ${R.rows.length === 1 ? 'giocatore' : 'giocatori'}</div><div class="boxed-list">
      ${R.rows.map(line).join('') || '<div class="row"><span class="row-text dim">Ancora nessuno in classifica: vinci una partita!</span></div>'}
    </div></div>
    <div class="group"><div class="group-title">Come si guadagnano i punti</div><div class="boxed-list rk-rules">
      <div class="row"><span class="row-text"><span class="row-title">Contro altri giocatori</span><div class="row-sub">Vittoria 20 punti, più 5 per ogni avversario umano oltre il primo</div></span></div>
      <div class="row"><span class="row-text"><span class="row-title">Contro sole CPU, online o in schermaglia</span><div class="row-sub">Conta il livello più alto fra le CPU avversarie: facile 5, normale 8, difficile 11, brutale 14</div></span></div>
      <div class="row"><span class="row-text"><span class="row-title">Sconfitte</span><div class="row-sub">Tolgono la metà dei punti che avresti vinto</div></span></div>
    </div></div>
    <div class="group-desc">Valgono le partite durate almeno due minuti. Le schermaglie contro la CPU danno punti se hai fatto l'accesso: al massimo 10 al giorno. Il tutorial e le partite da ospite non contano.</div>`,
    bind(v) {
      v.querySelectorAll('[data-rk]').forEach(b => b.onclick = () => { app.rankOpen = app.rankOpen === b.dataset.rk ? null : b.dataset.rk; rerender(); });
      v.querySelector('#rkShow').onclick = async () => { try { const r = await api('profile', { rank: !!me.hidden }); Object.assign(app.user, r.user); app.ranking = null; rerender(); } catch (e) { toast(e.message); } };
    },
  };
};
// la lingua dell'account sta anche sul server: le email (inviti, nuova password) arrivano in quella lingua
function syncLang() { if (app.user && app.user.lang !== I18n.lang) api('profile', { lang: I18n.lang }).then(r => { if (app.user && r.user) app.user.lang = r.user.lang; }).catch(() => {}); }
screens.settings = () => ({
  title: 'Impostazioni',
  html: `<div class="group"><div class="group-title">Audio</div><div class="boxed-list">
    <div class="row"><div class="row-text">Effetti</div><input type="range" min="0" max="1" step="0.05" data-v="sfx" value="${prefs.sfx}"></div>
    <div class="row"><div class="row-text">Musica</div><input type="range" min="0" max="1" step="0.05" data-v="music" value="${prefs.music}"></div>
    <div class="row"><div class="row-text">Voce degli annunci<div class="row-sub">Usa la sintesi vocale del dispositivo</div></div><input type="range" min="0" max="1" step="0.1" data-v="voice" value="${prefs.voice}"></div>
  </div></div>
  <div class="group"><div class="group-title">Lingua</div><div class="boxed-list">
    <div class="row"><div class="row-text">Lingua del gioco<div class="row-sub">Il cambio ricarica la pagina.</div></div><select class="dropdown small" id="langSel" data-raw>${I18n.LANGS.map(([k, n]) => `<option value="${k}" ${k === I18n.lang ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  </div></div>
  <div class="group"><div class="group-title">Visuale e comandi</div><div class="boxed-list">
    <div class="row"><div class="row-text">Grafica<div class="row-sub">La pixel art è più leggera: provala se il gioco va a scatti. Il cambio ricarica la pagina.</div></div><select class="dropdown small" id="gfxSel"><option value="real" ${prefs.gfx !== 'pixel' ? 'selected' : ''}>Realistica</option><option value="pixel" ${prefs.gfx === 'pixel' ? 'selected' : ''}>Pixel art</option></select></div>
    <div class="row"><div class="row-text">Ingrandimento</div>${sel('zoom', [[1, '1×'], [2, '2×'], [3, '3×'], [4, '4×']], prefs.zoom)}</div>
    <div class="row"><div class="row-text">Velocità di scorrimento</div>${sel('scroll', [[0.5, 'Lenta'], [1, 'Normale'], [1.6, 'Veloce'], [2.4, 'Velocissima']], prefs.scroll)}</div>
    <div class="row"><div class="row-text">Scorrimento ai bordi dello schermo</div><button class="switch ${prefs.edge ? 'on' : ''}" data-b="edge"></button></div>
    <div class="row"><div class="row-text">Barre dell'energia</div>${sel('bars', [['sel', 'Solo selezionati'], ['all', 'Sempre se danneggiati']], prefs.bars)}</div>
    ${!app.user ? `<label class="row entry-row"><span class="lbl">Nome da ospite</span><input class="entry" data-name value="${esc(prefs.name)}" maxlength="20"></label>` : ''}
  </div></div>
  ${app.user ? '<div class="center"><button class="btn flat destructive-text" id="delAcc">Elimina l\'account</button></div>' : ''}`,
  bind(v) {
    v.querySelector('#langSel').onchange = e => I18n.set(e.target.value);
    v.querySelector('#gfxSel').onchange = e => { prefs.gfx = e.target.value; savePrefs(); location.reload(); };
    v.querySelectorAll('[data-v]').forEach(el => el.oninput = () => { prefs[el.dataset.v] = +el.value; SFX.setVolume(el.dataset.v, +el.value); savePrefs(); });
    v.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { prefs[el.dataset.f] = el.dataset.f === 'bars' ? el.value : +el.value; savePrefs(); applyPrefs(); });
    v.querySelectorAll('[data-b]').forEach(el => el.onclick = () => { prefs[el.dataset.b] = !prefs[el.dataset.b]; el.classList.toggle('on'); savePrefs(); });
    const nm = v.querySelector('[data-name]'); if (nm) nm.onchange = () => { prefs.name = nm.value.trim().slice(0, 20) || 'Comandante'; savePrefs(); };
    const del = v.querySelector('#delAcc');
    if (del) del.onclick = () => {
      const d = dialog(`<h2>Eliminare l'account?</h2><p>Si perdono punti e statistiche. Scrivi la password per confermare.</p><div class="boxed-list"><label class="row entry-row"><input class="entry" type="password" id="dpw" placeholder="Password"></label></div><div class="actions"><button class="btn pill destructive" id="dok">Elimina</button><button class="btn pill" id="dno">Annulla</button></div>`);
      d.el.querySelector('#dno').onclick = d.close;
      d.el.querySelector('#dok').onclick = async () => { try { await api('account/delete', { password: d.el.querySelector('#dpw').value }); d.close(); savesForget(); app.user = null; Net.close(); toast('Account eliminato'); home(); } catch (e) { toast(e.message); } };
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
      <b>I soldi stanno nel deposito</b>: la barra <b>Deposito</b> sotto i crediti dice quanto puoi tenere. Quando è piena il minerale raccolto va perso: costruisci dei <b>Silos</b> (150 $ l'uno) per allargarla.
      <b>Cerca e attacca</b>: seleziona le truppe e premi ${TOUCH() ? '<b>🔎 Cerca e attacca</b>' : '<span class="keycap">C</span> o il pulsante <b>Cerca e attacca</b>'}: girano la mappa da sole e attaccano i nemici che trovano, finché non dai un altro ordine.
      <b>Hai sbagliato costruzione?</b> ${TOUCH() ? 'Tieni premuta la sua icona, oppure toccala quando è pronta e premi <b>↩ Rimborsa</b>' : 'Clicca la <b>✕</b> rossa sulla sua icona (o premi <span class="keycap">Canc</span> mentre la stai posando)'}: riprendi tutti i soldi e puoi costruire altro.<br>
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
  // se c'è da ricostruire la partita la schermata di caricamento compare subito, prima del primo fotogramma
  wasLoading = !!S.ffTo; loadFrom = 0; $('#loadScreen').hidden = !S.ffTo; $('#loadFill').style.width = '0%'; $('#loadPct').textContent = '0%';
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
  if (S && S.mode === 'online' && S.code === m.code && !S.g.over && !S.resync) {
    // già in partita: ricollegamento dopo una caduta della linea (i turni persi arrivano nel registro)
    if (m.log) { for (const [n, c] of m.log) S.onTurn(n, c); S.onTurn(m.n || 0); }
    return;
  }
  const opt = { mode: 'online', setup: m.setup, me: m.you, speed: m.speed || 1, code: m.code };
  if (m.resume) { opt.rec = { turns: m.log || [] }; opt.until = (m.n || 0) * TURN_TICKS; }
  startGame(opt);
  if (m.resume) { for (const [n, c] of m.log || []) S.onTurn(n, c); S.onTurn(m.n || 0); S.rec.turns = []; logMsg('Rientro nella partita…'); }
  Net.p2p.start(S, app.user.id, !!(app.config && app.config.p2p));
}
function endGame() {
  tutEnd();
  if (S && S.mode === 'online') { Net.p2p.stop(); Net.send({ t: 'leave' }); localStorage.removeItem('wf.resume'); app.room = null; }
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
      if (e.m === 'silos') logMsg('Depositi pieni: il minerale raccolto va perso. Costruisci un <b>Silo</b> (scheda Edifici, costa 150 $).');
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
    if (S.mode === 'local' && !app.game.opt.tutorial) {
      savesSet('current', null);   // partita finita: niente più «Continua»
      // punti in classifica anche per le schermaglie: conta il livello più alto fra le CPU nemiche
      const lvs = g.players.filter(p => p.ai && Game.isEnemy(g, me, p.i)).map(p => Object.keys(AI_NAMES).indexOf(p.ai)), lv = Object.keys(AI_NAMES)[Math.max(...lvs, 0)];
      if (app.user && lvs.length) api('skirmish', { won, lv, ticks: g.tick }).then(r => {
        Object.assign(app.user, r.user); app.ranking = null;
        const el = $('#endPts'), txt = r.delta > 0 ? `+${r.delta} punti in classifica` : r.delta < 0 ? `${r.delta} punti in classifica` : r.why === 'short' ? 'Partita sotto i due minuti: niente punti' : r.why === 'limit' ? 'Niente punti: hai raggiunto il limite di schermaglie valide per ora' : '';
        app.game && (app.game.pts = txt); if (el) el.textContent = txt; else if (txt) toast(txt);
      }).catch(() => {});
      else if (!app.user && won) app.game.pts = 'Accedi con un account per guadagnare punti in classifica';
    }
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
  const d = dialog(`<h2>${S.mode === 'replay' ? 'Fine del replay' : won ? 'Vittoria!' : 'Sconfitta'}</h2><p>Durata ${fmtTime(g.tick)}</p><p id="endPts" class="end-pts">${esc((app.game && app.game.pts) || '')}</p>${statsTable(g)}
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
      ${local && !app.game.opt.tutorial ? '<button class="btn pill" data-k="save">Salva la partita</button>' : ''}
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
  if (k('save')) k('save').onclick = slotsDialog;
  autoSave();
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
  k('quit').onclick = () => confirmBox('Uscire dalla partita?', S.mode === 'online' ? 'La CPU prenderà il comando delle tue forze.' : playing() ? 'La partita resta salvata: la riprendi con «Continua» dal menù principale.' : 'Si torna al menù principale.', 'Esci', async () => { d.close(); if (playing()) { try { savesSet('current', await snap(S)); } catch (e) { /* resta l'ultimo salvataggio automatico */ } } else if (S.mode !== 'replay' && !S.g.over) saveReplay(S, true); endGame(); }, !playing());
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
    $('#grid').innerHTML = list.map(t => { const d = UNITS[t] || BUILDINGS[t]; return `<button class="bb" data-t="${t}" title="${esc(d.name)} – ${d.cost} $\n${esc(d.desc)}"><img src="${Sprites.iconSrc(t, p.color)}" alt=""><span class="ov"></span><span class="cx" role="button" title="Annulla e recupera i soldi">✕</span><span class="cost">${d.cost}</span><span class="cnt"></span><span class="st"></span><span class="nm">${esc(d.name)}</span></button>`; }).join('');
    $('#grid').querySelectorAll('.bb').forEach(b => {
      let hold = 0, held = false;
      b.onclick = e => performance.now() < noBuildUntil ? null : buildClick(b.dataset.t, e.shiftKey ? 5 : 1);
      b.oncontextmenu = e => { e.preventDefault(); if (app.touch) { if (!held) { held = true; noBuildUntil = performance.now() + 900; clearTimeout(hold); cancelBuild(b.dataset.t); } return; } S.send({ c: 'cancel', t: b.dataset.t }); SFX.play('click'); };
      // la ✕ nell'angolo annulla subito l'ultimo in coda (anche l'edificio già pronto) e restituisce i soldi
      b.querySelector('.cx').onclick = e => { e.stopPropagation(); cancelBuild(b.dataset.t); };
      // a tocco la ✕ non c'è (si sbaglierebbe dito): tenendo premuta l'icona si annulla
      b.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; held = false; clearTimeout(hold); hold = setTimeout(() => { if (!held) { held = true; noBuildUntil = performance.now() + 900; cancelBuild(b.dataset.t); } }, 450); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(hold));
      b.addEventListener('click', e => { if (held) { held = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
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
    b.classList.toggle('queued', items.length > 0);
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
  $('#cash').textContent = Math.floor(p.credits).toLocaleString(I18n.locale());
  // deposito: i crediti oltre la capienza non si possono incassare, servono i silos
  const full = p.cap > 0 && p.credits >= p.cap, hasRef = (p.cnt.raffineria || 0) > 0;
  $('#store').hidden = !p.cap;
  $('#sfill').style.width = Math.min(100, p.credits / Math.max(1, p.cap) * 100) + '%';
  $('#stext').textContent = full ? (hasRef ? 'Deposito PIENO: costruisci un silo' : 'Deposito pieno') : `Deposito ${Math.floor(p.credits).toLocaleString(I18n.locale())} / ${p.cap.toLocaleString(I18n.locale())}`;
  $('#store').classList.toggle('full', full && hasRef);
  const sb = document.querySelector('.bb[data-t=silo]'); if (sb) sb.classList.toggle('need', full && hasRef);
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
// annulla una costruzione (in corso, in coda o già pronta da posare) e recupera quanto pagato finora
let noBuildUntil = 0;   // dopo una pressione lunga il dito che si alza non deve rimettere in coda la stessa cosa
function cancelBuild(t) {
  const p = myPlayer(); if (!p || !S || S.mode === 'replay') return;
  const q = p.q[BUILDINGS[t] ? 'struct' : UNITS[t].cat], it = [...q].reverse().find(x => x.t === t);
  if (!it) return;
  S.send({ c: 'cancel', t, all: true });
  if (ui.place && ui.place.t === t) { ui.mode = null; ui.place = null; }
  SFX.play('click');
  toast(`${(BUILDINGS[t] || UNITS[t]).name} annullato` + (it.paid > 0 ? `: recuperati ${Math.round(it.paid)} $` : ''));
}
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
  return `<button data-c="stop">Stop</button><button data-c="guard">Guardia</button><button data-c="scatter">Sparpaglia</button>${dep ? '<button data-c="deploy">' + (us.some(u => u.d.deploy) ? 'Apri' : us.some(u => u.d.mines) ? 'Posa mina' : 'Scarica') + '</button>' : ''}<button data-c="amove">Avanza attaccando</button>${us.some(u => u.d.w.length && u.lay !== 'air' && !u.hv) ? '<button data-c="hunt" title="Le truppe girano la mappa da sole e attaccano i nemici che trovano (C)">Cerca e attacca</button>' : ''}`;
}
function selIds(filter) { return [...ui.sel].map(id => S.g.byId.get(id)).filter(e => e && !e.dead && e.o === S.me && e.k === 'u' && (!filter || filter(e))).map(e => e.id); }
function command(c) {
  const g = S.g;
  if (c === 'amove') { ui.mode = 'amove'; return; }
  if (['stop', 'guard', 'scatter', 'deploy', 'hunt'].includes(c)) { const ids = selIds(); if (ids.length) { S.send({ c, ids }); SFX.play('click'); if (c === 'hunt') toast('Cerca e attacca: le truppe girano la mappa finché non trovano il nemico'); } return; }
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
    btns = ui.mode === 'place' ? [['ok', '✓ Posa', ui.place && ui.place.ok ? 'go' : 'off'], ['refund', '↩ Rimborsa'], ['esc', '✕ Chiudi']] : [['esc', '✕ Annulla']];
  } else if (us.length) {
    const cnt = {}; for (const u of us) cnt[u.t] = (cnt[u.t] || 0) + 1;
    label = us.length === 1 ? UNITS[us[0].t].name : us.length + ' unità';
    btns = [['amove', '⚔ Attacca'], ...(us.some(u => u.d.w.length && u.lay !== 'air' && !u.hv) ? [['hunt', '🔎 Cerca e attacca']] : []), ['stop', '■ Stop']];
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
  else if (k === 'refund') { if (ui.place) cancelBuild(ui.place.t); }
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
  if ((e.key === 'Delete' || e.key === 'Backspace') && ui.mode === 'place' && ui.place) { e.preventDefault(); cancelBuild(ui.place.t); return; }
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
    case 'c': command('hunt'); break;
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
let lastT = performance.now(), demoSkip = false, demoAcc = 0, wasLoading = false, loadFrom = 0;
function frame(now) {
  requestAnimationFrame(frame);   // prima di tutto: un errore in un fotogramma non deve fermare il gioco
  const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
  try {
    if (S) {
      S.update(dt * 1000);
      // dietro ai menù la battaglia è sfocata dal vetro: basta mezza risoluzione e un fotogramma su due
      Renderer.setLow(!app.game);
      // caricamento di un salvataggio o rientro online: la partita viene ricostruita dietro una schermata con
      // la barra, senza mostrare la battaglia che scorre veloce; il campo compare quando è tutto pronto
      const loading = !!(app.game && S.ffTo);
      if (loading !== wasLoading) { wasLoading = loading; $('#loadScreen').hidden = !loading; if (loading) loadFrom = S.g.tick; else { sideCache = ''; infoCache = ''; } }
      if (loading) {
        const pc = Math.max(0, Math.min(100, Math.floor((S.g.tick - loadFrom) / Math.max(1, S.ffTo - loadFrom) * 100)));
        $('#loadFill').style.width = pc + '%'; $('#loadPct').textContent = pc + '%';
        $('#loadTitle').textContent = S.mode === 'online' ? 'Rientro nella partita…' : 'Carico la partita…';
        Renderer.track();
      } else if (app.game) { gameFrame(dt); Renderer.frame(S.alpha, dt); }
      else { demoFrame(dt); demoSkip = !demoSkip; demoAcc += dt; if (!demoSkip) { Renderer.frame(S.alpha, demoAcc); demoAcc = 0; } }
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
  $('#waitBox').hidden = !(S.mode === 'online' && S.waiting && g.tick > 0);
  $('#waitText').textContent = 'In attesa degli altri giocatori…';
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
  { t: 'Il deposito', d: () => 'Sotto i crediti c\'è la barra <b>Deposito</b>: è quanto denaro puoi tenere. Quando è piena il minerale che i raccoglitori portano va <b>perso</b>. Costruisci un <b>Silo</b> (costa poco) per allargarla.',
    hl: () => '.bb[data-t=silo]', done: () => hasB('silo') },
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
    try { app.config = await api('config'); app.server = true; Net.fast = app.config.rt; const me = await api('me'); app.user = me.user; syncLang(); } catch (e) { app.server = false; }
    // link d'invito alla registrazione: ?invito=ABCD-EFGH
    const inv = new URLSearchParams(location.search).get('invito');
    if (inv) { app.inviteCode = inv.toUpperCase().slice(0, 9); history.replaceState(null, '', location.pathname); }
    // link dell'email per la password dimenticata: ?reset=…
    const rs = new URLSearchParams(location.search).get('reset');
    if (rs) { app.resetToken = rs.slice(0, 200); history.replaceState(null, '', location.pathname); }
  }
  if (app.user) Net.connect();
  home();
  if (app.inviteCode && !app.user && app.server) go('auth', 'register');
  if (app.resetToken && app.server) resetDialog(app.resetToken);
  if (app.user) afterLogin();
  else if (new URLSearchParams(location.search).get('partita') && app.server) { toast('Accedi per entrare nella partita a cui sei stato invitato', 4); go('auth', 'login'); }
  if ('serviceWorker' in navigator && !IS_FILE && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') navigator.serviceWorker.register('sw.js').catch(() => {});
}
boot();
