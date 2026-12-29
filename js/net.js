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
  let okAt = 0, slowGame = false;   // okAt: ultima risposta buona del server; slowGame: i turni arrivano dal canale diretto, basta chiedere meno spesso
  const pace = () => inGame ? (slowGame ? 400 : 200) : code ? 1000 : lobby ? 2500 : 20000;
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
    fails = 0; okAt = performance.now();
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
      all: new Map(), direct: false,   // online: tutti i turni con comandi conosciuti; direct = i turni arrivano dal canale diretto
      acc: 0, alpha: 0, pending: [], turnsIn: new Map(), lastTurn: 0, nextTurn: 1, ff: 0, waiting: false, onEvents: null, hashEvery: 30,
    };
    if (opt.rec && opt.rec.turns) for (const [n, c] of opt.rec.turns) { s.turnsIn.set(n, c); s.all.set(n, c); }
    if (opt.rec && opt.mode !== 'replay') { s.rec.turns = opt.rec.turns.slice(); s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0; }
    if (opt.mode === 'replay') s.lastTurn = opt.rec.turns.length ? opt.rec.turns[opt.rec.turns.length - 1][0] : 0, s.end = opt.rec.end || 0;
    s.ffTo = opt.state ? 0 : opt.until || 0;
    if (opt.state) { s.nextTurn = Math.floor(g.tick / TURN_TICKS) + 1; s.turnsIn.clear(); s.lastTurn = Math.max(s.lastTurn, s.nextTurn - 1); }
    s.send = cmd => {
      if (s.mode === 'replay' || s.g.players[s.me] === undefined) return;
      if (s.mode === 'online') { if (!P2P.sendCmd(s, cmd)) send({ t: 'cmd', c: cmd }); return; }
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
        if (s.starved && have < (s.direct ? 1 : 2)) { s.waiting = s.acc > tickMs * TURN_TICKS * 4; s.alpha = 1; s.acc = Math.min(s.acc, tickMs * TURN_TICKS); return; }
        s.starved = false; s.waiting = false;
        let budget = Math.floor(s.acc / (tickMs * TURN_TICKS));
        // i turni arrivano a gruppetti: con qualcuno di scorta si accelera un poco (senza scatti), con molti si recupera in fretta
        if (have > 12) budget = Math.max(budget, Math.min(have - 2, have > 40 ? 40 : 4));
        else if (s.direct) { if (have > 1) s.acc += Math.min(dtMs, 250) * 0.3 * (have - 1); }   // canale diretto: niente scorta, i turni si eseguono appena arrivano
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
    s.onTurn = (n, c) => { if (c && c.length) { s.all.set(n, c); if (n >= s.nextTurn) s.turnsIn.set(n, c); } s.lastTurn = Math.max(s.lastTurn, n); };
    return s;
  }

  /* ---------- collegamento diretto tra i giocatori (WebRTC) ----------
     Passando dal server ogni comando fa due giri di api/sync: mezzo secondo di ritardo. Con il canale diretto un
     giocatore fa da «centro» (lo sceglie il server: di norma chi ospita): riceve i comandi degli altri, chiude un
     turno ogni 133 ms e lo manda subito a tutti. Il server resta l'arbitro: decide chi è il centro, tiene il
     registro dei turni (il centro glieli riporta) e riprende lui a scandirli se il centro sparisce, va in secondo
     piano o qualcuno non riesce ad aprire il canale. I segnali per aprire i canali passano da api/sync.
     Canale: {n, c} un turno · {sync, log} i turni che mancano · {need} chiedili · {c} un comando · {live} il centro è attivo. */
  const P2P = (() => {
    let s = null, me = '', on = false, ice = null, cand = '', hub = '', wait = -1, slots = [], timer = null;
    let active = false, askedAt = 0, next = 0, due = 0, bucket = [], up = [], upTo = 0, upAt = 0, lastP2P = 0, rsSeen = 0;
    let peers = new Map();   // centro: uid → { pc, ch, open }
    let link = null, tries = 0, retryAt = 0, needAt = 0, hubLive = false;   // gli altri: il canale verso il centro
    const RTC = typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : null;
    const ms = () => TURN_TICKS * 1000 / (TICKS * (s.speed || 1));
    const tx = (ch, o) => { try { if (ch && ch.readyState === 'open') ch.send(JSON.stringify(o)); } catch (e) { /* canale chiuso */ } };
    const kill = x => { if (!x) return; try { if (x.ch) x.ch.close(); } catch (e) { /* già chiuso */ } try { x.pc.close(); } catch (e) { /* già chiuso */ } };
    // offerta/risposta complete di indirizzi: un solo messaggio a testa (i segnali viaggiano con api/sync, piano)
    const gathered = pc => new Promise(res => {
      if (pc.iceGatheringState === 'complete') return res();
      const t = setTimeout(res, 2500);
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
    function reset() { for (const p of peers.values()) kill(p); peers = new Map(); kill(link); link = null; hubLive = false; tries = 0; retryAt = 0; }
    function start(session, uid, enabled) {
      stop();
      s = session; me = uid; on = !!enabled && !!RTC; cand = ''; hub = ''; wait = -1; slots = []; active = false; askedAt = 0; lastP2P = 0; rsSeen = 0; bucket = []; up = [];
      if (!on) return;
      fetch('api/ice').then(r => r.json()).then(j => { ice = Array.isArray(j.ice) ? j.ice : []; }).catch(() => { ice = []; });
      timer = setInterval(tick, 25);
    }
    function stop() {
      if (timer) clearInterval(timer); timer = null;
      if (active) off();
      reset(); slowGame = false; if (s) s.direct = false; s = null;
    }
    // --- chi fa da centro ---
    function off() {
      if (!active) return;
      active = false;
      if (next - 1 > upTo) { send({ t: 'ht', n: next - 1, log: up }); up = []; upTo = next - 1; }
      send({ t: 'hubOff' });
      for (const p of peers.values()) tx(p.ch, { live: 0 });
    }
    const others = () => slots.filter(x => x.k === 'human' && x.on && !x.gone && x.uid !== me);
    function tick() {
      if (!s || !on || ice === null) return;
      const now = performance.now(), netOk = now - okAt < 2000;
      if (cand === me) {
        const ready = !document.hidden && !s.g.over && !s.ffTo && others().every(x => { const p = peers.get(x.uid); return p && p.open; });
        if (active && !ready && netOk) off();
        if (!active && ready && netOk && !hub && wait < 0 && s.nextTurn > 3 && now - askedAt > 3000) { askedAt = now; send({ t: 'hubOn' }); }
        if (active) {
          // senza risposta dal server da 2 secondi il centro si ferma: tra poco il server riprende lui i turni
          if (!netOk || s.paused) due = Math.max(due, now);
          else while (now >= due) {
            const c = bucket.length ? bucket : null; bucket = [];
            for (const p of peers.values()) tx(p.ch, { n: next, c });
            s.onTurn(next, c); if (c) up.push([next, c]);
            lastP2P = next; next++; due += ms();
            if (now - due > 2000) due = now;   // dopo un blocco lungo non si rincorre il tempo perso
          }
          if (now - upAt > (up.length ? 250 : 600) && next - 1 > upTo) { upAt = now; send({ t: 'ht', n: next - 1, log: up }); up = []; upTo = next - 1; }
        }
      } else if (cand && !link && now >= retryAt && tries < 8 && !document.hidden && !s.g.over && !s.ffTo) connect();
      const d = active || !!(link && link.open && hubLive);
      if (d !== s.direct) { s.direct = d; slowGame = d && !active; emit({ t: 'direct', v: d }); }
    }
    // --- gli altri: canale verso il centro ---
    async function connect() {
      const to = cand, l = link = { pc: new RTC({ iceServers: ice }), ch: null, open: false, id: Math.random().toString(36).slice(2, 10), to };
      tries++; retryAt = performance.now() + 4000 + tries * 1500;
      const fail = () => { if (link !== l) return; kill(l); link = null; hubLive = false; };
      l.ch = l.pc.createDataChannel('wf');
      l.ch.onopen = () => { if (link !== l) return; l.open = true; tries = 0; needAt = performance.now(); tx(l.ch, { need: s.lastTurn + 1 }); };
      l.ch.onclose = fail;
      l.ch.onmessage = e => { if (link === l) fromHub(e.data); };
      l.pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(l.pc.connectionState)) fail(); };
      setTimeout(() => { if (link === l && !l.open) fail(); }, 12000);
      try {
        await l.pc.setLocalDescription(await l.pc.createOffer());
        await gathered(l.pc);
        if (link === l) send({ t: 'sig', to, d: { k: 'o', id: l.id, sdp: l.pc.localDescription.sdp } });
      } catch (e) { fail(); }
    }
    function fromHub(raw) {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!s || !m) return;
      if ('live' in m) { hubLive = !!m.live; if (hubLive) tx(link.ch, { need: s.lastTurn + 1 }); return; }
      if (m.sync != null) { for (const e of m.log || []) if (e[0] > s.lastTurn) s.onTurn(e[0], e[1]); s.onTurn(m.sync); lastP2P = Math.max(lastP2P, m.sync); hubLive = true; return; }
      if (m.n == null || m.n <= s.lastTurn) return;
      if (m.n === s.lastTurn + 1) { s.onTurn(m.n, m.c); lastP2P = m.n; hubLive = true; }
      else if (performance.now() - needAt > 300) { needAt = performance.now(); tx(link.ch, { need: s.lastTurn + 1 }); }   // un buco: si chiedono i turni che mancano
    }
    // --- il centro: canali dagli altri ---
    async function answer(from, d) {
      kill(peers.get(from));
      const p = { pc: new RTC({ iceServers: ice }), ch: null, open: false };
      peers.set(from, p);
      const gone = () => { if (peers.get(from) === p) { kill(p); peers.delete(from); } };
      p.pc.ondatachannel = e => {
        p.ch = e.channel;
        p.ch.onopen = () => { p.open = true; tx(p.ch, { live: active ? 1 : 0 }); };
        p.ch.onclose = gone;
        p.ch.onmessage = ev => fromPeer(from, p, ev.data);
      };
      p.pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(p.pc.connectionState)) gone(); };
      try {
        await p.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        await p.pc.setLocalDescription(await p.pc.createAnswer());
        await gathered(p.pc);
        if (peers.get(from) === p) send({ t: 'sig', to: from, d: { k: 'a', id: d.id, sdp: p.pc.localDescription.sdp } });
      } catch (e) { gone(); }
    }
    function fromPeer(from, p, raw) {
      let m; try { m = JSON.parse(raw); } catch (e) { return; }
      if (!s || !m) return;
      if (m.need != null) {
        if (!active) return tx(p.ch, { live: 0 });
        const a = m.need | 0, log = [];
        for (const [n, c] of s.all) if (n >= a && n < next) log.push([n, c]);
        log.sort((x, y) => x[0] - y[0]);
        return tx(p.ch, { sync: next - 1, log });
      }
      const c = m.c, seat = slots.find(x => x.uid === from);
      if (!active || !c || typeof c !== 'object' || !seat || seat.gone || !Number.isInteger(seat.pi) || c.c === 'drop' || raw.length > 4000 || bucket.length >= 400) return;
      c.p = seat.pi; bucket.push(c);
    }
    // --- messaggi del server ---
    function onMsg(m) {
      if (!s || !on) return;
      if (m.t === 'presence') { slots = m.slots || []; return; }
      if (m.t === 'sig') {
        const d = m.d || {};
        if (d.k === 'o' && cand === me && RTC && ice) answer(m.from, d);
        else if (d.k === 'a' && link && link.id === d.id && m.from === link.to) link.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }).catch(() => {});
        return;
      }
      if (m.t === 'pc') { if (active) for (const c of m.c || []) bucket.push(c); return; }
      if (m.t === 'hubGo') {
        if (cand !== me) { send({ t: 'hubOff' }); return; }
        active = true; next = m.n + 1; due = performance.now() + ms(); upTo = m.n; upAt = performance.now(); up = []; bucket = []; lastP2P = m.n; hub = me;
        s.onTurn(m.n);
        for (const p of peers.values()) tx(p.ch, { live: 1 });
        return;
      }
      if (m.t === 'hub') {
        const was = cand;
        cand = m.cand || ''; hub = m.hub || ''; wait = m.wait;
        if (active && hub !== me) { active = false; for (const p of peers.values()) tx(p.ch, { live: 0 }); }
        if (hub !== cand || !hub) hubLive = false;
        // il server sta riprendendo i turni: gli si dice fin dove si è arrivati (qualcuno può averne ricevuti più di lui)
        if (wait >= 0) { const log = []; for (const [n, c] of s.all) if (n > wait) log.push([n, c]); send({ t: 'have', n: s.lastTurn, log }); }
        // il server è ripartito da un turno precedente a quelli ricevuti sul canale: la partita si ricarica dal registro
        else if (!hub && m.rs !== rsSeen) { rsSeen = m.rs; if (lastP2P > m.rs) { s.resync = true; send({ t: 'resume', code: s.code }); } lastP2P = 0; }
        if (cand !== was) reset();
      }
    }
    function sendCmd(ses, cmd) {
      if (ses !== s || !on) return false;
      if (active) { cmd.p = s.me; bucket.push(cmd); return true; }
      if (link && link.open && hubLive) { tx(link.ch, { c: cmd }); return true; }
      return false;
    }
    return { start, stop, onMsg, sendCmd, get info() { return { on, cand, hub, active, hubLive, open: !!(link && link.open), peers: [...peers.values()].filter(p => p.open).length, wait, tries }; } };
  })();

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

  return { connect, close, send, on: on_, Session, zip, unzip, info, p2p: P2P, sync: () => { if (on && !busy) plan(0); }, set fast(u) { fastUrl = u || ''; }, get status() { return status; }, get code() { return code; } };
})();
