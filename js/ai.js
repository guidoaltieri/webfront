'use strict';
/* WebFrontline – giocatore CPU. Gira DENTRO la simulazione (stessi comandi su ogni dispositivo, solo g.rnd()),
   così online le CPU non hanno bisogno di un "padrone": ogni dispositivo le calcola uguali.
   Livelli: facile, normale, difficile, brutale (più rapido, ondate più grandi, +25% dal minerale; ai livelli bassi esercito limitato e ondate piccole). */

const AI = (() => {
  const LV = {
    // army: quanti soldati e mezzi tiene al massimo; send: quanti ne manda per ondata (0 = tutti); gap: secondi tra le ondate
    facile:    { every: 4, wave: 3, grow: 1, maxWave: 7, firstWave: 12 * 60, defN: 1, sw: false, ref: 2, harvPer: 1, fac: 1, army: 9, send: 1, gap: 300, air: false },
    normale:   { every: 2, wave: 6, grow: 2, maxWave: 14, firstWave: 7 * 60, defN: 3, sw: true, ref: 3, harvPer: 1.5, fac: 1, army: 24, send: 1.5, gap: 150, air: true },
    difficile: { every: 1, wave: 9, grow: 2, maxWave: 22, firstWave: 4 * 60, defN: 5, sw: true, ref: 3, harvPer: 2, fac: 2, army: 0, send: 0, gap: 90, air: true },
    brutale:   { every: 1, wave: 10, grow: 3, maxWave: 28, firstWave: 3 * 60, defN: 6, sw: true, ref: 4, harvPer: 2, fac: 2, army: 0, send: 0, gap: 90, air: true },
  };
  const INF = { C: { fante: 4, razziere: 3, medico: 0.8 }, D: { fante: 4, razziere: 3, lanciafiamme: 2, cane: 1 } };
  const VEH = { C: { carroLeggero: 2, carroMedio: 5, artiglieria: 1.2, jeep: 1 }, D: { carroPesante: 5, colosso: 2, lanciamissili: 1, contraerea: 0.8 } };
  const DEF = { C: ['bunker', 'torretta', 'torretta', 'batteriaAA', 'torretta', 'bunker', 'batteriaAA', 'torretta'], D: ['torreFiamme', 'torreArco', 'sam', 'torreArco', 'torreFiamme', 'sam', 'torreArco', 'torreFiamme'] };

  function plan(p, s, L) {
    const C = p.fac === 'C';
    return [
      ['centrale', 1], ['raffineria', 1], ['caserma', 1], ['centrale', 2], ['raffineria', 2], ['officina', 1], ['radar', 1],
      ['def', Math.min(2, L.defN)], ['riparazioni', 1], ['centrale', 3], ['raffineria', Math.min(3, L.ref)], ['tecnologico', 1],
      [C ? 'eliporto' : 'aeroporto', 1], ['def', L.defN], ['officina', L.fac], [C ? 'eliporto' : 'aeroporto', 2], ['raffineria', L.ref],
      ...(L.sw ? [[C ? 'portale' : 'siloMissili', 1], ...(C ? [] : [['stasi', 1]])] : []),
      ['def', L.defN + 2], ['silo', 1],
    ];
  }

  function init(g, p) {
    const s = g.map.spawns[p.start];
    p.aiS = { bx: s.x, by: s.y, waveN: 0, nextWave: LV[p.ai].firstWave * TICKS, attackers: [], lastWave: 0, defIdx: 0, n: 0, tgtP: -1 };
  }
  const cmd = (g, p, c) => { c.p = p.i; Game.exec(g, c); };
  const R = g => Game.rnd(g);
  function pickW(g, w) {
    const keys = Object.keys(w); let sum = 0; for (const k of keys) sum += w[k];
    let r = R(g) * sum; for (const k of keys) { r -= w[k]; if (r <= 0) return k; } return keys[0];
  }

  function think(g, p) {
    const L = LV[p.ai] || LV.normale;
    if (!p.aiS) init(g, p);
    const s = p.aiS;
    s.n++;
    if (s.n % L.every) return;
    const mine = g.ents.filter(e => e.o === p.i && !e.dead);
    const units = mine.filter(e => e.k === 'u'), blds = mine.filter(e => e.k === 'b');
    const yard = blds.find(b => b.t === 'cantiere');
    if (yard) { s.bx = yard.bx + 1; s.by = yard.by + 1; }

    // 1. il mezzo da cantiere si apre
    if (!yard) {
      for (const u of units) if (u.t === 'mcv' && !u.ord && !u.path) {
        if (!s.mcvTry) s.mcvTry = 0;
        s.mcvTry++;
        if (s.mcvTry % 2) cmd(g, p, { c: 'deploy', ids: [u.id] });
        else {
          const k = Game.freeCellNear(g, Math.floor(u.x / CELL) + Math.floor(R(g) * 7) - 3, Math.floor(u.y / CELL) + Math.floor(R(g) * 7) - 3, 'land');
          if (k >= 0) cmd(g, p, { c: 'move', ids: [u.id], x: k % g.W, y: (k / g.W) | 0 });
        }
      }
    }
    // 2. costruzione e posa degli edifici
    if (yard) buildStructures(g, p, s, L, blds);
    // 3. produzione di unità
    produce(g, p, s, L, units, blds);
    // 4. riparazioni
    if (p.credits > 400) for (const b of blds) if (!b.rep && b.hp < b.mhp * 0.6 && !b.d.wall) { cmd(g, p, { c: 'repair', t: b.id }); break; }
    // 5. esercito: difesa, raccolta, ondate
    army(g, p, s, L, units);
    // 6. superarmi
    if (L.sw) superweapons(g, p, s, units);
    // 7. genieri verso i pozzi di petrolio
    for (const u of units) if (u.d.eng && !u.ord) {
      let best = null, bd = 30 * CELL;
      for (const b of g.blds) if (b.o < 0 && b.d.neutral) { const d = dist(b.x, b.y, u.x, u.y); if (d < bd) { bd = d; best = b; } }
      if (best) cmd(g, p, { c: 'enter', ids: [u.id], t: best.id });
    }
  }

  function countOf(p, t) { return (p.cnt[t] || 0) + (p.q.struct.some(x => x.t === t) ? 1 : 0); }
  function buildStructures(g, p, s, L, blds) {
    if (p.ready) { place(g, p, s, p.ready); return; }
    if (p.q.struct.length) return;
    let want = null;
    const surplus = p.power - p.drain;
    if (surplus < 40 && (p.cnt.raffineria || 0) > 0) want = Game.canBuild(g, p, 'centraleAv') ? 'centraleAv' : 'centrale';
    if (!want) {
      for (const [t, n] of plan(p, s, L)) {
        if (t === 'def') {
          const nd = blds.filter(b => b.d.def && !b.d.wall).length;
          if (nd < n) { const list = DEF[p.fac]; for (let i = 0; i < list.length; i++) { const c = list[(s.defIdx + i) % list.length]; if (Game.canBuild(g, p, c)) { want = c; s.defIdx = (s.defIdx + i + 1) % list.length; break; } } if (want) break; }
          continue;
        }
        if (countOf(p, t) < n && Game.canBuild(g, p, t)) {
          const d = BUILDINGS[t];
          if (d.power < 0 && surplus + d.power < 0 && t !== 'raffineria') { want = Game.canBuild(g, p, 'centraleAv') ? 'centraleAv' : 'centrale'; break; }
          want = t; break;
        }
      }
    }
    if (!want && p.credits > p.cap * 0.9 && p.cap > 0 && Game.canBuild(g, p, 'silo') && (p.cnt.silo || 0) < 3) want = 'silo';
    if (!want && p.credits > 3000 && Game.canBuild(g, p, 'centraleAv') && surplus < 150) want = 'centraleAv';
    if (want && p.credits > 150) cmd(g, p, { c: 'build', t: want });
  }
  function enemyDir(g, p, s) {
    const e = nearestEnemyBase(g, p, s);
    if (!e) return [0, 0];
    const dx = e.x - s.bx, dy = e.y - s.by, d = Math.sqrt(dx * dx + dy * dy) || 1;
    return [dx / d, dy / d];
  }
  function nearestEnemyBase(g, p, s) {
    let best = null, bd = 1e9;
    for (const q of g.players) {
      if (q.defeated || !Game.isEnemy(g, p.i, q.i)) continue;
      const sp = g.map.spawns[q.start];
      let x = sp.x, y = sp.y;
      const yard = g.blds.find(b => b.o === q.i && b.t === 'cantiere'); if (yard) { x = yard.bx + 1; y = yard.by + 1; }
      const d = dist(x, y, s.bx, s.by);
      if (d < bd) { bd = d; best = { x, y, p: q.i }; }
    }
    return best;
  }
  function place(g, p, s, t) {
    const d = BUILDINGS[t];
    const [ex, ey] = enemyDir(g, p, s);
    let best = null, bs = 1e9;
    const R0 = d.water ? 18 : 13;
    for (let y = s.by - R0; y <= s.by + R0; y++) for (let x = s.bx - R0; x <= s.bx + R0; x++) {
      if (x < 1 || y < 1 || x + d.w >= g.W - 1 || y + d.h >= g.H - 1) continue;
      const mx = x + d.w / 2, my = y + d.h / 2, dc = dist(mx, my, s.bx + 0.5, s.by + 0.5);
      let score;
      if (d.def) {
        // difese davanti alla base, verso il nemico
        const tx = s.bx + ex * 7, ty = s.by + ey * 7;
        score = dist(mx, my, tx, ty) * 2 + Game.rnd(g) * 3;
        if (t === 'batteriaAA' || t === 'sam') score = dc * 1.5 + Game.rnd(g) * 3;
      } else if (t === 'raffineria') {
        let od = 99; for (const m of g.mines) if (m.kind) od = Math.min(od, dist(mx, my, m.x, m.y));
        score = od * 2 + dc * 0.7;
      } else score = dc + Game.rnd(g) * 0.5;
      if (score >= bs) continue;
      if (!Game.canPlace(g, p.i, t, x, y)) continue;
      // lascia un corridoio libero attorno agli edifici (tranne difese)
      if (!d.def && !d.water && !ringFree(g, x, y, d.w, d.h)) continue;
      bs = score; best = [x, y];
    }
    if (best) cmd(g, p, { c: 'place', t, x: best[0], y: best[1] });
    else { s.failPlace = (s.failPlace || 0) + 1; if (s.failPlace > 20) { cmd(g, p, { c: 'cancel', t, all: 1 }); s.failPlace = 0; } }
  }
  function ringFree(g, x, y, w, h) {
    for (let yy = y - 1; yy <= y + h; yy++) for (let xx = x - 1; xx <= x + w; xx++) {
      if (yy >= y && yy < y + h && xx >= x && xx < x + w) continue;
      if (xx < 0 || yy < 0 || xx >= g.W || yy >= g.H) return false;
      const id = g.bmap[yy * g.W + xx];
      if (id) { const b = g.byId.get(id); if (b && !b.d.def) return false; }
      if (!LAND_OK[g.ter[yy * g.W + xx]] && g.ter[yy * g.W + xx] !== T.WATER) { /* roccia: va bene, ma non chiudere tutto */ }
    }
    return true;
  }

  function produce(g, p, s, L, units, blds) {
    const harv = units.filter(u => u.d.harv).length, refs = p.cnt.raffineria || 0;
    const busy = qn => p.q[qn].length >= 2;
    if (refs && harv < Math.min(6, Math.ceil(refs * L.harvPer)) && !busy('veh') && Game.canBuild(g, p, 'raccoglitore') && !p.q.veh.some(x => x.t === 'raccoglitore')) {
      cmd(g, p, { c: 'build', t: 'raccoglitore' }); return;
    }
    const reserve = p.q.struct.length && !p.ready ? 700 : 0;
    if (p.credits < reserve) return;
    // ai livelli bassi l'esercito ha un tetto: raggiunto quello la CPU smette di addestrare
    const nArmy = units.filter(isArmy), infFull = L.army && nArmy.filter(u => u.d.cat === 'inf').length + p.q.inf.length >= Math.ceil(L.army * 0.6);
    if (L.army && nArmy.length + p.q.inf.length + p.q.veh.length >= L.army) return;
    if (!busy('inf') && !infFull && (p.cnt.caserma || 0)) {
      const w = {}; for (const [k, v] of Object.entries(INF[p.fac])) if (Game.canBuild(g, p, k)) w[k] = v;
      if ((p.cnt.raffineria || 0) && g.tick > 120 * TICKS && units.filter(u => u.d.eng).length < 1 && g.blds.some(b => b.o < 0 && b.d.neutral && dist(b.x / CELL, b.y / CELL, s.bx, s.by) < 30) && Game.canBuild(g, p, 'geniere') && Game.rnd(g) < 0.15) w.geniere = 3;
      if (Object.keys(w).length) cmd(g, p, { c: 'build', t: pickW(g, w) });
    }
    if (!busy('veh') && (p.cnt.officina || 0) && p.credits > 300) {
      const w = {}; for (const [k, v] of Object.entries(VEH[p.fac])) if (Game.canBuild(g, p, k)) w[k] = v;
      if (Object.keys(w).length) cmd(g, p, { c: 'build', t: pickW(g, w) });
    }
    if (L.air && !p.q.air.length && p.credits > 800) for (const t of ['falco', 'corvo']) if (Game.canBuild(g, p, t)) { cmd(g, p, { c: 'build', t }); break; }
  }

  function isArmy(u) { const d = u.d; return d.w.length && !d.harv && !d.spy && d.cat !== 'air' && d.cat !== 'nav' && !d.heal && u.t !== 'mcv'; }
  function army(g, p, s, L, units) {
    const [ex, ey] = enemyDir(g, p, s);
    const rx = clamp(Math.round(s.bx + ex * 6), 1, g.W - 2), ry = clamp(Math.round(s.by + ey * 6), 1, g.H - 2);
    const att = new Set(s.attackers);
    const home = units.filter(u => isArmy(u) && !att.has(u.id));
    // difesa: qualcuno attacca la base
    const h = p.hitAt;
    if (h && g.tick - h.t < 6 * TICKS && dist(h.x / CELL, h.y / CELL, s.bx, s.by) < 18) {
      const idle = home.filter(u => !u.ord || u.ord.t !== 'move' || !u.ord.am);
      if (idle.length) cmd(g, p, { c: 'amove', ids: idle.map(u => u.id), x: Math.floor(h.x / CELL), y: Math.floor(h.y / CELL) });
      p.hitAt = null;
    } else if (s.n % 6 === 0) {
      // raccolta al punto d'incontro
      const loose = home.filter(u => !u.ord && dist(u.x / CELL, u.y / CELL, rx, ry) > 5);
      if (loose.length) cmd(g, p, { c: 'move', ids: loose.map(u => u.id), x: rx, y: ry });
    }
    // ondata
    const want = Math.min(L.maxWave, L.wave + s.waveN * L.grow);
    const nVeh = home.filter(u => u.d.cat === 'veh').length;
    if (g.tick >= s.nextWave && home.length >= want && (nVeh * 3 >= want || (L.send && g.tick >= s.nextWave + 90 * TICKS))) {
      const tgt = targetFor(g, p, s, s.bx, s.by);
      if (tgt) {
        // ai livelli bassi parte solo una parte dell'esercito, il resto resta a difendere la base
        const n = L.send ? Math.ceil(want * L.send) : home.length;
        const ids = home.slice().sort((a, b) => a.id - b.id).slice(0, n).map(u => u.id);
        cmd(g, p, { c: 'amove', ids, x: tgt.x, y: tgt.y });
        s.attackers = s.attackers.concat(ids);
        s.waveN++; s.nextWave = g.tick + L.gap * TICKS; s.lastWave = g.tick;
      }
    }
    // gli attaccanti fermi ripartono verso il prossimo edificio nemico
    const alive = s.attackers.map(id => g.byId.get(id)).filter(u => u && !u.dead && u.o === p.i);
    s.attackers = alive.map(u => u.id);
    if (s.n % 4 === 0) {
      const idle = alive.filter(u => !u.ord);
      if (idle.length) {
        const c = idle[0], tgt = targetFor(g, p, s, Math.floor(c.x / CELL), Math.floor(c.y / CELL));
        if (tgt) cmd(g, p, { c: 'amove', ids: idle.map(u => u.id), x: tgt.x, y: tgt.y });
      }
    }
    // aerei: colpiscono le unità o gli edifici più vicini alla loro base
    for (const u of units) if (u.d.cat === 'air' && !u.ord && u.ammo === u.d.ammo && s.n % 3 === 0) {
      let best = null, bd = 1e9;
      for (const e of g.ents) {
        if (e.dead || !Game.isEnemy(g, p.i, e.o) || (e.k === 'u' && (Game.flying(e) || e.d.spy || e.lay === 'nav'))) continue;
        const d = dist(e.x, e.y, u.x, u.y) + (e.k === 'b' && e.d.weapon && WEAPONS[e.d.weapon].air ? 2000 : 0) + (e.k === 'u' && e.d.harv ? -300 : 0);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) cmd(g, p, { c: 'attack', ids: [u.id], t: best.id });
    }
  }
  function targetFor(g, p, s, x, y) {
    let best = null, bd = 1e9;
    for (const b of g.blds) {
      if (!Game.isEnemy(g, p.i, b.o) || b.d.wall) continue;
      const d = dist(b.bx, b.by, x, y);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) {
      for (const u of g.units) { if (!Game.isEnemy(g, p.i, u.o) || Game.flying(u)) continue; const d = dist(u.x / CELL, u.y / CELL, x, y); if (d < bd) { bd = d; best = u; } }
      if (!best) return null;
      return { x: Math.floor(best.x / CELL), y: Math.floor(best.y / CELL) };
    }
    return { x: best.bx + (best.w >> 1), y: best.by + (best.h >> 1) };
  }
  function superweapons(g, p, s, units) {
    for (const k in p.sw) {
      const sw = p.sw[k]; if (!sw.ready) continue;
      const e = nearestEnemyBase(g, p, s); if (!e) return;
      if (k === 'nuke' || k === 'paradrop' || k === 'reveal') {
        // il bersaglio: l'edificio nemico più "affollato"
        let best = null, bn = -1;
        for (const b of g.blds) {
          if (!Game.isEnemy(g, p.i, b.o) || b.d.wall) continue;
          let n = 0; for (const o of g.blds) if (o.o === b.o && dist(o.x, o.y, b.x, b.y) < CELL * 4) n += o.d.cost;
          if (n > bn) { bn = n; best = b; }
        }
        if (best) cmd(g, p, { c: 'sw', s: k, x: best.bx + (best.w >> 1), y: best.by + (best.h >> 1) });
      } else if (k === 'shield') {
        const a = s.attackers.map(id => g.byId.get(id)).filter(u => u && !u.dead);
        if (a.length >= 4) { const c = a[0]; cmd(g, p, { c: 'sw', s: k, x: Math.floor(c.x / CELL), y: Math.floor(c.y / CELL) }); }
      } else if (k === 'teleport') {
        const vs = units.filter(u => u.d.cat === 'veh' && isArmy(u) && !s.attackers.includes(u.id)).slice(0, 5);
        if (vs.length >= 3) {
          const k2 = Game.freeCellNear(g, e.x + Math.round((s.bx - e.x) * 0.15), e.y + Math.round((s.by - e.y) * 0.15), 'land');
          if (k2 >= 0) { cmd(g, p, { c: 'sw', s: k, x: k2 % g.W, y: (k2 / g.W) | 0, ids: vs.map(u => u.id) }); s.attackers = s.attackers.concat(vs.map(u => u.id)); }
        }
      }
    }
  }
  return { think, LV };
})();

if (typeof module !== 'undefined') module.exports = { AI };
