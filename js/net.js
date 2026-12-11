'use strict';
/* WebFrontline – sessioni di gioco "lockstep".
   Una sessione fa avanzare la simulazione a turni (2 passi = 133 ms a velocità normale):
   - locale (contro la CPU): i turni li crea il dispositivo stesso
   - online: i turni arrivano dal server (api/sync), uguali per tutti
   - replay: i turni vengono dalla registrazione
   Ogni sessione registra impostazione e comandi: servono per i replay e per i salvataggi. */

const Net = (() => {
  /* ---------- collegamento al server ----------
     Niente connessione permanente (così il gioco funziona anche dentro WordPress): il gioco chiama `api/sync`
     a intervalli regolari, mandando i messaggi in coda e ricevendo quello che è cambiato. In partita 5 volte al
     secondo, in una stanza una volta al secondo, nell'elenco delle partite ogni 2,5 s, altrimenti ogni 20 s
     (presenza e sfide). `cur` è il segnalibro che il server rimanda e che gli si restituisce tale e quale. */
  let handlers = new Set(), on = false, timer = null, busy = false, again = false, queue = [], status = 'chiuso';
  let cur = {}, code = '', lobby = false, inGame = false, fails = 0;
  let fastUrl = '';   // sotto WordPress: indirizzo della risposta veloce (rt.php); se non funziona si torna ad api/sync
  const info = { invites: [], declined: [], online: 0 };
  const pace = () => inGame ? 200 : code ? 1000 : lobby ? 2500 : 20000;
  function plan(ms) { clearTimeout(timer); if (on) timer = setTimeout(poll, ms); }
  async function poll() {
    if (!on) return;
    if (busy) { again = true; return; }
    busy = true; again = false;
    const out = queue, t0 = performance.now(); queue = [];
    let j = null, slow = false;
    try {
      // un invito può far partire un'email: passa dalla strada normale, dove WordPress è caricato per intero
      slow = out.some(m => m.t === 'invite');
      const r = await fetch((!slow && fastUrl) || 'api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, cur, lobby, out }) });
      if (r.status === 401 && !fastUrl) { busy = false; close(); emit({ t: 'close' }); return; }
      if (r.ok) j = await r.json();
    } catch (e) { /* senza rete: si riprova */ }
    busy = false;
    if (fastUrl && !slow && (!j || !Array.isArray(j.msgs))) { fastUrl = ''; queue = out.concat(queue); return plan(0); }
    if (!on) return;
    if (!j || !Array.isArray(j.msgs)) {
      queue = out.concat(queue).slice(-200);
      if (++fails === 3) { status = 'senza linea'; emit({ t: 'close' }); }
      return plan(Math.min(8000, 400 * fails));
    }
    if (status !== 'aperto') { status = 'aperto'; emit({ t: 'open' }); }
    fails = 0;
    cur = j.cur || {};
    for (const m of j.msgs) {
      if (m.t === 'room') { code = m.room.code; inGame = false; }
      else if (m.t === 'start') { code = m.code; inGame = true; }
      else if (m.t === 'left' || m.t === 'gone') { code = ''; inGame = false; cur = {}; }
      emit(m);
    }
    if (j.invites) info.invites = j.invites;
    info.declined = j.declined || [];
    if (j.online != null) info.online = j.online | 0;
    emit({ t: 'info', invites: info.invites, declined: info.declined, online: info.online });
    plan(again || queue.length ? 0 : Math.max(0, pace() - (performance.now() - t0)));   // cadenza fissa: il tempo della richiesta non si somma
  }
  function connect() { if (on) return; on = true; status = 'connessione'; fails = 0; plan(0); }
  function close() { on = false; clearTimeout(timer); queue = []; cur = {}; code = ''; lobby = false; inGame = false; status = 'chiuso'; }
  function send(m) {
    if (m.t === 'lobby') { lobby = !!m.v; if (on && lobby) plan(0); return; }
    queue.push(m); if (queue.length > 200) queue.shift();
    if (!on) return;
    if (busy) again = true; else plan(0);
  }
  function on_(fn) { handlers.add(fn); return () => handlers.delete(fn); }
  function emit(m) { for (const h of [...handlers]) try { h(m); } catch (e) { console.error(e); } }

  /* ---------- sessione ---------- */
  // opt: { mode: 'local'|'online'|'replay', setup, me, speed, rec (per replay/caricamento), until (tick a cui arrivare subito) }
  function Session(opt) {
    const g = opt.state ? Game.load(opt.state) : Game.create(opt.setup);   // opt.state: fotografia di un salvataggio
    const s = {
      mode: opt.mode, g, me: opt.me, setup: opt.setup, speed: opt.speed || 1, paused: false, code: opt.code || null,
      rec: { v: 1, setup: opt.setup, turns: [], me: opt.me, date: Date.now(), mode: opt.mode },
      acc: 0, alpha: 0, pending: [], turnsIn: new Map(), lastTurn: 0, nextTurn: 1, ff: 0, waiting: false, onEvents: null, hashEvery: 30,
    };
    if (opt.rec && opt.rec.turns) for (const [n, c] of opt.rec.turns) s.turnsIn.set(n, c);
    if (opt.rec && opt.mode !== 'replay') { s.rec.turns = opt.rec.turns.slice(); s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0; }
    if (opt.mode === 'replay') s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0, s.end = opt.rec.end || 0;
    s.ffTo = opt.state ? 0 : opt.until || 0;
    if (opt.state) { s.nextTurn = Math.floor(g.tick / TURN_TICKS) + 1; s.turnsIn.clear(); s.lastTurn = Math.max(s.lastTurn, s.nextTurn - 1); }
    s.send = cmd => {
      if (s.mode === 'replay' || s.g.players[s.me] === undefined) return;
      if (s.mode === 'online') { send({ t: 'cmd', c: cmd }); return; }
      cmd.p = s.me; s.pending.push(cmd);
    };
    // esegue un turno: comandi al primo passo, poi i passi restanti
    function runTurn(n, cmds) {
      if (cmds && cmds.length && s.mode !== 'replay') s.rec.turns.push([n, cmds]);
      for (let i = 0; i < TURN_TICKS; i++) {
        Game.step(g, i === 0 ? cmds : null);
        if (s.onEvents && g.ev.length) s.onEvents(g.ev, s.ff > 0);
        g.ev.length = 0;
      }
      s.nextTurn = n + 1;
      if (s.mode === 'online' && n % s.hashEvery === 0) send({ t: 'hash', n, h: Game.hash(g) });
    }
    s.update = dtMs => {
      // avanzamento veloce (caricamento di un salvataggio, rientro online)
      if (s.ffTo && s.g.tick < s.ffTo) {
        s.ff = 1;
        const t0 = performance.now();
        while (s.g.tick < s.ffTo && performance.now() - t0 < 40) { const n = s.nextTurn; runTurn(n, s.turnsIn.get(n) || null); }
        if (s.g.tick >= s.ffTo) { s.ffTo = 0; s.ff = 0; }
        return;
      }
      s.ff = 0;
      if (s.paused || g.over && s.mode !== 'replay' && s.overSeen) { s.alpha = 1; return; }
      const tickMs = 1000 / (TICKS * s.speed);
      s.acc += Math.min(dtMs, 250);
      if (s.mode === 'online') {
        // turni disponibili: se si è indietro si accelera
        const have = s.lastTurn - s.nextTurn + 1;
        // rimasti senza turni si aspetta di averne due di scorta prima di ripartire: così il movimento non va a scatti
        if (have <= 0) s.starved = true;
        if (s.starved && have < 2) { s.waiting = s.acc > tickMs * TURN_TICKS * 4; s.alpha = 1; s.acc = Math.min(s.acc, tickMs * TURN_TICKS); return; }
        s.starved = false; s.waiting = false;
        let budget = Math.floor(s.acc / (tickMs * TURN_TICKS));
        // i turni arrivano a gruppetti: con qualcuno di scorta si accelera un poco (senza scatti), con molti si recupera in fretta
        if (have > 12) budget = Math.max(budget, Math.min(have - 2, have > 40 ? 40 : 4));
        else if (have > 3) s.acc += Math.min(dtMs, 250) * 0.2 * (have - 3);
        let ran = 0;
        while (ran < budget && s.nextTurn <= s.lastTurn) { const n = s.nextTurn; runTurn(n, s.turnsIn.get(n) || null); s.turnsIn.delete(n); ran++; s.acc -= tickMs * TURN_TICKS; }
        if (s.acc < 0) s.acc = 0;
        s.alpha = Math.min(1, s.acc / (tickMs * TURN_TICKS));
        return;
      }
      if (s.mode === 'replay' && s.nextTurn > s.lastTurn && s.end && s.g.tick >= s.end) { s.alpha = 1; s.finished = true; return; }
      while (s.acc >= tickMs * TURN_TICKS) {
        s.acc -= tickMs * TURN_TICKS;
        const n = s.nextTurn;
        let cmds = null;
        if (s.mode === 'local') { cmds = s.pending.length ? s.pending : null; s.pending = []; }
        else { cmds = s.turnsIn.get(n) || null; }
        runTurn(n, cmds);
        if (s.mode === 'replay' && s.end && g.tick >= s.end) break;
      }
      s.alpha = s.acc / (tickMs * TURN_TICKS);
    };
    s.onTurn = (n, c) => { if (c && c.length) s.turnsIn.set(n, c); s.lastTurn = Math.max(s.lastTurn, n); };
    return s;
  }

  // compressione dei replay e dei salvataggi (gzip + base64, come in WebSoccer)
  async function zip(obj) {
    const txt = JSON.stringify(obj);
    if (typeof CompressionStream === 'undefined') return 'J' + txt;
    const cs = new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(cs).arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return 'Z' + btoa(bin);
  }
  async function unzip(s) {
    if (s[0] === 'J') return JSON.parse(s.slice(1));
    const bin = atob(s.slice(1)), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const ds = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(ds).text());
  }

  return { connect, close, send, on: on_, Session, zip, unzip, info, sync: () => { if (on && !busy) plan(0); }, set fast(u) { fastUrl = u || ''; }, get status() { return status; }, get code() { return code; } };
})();
