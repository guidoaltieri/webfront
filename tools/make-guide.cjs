// Rifà le immagini della guida «Come funziona» (img/guida-*.jpg) con schermate vere del gioco.
// Serve un server di prova con una cartella dati vuota, per esempio:
//   PORT=8793 WF_DATA=/tmp/wf-guida node server.js
//   node tools/make-guide.cjs img
// Registra tre account di prova (luca_10, giulia_88, marco_r) e crea una stanza privata con un invito.
const { chromium } = require('playwright');
const URL = process.env.GUIDE_URL || 'http://localhost:8793/', OUT = process.argv[2] || 'img';
const W = 390, H = 844;
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const wait = (p, f, arg) => p.waitForFunction(f, arg, { timeout: 40000 });
  const open = async (name, av) => {
    const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true });
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e.message));
    await p.addInitScript(() => { const o = JSON.parse(localStorage.getItem('wf.prefs') || '{}'); o.tutAsked = true; localStorage.setItem('wf.prefs', JSON.stringify(o)); });
    await p.goto(URL); await wait(p, () => typeof app !== 'undefined' && app.stack.length);
    await p.click('[data-act=register]'); await p.fill('[name=username]', name); await p.fill('[name=password]', 'Prova-Guida-2026'); await p.fill('[name=password2]', 'Prova-Guida-2026'); await p.check('[name=privacy]');
    await p.click('#authBtn'); await wait(p, () => app.user && app.stack[app.stack.length - 1].name === 'avatar');
    await p.click(`[data-av=${av}]`); await p.click('#avDone'); await wait(p, () => app.stack.length === 1);
    return p;
  };
  const snap = async (p, f) => {
    await p.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
    await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/guida-${f}.jpg`, type: 'jpeg', quality: 72 }); console.log('ok', f);
  };
  const A = await open('luca_10', 'd3'), B = await open('giulia_88', 'd5'), C = await open('marco_r', 'd1');
  // 1. cerca giocatori: giulia tra gli amici, online
  await A.evaluate(() => go('players'));
  await wait(A, () => app.players && app.players.some(p => p.username === 'giulia_88') && document.querySelector('[data-fr]'));
  const gid = await A.evaluate(() => app.players.find(p => p.username === 'giulia_88').id);
  await A.click(`[data-fr="${gid}"]`); await A.waitForTimeout(4000);   // aspetta che l'avviso «Aggiunto agli amici» sparisca
  await snap(A, 'cerca');
  // 2. l'invito visto dall'amico
  await A.click(`[data-ch="${gid}"]`); await wait(A, () => app.room);
  await wait(B, () => document.querySelector('.scrim .actions')); await snap(B, 'invito');
  // 3. la stanza con due amici e una CPU
  await B.click('.scrim [data-i="0"]'); await wait(B, () => app.room);
  await wait(A, () => app.room && app.room.slots.filter(s => s.k === 'human').length === 2); await A.waitForTimeout(1200);
  await A.evaluate(() => { if (topScreen() !== 'room') go('room'); window.scrollTo(0, 0); const v = document.querySelector('#view, .view'); if (v) v.scrollTop = 0; });
  await snap(A, 'codice');
  await A.evaluate(() => { const el = [...document.querySelectorAll('.group-title')].find(e => /Giocatori/.test(e.textContent)); if (el) el.scrollIntoView({ block: 'start' }); });
  await snap(A, 'stanza');
  console.log(errs.length ? errs : 'nessun errore'); await b.close();
})();
