'use strict';
/* WebFrontline – motore della partita. Indipendente dal DOM e deterministico:
   stessa impostazione + stessi comandi agli stessi passi = stessa partita (online "lockstep", replay).
   Regole: solo g.rnd() come casualità; niente Math.random / sin / cos / atan2; si scorrono solo array.

   Entità (g.ents): unità { k:'u' } ed edifici { k:'b' }; proiettili in g.projs.
   Comandi: { p: giocatore, c: tipo, ... } applicati all'inizio del passo (vedi exec). */

const Game = (() => {
  const FACTORY_OF = { inf: 'caserma', veh: 'officina', air: 'eliporto', nav: 'cantiereNavale' };
  const SUB = [[0, 0], [-6, -6], [6, -6], [-6, 6], [6, 6]];   // posti della fanteria dentro la cella

  /* ---------------- creazione ---------------- */
  function create(setup) {
    const opts = Object.assign({ credits: 5000, crates: true, sw: true, units: 'mcv', fog: true, ai: 'normale', regrow: true }, setup.opts || {});
    const map = MapGen.generate({ seed: setup.seed, type: setup.map.type, size: setup.map.size, theme: setup.map.theme, players: setup.map.players || setup.players.length });
    const W = map.w, H = map.h, N = W * H;
    const g = {
      seed: setup.seed >>> 0, rs: (setup.seed ^ 0x9e3779b9) | 0, tick: 0, opts, map, W, H,
      ter: map.ter, ore: map.ore, gem: map.gem, mines: map.mines,
      bmap: new Int32Array(N), vmap: new Int32Array(N), mine: new Int8Array(N),
      ents: [], byId: new Map(), nextId: 1, projs: [], players: [], ev: [], crates: [], timers: [], reveals: [],
      over: null, pf: PathFinder(W, H), sh: null, shW: Math.ceil(W / 4), shH: Math.ceil(H / 4), blds: [], units: [],
    };
    // posizioni di partenza: quella scelta o, se manca, a sorte
    const free = map.spawns.map((s, i) => i).filter(i => !setup.players.some(p => p.start === i));
    for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(rnd(g) * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
    setup.players.forEach((sp, i) => {
      const start = sp.start != null && sp.start >= 0 && sp.start < map.spawns.length ? sp.start : free.shift();
      g.players.push({
        i, name: sp.name || 'Giocatore ' + (i + 1), fac: FACTIONS[sp.faction] ? sp.faction : 'C', color: sp.color | 0, team: sp.team | 0,
        ai: sp.ai || null, uid: sp.uid || null, start, lastHitU: -999, credits: opts.credits, cap: 0, power: 0, drain: 0, low: false, radar: false,
        q: { struct: [], inf: [], veh: [], air: [], nav: [] }, ready: null, sw: {}, prim: {}, cnt: {}, defeated: false, spied: [],
        st: { built: 0, lost: 0, killed: 0, bKilled: 0, bLost: 0, ore: 0, spent: 0 }, aiS: null, lowWarn: 0, lastHit: -999, hitAt: null,
      });
    });
    for (const d of map.derricks) addBuilding(g, 'pozzo', -1, d.x, d.y, true);
    for (const p of g.players) {
      const s = map.spawns[p.start];
      startForces(g, p, s.x, s.y);
    }
    updatePlayers(g);
    return g;
  }
  function startForces(g, p, x, y) {
    const u = (t, dx, dy) => { const c = freeCellNear(g, x + dx, y + dy, 'land'); if (c >= 0) spawnUnit(g, t, p.i, c % g.W, (c / g.W) | 0); };
    const f = p.fac;
    u('mcv', 0, 0);
    if (g.opts.units === 'base' || g.opts.units === 'army') {
      u('fante', -2, 2); u('fante', -1, 2); u('fante', 2, 2); u(f === 'C' ? 'carroLeggero' : 'carroPesante', 2, -2);
    }
    if (g.opts.units === 'army') {
      u('razziere', 0, 3); u('razziere', 1, 3); u(f === 'C' ? 'carroMedio' : 'carroPesante', -2, -2); u(f === 'C' ? 'jeep' : 'contraerea', 3, 0);
      u(f === 'C' ? 'artiglieria' : 'lanciamissili', -3, 0); u('geniere', 0, -3);
    }
  }

  // generatore a seme salvato nello stato (mulberry32)
  function rnd(g) {
    let a = g.rs = (g.rs + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }

  /* ---------------- utilità sulle celle ---------------- */
  const cellOf = (g, x, y) => clamp(Math.floor(y / CELL), 0, g.H - 1) * g.W + clamp(Math.floor(x / CELL), 0, g.W - 1);
  const cx = (g, k) => (k % g.W) * CELL + CELL / 2, cy = (g, k) => Math.floor(k / g.W) * CELL + CELL / 2;
  const layerOf = d => d.loco === 'naval' ? 'nav' : d.loco === 'heli' || d.loco === 'plane' ? 'air' : 'land';
  function passFor(g, layer) {
    if (layer === 'nav') return k => g.ter[k] === T.WATER && !g.bmap[k];
    return k => LAND_OK[g.ter[k]] === 1 && !g.bmap[k];
  }
  function freeCellNear(g, x, y, layer, avoid) {
    const pass = passFor(g, layer);
    x = clamp(x, 0, g.W - 1); y = clamp(y, 0, g.H - 1);
    return g.pf.nearest(x, y, k => pass(k), k => pass(k) && !g.vmap[k] && !(avoid && avoid.has(k)), 3000);
  }
  const isEnemy = (g, a, b) => a !== b && a >= 0 && b >= 0 && (g.players[a].team === 0 || g.players[a].team !== g.players[b].team);
  const isAlly = (g, a, b) => a === b || (a >= 0 && b >= 0 && g.players[a].team !== 0 && g.players[a].team === g.players[b].team);
  const flying = u => u.k === 'u' && u.z > 4;

  /* ---------------- creazione di unità ed edifici ---------------- */
  function spawnUnit(g, t, o, x, y, opt = {}) {
    const d = UNITS[t];
    const u = {
      id: g.nextId++, k: 'u', t, d, o, x: x * CELL + CELL / 2, y: y * CELL + CELL / 2, hp: d.hp, mhp: d.hp,
      f: opt.f != null ? opt.f : 8, tf: 8, z: 0, ord: null, q: [], path: null, pi: 0, cell: y * g.W + x, nxt: -1, blk: 0,
      tgt: 0, cd: d.w.map(() => 0), sub: 0, ammo: d.ammo || 0, cargo: d.cap ? [] : null, inv: 0, idle: 0, scan: (g.nextId * 7) % 8,
      lay: layerOf(d), mines: d.mines || 0, born: g.tick,
    };
    if (d.harv) u.hv = { st: 'find', load: 0, val: 0, wait: 0, tc: -1 };
    if (d.sub) u.sub = 1;
    if (d.cat === 'inf') u.sp = (u.id % 5);
    if (u.lay !== 'air' && d.cat !== 'inf') { if (!g.vmap[u.cell]) g.vmap[u.cell] = u.id; }
    g.ents.push(u); g.byId.set(u.id, u);
    if (o >= 0) { g.players[o].st.built++; }
    return u;
  }
  function addBuilding(g, t, o, x, y, instant) {
    const d = BUILDINGS[t];
    const b = {
      id: g.nextId++, k: 'b', t, d, o, bx: x, by: y, w: d.w, h: d.h, x: (x + d.w / 2) * CELL, y: (y + d.h / 2) * CELL,
      hp: d.hp, mhp: d.hp, built: instant ? -999 : g.tick, rep: false, sell: 0, rally: -1, tf: 24, cd: 0, tgt: 0, dk: 0, c4: 0, inv: 0, scan: g.nextId % 6,
    };
    for (let yy = 0; yy < d.h; yy++) for (let xx = 0; xx < d.w; xx++) {
      const k = (y + yy) * g.W + x + xx; g.bmap[k] = b.id; g.bv = (g.bv || 0) + 1; g.ore[k] = 0; g.gem[k] = 0; g.mine[k] = 0;
    }
    g.ents.push(b); g.byId.set(b.id, b);
    return b;
  }

  /* ---------------- regole di costruzione ---------------- */
  const has = (p, t) => (p.cnt[t] || 0) > 0;
  function canBuild(g, p, t) {
    const d = UNITS[t] || BUILDINGS[t];
    if (!d || d.noBuild || p.defeated) return false;
    if (d.fac && d.fac !== p.fac) return false;
    if (BUILDINGS[t] && !has(p, 'cantiere')) return false;
    if (BUILDINGS[t] && d.super && !g.opts.sw) return false;
    if (UNITS[t] && !has(p, FACTORY_OF[d.cat])) { if (d.cat !== 'air' || !(has(p, 'eliporto') || has(p, 'aeroporto'))) return false; }
    for (const r of d.req || []) if (!has(p, r)) return false;
    if (d.limit && countUnits(g, p.i, t) + queued(p, t) >= d.limit) return false;
    if (UNITS[t] && d.cat === 'air') { const pads = (p.cnt.eliporto || 0) + (p.cnt.aeroporto || 0); if (countCat(g, p.i, 'air') + p.q.air.length >= pads) return false; }
    return true;
  }
  const queued = (p, t) => Object.values(p.q).reduce((s, q) => s + q.filter(x => x.t === t).length, 0);
  const countUnits = (g, o, t) => g.units.filter(u => u.o === o && u.t === t).length + g.units.reduce((s, u) => s + (u.o === o && u.cargo ? u.cargo.filter(c => c.t === t).length : 0), 0);
  const countCat = (g, o, c) => g.units.filter(u => u.o === o && u.d.cat === c).length;
  const buildTime = t => Math.max(30, Math.round((UNITS[t] || BUILDINGS[t]).cost * BUILD_TIME_K));
  // posizione valida per un edificio (x, y = angolo in alto a sinistra)
  function canPlace(g, o, t, x, y) {
    const d = BUILDINGS[t], W = g.W;
    if (x < 0 || y < 0 || x + d.w > W || y + d.h > g.H) return false;
    for (let yy = 0; yy < d.h; yy++) for (let xx = 0; xx < d.w; xx++) {
      const k = (y + yy) * W + x + xx;
      if (g.bmap[k] || g.vmap[k]) return false;
      if (d.water ? g.ter[k] !== T.WATER : !LAND_OK[g.ter[k]]) return false;
    }
    // niente fanteria sotto
    const x0 = x * CELL, y0 = y * CELL, x1 = (x + d.w) * CELL, y1 = (y + d.h) * CELL;
    for (const u of g.units) if (u.lay !== 'air' && u.x >= x0 - 4 && u.x <= x1 + 4 && u.y >= y0 - 4 && u.y <= y1 + 4) return false;
    // vicino alla propria base (entro 2 celle da un edificio proprio; i muri solo vicino ad altri muri o edifici)
    const R = 2;
    for (let yy = y - R; yy < y + d.h + R; yy++) for (let xx = x - R; xx < x + d.w + R; xx++) {
      if (xx < 0 || yy < 0 || xx >= W || yy >= g.H) continue;
      const b = g.bmap[yy * W + xx]; if (!b) continue;
      const e = g.byId.get(b);
      if (e && e.o === o && (!e.d.wall || d.wall)) return true;
    }
    return false;
  }

  /* ---------------- comandi ---------------- */
  function exec(g, cmd) {
    const p = g.players[cmd.p];
    if (!p || (p.defeated && cmd.c !== 'drop')) return;
    const mine = id => { const e = g.byId.get(id); return e && e.o === p.i && !e.dead ? e : null; };
    const units = () => (Array.isArray(cmd.ids) ? cmd.ids.slice(0, 200) : []).map(mine).filter(e => e && e.k === 'u');
    switch (cmd.c) {
      case 'move': case 'amove': groupMove(g, units(), cmd.x | 0, cmd.y | 0, cmd.c === 'amove', !!cmd.q); break;
      case 'attack': {
        const t = g.byId.get(cmd.t);
        if (!t || t.dead) break;
        for (const u of units()) setOrder(u, { t: 'attack', id: t.id, force: !!cmd.f }, !!cmd.q);
        break;
      }
      case 'fire': for (const u of units()) setOrder(u, { t: 'fire', x: cmd.x | 0, y: cmd.y | 0 }, !!cmd.q); break;
      case 'stop': for (const u of units()) { u.ord = null; u.q = []; u.tgt = 0; stopPath(g, u); if (u.hv) u.hv.st = 'idle'; } break;
      // cerca e attacca: il gruppo gira la mappa seguendo gli stessi punti (o.s) e combatte chi incontra
      case 'hunt': { const us = units().filter(u => u.d.w.length && u.lay !== 'air' && !u.hv); const s = (g.tick * 31 + (us[0] ? us[0].id : 0)) | 0; for (const u of us) setOrder(u, { t: 'hunt', s, n: 0 }); break; }
      case 'guard': for (const u of units()) setOrder(u, { t: 'guard', x: Math.floor(u.x / CELL), y: Math.floor(u.y / CELL) }); break;
      case 'scatter': for (const u of units()) { const c = freeCellNear(g, Math.floor(u.x / CELL) + Math.floor(rnd(g) * 5) - 2, Math.floor(u.y / CELL) + Math.floor(rnd(g) * 5) - 2, u.lay === 'air' ? 'land' : u.lay); if (c >= 0) setOrder(u, { t: 'move', x: c % g.W, y: (c / g.W) | 0 }); } break;
      case 'deploy': for (const u of units()) deploy(g, u); break;
      case 'enter': {
        const t = g.byId.get(cmd.t);
        if (!t || t.dead) break;
        for (const u of units()) if (u.id !== t.id) setOrder(u, { t: 'enter', id: t.id }, !!cmd.q);
        break;
      }
      case 'harvest': for (const u of units()) if (u.hv) { u.ord = null; stopPath(g, u); u.hv.st = 'find'; u.hv.pref = (cmd.y | 0) * g.W + (cmd.x | 0); } break;
      case 'build': {
        const t = cmd.t, d = UNITS[t] || BUILDINGS[t];
        if (!d || !canBuild(g, p, t)) break;
        const qn = BUILDINGS[t] ? 'struct' : d.cat, q = p.q[qn];
        if (q.length >= 12 || (qn === 'struct' && q.length >= 1)) {
          const it = q.find(x => x.t === t && x.hold); if (it) it.hold = false;
          break;
        }
        const it = q.find(x => x.t === t && x.hold); if (it) { it.hold = false; break; }
        q.push({ t, prog: 0, paid: 0, hold: false, done: false });
        break;
      }
      case 'cancel': {
        for (const qn in p.q) {
          const q = p.q[qn];
          // si toglie l'ultimo in coda di quel tipo; il primo in costruzione va prima in pausa, poi si annulla
          for (let i = q.length - 1; i >= 0; i--) if (q[i].t === cmd.t) {
            const it = q[i];
            if (i === 0 && !it.hold && !it.done && it.prog > 0 && !cmd.all) { it.hold = true; break; }
            p.credits += it.paid; q.splice(i, 1);
            if (qn === 'struct' && p.ready === it.t) p.ready = null;
            break;
          }
        }
        break;
      }
      case 'place': {
        const q = p.q.struct, it = q[0];
        if (!it || !it.done || it.t !== cmd.t) break;
        if (!canPlace(g, p.i, it.t, cmd.x | 0, cmd.y | 0)) break;
        const b = addBuilding(g, it.t, p.i, cmd.x | 0, cmd.y | 0);
        q.shift(); p.ready = null;
        event(g, { e: 'place', x: b.x, y: b.y, o: p.i, t: b.t });
        if (b.d.free) {
          const c = freeCellNear(g, b.bx + 1, b.by + b.h, 'land');
          if (c >= 0) spawnUnit(g, b.d.free, p.i, c % g.W, (c / g.W) | 0, { f: 8 });
        }
        break;
      }
      case 'sell': {
        const b = mine(cmd.t);
        if (b && b.k === 'b' && !b.sell && b.built + 2 < g.tick) { b.sell = g.tick; event(g, { e: 'sell', x: b.x, y: b.y, o: p.i }); }
        break;
      }
      case 'repair': { const b = mine(cmd.t); if (b && b.k === 'b') b.rep = !b.rep; break; }
      case 'rally': { const b = mine(cmd.t); if (b && b.k === 'b' && b.d.factory) b.rally = clamp(cmd.y | 0, 0, g.H - 1) * g.W + clamp(cmd.x | 0, 0, g.W - 1); break; }
      case 'primary': { const b = mine(cmd.t); if (b && b.k === 'b' && b.d.factory) p.prim[b.d.factory] = b.id; break; }
      case 'sw': superWeapon(g, p, cmd); break;
      case 'surrender': defeat(g, p, true); break;
      case 'drop': if (!p.ai) { p.ai = 'normale'; p.dropped = true; event(g, { e: 'msg', m: p.name + ' ha lasciato la partita: comanda la CPU.' }); } break;
      case 'ally': break;
    }
  }
  function setOrder(u, o, queue) {
    if (queue && (u.ord || u.q.length)) { if (u.q.length < 16) u.q.push(o); return; }
    u.ord = o; u.q = []; u.tgt = 0; u.path = null; u.pi = 0; u.blk = 0;
    if (u.hv && o.t !== 'harvest') u.hv.st = o.t === 'enter' ? 'ret' : 'idle';
  }
  function stopPath(g, u) { u.path = null; u.pi = 0; if (u.nxt >= 0 && g.vmap[u.nxt] === u.id) g.vmap[u.nxt] = 0; u.nxt = -1; }

  // spostamento di gruppo: ogni mezzo riceve una cella diversa vicino alla meta, la fanteria si divide le celle a 4 a 4
  function groupMove(g, us, x, y, am, queue) {
    if (!us.length) return;
    x = clamp(x, 0, g.W - 1); y = clamp(y, 0, g.H - 1);
    const taken = new Set();
    const byLayer = { land: [], nav: [], air: [] };
    for (const u of us) byLayer[u.lay].push(u);
    for (const layer of ['land', 'nav', 'air']) {
      const list = byLayer[layer]; if (!list.length) continue;
      const pass = layer === 'air' ? () => true : passFor(g, layer);
      let infSlot = 0, infCell = -1;
      // la meta di ognuno è la casella libera più vicina al punto scelto tra quelle che può davvero raggiungere
      // (stessa zona di terra o d'acqua): cliccando oltre il mare o su una roccia si va fin dove si può
      const lab = layer === 'air' ? null : zones(g, layer), NN = g.W * g.H;
      for (const u of list) {
        let c;
        const ls = lab ? lab[cellOf(g, u.x, u.y)] : 0, mine = k => !ls || lab[k] === ls;
        if (u.d.cat === 'inf') {
          if (infCell < 0 || infSlot >= 4 || !mine(infCell)) { infCell = g.pf.nearest(x, y, () => true, k => pass(k) && mine(k) && !taken.has(k) && !occupiedStill(g, k), NN); infSlot = 0; if (infCell >= 0) taken.add(infCell); }
          c = infCell; infSlot++; u.sp = infSlot;   // ognuno il suo posto nella cella (1–4)
        } else {
          c = g.pf.nearest(x, y, () => true, k => pass(k) && mine(k) && !taken.has(k) && !occupiedStill(g, k, u.id), NN);
          if (c >= 0) taken.add(c);
        }
        if (c < 0) continue;
        setOrder(u, { t: 'move', x: c % g.W, y: (c / g.W) | 0, am }, queue);
      }
    }
  }
  function occupiedStill(g, k, self) {
    const id = g.vmap[k]; if (!id || id === self) return false;
    const o = g.byId.get(id); return o && !o.ord && !o.path;
  }

  function deploy(g, u) {
    const d = u.d;
    if (d.deploy) {   // mezzo da cantiere → cantiere 3×3 centrato
      const x = Math.floor(u.x / CELL) - 1, y = Math.floor(u.y / CELL) - 1;
      if (g.vmap[u.cell] === u.id) g.vmap[u.cell] = 0;
      if (u.nxt >= 0 && g.vmap[u.nxt] === u.id) g.vmap[u.nxt] = 0;
      if (canPlaceDeploy(g, u, x, y)) {
        kill(g, u, null, true);
        const b = addBuilding(g, 'cantiere', u.o, x, y);
        event(g, { e: 'place', x: b.x, y: b.y, o: u.o, t: 'cantiere' });
      } else { g.vmap[u.cell] = u.id; event(g, { e: 'cant', o: u.o }); }
      return;
    }
    if (d.cap && u.cargo.length) { unload(g, u); return; }
    if (d.mines && u.mines > 0) {
      const k = cellOf(g, u.x, u.y);
      if (!g.mine[k] && !g.bmap[k]) { g.mine[k] = u.o + 1; u.mines--; event(g, { e: 'mine', x: u.x, y: u.y, o: u.o }); }
    }
  }
  function canPlaceDeploy(g, u, x, y) {
    if (x < 0 || y < 0 || x + 3 > g.W || y + 3 > g.H) return false;
    for (let yy = 0; yy < 3; yy++) for (let xx = 0; xx < 3; xx++) {
      const k = (y + yy) * g.W + x + xx;
      if (g.bmap[k] || (g.vmap[k] && g.vmap[k] !== u.id) || !LAND_OK[g.ter[k]]) return false;
    }
    for (const o of g.units) if (o !== u && o.lay === 'land' && o.d.cat === 'inf' && o.x >= x * CELL && o.x < (x + 3) * CELL && o.y >= y * CELL && o.y < (y + 3) * CELL) return false;
    return true;
  }
  function unload(g, u) {
    const near = (u.lay === 'nav');
    const avoid = new Set();
    const keep = [];
    for (const c of u.cargo) {
      const k = g.pf.nearest(Math.floor(u.x / CELL), Math.floor(u.y / CELL), () => true, k => LAND_OK[g.ter[k]] && !g.bmap[k] && !g.vmap[k] && !avoid.has(k), near ? 60 : 40);
      if (k < 0 || dist(cx(g, k), cy(g, k), u.x, u.y) > CELL * 3) { keep.push(c); continue; }
      avoid.add(k);
      c.x = cx(g, k); c.y = cy(g, k); c.cell = k; c.nxt = -1; c.ord = null; c.q = []; c.path = null; c.dead = false;
      if (c.d.cat !== 'inf') g.vmap[k] = c.id;
      g.ents.push(c); g.byId.set(c.id, c);
    }
    if (keep.length < u.cargo.length) event(g, { e: 'unload', x: u.x, y: u.y, o: u.o });
    u.cargo = keep;
  }

  /* ---------------- superarmi ---------------- */
  function superWeapon(g, p, cmd) {
    const s = p.sw[cmd.s];
    if (!s || s.t > 0) return;
    const x = clamp(cmd.x | 0, 0, g.W - 1), y = clamp(cmd.y | 0, 0, g.H - 1);
    const px = x * CELL + CELL / 2, py = y * CELL + CELL / 2;
    switch (cmd.s) {
      case 'reveal': g.reveals.push({ p: p.i, x, y, r: 14, until: g.tick + 30 * TICKS }); break;
      case 'teleport': {
        const us = (cmd.ids || []).slice(0, 5).map(id => g.byId.get(id)).filter(u => u && u.k === 'u' && u.o === p.i && u.d.cat === 'veh');
        if (!us.length) return;
        const taken = new Set();
        for (const u of us) {
          const k = g.pf.nearest(x, y, () => true, k => LAND_OK[g.ter[k]] && !g.bmap[k] && !g.vmap[k] && !taken.has(k), 400);
          if (k < 0) continue;
          taken.add(k);
          event(g, { e: 'tele', x: u.x, y: u.y, o: p.i });
          stopPath(g, u); if (g.vmap[u.cell] === u.id) g.vmap[u.cell] = 0;
          u.x = cx(g, k); u.y = cy(g, k); u.cell = k; g.vmap[k] = u.id; u.ord = null; u.q = []; u.tgt = 0;
          event(g, { e: 'tele', x: u.x, y: u.y, o: p.i });
        }
        break;
      }
      case 'paradrop': g.timers.push({ at: g.tick + 3 * TICKS, f: 'para', p: p.i, x, y }); event(g, { e: 'plane', x: px, y: py, o: p.i }); break;
      case 'nuke': g.timers.push({ at: g.tick + 6 * TICKS, f: 'nuke', p: p.i, x: px, y: py }); event(g, { e: 'nukeLaunch', x: px, y: py, o: p.i, at: g.tick + 6 * TICKS }); break;
      case 'shield': {
        for (const e of g.ents) if (e.o === p.i && dist(e.x, e.y, px, py) < CELL * 2.2) e.inv = g.tick + 20 * TICKS;
        event(g, { e: 'shield', x: px, y: py, o: p.i });
        break;
      }
      default: return;
    }
    s.t = SUPERWEAPONS[cmd.s].charge * TICKS; s.ready = false;
    event(g, { e: 'swUsed', s: cmd.s, o: p.i, x: px, y: py });
  }
  function runTimers(g) {
    for (let i = g.timers.length - 1; i >= 0; i--) {
      const t = g.timers[i];
      if (t.at > g.tick) continue;
      g.timers.splice(i, 1);
      if (t.f === 'para') {
        const taken = new Set();
        for (let n = 0; n < 5; n++) {
          const k = g.pf.nearest(t.x, t.y, () => true, k => LAND_OK[g.ter[k]] && !g.bmap[k] && !taken.has(k), 300);
          if (k < 0) break;
          taken.add(k);
          const u = spawnUnit(g, 'fante', t.p, k % g.W, (k / g.W) | 0);
          u.drop = g.tick;
        }
      } else if (t.f === 'nuke') {
        explode(g, t.x, t.y, 1400, 'he', CELL * 3.8, t.p, null, 'nuke');
        event(g, { e: 'nuke', x: t.x, y: t.y });
      } else if (t.f === 'c4') {
        const b = g.byId.get(t.id);
        if (b && !b.dead) { damage(g, b, 99999, 'he', t.p, null); }
      }
    }
  }

  /* ---------------- giocatori: energia, produzione, superarmi ---------------- */
  function updatePlayers(g) {
    for (const p of g.players) { p.power = 0; p.drain = 0; p.cap = 0; p.cnt = {}; p.facN = {}; }
    const income = [];
    for (const b of g.blds) {
      if (b.o < 0) continue;
      const p = g.players[b.o], d = b.d;
      if (b.built > g.tick - 20) { p.cnt[b.t] = (p.cnt[b.t] || 0) + 1; continue; }   // appena posato: conta ma non dà ancora energia
      p.cnt[b.t] = (p.cnt[b.t] || 0) + 1;
      if (d.power > 0) p.power += Math.round(d.power * Math.max(0.25, b.hp / b.mhp)); else p.drain -= d.power;
      if (d.storage) p.cap += d.storage;
      if (d.factory) p.facN[d.factory] = (p.facN[d.factory] || 0) + 1;
      if (d.income) income.push(b);
    }
    for (const b of income) if (g.tick % TICKS === 0) { const p = g.players[b.o]; p.credits += b.d.income; p.st.ore += b.d.income; }
    for (const p of g.players) {
      if (p.defeated) continue;
      const wasLow = p.low;
      p.low = p.drain > p.power;
      if (p.low && !wasLow && g.tick - p.lowWarn > 20 * TICKS) { p.lowWarn = g.tick; event(g, { e: 'say', o: p.i, m: 'lowPower' }); }
      p.radar = has(p, 'radar') && !p.low;
      const pm = p.low ? Math.max(0.3, p.power / Math.max(1, p.drain)) : 1;
      const aiM = p.ai ? ({ facile: 0.75, normale: 1, difficile: 1.1, brutale: 1.3 }[p.ai] || 1) : 1;
      for (const qn in p.q) {
        const q = p.q[qn]; if (!q.length) continue;
        const it = q[0];
        if (!canStillBuild(g, p, it.t)) { if (!it.done) { p.credits += it.paid; q.shift(); } continue; }
        if (it.hold || it.done) { if (it.done && qn !== 'struct') finishUnit(g, p, q); continue; }
        const nf = p.facN[qn === 'struct' ? 'struct' : qn] || 0;
        if (!nf) continue;
        const total = buildTime(it.t), cost = (UNITS[it.t] || BUILDINGS[it.t]).cost;
        const rate = pm * aiM * (1 + 0.5 * Math.min(3, nf - 1));
        const spend = cost / total * rate;
        const need = Math.min(spend, cost - it.paid);
        if (p.credits < need) { if (!p.noFunds || g.tick - p.noFunds > 15 * TICKS) { p.noFunds = g.tick; event(g, { e: 'say', o: p.i, m: 'funds' }); } continue; }
        p.credits -= need; it.paid += need; p.st.spent += need;
        it.prog += rate;
        if (it.prog >= total) {
          it.prog = total; it.done = true; it.paid = cost;
          if (qn === 'struct') { p.ready = it.t; event(g, { e: 'say', o: p.i, m: 'bldReady' }); }
          else finishUnit(g, p, q);
        }
      }
      // superarmi
      if (g.opts.sw) {
        const want = {};
        for (const t in p.cnt) {
          const d = BUILDINGS[t]; if (!d) continue;
          if (d.sw) want[d.sw] = 1;
          if (d.swC && p.fac === 'C') want[d.swC] = 1;
        }
        for (const s in want) if (!p.sw[s]) p.sw[s] = { t: SUPERWEAPONS[s].charge * TICKS, ready: false };
        for (const s in p.sw) {
          if (!want[s]) { delete p.sw[s]; continue; }
          const sw = p.sw[s];
          if (sw.t > 0 && !p.low) { sw.t--; if (sw.t === 0) { sw.ready = true; event(g, { e: 'say', o: p.i, m: 'swReady', s }); } }
        }
      }
    }
  }
  function canStillBuild(g, p, t) {
    const d = UNITS[t] || BUILDINGS[t];
    if (d.fac && d.fac !== p.fac) return false;
    if (BUILDINGS[t] && !has(p, 'cantiere')) return false;
    for (const r of d.req || []) if (!has(p, r)) return false;
    return true;
  }
  function factoryFor(g, p, cat) {
    const pr = g.byId.get(p.prim[cat]);
    if (pr && !pr.dead && pr.o === p.i && pr.d.factory === cat && !pr.sell) return pr;
    let best = null;
    for (const b of g.blds) if (b.o === p.i && b.d.factory === cat && !b.sell && b.built < g.tick - 20) { if (!best || b.id < best.id) best = b; }
    return best;
  }
  function finishUnit(g, p, q) {
    const it = q[0], d = UNITS[it.t];
    const fb = factoryFor(g, p, d.cat);
    if (!fb) return;
    let u = null;
    if (d.cat === 'air') {
      // sulla piazzola libera
      const pad = g.blds.find(b => b.o === p.i && b.d.dock === (d.loco === 'heli' ? 'heli' : 'plane') && !padBusy(g, b));
      if (!pad) return;
      u = spawnUnit(g, it.t, p.i, Math.floor(pad.x / CELL), Math.floor(pad.y / CELL), { f: 24 });
      u.x = pad.x; u.y = pad.y; pad.dk = u.id; u.pad = pad.id;
    } else {
      const layer = d.cat === 'nav' ? 'nav' : 'land';
      const c = freeCellNear(g, fb.bx + (fb.w >> 1), fb.by + fb.h, layer);
      if (c < 0) return;
      u = spawnUnit(g, it.t, p.i, c % g.W, (c / g.W) | 0, { f: 8 });
      if (fb.rally >= 0) groupMove(g, [u], fb.rally % g.W, (fb.rally / g.W) | 0, false, false);
      else if (d.cat !== 'inf' || true) {
        const c2 = freeCellNear(g, (c % g.W), ((c / g.W) | 0) + 2, layer);
        if (c2 >= 0 && !u.hv) setOrder(u, { t: 'move', x: c2 % g.W, y: (c2 / g.W) | 0 });
      }
    }
    q.shift();
    event(g, { e: 'say', o: p.i, m: 'unitReady', x: u.x, y: u.y });
  }
  function padBusy(g, b) { const u = g.byId.get(b.dk); return u && !u.dead && u.pad === b.id; }

  /* ---------------- danni ---------------- */
  function event(g, e) { if (g.ev.length < 800) { e.tk = g.tick; g.ev.push(e); } }
  function damage(g, e, dmg, wh, attacker, src) {
    if (e.dead) return;
    if (e.inv > g.tick && dmg > 0) return;
    const arm = e.k === 'u' ? (flying(e) ? 'air' : e.d.armor) : e.d.armor;
    let m = ARMOR[wh] ? ARMOR[wh][arm] : 1;
    if (m === undefined) m = 1;
    if (e.k === 'u' && e.d.cat === 'inf' && wh === 'he' && e.d.armor === 'none') m = 0.9;
    const amount = dmg * m;
    if (amount === 0) return;
    e.hp -= amount;
    if (e.hp > e.mhp) e.hp = e.mhp;
    if (amount > 0 && e.o >= 0) {
      const p = g.players[e.o];
      if (src && attacker !== e.o) {
        if (g.tick - p.lastHit > 25 * TICKS && e.k === 'b') event(g, { e: 'say', o: e.o, m: 'baseAttack', x: e.x, y: e.y });
        else if (g.tick - p.lastHitU > 25 * TICKS && e.k === 'u' && !e.hv) event(g, { e: 'say', o: e.o, m: 'unitAttack', x: e.x, y: e.y });
        if (e.k === 'b') p.lastHit = g.tick; else p.lastHitU = g.tick;
        p.hitAt = { x: src.x, y: src.y, t: g.tick, id: src.id };
        // contrattacco di chi è fermo
        if (e.k === 'u' && !e.ord && !e.hv && e.d.w.length && src.k && !src.dead && isEnemy(g, e.o, src.o)) {
          if (dist(e.x, e.y, src.x, src.y) < (e.d.sight + 4) * CELL && canHitAny(g, e, src)) e.ord = { t: 'attack', id: src.id, auto: 1 };
        }
        if (e.k === 'u' && e.hv && !e.ord && e.hv.st !== 'ret' && e.hv.st !== 'unload') { /* il raccoglitore continua */ }
      }
    }
    if (e.hp <= 0) kill(g, e, attacker);
  }
  function kill(g, e, attacker, silent) {
    if (e.dead) return;
    e.dead = true; e.hp = 0;
    if (e.k === 'u') {
      if (g.vmap[e.cell] === e.id) g.vmap[e.cell] = 0;
      if (e.nxt >= 0 && g.vmap[e.nxt] === e.id) g.vmap[e.nxt] = 0;
      if (!silent) {
        event(g, { e: 'die', x: e.x, y: e.y, z: e.z, t: e.t, o: e.o, f: e.f, inf: e.d.cat === 'inf' });
        if (e.o >= 0) g.players[e.o].st.lost++;
        if (attacker != null && attacker >= 0 && attacker !== e.o) g.players[attacker].st.killed++;
        if (e.cargo) for (const c of e.cargo) { c.dead = true; }
      }
    } else {
      for (let yy = 0; yy < e.h; yy++) for (let xx = 0; xx < e.w; xx++) { const k = (e.by + yy) * g.W + e.bx + xx; if (g.bmap[k] === e.id) g.bmap[k] = 0; } g.bv = (g.bv || 0) + 1;
      if (!silent) {
        event(g, { e: 'bdie', x: e.x, y: e.y, w: e.w, h: e.h, t: e.t, o: e.o, bx: e.bx, by: e.by });
        if (e.o >= 0) g.players[e.o].st.bLost++;
        if (attacker != null && attacker >= 0 && attacker !== e.o) g.players[attacker].st.bKilled++;
        // superstiti
        if (e.o >= 0 && !e.d.wall && !e.d.def) {
          const n = Math.min(3, Math.floor(e.w * e.h / 3));
          for (let i = 0; i < n; i++) if (rnd(g) < 0.5) {
            const c = freeCellNear(g, e.bx + (e.w >> 1), e.by + e.h, 'land');
            if (c >= 0) spawnUnit(g, 'fante', e.o, c % g.W, (c / g.W) | 0);
          }
        }
      }
    }
  }
  function explode(g, x, y, dmg, wh, spl, owner, direct, fx) {
    if (direct && !direct.dead) damage(g, direct, dmg, wh, owner, { x, y, id: 0, k: null, o: owner });
    if (spl > 0) {
      const src = { x, y, id: 0, o: owner };
      unitsNear(g, x, y, spl + 8, u => {
        if (u === direct || u.dead || flying(u)) return;
        if (u.sub && u.lay === 'nav' && wh !== 'tor') return;
        const d = dist(u.x, u.y, x, y); if (d > spl) return;
        let m = 1 - 0.5 * d / spl;
        if (owner >= 0 && u.o >= 0 && isAlly(g, owner, u.o)) m *= 0.5;
        damage(g, u, dmg * m, wh, owner, src);
      });
      // edifici
      const r = Math.ceil(spl / CELL) + 1, kx = Math.floor(x / CELL), ky = Math.floor(y / CELL), seen = new Set();
      for (let yy = ky - r; yy <= ky + r; yy++) for (let xx = kx - r; xx <= kx + r; xx++) {
        if (xx < 0 || yy < 0 || xx >= g.W || yy >= g.H) continue;
        const id = g.bmap[yy * g.W + xx]; if (!id || seen.has(id)) continue; seen.add(id);
        const b = g.byId.get(id); if (!b || b === direct) continue;
        const d = rectDist(b, x, y); if (d > spl) continue;
        damage(g, b, dmg * (1 - 0.5 * d / spl) * (owner >= 0 && b.o >= 0 && isAlly(g, owner, b.o) ? 0.5 : 1), wh, owner, src);
      }
    }
    event(g, { e: 'boom', x, y, s: spl, fx: fx || wh });
  }
  // distanza tra un punto e il rettangolo di un edificio
  function rectDist(b, x, y) {
    const x0 = b.bx * CELL, y0 = b.by * CELL, x1 = x0 + b.w * CELL, y1 = y0 + b.h * CELL;
    const dx = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, dy = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
    return Math.sqrt(dx * dx + dy * dy);
  }
  const distTo = (u, t) => t.k === 'b' ? rectDist(t, u.x, u.y) : dist(u.x, u.y, t.x, t.y);

  /* ---------------- griglia spaziale delle unità ---------------- */
  function buildSpatial(g) {
    const n = g.shW * g.shH;
    if (!g.sh) { g.sh = []; for (let i = 0; i < n; i++) g.sh.push([]); }
    for (let i = 0; i < n; i++) g.sh[i].length = 0;
    for (const u of g.units) {
      const bx = clamp(Math.floor(u.x / (CELL * 4)), 0, g.shW - 1), by = clamp(Math.floor(u.y / (CELL * 4)), 0, g.shH - 1);
      g.sh[by * g.shW + bx].push(u);
    }
  }
  function unitsNear(g, x, y, r, fn) {
    const B = CELL * 4;
    const x0 = clamp(Math.floor((x - r) / B), 0, g.shW - 1), x1 = clamp(Math.floor((x + r) / B), 0, g.shW - 1);
    const y0 = clamp(Math.floor((y - r) / B), 0, g.shH - 1), y1 = clamp(Math.floor((y + r) / B), 0, g.shH - 1);
    for (let by = y0; by <= y1; by++) for (let bx = x0; bx <= x1; bx++) { const l = g.sh[by * g.shW + bx]; for (let i = 0; i < l.length; i++) fn(l[i]); }
  }

  /* ---------------- bersagli ---------------- */
  function isSubHidden(u) { return u.sub && u.lay === 'nav' && u.surf < 0; }
  function canTarget(g, w, t) {
    if (t.dead) return false;
    if (w.heal) return t.k === 'u' && t.d.cat === 'inf' && t.hp < t.mhp;
    if (t.k === 'b') return !!(w.gnd || w.nav && t.d.water) && !w.inf;
    if (flying(t)) return !!w.air;
    if (t.lay === 'nav') { if (t.sub && t.surf < 0) return !!(w.sub || w.nav); return !!(w.gnd || w.nav || w.sub) && !w.inf; }
    if (w.inf) return t.d.cat === 'inf';
    return !!w.gnd;
  }
  const weaponsOf = e => e.k === 'b' ? (e.d.weapon ? [e.d.weapon] : []) : e.d.w;
  function canHitAny(g, e, t) { return weaponsOf(e).some(wn => canTarget(g, WEAPONS[wn], t)); }
  function maxRange(e) { let r = 0; for (const wn of weaponsOf(e)) r = Math.max(r, WEAPONS[wn].r); return r * CELL; }

  // cerca un bersaglio nemico entro r (px); onlyThreat: solo unità e difese (non gli edifici normali)
  function acquire(g, e, r, onlyThreat) {
    let best = null, bd = 1e9;
    const ws = weaponsOf(e).map(n => WEAPONS[n]);
    if (!ws.length) return null;
    const healer = ws[0].heal;
    unitsNear(g, e.x, e.y, r + 8, t => {
      if (t === e || t.dead) return;
      if (healer) { if (t.o !== e.o || t.hp >= t.mhp || t.d.cat !== 'inf') return; }
      else {
        if (!isEnemy(g, e.o, t.o)) return;
        if (t.d.spy && !(e.d && e.d.dog)) return;     // gli infiltrati passano inosservati (tranne ai cani)
      }
      if (!ws.some(w => canTarget(g, w, t))) return;
      const d = dist(e.x, e.y, t.x, t.y);
      if (d > r) return;
      // preferenza: chi può rispondere al fuoco, poi il più vicino
      const score = d - (t.d.w && t.d.w.length ? 20 : 0);
      if (score < bd) { bd = score; best = t; }
    });
    if (best || healer) return best;
    for (const b of g.blds) {
      if (b.dead || !isEnemy(g, e.o, b.o)) continue;
      if (onlyThreat && !b.d.weapon) continue;
      if (b.d.wall && onlyThreat) continue;
      if (!ws.some(w => canTarget(g, w, b))) continue;
      const d = rectDist(b, e.x, e.y);
      if (d > r) continue;
      const score = d + (b.d.wall ? 200 : 0) - (b.d.weapon ? 30 : 0);
      if (score < bd) { bd = score; best = b; }
    }
    return best;
  }

  /* ---------------- fuoco ---------------- */
  function tryFire(g, e, t, aim) {
    // e = unità o edificio; restituisce true se ha sparato con almeno un'arma
    const ws = weaponsOf(e);
    let fired = false;
    for (let i = 0; i < ws.length; i++) {
      const w = WEAPONS[ws[i]];
      const cdArr = e.k === 'u' ? e.cd : null;
      const cd = cdArr ? cdArr[i] : e.cd;
      if (cd > 0) continue;
      if (t && !canTarget(g, w, t)) continue;
      const tx = t ? t.x : aim.x, ty = t ? t.y : aim.y;
      const d = t ? distTo(e, t) : dist(e.x, e.y, tx, ty);
      if (d > w.r * CELL + (t && t.k === 'u' ? 4 : 0)) continue;
      if (w.min && d < w.min * CELL) continue;
      if (w.ammo && e.ammo <= 0) continue;
      shoot(g, e, w, t, tx, ty);
      if (w.ammo) e.ammo--;
      if (cdArr) cdArr[i] = w.rof; else e.cd = w.rof;
      fired = true;
    }
    return fired;
  }
  function shoot(g, e, w, t, tx, ty) {
    const o = e.o, n = w.burst || 1;
    // punto d'impatto per le armi con dispersione
    for (let s = 0; s < n; s++) {
      let ax = tx, ay = ty;
      if (w.inacc) { ax += (rnd(g) - 0.5) * 2 * w.inacc; ay += (rnd(g) - 0.5) * 2 * w.inacc; }
      if (t && t.k === 'b' && !w.inacc) { ax = clamp(e.x, t.bx * CELL + 4, (t.bx + t.w) * CELL - 4); ay = clamp(e.y, t.by * CELL + 4, (t.by + t.h) * CELL - 4); ax = (ax + t.x) / 2; ay = (ay + t.y) / 2; }
      const sx = e.x + (n > 1 ? (s - 0.5) * 4 : 0), sy = e.y - (e.z || 0);
      switch (w.p) {
        case 'bullet': case 'arc': case 'bite': case 'heal':
          if (t && !w.inacc) damage(g, t, w.dmg, w.wh, o, e);
          if (w.spl && w.p === 'arc') explode(g, ax, ay, w.dmg * 0.3, w.wh, w.spl, o, null, 'arc');
          event(g, { e: 'shot', p: w.p, x: sx, y: sy, tx: ax, ty: ay - (t && t.z || 0), snd: w.snd, o, s: e.id });
          break;
        default:
          g.projs.push({ p: w.p, x: sx, y: sy, z: e.z || 0, sx, sy, tx: ax, ty: ay, tid: (w.p === 'rocket' || w.p === 'torp') && t ? t.id : 0, spd: w.spd || 8, w, o, life: 200, t0: g.tick });
          event(g, { e: 'shot', p: w.p, x: sx, y: sy, tx: ax, ty: ay, snd: w.snd, o, s: e.id });
      }
    }
    if (e.k === 'u' && e.sub) { e.surf = 45; }
  }
  function updateProjs(g) {
    const out = [];
    for (const pr of g.projs) {
      const t = pr.tid ? g.byId.get(pr.tid) : null;
      if (t && !t.dead) { pr.tx = t.x; pr.ty = t.y; }
      const d = dist(pr.x, pr.y, pr.tx, pr.ty);
      pr.life--;
      if (d <= pr.spd || pr.life <= 0) {
        const w = pr.w;
        const direct = t && !t.dead && dist(t.x, t.y, pr.tx, pr.ty) < 10 ? t : null;
        if (w.p === 'bomb' || w.p === 'arty' || w.p === 'missile' || w.p === 'shell' || w.p === 'flame' || w.p === 'rocket' || w.p === 'torp') {
          // granate: colpisce chi è davvero sul punto d'arrivo
          let hit = direct;
          if (!hit && w.p !== 'arty' && w.p !== 'missile' && w.p !== 'bomb') {
            const id = g.bmap[cellOf(g, pr.tx, pr.ty)]; if (id) hit = g.byId.get(id);
          }
          if (hit && flying(hit) && !w.air) hit = null;
          explode(g, pr.tx, pr.ty, w.dmg, w.wh, w.spl || 0, pr.o, hit, w.p === 'flame' ? 'fire' : w.p === 'missile' ? 'big' : w.wh);
        }
        continue;
      }
      pr.x += (pr.tx - pr.x) / d * pr.spd; pr.y += (pr.ty - pr.y) / d * pr.spd;
      out.push(pr);
    }
    g.projs = out;
  }

  /* ---------------- movimento ---------------- */
  // zone collegate (terra o acqua): due caselle con lo stesso numero si raggiungono l'una dall'altra.
  // Si ricalcolano solo quando nasce o sparisce un edificio. Non fanno parte dello stato della partita.
  function zones(g, layer) {
    const c = g.zn || (g.zn = {});
    let z = c[layer];
    if (z && z.v === (g.bv || 0)) return z.lab;
    const W = g.W, H = g.H, N = W * H, pass = passFor(g, layer), lab = new Int32Array(N), st = new Int32Array(N);
    let n = 0;
    for (let s = 0; s < N; s++) {
      if (lab[s] || !pass(s)) continue;
      n++; let top = 0; st[top++] = s; lab[s] = n;
      while (top) {
        const k = st[--top], x = k % W;
        if (x > 0 && !lab[k - 1] && pass(k - 1)) { lab[k - 1] = n; st[top++] = k - 1; }
        if (x < W - 1 && !lab[k + 1] && pass(k + 1)) { lab[k + 1] = n; st[top++] = k + 1; }
        if (k >= W && !lab[k - W] && pass(k - W)) { lab[k - W] = n; st[top++] = k - W; }
        if (k < N - W && !lab[k + W] && pass(k + W)) { lab[k + W] = n; st[top++] = k + W; }
      }
    }
    c[layer] = { v: g.bv || 0, lab };
    return lab;
  }
  function pathTo(g, u, tx, ty, goal) {
    const pass = u.lay === 'air' ? () => true : passFor(g, u.lay);
    const sk = cellOf(g, u.x, u.y);
    tx = clamp(tx, 0, g.W - 1); ty = clamp(ty, 0, g.H - 1);
    if (u.lay !== 'air' && !goal) {
      // meta in un'altra zona (oltre il mare, dentro un edificio, su una roccia): si va alla casella più vicina
      // alla meta tra quelle che si possono davvero raggiungere, invece di fermarsi davanti al primo ostacolo
      const lab = zones(g, u.lay), ls = lab[sk];
      if (ls && lab[ty * g.W + tx] !== ls) {
        const k = g.pf.nearest(tx, ty, () => true, q => lab[q] === ls, g.W * g.H);
        if (k >= 0) { tx = k % g.W; ty = (k / g.W) | 0; }
      }
    }
    u.path = g.pf.find(sk % g.W, (sk / g.W) | 0, tx, ty, pass, g.W * g.H, goal || null);
    u.pi = 0; u.blk = 0; u.pav = false;
    u.pt = g.tick;
  }
  function pathAvoid(g, u, tx, ty, goal) {
    const base = passFor(g, u.lay), ux = u.x, uy = u.y;
    const pass = k => {
      if (!base(k)) return false;
      const id = g.vmap[k]; if (!id || id === u.id) return true;
      // si evitano solo i mezzi vicini
      return dist(cx(g, k), cy(g, k), ux, uy) > CELL * 5;
    };
    const sk = cellOf(g, u.x, u.y);
    u.path = g.pf.find(sk % g.W, (sk / g.W) | 0, clamp(tx, 0, g.W - 1), clamp(ty, 0, g.H - 1), pass, 6000, goal || null);
    u.pi = 0; u.pt = g.tick; u.pav = true;
  }
  // avanza lungo il percorso; restituisce 'moving' | 'arrived' | 'blocked'
  function followPath(g, u) {
    if (!u.path || u.pi >= u.path.length) return 'arrived';
    const d = u.d, veh = d.cat !== 'inf';
    const next = u.path[u.pi];
    if (u.lay !== 'air' && !passFor(g, u.lay)(next)) { return 'blocked'; }
    if (veh && u.lay !== 'air' && u.nxt !== next) {
      const occ = g.vmap[next];
      if (occ && occ !== u.id) {
        const o = g.byId.get(occ);
        // faccia a faccia in un passaggio stretto: l'altro è fermo nella sua casella e vuole proprio la mia.
        // Ci si scambia il posto (per un attimo si attraversano), altrimenti resterebbero bloccati tutti e due.
        const swap = o && !o.dead && o.k === 'u' && o.d.cat !== 'inf' && o.lay === u.lay && o.nxt === -1 && o.cell === next && cellOf(g, o.x, o.y) === next
          && o.path && o.pi < o.path.length && o.path[o.pi] === u.cell && !isEnemy(g, o.o, u.o) && (u.nxt === -1 || u.nxt === u.cell);
        let ok = swap;
        if (!ok && o && !o.dead && isAlly(g, o.o, u.o) && !o.ord && !o.path && !(o.hv && (o.hv.st === 'dig' || o.hv.st === 'unload'))) {
          // un amico fermo sulla strada si scansa; se è in un vicolo cieco e non può, prende il mio posto
          if (!nudge(g, o, u) && o.k === 'u' && o.d.cat !== 'inf' && !o.d.deployed && o.lay === u.lay && o.nxt === -1 && cellOf(g, o.x, o.y) === next && (u.nxt === -1 || u.nxt === u.cell)) {
            o.ord = { t: 'move', x: u.cell % g.W, y: (u.cell / g.W) | 0, nudge: 1 }; o.path = [u.cell]; o.pi = 0; o.pdest = u.cell; o.pav = false; o.blk = 0;
            ok = true;
          }
        }
        if (!ok) { u.blk++; return 'blocked'; }
        g.vmap[u.cell] = o.id; o.nxt = u.cell;
      }
      g.vmap[next] = u.id; u.nxt = next;
    }
    let px = cx(g, next), py = cy(g, next);
    if (u.pi === u.path.length - 1 && d.cat === 'inf') { px += SUB[u.sp][0]; py += SUB[u.sp][1]; }
    const want = dirTo(px - u.x, py - u.y);
    if (veh) {
      const rot = d.rot || 2;
      const diff = Math.abs(dirDiff(u.f, want));
      u.f = turnToward(u.f, want, rot);
      if (diff > 3 && dist(u.x, u.y, px, py) > 2) { u.blk = 0; return 'moving'; }   // prima gira sul posto
    } else u.f = want;
    let sp = d.speed;
    if (u.lay === 'land' && g.ter[u.cell] === T.ROAD) sp *= 1.15;
    if (d.cat === 'inf' && u.hp < u.mhp * 0.25) sp *= 0.8;
    const dd = dist(u.x, u.y, px, py);
    if (dd <= sp) {
      u.x = px; u.y = py;
      if (veh && u.lay !== 'air') { if (g.vmap[u.cell] === u.id && u.cell !== next) g.vmap[u.cell] = 0; u.nxt = -1; }
      u.cell = next; u.pi++; u.blk = 0;
      arriveCell(g, u, next);
      return u.pi >= u.path.length ? 'arrived' : 'moving';
    }
    u.x += (px - u.x) / dd * sp; u.y += (py - u.y) / dd * sp;
    u.blk = 0;
    if (d.crush) crush(g, u);
    return 'moving';
  }
  function nudge(g, o, by) {
    if (o.k !== 'u' || o.lay === 'air') return;
    const k = cellOf(g, o.x, o.y), x = k % g.W, y = (k / g.W) | 0;
    const pass = passFor(g, o.lay);
    let best = -1, bs = -1e9;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= g.W || ny >= g.H) continue;
      const nk = ny * g.W + nx; if (!pass(nk) || g.vmap[nk]) continue;
      if (dx && dy && (!pass(y * g.W + nx) || !pass(ny * g.W + x))) continue;   // in diagonale non si taglia l'angolo
      // lontano da chi passa e fuori dalla sua strada
      const s = dist(cx(g, nk), cy(g, nk), by.x, by.y) + rnd(g) * 4 - (by.path && by.path.includes(nk) ? 40 : 0);
      if (s > bs) { bs = s; best = nk; }
    }
    if (best >= 0) { o.ord = { t: 'move', x: best % g.W, y: (best / g.W) | 0, nudge: 1 }; o.path = null; }
    return best >= 0;
  }
  function crush(g, u) {
    unitsNear(g, u.x, u.y, 12, t => {
      if (t.dead || t.d.cat !== 'inf' || !isEnemy(g, u.o, t.o) || t.lay !== 'land') return;
      if (dist(t.x, t.y, u.x, u.y) < 9) { kill(g, t, u.o); event(g, { e: 'squish', x: t.x, y: t.y }); }
    });
  }
  /* I fanti non si ammucchiano: chi è troppo vicino a un altro fante o a un mezzo viene spinto un poco via,
     restando nella sua cella o in quella verso cui cammina (così cella, percorso e mine restano coerenti). Un fante fermo sotto un mezzo
     amico si sposta nella cella accanto. Solo aritmetica e Math.sqrt, ordine fisso: resta deterministico. */
  function separate(g) {
    const landPass = passFor(g, 'land');
    for (const u of g.units) {
      if (u.dead || u.d.cat !== 'inf' || u.lay !== 'land' || u.z) continue;
      let px = 0, py = 0, veh = null;
      // chi sta camminando non viene respinto dai mezzi (in un passaggio stretto resterebbe fermo per sempre
      // davanti a un mezzo parcheggiato) e sente di meno gli altri fanti: passa, e si riallarga quando si ferma
      const walking = !!(u.path && u.pi < u.path.length);
      unitsNear(g, u.x, u.y, 14, o => {
        if (o === u || o.dead || o.lay !== 'land' || o.z) return;
        const inf = o.d.cat === 'inf', m = inf ? 6 : 11;
        if (walking && !inf) return;
        let dx = u.x - o.x, dy = u.y - o.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= m * m) return;
        let d = Math.sqrt(d2);
        if (d < 0.01) { const v = DIRV[(u.id * 5 + (o.id < u.id ? 16 : 0)) & 31]; dx = v[0]; dy = v[1]; d = 1; }
        const k = (m - d) / d * (inf ? (walking ? 0.12 : 0.25) : 0.4);
        px += dx * k; py += dy * k;
        if (!inf && d < 9 && !veh) veh = o;
      });
      if (!px && !py) continue;
      if (veh && !u.ord && !u.path && !u.tgt && isAlly(g, veh.o, u.o)) { nudge(g, u, veh); continue; }
      // si resta nella propria cella o in quella verso cui si sta camminando
      const nx = u.x + clamp(px, -1.2, 1.2), ny = u.y + clamp(py, -1.2, 1.2), nk = u.path && u.pi < u.path.length ? u.path[u.pi] : -1;
      const ok = (x, y) => { const k = cellOf(g, x, y); return (k === u.cell || (k === nk && landPass(k))) && x > 1 && y > 1 && x < g.W * CELL - 1 && y < g.H * CELL - 1; };
      if (ok(nx, u.y)) u.x = nx;
      if (ok(u.x, ny)) u.y = ny;
    }
  }
  function arriveCell(g, u, k) {
    if (u.lay !== 'land') return;
    // mine
    const m = g.mine[k];
    if (m && isEnemy(g, m - 1, u.o)) {
      g.mine[k] = 0;
      explode(g, u.x, u.y, 450, 'he', 22, m - 1, u, 'mine');
    }
    // casse
    if (g.crates.length) {
      const i = g.crates.findIndex(c => c.k === k);
      if (i >= 0) { const c = g.crates.splice(i, 1)[0]; openCrate(g, u, c); }
    }
  }
  function openCrate(g, u, c) {
    const p = g.players[u.o];
    const r = rnd(g);
    let kind;
    if (r < 0.35) { const v = [500, 1000, 1500, 2000][Math.floor(rnd(g) * 4)]; p.credits += v; kind = 'soldi'; event(g, { e: 'crate', x: u.x, y: u.y, o: u.o, m: '+' + v + ' crediti' }); return; }
    if (r < 0.55) { unitsNear(g, u.x, u.y, CELL * 4, t => { if (t.o === u.o) t.hp = t.mhp; }); kind = 'cura'; }
    else if (r < 0.72) {
      const pool = p.fac === 'C' ? ['carroLeggero', 'jeep', 'carroMedio', 'artiglieria'] : ['carroPesante', 'contraerea', 'lanciamissili'];
      const t = pool[Math.floor(rnd(g) * pool.length)], k = freeCellNear(g, Math.floor(u.x / CELL), Math.floor(u.y / CELL), 'land');
      if (k >= 0) spawnUnit(g, t, u.o, k % g.W, (k / g.W) | 0); kind = 'unita';
    }
    else if (r < 0.85) { g.reveals.push({ p: u.o, x: 0, y: 0, r: 999, until: g.tick + 60 * TICKS }); kind = 'mappa'; }
    else if (r < 0.93) { u.mhp = Math.round(u.mhp * 1.5); u.hp = u.mhp; u.armored = 1; kind = 'corazza'; }
    else { explode(g, u.x, u.y, 150, 'he', 30, -1, u, 'he'); kind = 'trappola'; }
    event(g, { e: 'crate', x: u.x, y: u.y, o: u.o, m: { cura: 'Cura', unita: 'Unità in regalo', mappa: 'Mappa svelata', corazza: 'Corazza rinforzata', trappola: 'Trappola!' }[kind] });
  }

  // muove l'unità verso una cella (ricalcolando il percorso se serve); restituisce lo stato
  function goTo(g, u, x, y, goal) {
    if (u.lay === 'air') return flyTo(g, u, x * CELL + CELL / 2, y * CELL + CELL / 2);
    const target = y * g.W + x;
    if (!u.path || u.pdest !== target || (u.pi >= u.path.length && cellOf(g, u.x, u.y) !== target && !goal)) {
      if (u.pdest !== target) u.ptry = 0;
      // percorso finito senza essere alla meta: se era il percorso vero si è arrivati fin dove si può; se era un
      // giro per schivare altri mezzi rimasto a metà, si riparte verso la meta (per un numero limitato di volte)
      if (u.pdest === target && u.path && u.pi >= u.path.length) {
        if (!u.pav) return 'arrived';
        if ((u.ptry = (u.ptry || 0) + 1) > 24) { u.ptry = 0; return 'stuck'; }
      }
      pathTo(g, u, x, y, goal); u.pdest = target;
      if (!u.path.length) return 'arrived';
    }
    const r = followPath(g, u);
    // un giro per schivare altri mezzi che finisce prima della meta non è un arrivo: al prossimo passo si riparte
    if (r === 'arrived' && u.pav && !goal && cellOf(g, u.x, u.y) !== target) return 'moving';
    if (r === 'blocked') {
      if (u.blk > 6 && u.blk % 10 === 7) { stopPath(g, u); pathAvoid(g, u, x, y, goal); u.pdest = target; }
      if (u.blk > 70) { stopPath(g, u); u.blk = 0; return 'stuck'; }
    }
    return r;
  }
  function flyTo(g, u, px, py) {
    const d = u.d, dd = dist(u.x, u.y, px, py);
    if (d.loco === 'plane') {
      u.z = Math.min(16, u.z + 1);
      if (u.z < 8) return 'moving';
      const want = dirTo(px - u.x, py - u.y);
      u.f = turnToward(u.f, want, dd < CELL * 3 ? 2 : 1);
      u.x += DIRV[u.f][0] * d.speed; u.y += DIRV[u.f][1] * d.speed;
      u.x = clamp(u.x, 0, g.W * CELL - 1); u.y = clamp(u.y, 0, g.H * CELL - 1);
      return dd < d.speed * 2 ? 'arrived' : 'moving';
    }
    // elicottero: decolla, vola dritto, resta sospeso
    if (u.z < 14) { u.z++; if (u.z < 6) return 'moving'; }
    if (dd <= d.speed) { u.x = px; u.y = py; return 'arrived'; }
    u.f = turnToward(u.f, dirTo(px - u.x, py - u.y), 2);
    u.x += (px - u.x) / dd * d.speed; u.y += (py - u.y) / dd * d.speed;
    return 'moving';
  }

  /* ---------------- aggiornamento delle unità ---------------- */
  function updateUnit(g, u) {
    const d = u.d;
    for (let i = 0; i < u.cd.length; i++) if (u.cd[i] > 0) u.cd[i]--;
    if (u.sub) { if (u.surf > 0) u.surf--; else u.surf = -1; }
    if (d.selfHeal && u.hp < u.mhp / 2 && g.tick % 10 === 0) u.hp = Math.min(u.mhp / 2, u.hp + 2);
    if (u.lay === 'air') return updateAir(g, u);
    if (!u.ord && u.q.length) { u.ord = u.q.shift(); u.path = null; }
    const o = u.ord;
    if (u.hv && (!o || o.nudge)) { if (!o) { harvest(g, u); return; } }
    if (!o) { idle(g, u); return; }
    u.idle = 0;
    switch (o.t) {
      case 'move': {
        if (o.am && d.w.length) {
          // movimento d'attacco: si ferma a combattere chi incontra
          if (u.tgt) { const t = g.byId.get(u.tgt); if (t && !t.dead && distTo(u, t) <= maxRange(u) + CELL * 2 && canHitAny(g, u, t)) { engage(g, u, t); return; } u.tgt = 0; }
          if ((g.tick + u.scan) % 8 === 0) { const t = acquire(g, u, Math.max(maxRange(u), d.sight * CELL), false); if (t) { u.tgt = t.id; stopPath(g, u); return; } }
        } else if (d.w.length && (g.tick + u.scan) % 8 === 0) {
          // in marcia si spara (senza fermarsi) a chi è a tiro
          const t = acquire(g, u, maxRange(u), true); if (t) aimFire(g, u, t, true);
        } else if (d.w.length && u.tgt) { const t = g.byId.get(u.tgt); if (t && !t.dead) aimFire(g, u, t, true); }
        const r = goTo(g, u, o.x, o.y);
        if (r === 'arrived' || r === 'stuck') { stopPath(g, u); u.ord = null; u.tgt = 0; if (u.hv && !o.nudge) u.hv.st = 'idle'; if (o.nudge && u.hv) u.hv.st = 'find'; }
        break;
      }
      case 'attack': {
        const t = g.byId.get(o.id);
        if (!t || t.dead || (!o.force && t.k === 'u' && !isEnemy(g, u.o, t.o) && !weaponsOf(u).some(n => WEAPONS[n].heal)) || !canHitAny(g, u, t)) { u.ord = null; stopPath(g, u); return; }
        if (o.auto && dist(u.x, u.y, t.x, t.y) > (d.sight + 6) * CELL) { u.ord = null; stopPath(g, u); return; }
        engage(g, u, t);
        break;
      }
      case 'fire': {
        const tx = o.x * CELL + CELL / 2, ty = o.y * CELL + CELL / 2;
        if (dist(u.x, u.y, tx, ty) > maxRange(u)) { goTo(g, u, o.x, o.y); return; }
        stopPath(g, u);
        if (face(g, u, tx, ty)) tryFire(g, u, null, { x: tx, y: ty });
        break;
      }
      case 'guard': {
        const gx = o.x * CELL + CELL / 2, gy = o.y * CELL + CELL / 2;
        let t = u.tgt ? g.byId.get(u.tgt) : null;
        if (!t || t.dead || dist(gx, gy, t.x, t.y) > (d.sight + 2) * CELL) { t = null; u.tgt = 0; }
        if (!t && (g.tick + u.scan) % 8 === 0) { t = acquire(g, u, d.sight * CELL + CELL, false); if (t) u.tgt = t.id; }
        if (t) engage(g, u, t);
        else if (dist(u.x, u.y, gx, gy) > CELL) goTo(g, u, o.x, o.y);
        else stopPath(g, u);
        break;
      }
      case 'hunt': {
        if (u.tgt) { const t = g.byId.get(u.tgt); if (t && !t.dead && distTo(u, t) <= maxRange(u) + CELL * 2 && canHitAny(g, u, t)) { engage(g, u, t); return; } u.tgt = 0; }
        if ((g.tick + u.scan) % 8 === 0) { const t = acquire(g, u, Math.max(maxRange(u), d.sight * CELL), false); if (t) { u.tgt = t.id; stopPath(g, u); return; } }
        if (o.x === undefined) {
          // prossimo punto: uno su tre è la zona di partenza di un nemico ancora in gioco, gli altri sono a caso
          let h = (o.s * 2654435761 + o.n * 40503 + 12345) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
          const foes = g.players.filter(q => !q.defeated && isEnemy(g, u.o, q.i));
          if (o.n % 3 === 1 && foes.length) { const sp = g.map.spawns[foes[h % foes.length].start]; o.x = clamp(sp.x + (h >>> 8) % 9 - 4, 1, g.W - 2); o.y = clamp(sp.y + (h >>> 12) % 9 - 4, 1, g.H - 2); }
          else { o.x = 2 + h % (g.W - 4); o.y = 2 + (h >>> 10) % (g.H - 4); }
          u.path = null; u.ptry = 0;
        }
        const r = goTo(g, u, o.x, o.y);
        if (r === 'arrived' || r === 'stuck') { stopPath(g, u); o.x = undefined; o.n++; }
        break;
      }
      case 'enter': enter(g, u, o); break;
      default: u.ord = null;
    }
    if (!u.ord) stopPath(g, u);
  }
  function idle(g, u) {
    const d = u.d;
    u.idle++;
    if (!d.w.length) return;
    if ((g.tick + u.scan) % 8 !== 0 && !u.tgt) return;
    let t = u.tgt ? g.byId.get(u.tgt) : null;
    if (!t || t.dead || distTo(u, t) > maxRange(u) + 2 || !canHitAny(g, u, t)) { t = null; u.tgt = 0; }
    if (!t) {
      if (d.spy) return;
      t = acquire(g, u, maxRange(u) + (d.dog ? CELL * 3 : 0), true);
      if (!t) return;
      u.tgt = t.id;
      if (d.dog || weaponsOf(u).some(n => WEAPONS[n].heal)) { u.ord = { t: 'attack', id: t.id, auto: 1 }; return; }
    }
    aimFire(g, u, t, false);
  }
  // gira (torretta o mezzo) e spara se allineato
  function face(g, u, tx, ty) {
    const want = dirTo(tx - u.x, ty - u.y);
    if (u.d.turret) { u.tf = turnToward(u.tf, want, 2); return Math.abs(dirDiff(u.tf, want)) <= 1; }
    if (u.d.cat === 'inf' || u.lay === 'air') { u.f = want; return true; }
    u.f = turnToward(u.f, want, u.d.rot || 1); u.tf = u.f;
    return Math.abs(dirDiff(u.f, want)) <= 1;
  }
  function aimFire(g, u, t, moving) {
    if (moving && !u.d.turret && u.d.cat !== 'inf') return;
    if (distTo(u, t) > maxRange(u) + 4) return;
    if (moving && u.d.cat === 'inf') return;
    if (face(g, u, t.x, t.y)) tryFire(g, u, t);
  }
  function engage(g, u, t) {
    const range = maxRange(u), d = distTo(u, t);
    const ws = weaponsOf(u).map(n => WEAPONS[n]).filter(w => canTarget(g, w, t));
    const r = ws.length ? Math.max(...ws.map(w => w.r)) * CELL : range;
    if (d > r) {
      // insegue: ricalcola il percorso se il bersaglio si è spostato
      const tk = t.k === 'b' ? t.by * g.W + t.bx : cellOf(g, t.x, t.y);
      if (!u.path || u.chase !== tk || u.pi >= u.path.length || g.tick - u.pt > 45) {
        u.chase = tk;
        if (t.k === 'b') { const tb = t; pathTo(g, u, t.bx + (t.w >> 1), t.by + (t.h >> 1), k => rectDist(tb, cx(g, k), cy(g, k)) <= r - 4); }
        else pathTo(g, u, tk % g.W, (tk / g.W) | 0, k => dist(cx(g, k), cy(g, k), t.x, t.y) <= r - 4);
      }
      if (u.d.turret) face(g, u, t.x, t.y);
      const res = followPath(g, u);
      if (res === 'blocked' && u.blk > 40) { stopPath(g, u); u.pt = -999; }
      if (res === 'arrived') stopPath(g, u);
      return;
    }
    // a tiro: si ferma (i mezzi terminano la cella in corso)
    if (u.path && u.nxt >= 0) { followPath(g, u); if (u.nxt >= 0) return; }
    stopPath(g, u);
    if (face(g, u, t.x, t.y)) tryFire(g, u, t);
  }

  /* ---------------- entrare negli edifici / nei trasporti ---------------- */
  function enter(g, u, o) {
    const t = g.byId.get(o.id);
    if (!t || t.dead) { u.ord = null; if (u.hv) u.hv.st = 'find'; return; }
    const d = u.d;
    const near = t.k === 'b' ? rectDist(t, u.x, u.y) <= CELL * 0.75 + 2 : dist(u.x, u.y, t.x, t.y) <= CELL * 1.6;
    if (!near) {
      if (t.k === 'u' && t.lay === 'nav' && u.lay === 'land') {
        // verso la riva più vicina alla nave
        const tk = cellOf(g, t.x, t.y);
        if (!u.path || g.tick - u.pt > 30) pathTo(g, u, tk % g.W, (tk / g.W) | 0, k => dist(cx(g, k), cy(g, k), t.x, t.y) <= CELL * 1.5);
      } else if (t.k === 'u') {
        const tk = cellOf(g, t.x, t.y);
        if (!u.path || g.tick - u.pt > 30) pathTo(g, u, tk % g.W, (tk / g.W) | 0, k => dist(cx(g, k), cy(g, k), t.x, t.y) <= CELL * 1.5);
      } else if (!u.path) {
        pathTo(g, u, t.bx + (t.w >> 1), t.by + (t.h >> 1), k => rectDist(t, cx(g, k), cy(g, k)) <= CELL * 0.75);
        if (!u.path.length && rectDist(t, u.x, u.y) > CELL * 1.5) { u.ord = null; return; }
      }
      const r = followPath(g, u);
      if (r === 'arrived') { stopPath(g, u); if (!(t.k === 'b' ? rectDist(t, u.x, u.y) <= CELL * 1.5 : dist(u.x, u.y, t.x, t.y) <= CELL * 2.2)) { if (t.k === 'u') u.pt = -999; else u.ord = null; } }
      if (r === 'blocked' && u.blk > 40) { stopPath(g, u); u.blk = 0; if (t.k === 'u') u.pt = -999; }
      return;
    }
    stopPath(g, u);
    const p = g.players[u.o];
    // nei trasporti
    if (t.k === 'u') {
      if (t.d.cap && isAlly(g, t.o, u.o) && t.o === u.o && t.cargo.length < t.d.cap && (d.cat === 'inf' || (t.d.carryVeh && d.cat === 'veh' && !d.cap))) {
        if (g.vmap[u.cell] === u.id) g.vmap[u.cell] = 0;
        u.dead = true; u.inCargo = true; u.ord = null; u.tgt = 0;
        t.cargo.push(u);
        event(g, { e: 'load', x: t.x, y: t.y, o: u.o });
      } else u.ord = null;
      return;
    }
    // edifici
    if (u.hv && t.o === u.o && t.t === 'raffineria') { u.ord = null; u.hv.st = 'unload'; u.hv.ref = t.id; return; }
    if (t.o === u.o && t.d.repair) { u.ord = null; u.atDepot = t.id; return; }
    if (d.eng) {
      if (isAlly(g, t.o, u.o)) { if (t.hp < t.mhp) { t.hp = t.mhp; event(g, { e: 'fix', x: t.x, y: t.y, o: u.o }); kill(g, u, null, true); } else u.ord = null; return; }
      if (t.d.wall) { u.ord = null; return; }
      const old = t.o;
      t.o = u.o; t.rep = false; t.sell = 0;
      if (old >= 0) { const op = g.players[old]; for (const qn in op.q) { /* le code restano al vecchio proprietario */ } }
      event(g, { e: 'capture', x: t.x, y: t.y, o: u.o, from: old, t: t.t });
      kill(g, u, null, true);
      return;
    }
    if (d.spy && isEnemy(g, u.o, t.o)) {
      const v = g.players[t.o];
      if (t.t === 'raffineria' || t.t === 'silo') { const s = Math.floor(v.credits / 2); v.credits -= s; p.credits += s; event(g, { e: 'say', o: u.o, m: 'stolen', v: s }); }
      else if (!p.spied.includes(t.o)) p.spied.push(t.o);
      event(g, { e: 'spy', x: t.x, y: t.y, o: u.o, v: t.o });
      kill(g, u, null, true);
      return;
    }
    if (d.c4 && isEnemy(g, u.o, t.o) && !t.c4) {
      t.c4 = g.tick; g.timers.push({ at: g.tick + 3 * TICKS, f: 'c4', id: t.id, p: u.o });
      event(g, { e: 'c4', x: t.x, y: t.y, o: u.o });
      u.ord = null;
      return;
    }
    u.ord = null;
  }

  /* ---------------- raccoglitore ---------------- */
  function nearestRefinery(g, u) {
    let best = null, bd = 1e9;
    for (const b of g.blds) if (b.o === u.o && b.t === 'raffineria' && !b.sell) { const d = rectDist(b, u.x, u.y); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  function harvest(g, u) {
    const h = u.hv, pass = passFor(g, 'land');
    if (h.wait > 0) { h.wait--; return; }
    switch (h.st) {
      case 'idle':
        if (++u.idle > 6 * TICKS) { h.st = h.load >= HARV_CAP ? 'ret' : 'find'; u.idle = 0; }
        break;
      case 'find': {
        if (h.load >= HARV_CAP) { h.st = 'ret'; break; }
        const sk = h.pref >= 0 && h.pref != null ? h.pref : cellOf(g, u.x, u.y);
        h.pref = -1;
        const claimed = k => g.units.some(o => o !== u && o.hv && o.hv.tc === k);
        const k = g.pf.nearest(sk % g.W, (sk / g.W) | 0, pass, k => g.ore[k] > 0 && pass(k) && (!g.vmap[k] || g.vmap[k] === u.id) && !claimed(k), 5000);
        if (k < 0) { if (h.load > 0) h.st = 'ret'; else h.wait = 45; break; }
        h.tc = k; h.st = 'go'; stopPath(g, u);
        break;
      }
      case 'go': {
        if (!g.ore[h.tc]) { h.st = 'find'; break; }
        const r = goTo(g, u, h.tc % g.W, (h.tc / g.W) | 0);
        if (r === 'arrived') { stopPath(g, u); h.st = cellOf(g, u.x, u.y) === h.tc ? 'dig' : 'find'; if (h.st === 'find') h.wait = 5; }
        else if (r === 'stuck') { h.st = 'find'; h.tc = -1; h.wait = 10; }
        break;
      }
      case 'dig': {
        const k = cellOf(g, u.x, u.y);
        if (g.tick % 3 !== 0) break;
        if (g.ore[k] > 0) {
          g.ore[k]--; h.load++; h.val += g.gem[k] === 2 ? GEM_VALUE : ORE_VALUE;
          if (!g.ore[k]) g.gem[k] = 0;
          event(g, { e: 'dig', x: u.x, y: u.y, o: u.o });
          if (h.load >= HARV_CAP) { h.st = 'ret'; h.tc = -1; }
        } else { h.tc = -1; h.st = 'find'; }
        break;
      }
      case 'ret': {
        const ref = g.byId.get(h.ref);
        const r0 = ref && !ref.dead && ref.o === u.o ? ref : nearestRefinery(g, u);
        if (!r0) { h.wait = 60; break; }
        h.ref = r0.id;
        if (rectDist(r0, u.x, u.y) <= CELL * 0.75 + 2) { stopPath(g, u); h.st = 'unload'; break; }
        if (!u.path || u.pdest !== -r0.id) { pathTo(g, u, r0.bx + 1, r0.by + r0.h, k => rectDist(r0, cx(g, k), cy(g, k)) <= CELL * 0.75); u.pdest = -r0.id; }
        const r = followPath(g, u);
        if (r === 'arrived' && rectDist(r0, u.x, u.y) > CELL) { stopPath(g, u); u.pdest = 0; h.wait = 15; }
        if (r === 'blocked' && u.blk > 20 && u.blk % 20 === 0) { stopPath(g, u); pathAvoid(g, u, r0.bx + 1, r0.by + r0.h, k => rectDist(r0, cx(g, k), cy(g, k)) <= CELL * 0.75); u.pdest = -r0.id; }
        break;
      }
      case 'unload': {
        const ref = g.byId.get(h.ref);
        if (!ref || ref.dead || ref.o !== u.o) { h.st = 'ret'; break; }
        u.f = turnToward(u.f, dirTo(ref.x - u.x, ref.y - u.y), 1);
        if (g.tick % 2) break;
        if (h.load > 0) {
          const v = h.val / h.load;
          h.load--; h.val -= v;
          const p = g.players[u.o];
          const bonus = p.ai === 'brutale' ? 1.25 : 1;
          if (p.credits < p.cap) { p.credits = Math.min(p.cap, p.credits + v * bonus); p.st.ore += v * bonus; }
          else if (!p.siloWarn || g.tick - p.siloWarn > 30 * TICKS) { p.siloWarn = g.tick; event(g, { e: 'say', o: u.o, m: 'silos' }); }
          if (g.tick % 6 === 0) event(g, { e: 'cash', x: ref.x, y: ref.y, o: u.o });
        } else { h.st = 'find'; h.val = 0; }
        break;
      }
    }
  }

  /* ---------------- aerei ed elicotteri ---------------- */
  function findPad(g, u) {
    const kind = u.d.loco === 'heli' ? 'heli' : 'plane';
    const cur = g.byId.get(u.pad);
    if (cur && !cur.dead && cur.o === u.o && (!padBusy(g, cur) || cur.dk === u.id)) { cur.dk = u.id; return cur; }
    let best = null, bd = 1e9;
    for (const b of g.blds) if (b.o === u.o && b.d.dock === kind && !padBusy(g, b)) { const d = dist(b.x, b.y, u.x, u.y); if (d < bd) { bd = d; best = b; } }
    if (best) { best.dk = u.id; u.pad = best.id; }
    return best;
  }
  function updateAir(g, u) {
    const d = u.d;
    if (!u.ord && u.q.length) u.ord = u.q.shift();
    let o = u.ord;
    const plane = d.loco === 'plane';
    // senza munizioni: si torna a ricaricare
    if (u.ammo <= 0 && (!o || o.t === 'attack' || o.t === 'fire')) { o = u.ord = { t: 'enter', id: (findPad(g, u) || {}).id || 0, rearm: 1 }; }
    if (o && o.t === 'move') {
      const r = flyTo(g, u, o.x * CELL + CELL / 2, o.y * CELL + CELL / 2);
      if (r === 'arrived') u.ord = plane ? { t: 'circle', x: o.x, y: o.y } : null;
      return;
    }
    if (o && (o.t === 'attack' || o.t === 'fire')) {
      const t = o.t === 'attack' ? g.byId.get(o.id) : null;
      if (o.t === 'attack' && (!t || t.dead || !canHitAny(g, u, t))) { u.ord = plane ? { t: 'enter', id: (findPad(g, u) || {}).id || 0 } : null; return; }
      const tx = t ? t.x : o.x * CELL + CELL / 2, ty = t ? t.y : o.y * CELL + CELL / 2;
      if (plane) {
        flyTo(g, u, tx, ty);
        if (dist(u.x, u.y, tx, ty) < CELL * 1.4 && u.ammo > 0 && u.cd[0] <= 0) {
          g.projs.push({ p: 'bomb', x: u.x, y: u.y, z: u.z, sx: u.x, sy: u.y, tx: u.x, ty: u.y, tid: 0, spd: 1, w: WEAPONS.bombe, o: u.o, life: 7, t0: g.tick });
          u.ammo--; u.cd[0] = WEAPONS.bombe.rof; event(g, { e: 'shot', p: 'bomb', x: u.x, y: u.y, tx: u.x, ty: u.y, snd: 'whistle', o: u.o });
        }
        for (let i = 0; i < u.cd.length; i++) if (u.cd[i] > 0) u.cd[i]--;
      } else {
        const range = maxRange(u) - 6;
        if (dist(u.x, u.y, tx, ty) > range) flyTo(g, u, tx, ty);
        else { u.f = dirTo(tx - u.x, ty - u.y); if (t) tryFire(g, u, t); else tryFire(g, u, null, { x: tx, y: ty }); }
      }
      return;
    }
    if (o && o.t === 'enter') {
      const pad = g.byId.get(o.id);
      const ok = pad && !pad.dead && pad.o === u.o && pad.d.dock === (plane ? 'plane' : 'heli');
      const p2 = ok ? pad : findPad(g, u);
      if (!p2) { u.ord = plane ? { t: 'circle', x: Math.floor(u.x / CELL), y: Math.floor(u.y / CELL) } : null; return; }
      p2.dk = u.id; u.pad = p2.id; o.id = p2.id;
      const dd = dist(u.x, u.y, p2.x, p2.y);
      if (dd > (plane ? d.speed * 2 : 2)) { flyTo(g, u, p2.x, p2.y); if (plane && dd < CELL * 2) { u.x += (p2.x - u.x) * 0.3; u.y += (p2.y - u.y) * 0.3; } return; }
      u.x = p2.x; u.y = p2.y; u.ord = null; u.landed = 1;
      return;
    }
    if (o && o.t === 'circle') {
      if (plane) { u.ord = { t: 'enter', id: (findPad(g, u) || {}).id || 0 }; if (!u.ord.id) { flyTo(g, u, o.x * CELL + CELL / 2 + DIRV[(g.tick >> 2) & 31][0] * CELL * 3, o.y * CELL + CELL / 2 + DIRV[(g.tick >> 2) & 31][1] * CELL * 3); u.ord = o; } return; }
      u.ord = null; return;
    }
    // fermo: a terra sulla piazzola ricarica; in volo (elicottero) resta sospeso e difende
    const pad = g.byId.get(u.pad);
    const onPad = pad && !pad.dead && dist(u.x, u.y, pad.x, pad.y) < 3;
    if (onPad) {
      if (u.z > 0) u.z--;
      if (u.z === 0 && u.ammo < d.ammo && g.tick % (plane ? 50 : 35) === 0) u.ammo++;
      if (u.z === 0 && u.hp < u.mhp && g.tick % 4 === 0 && pad.d.dock) u.hp = Math.min(u.mhp, u.hp + 1);
    } else if (plane) { u.ord = { t: 'enter', id: (findPad(g, u) || {}).id || 0 }; if (!u.ord.id) u.ord = { t: 'circle', x: Math.floor(u.x / CELL), y: Math.floor(u.y / CELL) }; }
    else {
      if (u.ammo <= 0) { const p2 = findPad(g, u); if (p2) u.ord = { t: 'enter', id: p2.id }; return; }
      if ((g.tick + u.scan) % 10 === 0) { const t = acquire(g, u, maxRange(u), true); if (t) u.ord = { t: 'attack', id: t.id, auto: 1 }; }
    }
  }

  /* ---------------- edifici ---------------- */
  function updateBuilding(g, b) {
    const d = b.d, p = b.o >= 0 ? g.players[b.o] : null;
    if (b.sell) {
      if (g.tick - b.sell >= 20) {
        if (p) {
          p.credits += Math.floor(d.cost * 0.5 * b.hp / b.mhp);
          if (!d.wall && !d.def && rnd(g) < 0.7) { const c = freeCellNear(g, b.bx + (b.w >> 1), b.by + b.h, 'land'); kill(g, b, null, true); if (c >= 0) spawnUnit(g, 'fante', b.o, c % g.W, (c / g.W) | 0); }
          else kill(g, b, null, true);
        }
        event(g, { e: 'sold', x: b.x, y: b.y, t: b.t, bx: b.bx, by: b.by, w: b.w, h: b.h });
      }
      return;
    }
    if (b.rep && p) {
      if (b.hp >= b.mhp) b.rep = false;
      else if (g.tick % 3 === 0) {
        const step = b.mhp / 150, c = d.cost * 0.4 / b.mhp * step;
        if (p.credits >= c) { p.credits -= c; b.hp = Math.min(b.mhp, b.hp + step); if (g.tick % 15 === 0) event(g, { e: 'fix', x: b.x, y: b.y, o: b.o }); }
      }
    }
    if (d.repair && p && g.tick % 3 === 0) {
      // ripara i veicoli accanto
      unitsNear(g, b.x, b.y, CELL * 3, u => {
        if (u.o !== b.o || u.d.cat === 'inf' || u.lay !== 'land' || u.path) return;
        if (rectDist(b, u.x, u.y) > CELL * 0.8) return;
        if (u.hp < u.mhp) { const c = u.d.cost * 0.3 / u.mhp * 3; if (p.credits >= c) { p.credits -= c; u.hp = Math.min(u.mhp, u.hp + 3); } }
        if (u.d.mines && u.mines < u.d.mines && g.tick % 30 === 0) u.mines++;
      });
    }
    if (!d.weapon || b.built > g.tick - 20) return;
    if (b.cd > 0) b.cd--;
    if (d.needPower && p && p.low) return;
    let t = b.tgt ? g.byId.get(b.tgt) : null;
    const w = WEAPONS[d.weapon];
    if (t && (t.dead || distTo(b, t) > w.r * CELL + 4 || !canTarget(g, w, t))) { t = null; b.tgt = 0; }
    if (!t && (g.tick + b.scan) % 6 === 0) { t = acquire(g, b, w.r * CELL, false); if (t && t.k === 'b') t = null; if (t) b.tgt = t.id; }
    if (!t) return;
    const want = dirTo(t.x - b.x, t.y - b.y);
    b.tf = d.turret ? turnToward(b.tf, want, 2) : want;
    if (d.turret && Math.abs(dirDiff(b.tf, want)) > 1) return;
    tryFire(g, b, t);
  }

  /* ---------------- sconfitta e vittoria ---------------- */
  function defeat(g, p, surrender) {
    if (p.defeated) return;
    p.defeated = true; p.q = { struct: [], inf: [], veh: [], air: [], nav: [] }; p.ready = null;
    for (const e of g.ents) if (e.o === p.i && !e.dead) { if (e.k === 'u') kill(g, e, null); else if (surrender || !e.d.wall) kill(g, e, null); }
    event(g, { e: 'defeat', o: p.i, m: p.name + (surrender ? ' si è arreso.' : ' è stato sconfitto.') });
  }
  function checkEnd(g) {
    if (g.over) return;
    for (const p of g.players) {
      if (p.defeated) continue;
      let alive = false;
      for (const e of g.ents) if (e.o === p.i && !e.dead && !(e.k === 'b' && e.d.wall) && !(e.k === 'u' && e.d.cat === 'air')) { alive = true; break; }
      if (!alive) defeat(g, p, false);
    }
    const teams = new Set();
    for (const p of g.players) if (!p.defeated) teams.add(p.team === 0 ? 'p' + p.i : 't' + p.team);
    if (teams.size <= 1) {
      const win = g.players.filter(p => !p.defeated).map(p => p.i);
      g.over = { winners: win, tick: g.tick };
      event(g, { e: 'over', winners: win });
    }
  }

  /* ---------------- minerale che ricresce, casse ---------------- */
  function regrow(g) {
    if (!g.opts.regrow) return;
    for (const m of g.mines) {
      for (let i = 0; i < 3; i++) {
        const x = m.x + Math.floor(rnd(g) * 7) - 3, y = m.y + Math.floor(rnd(g) * 7) - 3;
        if (x < 0 || y < 0 || x >= g.W || y >= g.H) continue;
        const k = y * g.W + x;
        if ((x === m.x && y === m.y) || g.bmap[k] || !LAND_OK[g.ter[k]] || g.ter[k] === T.ROAD) continue;
        if (dist(x, y, m.x, m.y) > 3.6) continue;
        if (g.ore[k] < (m.kind === 2 ? 6 : 12)) { g.ore[k]++; g.gem[k] = m.kind; }
      }
    }
  }
  function spawnCrate(g) {
    if (!g.opts.crates || g.crates.length >= Math.max(2, g.players.length)) return;
    for (let i = 0; i < 20; i++) {
      const k = Math.floor(rnd(g) * g.W * g.H);
      if (LAND_OK[g.ter[k]] && !g.bmap[k] && !g.vmap[k] && !g.ore[k]) { g.crates.push({ k, at: g.tick }); return; }
    }
  }

  /* ---------------- passo di simulazione ---------------- */
  function step(g, cmds) {
    // posizioni del passo precedente: servono alla grafica per interpolare il movimento
    for (const e of g.ents) { e.ox = e.x; e.oy = e.y; e.oz = e.z; e.of = e.f; e.otf = e.tf; }
    for (const pr of g.projs) { pr.ox = pr.x; pr.oy = pr.y; }
    if (cmds) for (const c of cmds) exec(g, c);
    g.blds = g.ents.filter(e => e.k === 'b' && !e.dead);
    g.units = g.ents.filter(e => e.k === 'u' && !e.dead);
    updatePlayers(g);
    buildSpatial(g);
    runTimers(g);
    for (let i = 0; i < g.ents.length; i++) {
      const e = g.ents[i];
      if (e.dead) continue;
      if (e.k === 'u') updateUnit(g, e); else updateBuilding(g, e);
    }
    separate(g);
    updateProjs(g);
    if (g.tick % 90 === 0) regrow(g);
    if (g.tick % (40 * TICKS) === 0 && g.tick > 0) spawnCrate(g);
    g.reveals = g.reveals.filter(r => r.until > g.tick);
    if (typeof AI !== 'undefined') for (const p of g.players) if (p.ai && !p.defeated && (g.tick + p.i * 3) % 10 === 0) AI.think(g, p);
    // pulizia
    let n = 0;
    for (let i = 0; i < g.ents.length; i++) { const e = g.ents[i]; if (e.dead) { if (!e.inCargo) g.byId.delete(e.id); continue; } g.ents[n++] = e; }
    g.ents.length = n;
    if (g.tick % TICKS === 0) checkEnd(g);
    g.tick++;
  }

  function hash(g) {
    let h = mixHash(g.tick, g.ents.length);
    for (const e of g.ents) { h = mixHash(h, e.id); h = mixHash(h, e.x * 16); h = mixHash(h, e.y * 16); h = mixHash(h, e.hp * 4); }
    for (const p of g.players) h = mixHash(h, p.credits * 4);
    h = mixHash(h, g.rs);
    return h >>> 0;
  }

  /* ---------- fotografia della partita ----------
     Tutta la situazione sta in g: la si scrive come grafo (i riferimenti condivisi restano tali) e la si rilegge
     identica. Così un salvataggio non dipende più dal rigiocare i comandi con le stesse regole. */
  const TA = { Uint8Array, Int8Array, Int32Array };
  function save(g) {
    const ids = new Map(), out = [];
    const ref = o => {
      if (o === null || typeof o !== 'object') return typeof o === 'function' ? undefined : o === undefined ? { u: 1 } : typeof o === 'number' && !isFinite(o) ? { n: String(o) } : o;
      let i = ids.get(o);
      if (i === undefined) { i = out.length; ids.set(o, i); out.push(null); out[i] = node(o); }
      return { r: i };
    };
    const node = o => {
      const tn = Object.prototype.toString.call(o).slice(8, -1);
      if (TA[tn]) return { t: tn, d: Array.from(o) };
      if (tn === 'Map') return { t: 'M', d: Array.from(o, ([k, v]) => [ref(k), ref(v)]) };
      if (tn === 'Set') return { t: 'S', d: Array.from(o, ref) };
      if (Array.isArray(o)) return { t: 'A', d: o.map(ref) };
      const d = {};
      for (const k in o) { if (o === g && (k === 'pf' || k === 'zn' || k === 'sh')) continue; const v = ref(o[k]); if (v !== undefined) d[k] = v; }
      return { t: 'O', d };
    };
    ref(g);
    return out;
  }
  function load(inp) {
    const objs = inp.map(n => n.t === 'A' ? [] : n.t === 'O' ? {} : n.t === 'M' ? new Map() : n.t === 'S' ? new Set() : new TA[n.t](n.d));
    const val = v => v !== null && typeof v === 'object' ? ('r' in v ? objs[v.r] : 'n' in v ? Number(v.n) : undefined) : v;
    inp.forEach((n, i) => {
      const o = objs[i];
      if (n.t === 'A') for (const v of n.d) o.push(val(v));
      else if (n.t === 'O') for (const k in n.d) o[k] = val(n.d[k]);
      else if (n.t === 'M') for (const [k, v] of n.d) o.set(val(k), val(v));
      else if (n.t === 'S') for (const v of n.d) o.add(val(v));
    });
    const g = objs[0];
    if (!g || !g.W || !g.ents || !g.players) throw new Error('salvataggio non valido');
    g.pf = PathFinder(g.W, g.H); g.sh = null;
    return g;
  }

  return {
    save, load,
    V: 4,   // versione delle regole di movimento e combattimento: salvataggi e replay di un'altra versione non tornano uguali
    create, step, exec, hash, canBuild, canPlace, buildTime, isEnemy, isAlly, rectDist, cellOf, flying, maxRange, canHitAny,
    freeCellNear, passFor, countUnits, isSubHidden, factoryFor, rnd, _pathTo: pathTo,
  };
})();

if (typeof module !== 'undefined') module.exports = { Game };
