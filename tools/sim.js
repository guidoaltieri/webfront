// Prova del motore senza browser: CPU contro CPU, controllo del determinismo e dei tempi.
// Uso: node tools/sim.js [minuti] [giocatori] [tipo mappa] [seme]
const vm = require('node:vm'), fs = require('node:fs'), path = require('node:path');
const ctx = { console, Math, JSON, Map, Set, Array, Object, Uint8Array, Int8Array, Int32Array, Uint32Array, Float64Array, Number, String, Date };
vm.createContext(ctx);
for (const f of ['util', 'data', 'map', 'path', 'engine', 'ai']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8').replace(/^if \(typeof module.*$/m, ''), ctx, { filename: f + '.js' });
const min = +process.argv[2] || 15, np = +process.argv[3] || 2, type = process.argv[4] || 'pianura', seed = +process.argv[5] || 12345;
const lv = ['normale', 'difficile', 'facile', 'brutale'];
function run(log) {
  const setup = { seed, map: { type, size: np > 4 ? 'grande' : 'media', theme: 'temperato' }, players: Array.from({ length: np }, (_, i) => ({ name: 'CPU' + i, faction: i % 2 ? 'D' : 'C', color: i, team: 0, ai: lv[i % 4] })), opts: { credits: 5000 } };
  ctx.setup = setup;
  const g = vm.runInContext('Game.create(setup)', ctx);
  ctx.g = g;
  const t0 = Date.now();
  const hashes = [];
  for (let t = 0; t < min * 60 * 15; t++) {
    vm.runInContext('Game.step(g, null); g.ev.length = 0;', ctx);
    if (t % 900 === 0) {
      hashes.push(vm.runInContext('Game.hash(g)', ctx));
      if (log) console.log('min', t / 900, g.players.map(p => `${p.name}(${p.ai}) $${p.credits | 0} pw${p.power}/${p.drain} B${g.ents.filter(e => e.o === p.i && e.k === 'b').length} U${g.ents.filter(e => e.o === p.i && e.k === 'u').length} k${p.st.killed}/${p.st.bKilled}${p.defeated ? ' SCONFITTO' : ''}`).join(' | '));
    }
    if (g.over) { if (log) console.log('FINE al minuto', (g.tick / 900).toFixed(1), 'vincitori', g.over.winners.map(i => g.players[i].name)); break; }
  }
  if (log) console.log('tempo', Date.now() - t0, 'ms per', g.tick, 'passi');
  return hashes.concat([vm.runInContext('Game.hash(g)', ctx)]);
}
const a = run(true);
if (process.env.DET) { const b = run(false); console.log('determinismo:', JSON.stringify(a) === JSON.stringify(b) ? 'OK' : 'DIVERSO'); }
