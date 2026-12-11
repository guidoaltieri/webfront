'use strict';
/* WebFrontline – generatore di mappe a seme (stesso seme = stessa mappa su ogni dispositivo).
   Terreno per cella: prato, sabbia, strada (percorribili), acqua (navi), roccia e alberi (bloccano).
   Minerale e cristalli sulle celle, giacimenti che li fanno ricrescere, pozzi di petrolio neutrali. */

const T = { GRASS: 0, SAND: 1, ROAD: 2, WATER: 3, ROCK: 4, TREE: 5 };
const LAND_OK = [1, 1, 1, 0, 0, 0];     // percorribile da fanteria e mezzi
const MAP_TYPES = {
  pianura: { name: 'Pianura', desc: 'Prati e boschi, qualche laghetto.' },
  fiume: { name: 'Fiume', desc: 'Un grande fiume con alcuni guadi.' },
  lago: { name: 'Lago', desc: 'Un lago al centro: spazio per le navi.' },
  valli: { name: 'Valli', desc: 'Creste rocciose e passaggi stretti.' },
};
const MAP_SIZES = { piccola: { name: 'Piccola', n: 64 }, media: { name: 'Media', n: 88 }, grande: { name: 'Grande', n: 112 } };
const THEMES = { temperato: 'Temperato', deserto: 'Deserto', inverno: 'Inverno' };

const MapGen = (() => {
  // rumore a reticolo interpolato (solo aritmetica: deterministico)
  function lattice(rng, w, h, step) {
    const gw = Math.ceil(w / step) + 2, gh = Math.ceil(h / step) + 2, g = new Float64Array(gw * gh);
    for (let i = 0; i < g.length; i++) g[i] = rng();
    return (x, y) => {
      const fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[iy * gw + ix], b = g[iy * gw + ix + 1], c = g[(iy + 1) * gw + ix], d = g[(iy + 1) * gw + ix + 1];
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  }
  function fractal(rng, w, h, base) {
    const o = [lattice(rng, w, h, base), lattice(rng, w, h, base / 2), lattice(rng, w, h, base / 4)];
    return (x, y) => (o[0](x, y) * 0.55 + o[1](x, y) * 0.3 + o[2](x, y) * 0.15);
  }

  function generate(opt) {
    const seed = opt.seed >>> 0, type = MAP_TYPES[opt.type] ? opt.type : 'pianura';
    const n = (MAP_SIZES[opt.size] || MAP_SIZES.media).n, W = n, H = n;
    const rng = mulberry32(seed ^ 0x5eed);
    const nP = Math.max(2, Math.min(8, opt.players | 0));
    const ter = new Uint8Array(W * H), ore = new Uint8Array(W * H), gem = new Uint8Array(W * H);
    const I = (x, y) => y * W + x;
    const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    const nWater = fractal(rng, W, H, 22), nRock = fractal(rng, W, H, 14), nTree = fractal(rng, W, H, 9), nSand = fractal(rng, W, H, 18);
    const cx = W / 2, cy = H / 2;
    const rockT = type === 'valli' ? 0.6 : 0.69, waterT = type === 'pianura' ? 0.27 : type === 'valli' ? 0.22 : 0.24;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let t = T.GRASS;
      const w = nWater(x, y), r = nRock(x, y), tr = nTree(x, y), s = nSand(x, y);
      if (s > 0.64) t = T.SAND;
      if (tr > 0.66) t = T.TREE;
      if (type === 'valli') { const ridge = Math.abs(r - 0.5); if (ridge < 0.035) t = T.ROCK; }
      if (r > rockT) t = T.ROCK;
      if (w < waterT) t = T.WATER;
      else if (w < waterT + 0.025 && t !== T.ROCK) t = T.SAND;
      ter[I(x, y)] = t;
    }
    // fiume: una linea serpeggiante da un bordo all'altro, larga 2–3 celle, con guadi di sabbia
    if (type === 'fiume') {
      const vert = rng() < 0.5, ph = rng() * TAU, amp = n * 0.08;
      const fords = [];
      for (let k = 1; k <= 4; k++) fords.push(Math.floor(n * k / 5 + (rng() - 0.5) * 6));
      for (let a = 0; a < n; a++) {
        const c = Math.floor(n / 2 + fsin(a / n * TAU * 1.3 + ph) * amp);
        const isFord = fords.some(f => Math.abs(f - a) <= 1);
        for (let d = -2; d <= 2; d++) {
          const x = vert ? c + d : a, y = vert ? a : c + d;
          if (!inside(x, y)) continue;
          ter[I(x, y)] = isFord ? T.SAND : Math.abs(d) <= 1 || ((a + d) & 1) ? T.WATER : T.SAND;
        }
      }
    }
    // lago centrale
    if (type === 'lago') {
      const R = n * 0.2;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const d = dist(x, y, cx, cy) / R + (nWater(x * 2, y * 2) - 0.5) * 0.5;
        if (d < 1) ter[I(x, y)] = T.WATER; else if (d < 1.12 && ter[I(x, y)] !== T.WATER) ter[I(x, y)] = T.SAND;
      }
    }
    // bordo: niente acqua in fila sul bordo (le navi non si incastrano) – roccia leggera ai margini no: lasciamo il terreno

    // posizioni di partenza su un cerchio
    const spawns = [];
    const rad = n * (nP > 4 ? 0.38 : 0.36), rot = rng() * TAU;
    for (let i = 0; i < nP; i++) {
      const a = rot + i * TAU / nP;
      spawns.push({ x: Math.round(clamp(cx + fcos(a) * rad, 7, W - 8)), y: Math.round(clamp(cy + fsin(a) * rad, 7, H - 8)) });
    }
    function paint(x0, y0, r, t, keepWater) {
      for (let y = Math.floor(y0 - r); y <= y0 + r; y++) for (let x = Math.floor(x0 - r); x <= x0 + r; x++) {
        if (!inside(x, y) || dist(x, y, x0, y0) > r) continue;
        if (keepWater && ter[I(x, y)] === T.WATER) continue;
        ter[I(x, y)] = t;
      }
    }
    for (const s of spawns) paint(s.x, s.y, 7.5, T.GRASS);
    // campi di minerale: uno davanti a ogni base, altri al centro, cristalli sparsi
    const mines = [];
    function field(x0, y0, r, kind) {
      x0 = Math.round(x0); y0 = Math.round(y0);
      if (!inside(x0, y0)) return;
      for (let y = y0 - Math.ceil(r); y <= y0 + r; y++) for (let x = x0 - Math.ceil(r); x <= x0 + r; x++) {
        if (!inside(x, y)) continue;
        const d = dist(x, y, x0, y0);
        if (d > r + rng() * 0.8) continue;
        const k = I(x, y);
        if (ter[k] === T.WATER || ter[k] === T.ROCK) continue;
        ter[k] = ter[k] === T.TREE ? T.GRASS : ter[k];
        gem[k] = kind; ore[k] = kind === 2 ? 3 + Math.floor(rng() * 4) : Math.max(2, Math.floor(12 - d * 2 + rng() * 3));
      }
      mines.push({ x: x0, y: y0, kind });
      ore[I(x0, y0)] = 0; gem[I(x0, y0)] = 0;
    }
    for (const s of spawns) {
      const a = fatan2(cy - s.y, cx - s.x) + (rng() - 0.5) * 1.6;
      field(s.x + fcos(a) * 9.5, s.y + fsin(a) * 9.5, 4.2, 1);
      const a2 = a + (rng() < 0.5 ? 1.4 : -1.4);
      field(s.x + fcos(a2) * 11, s.y + fsin(a2) * 11, 3, 1);
    }
    const farFrom = (x, y, d) => spawns.every(s => dist(x, y, s.x, s.y) >= d);
    let extra = nP + 2, tries = 0;
    while (extra > 0 && tries++ < 400) {
      const x = 6 + Math.floor(rng() * (W - 12)), y = 6 + Math.floor(rng() * (H - 12));
      if (!farFrom(x, y, 15) || ter[I(x, y)] === T.WATER || mines.some(m => dist(m.x, m.y, x, y) < 10)) continue;
      field(x, y, 2.5 + rng() * 1.5, extra <= 2 ? 2 : 1); extra--;
    }
    // pozzi di petrolio neutrali (2×2)
    const derricks = [];
    tries = 0;
    while (derricks.length < Math.max(2, nP) && tries++ < 500) {
      const x = 4 + Math.floor(rng() * (W - 9)), y = 4 + Math.floor(rng() * (H - 9));
      if (!farFrom(x, y, 14) || derricks.some(d => dist(d.x, d.y, x, y) < 10)) continue;
      let ok = true;
      for (let yy = -1; yy <= 2 && ok; yy++) for (let xx = -1; xx <= 2; xx++) { const k = I(x + xx, y + yy); if (!LAND_OK[ter[k]] || ore[k]) { ok = false; break; } }
      if (ok) derricks.push({ x, y });
    }
    // strade: dalla base verso il centro (solo estetica e un po' di velocità)
    for (const s of spawns) {
      const steps = Math.floor(dist(s.x, s.y, cx, cy) * 0.55);
      for (let i = 0; i <= steps; i++) {
        const x = Math.round(s.x + (cx - s.x) * i / steps * 0.55), y = Math.round(s.y + (cy - s.y) * i / steps * 0.55);
        if (inside(x, y) && (ter[I(x, y)] === T.GRASS || ter[I(x, y)] === T.SAND) && !ore[I(x, y)]) ter[I(x, y)] = T.ROAD;
      }
    }
    // collegamento: ogni base deve poter raggiungere le altre via terra (si scava un passaggio)
    function reach(sx, sy) {
      const seen = new Uint8Array(W * H), st = [I(sx, sy)]; seen[st[0]] = 1;
      while (st.length) {
        const k = st.pop(), x = k % W, y = (k - x) / W;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy; if (!inside(nx, ny)) continue;
          const nk = I(nx, ny);
          if (!seen[nk] && LAND_OK[ter[nk]]) { seen[nk] = 1; st.push(nk); }
        }
      }
      return seen;
    }
    for (let i = 1; i < nP; i++) {
      const seen = reach(spawns[0].x, spawns[0].y);
      const t = spawns[i];
      if (seen[I(t.x, t.y)]) continue;
      // scava dal punto raggiunto più vicino
      let best = -1, bd = 1e9;
      for (let k = 0; k < W * H; k++) if (seen[k]) { const x = k % W, y = (k - x) / W, d = dist(x, y, t.x, t.y); if (d < bd) { bd = d; best = k; } }
      const bx = best % W, by = (best - bx) / W, steps = Math.ceil(bd);
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(bx + (t.x - bx) * s / steps), y = Math.round(by + (t.y - by) * s / steps);
        for (let d = 0; d <= 1; d++) for (const [xx, yy] of [[x, y], [x + d, y], [x, y + d]]) if (inside(xx, yy) && !LAND_OK[ter[I(xx, yy)]]) ter[I(xx, yy)] = ter[I(xx, yy)] === T.WATER ? T.SAND : T.GRASS;
      }
    }
    return { w: W, h: H, ter, ore, gem, mines, spawns, derricks, type, theme: THEMES[opt.theme] ? opt.theme : 'temperato', seed };
  }
  return { generate };
})();

if (typeof module !== 'undefined') module.exports = { T, LAND_OK, MAP_TYPES, MAP_SIZES, THEMES, MapGen };
