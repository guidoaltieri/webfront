// Prova di movimento: ordina a mezzi veri di andare in punti a caso della mappa (anche oltre laghi, scogliere e
// boschi) e controlla che arrivino. Uso: node tools/movetest.js [ordini per mappa]
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const ctx = { console, Math, JSON, Map, Set, Array, Object, Uint8Array, Int8Array, Int32Array, Uint32Array, Float64Array, Number, String, Date };
vm.createContext(ctx);
for (const f of ['util', 'data', 'map', 'path', 'engine', 'ai']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8').replace(/^if \(typeof module.*$/m, ''), ctx, { filename: f + '.js' });
const NO = +process.argv[2] || 12;
let tot = 0, ok = 0, grp = 0, grpOk = 0; const bad = [];
for (const type of vm.runInContext('Object.keys(MAP_TYPES)', ctx)) for (const size of ['media', 'grande']) {
  ctx.setup = { seed: 9090, map: { type, size, theme: 'temperato' }, players: [0, 1].map(i => ({ name: 'P' + i, faction: 'C', color: i, team: 1, ai: null })), opts: { credits: 5000, units: 'army', crates: false, sw: false, fog: false } };
  const g = vm.runInContext('g = Game.create(setup)', ctx), W = g.W, LAND = vm.runInContext('LAND_OK', ctx);
  const rnd = vm.runInContext('mulberry32(5)', ctx);
  vm.runInContext('Game.step(g, null); g.ev.length = 0;', ctx);
  const veh = g.units.filter(u => u.o === 0 && u.d.cat !== 'inf' && u.lay === 'land' && !u.d.deploy && !u.hv);
  const all = g.units.filter(u => u.o === 0 && u.lay === 'land' && !u.hv);
  const step = n => { for (let i = 0; i < n; i++) vm.runInContext('Game.step(g, null); g.ev.length = 0;', ctx); };
  const cell = u => Math.floor(u.y / 24) * W + Math.floor(u.x / 24);
  // zona di partenza (4 direzioni)
  const pass = k => LAND[g.ter[k]] === 1 && !g.bmap[k];
  const zone = s => { const z = new Uint8Array(W * g.H), q = [s]; z[s] = 1; while (q.length) { const k = q.pop(), x = k % W; for (const n of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (n >= 0 && n < z.length && !z[n] && pass(n)) { z[n] = 1; q.push(n); } } return z; };
  for (let i = 0; i < NO; i++) {
    const group = i % 3 === 2, us = group ? all : [veh[i % veh.length]];
    const z = zone(cell(us[0])); let t; do { t = (rnd() * z.length) | 0; } while (!z[t]);
    ctx.cmd = { p: 0, c: 'move', ids: us.map(u => u.id), x: t % W, y: (t / W) | 0 };
    vm.runInContext('Game.exec(g, cmd)', ctx);
    let n = 0; do { step(30); n += 30; } while (us.some(u => u.ord) && n < 9000);
    const far = us.map(u => Math.max(Math.abs(Math.floor(u.x / 24) - t % W), Math.abs(Math.floor(u.y / 24) - ((t / W) | 0))));
    const lim = group ? 6 : 1, good = far.every(d => d <= lim);
    if (group) { grp++; if (good) grpOk++; } else { tot++; if (good) ok++; }
    if (!good) bad.push(`${type}/${size} ${group ? 'gruppo' : 'singolo'} lontani ${far.filter(d => d > lim).length}/${us.length} (max ${Math.max(...far)} caselle) dopo ${n} passi`);
  }
}
console.log(`mezzo singolo: arrivati ${ok}/${tot} · gruppo intero: arrivati ${grpOk}/${grp}`); if (bad.length) console.log(bad.slice(0, 12).join('\n'));
