'use strict';
/* WebFrontline – ricerca del percorso A* sulla griglia (8 direzioni, niente tagli d'angolo).
   Senza limite di caselle esplorate: se la meta è raggiungibile il percorso trovato ci arriva ed è il più breve.
   Deterministica: a parità di costo vince il nodo inserito prima. Se la meta non è raggiungibile
   restituisce il percorso verso la cella più vicina alla meta tra quelle esplorate. */

function PathFinder(W, H) {
  const N = W * H;
  const g = new Int32Array(N), from = new Int32Array(N), stamp = new Uint32Array(N), closed = new Uint32Array(N);
  let gen = 0;
  // mucchio binario: [f, ordine, cella]
  let hf = new Float64Array(4096), ho = new Uint32Array(4096), hk = new Int32Array(4096), hn = 0, order = 0;
  function grow() {
    const nf = new Float64Array(hf.length * 2), no = new Uint32Array(hf.length * 2), nk = new Int32Array(hf.length * 2);
    nf.set(hf); no.set(ho); nk.set(hk); hf = nf; ho = no; hk = nk;
  }
  const less = (a, b) => hf[a] < hf[b] || (hf[a] === hf[b] && ho[a] < ho[b]);
  function swap(a, b) { let t = hf[a]; hf[a] = hf[b]; hf[b] = t; t = ho[a]; ho[a] = ho[b]; ho[b] = t; t = hk[a]; hk[a] = hk[b]; hk[b] = t; }
  function push(f, k) {
    if (hn >= hf.length) grow();
    let i = hn++; hf[i] = f; ho[i] = order++; hk[i] = k;
    while (i > 0) { const p = (i - 1) >> 1; if (less(i, p)) { swap(i, p); i = p; } else break; }
  }
  function pop() {
    const k = hk[0]; hn--;
    if (hn > 0) {
      hf[0] = hf[hn]; ho[0] = ho[hn]; hk[0] = hk[hn];
      let i = 0;
      for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < hn && less(l, m)) m = l; if (r < hn && less(r, m)) m = r; if (m === i) break; swap(i, m); i = m; }
    }
    return k;
  }
  const DX = [1, 0, -1, 0, 1, -1, -1, 1], DY = [0, 1, 0, -1, 1, 1, -1, -1], DC = [10, 10, 10, 10, 14, 14, 14, 14];
  const heur = (x, y, tx, ty) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return dx > dy ? 10 * dx + 4 * dy : 10 * dy + 4 * dx; };

  // pass(k) → true se la cella è percorribile; goal(k) facoltativo (meta "a contatto", es. accanto a un edificio)
  function find(sx, sy, tx, ty, pass, maxNodes = N, goal = null) {
    gen++; if (gen > 0xfffffff0) { gen = 1; stamp.fill(0); closed.fill(0); }
    hn = 0; order = 0;
    const s = sy * W + sx, t = ty * W + tx;
    g[s] = 0; from[s] = -1; stamp[s] = gen; push(heur(sx, sy, tx, ty), s);
    let best = s, bestH = heur(sx, sy, tx, ty), n = 0, found = -1;
    while (hn > 0) {
      const k = pop();
      if (closed[k] === gen) continue;
      closed[k] = gen;
      if (k === t || (goal && goal(k))) { found = k; break; }
      if (++n > maxNodes) break;
      const x = k % W, y = (k - x) / W;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        if (closed[nk] === gen || !pass(nk)) continue;
        if (d >= 4 && (!pass(y * W + nx) || !pass(ny * W + x))) continue;
        const ng = g[k] + DC[d];
        if (stamp[nk] === gen && g[nk] <= ng) continue;
        stamp[nk] = gen; g[nk] = ng; from[nk] = k;
        const h = heur(nx, ny, tx, ty);
        if (h < bestH) { bestH = h; best = nk; }
        // a parità di lunghezza si preferisce il percorso che resta vicino alla linea retta verso la meta
        const cr = Math.abs((nx - tx) * (sy - ty) - (ny - ty) * (sx - tx));
        push(ng + h + (cr < 4000 ? cr : 4000) * 0.0002, nk);
      }
    }
    let end = found >= 0 ? found : best;
    if (end === s) return [];
    const out = [];
    while (end !== s && end >= 0) { out.push(end); end = from[end]; }
    out.reverse();
    return out;
  }

  // ricerca in ampiezza: prima cella che soddisfa goal partendo da (sx, sy)
  const queue = new Int32Array(N);
  function nearest(sx, sy, pass, goal, maxNodes = 4000) {
    gen++; if (gen > 0xfffffff0) { gen = 1; stamp.fill(0); closed.fill(0); }
    let qh = 0, qt = 0;
    const s = sy * W + sx; queue[qt++] = s; stamp[s] = gen;
    while (qh < qt && qh < maxNodes) {
      const k = queue[qh++];
      if (goal(k)) return k;
      const x = k % W, y = (k - x) / W;
      for (let d = 0; d < 8; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        if (stamp[nk] === gen) continue;
        stamp[nk] = gen;
        if (pass(nk) || goal(nk)) queue[qt++] = nk;
      }
    }
    return -1;
  }
  return { find, nearest };
}

if (typeof module !== 'undefined') module.exports = { PathFinder };
