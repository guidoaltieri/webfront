'use strict';
/* WebConquest – sessioni di gioco "lockstep".
   Una sessione fa avanzare la simulazione a turni (2 passi = 133 ms a velocità normale):
   - locale (contro la CPU): i turni li crea il dispositivo stesso
   - online: i turni arrivano dal server via WebSocket, uguali per tutti
   - replay: i turni vengono dalla registrazione
   Ogni sessione registra impostazione e comandi: servono per i replay e per i salvataggi. */

const Net = (() => {
  /* ---------- WebSocket ---------- */
  let ws = null, handlers = new Set(), wantOpen = false, retry = 0, queue = [], status = 'chiuso';
  function wsURL() { return (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + location.pathname.replace(/[^/]*$/, '') + 'ws'; }
  function connect() {
    wantOpen = true;
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
    status = 'connessione';
    try { ws = new WebSocket(wsURL()); } catch (e) { status = 'errore'; return; }
    ws.onopen = () => { status = 'aperto'; retry = 0; for (const m of queue) ws.send(m); queue = []; emit({ t: 'open' }); };
    ws.onmessage = ev => { let m; try { m = JSON.parse(ev.data); } catch (e) { return; } emit(m); };
    ws.onclose = () => {
      status = 'chiuso'; emit({ t: 'close' });
      if (wantOpen) setTimeout(connect, Math.min(8000, 500 * Math.pow(2, retry++)));
    };
    ws.onerror = () => {};
  }
  function close() { wantOpen = false; if (ws) try { ws.close(); } catch (e) { /* ignora */ } ws = null; status = 'chiuso'; }
  function send(m) { const s = JSON.stringify(m); if (ws && ws.readyState === 1) ws.send(s); else { queue.push(s); if (queue.length > 50) queue.shift(); connect(); } }
  function on(fn) { handlers.add(fn); return () => handlers.delete(fn); }
  function emit(m) { for (const h of [...handlers]) try { h(m); } catch (e) { console.error(e); } }

  /* ---------- sessione ---------- */
  // opt: { mode: 'local'|'online'|'replay', setup, me, speed, rec (per replay/caricamento), until (tick a cui arrivare subito) }
  function Session(opt) {
    const g = Game.create(opt.setup);
    const s = {
      mode: opt.mode, g, me: opt.me, setup: opt.setup, speed: opt.speed || 1, paused: false, code: opt.code || null,
      rec: { v: 1, setup: opt.setup, turns: [], me: opt.me, date: Date.now(), mode: opt.mode },
      acc: 0, alpha: 0, pending: [], turnsIn: new Map(), lastTurn: 0, nextTurn: 1, ff: 0, waiting: false, onEvents: null, hashEvery: 30,
    };
    if (opt.rec && opt.rec.turns) for (const [n, c] of opt.rec.turns) s.turnsIn.set(n, c);
    if (opt.rec && opt.mode !== 'replay') { s.rec.turns = opt.rec.turns.slice(); s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0; }
    if (opt.mode === 'replay') s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0, s.end = opt.rec.end || 0;
    s.ffTo = opt.until || 0;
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
        while (s.g.tick < s.ffTo && performance.now() - t0 < 30) { const n = s.nextTurn; runTurn(n, s.turnsIn.get(n) || null); }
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
        if (have <= 0) { s.waiting = s.acc > tickMs * TURN_TICKS * 3; s.alpha = 1; s.acc = Math.min(s.acc, tickMs * TURN_TICKS); return; }
        s.waiting = false;
        let budget = Math.floor(s.acc / (tickMs * TURN_TICKS));
        if (have > 3) budget = Math.max(budget, Math.min(have - 1, have > 40 ? 40 : 3));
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

  return { connect, close, send, on, Session, zip, unzip, get status() { return status; } };
})();
