// Prova dei percorsi: su mappe generate, per coppie di caselle a caso controlla che il percorso trovato arrivi
// davvero alla meta quando è raggiungibile e che sia lungo quanto il più breve possibile (confronto con Dijkstra).
// Uso: node tools/pathtest.js [coppie per mappa]
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const ctx = { console, Math, JSON, Map, Set, Array, Object, Uint8Array, Int8Array, Int32Array, Uint32Array, Float64Array, Number, String, Date };
vm.createContext(ctx);
for (const f of ['util', 'data', 'map', 'path', 'engine', 'ai']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8').replace(/^if \(typeof module.*$/m, ''), ctx, { filename: f + '.js' });
const NP = +process.argv[2] || 300;
let tot = 0, reach = 0, miss = 0, longer = 0, worst = 0, ms = 0, unreachOk = 0, unreach = 0;
for (const type of vm.runInContext('Object.keys(MAP_TYPES)', ctx)) for (const size of ['media', 'grande']) {
  ctx.setup = { seed: 4242, map: { type, size, theme: 'temperato' }, players: [0, 1].map(i => ({ name: 'P' + i, faction: 'C', color: i, team: 0, ai: 'normale' })), opts: { credits: 5000, units: 'mcv', crates: false, sw: false, fog: false } };
  const g = vm.runInContext('g = Game.create(setup)', ctx), W = g.W, H = g.H, LAND = vm.runInContext('LAND_OK', ctx);
  const pass = k => LAND[g.ter[k]] === 1 && !g.bmap[k];
  const rnd = vm.runInContext('mulberry32(99)', ctx);
  const cells = []; for (let k = 0; k < W * H; k++) if (pass(k)) cells.push(k);
  // Dijkstra di riferimento (costi 10 / 14, niente tagli d'angolo)
  const DX = [1, 0, -1, 0, 1, -1, -1, 1], DY = [0, 1, 0, -1, 1, 1, -1, -1], DC = [10, 10, 10, 10, 14, 14, 14, 14];
  function dij(s) {
    const d = new Int32Array(W * H).fill(1e9); d[s] = 0; const B = [[s]]; 
    for (let c = 0; c < B.length; c++) { const b = B[c]; if (!b) continue; for (let i = 0; i < b.length; i++) { const k = b[i]; if (d[k] !== c) continue; const x = k % W, y = (k - x) / W;
      for (let q = 0; q < 8; q++) { const nx = x + DX[q], ny = y + DY[q]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const nk = ny * W + nx; if (!pass(nk)) continue; if (q >= 4 && (!pass(y * W + nx) || !pass(ny * W + x))) continue; const nd = c + DC[q]; if (nd < d[nk]) { d[nk] = nd; (B[nd] = B[nd] || []).push(nk); } } } }
    return d;
  }
  const cost = (s, p) => { let c = 0, a = s; for (const k of p) { const dx = Math.abs(k % W - a % W), dy = Math.abs(((k / W) | 0) - ((a / W) | 0)); c += dx + dy === 2 ? 14 : 10; a = k; } return c; };
  for (let i = 0; i < NP / 10; i++) {
    const s = cells[(rnd() * cells.length) | 0], d = dij(s);
    for (let j = 0; j < 10; j++) {
      const t = cells[(rnd() * cells.length) | 0]; if (t === s) continue; tot++;
      const u = { x: (s % W) * 24 + 12, y: ((s / W) | 0) * 24 + 12, lay: 'land', id: -1 };
      ctx.u = u; ctx.tx = t % W; ctx.ty = (t / W) | 0;
      const t0 = process.hrtime.bigint(); vm.runInContext('Game._pathTo(g, u, tx, ty)', ctx); ms += Number(process.hrtime.bigint() - t0) / 1e6;
      const p = u.path, end = p.length ? p[p.length - 1] : s;
      if (d[t] < 1e9) { reach++; if (end !== t) miss++; else { const c = cost(s, p); if (c > d[t]) { longer++; worst = Math.max(worst, c / d[t]); } } }
      else { unreach++; if (d[end] < 1e9) unreachOk++; }
    }
  }
}
console.log(`coppie ${tot} · raggiungibili ${reach}: non arriva ${miss}, più lungo del minimo ${longer} (peggiore ×${worst.toFixed(3)}) · irraggiungibili ${unreach} (si avvicina ${unreachOk}) · ${(ms / tot).toFixed(3)} ms a percorso`);
