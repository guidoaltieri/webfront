'use strict';
/* WebFrontline – sprite in pixel art generati via canvas (nessuna immagine esterna).
   Mezzi, navi e aerei: forme vettoriali "rasterizzate" pixel per pixel in 32 direzioni, con luce fissa
   dall'alto a sinistra e bordo scuro (aspetto da gioco anni '90). Fanteria disegnata a mano pixel per pixel.
   Edifici in vista 3/4 con tetto, facciata, dettagli e colori della squadra. Cache per tipo/colore/direzione. */

const Sprites = (() => {
  // la chiave comprende la densità con cui lo sprite è stato disegnato (QC): la versione veloce e quella definitiva
  // dello stesso sprite convivono
  const store = new Map();
  const cache = { get: k => store.get(QC + ':' + k), set: (k, v) => store.set(QC + ':' + k, v) };
  // PROVA «grafica realistica» (?real=1): gli stessi modelli 3D disegnati a tripla definizione, con ombreggiatura
  // continua, riflessi, ombre morbide e senza contorni da pixel art. Le tele restano «logiche»: c.q dice di quanto
  // sono più fitte, c.lw/c.lh sono le misure in pixel di gioco.
  // grafica: realistica (predefinita) o pixel art (preferenza «gfx», utile sui dispositivi lenti); ?real=0/1 forza
  const REAL = (() => {
    if (typeof location === 'undefined') return false;
    const m = /[?&]real=([01])/.exec(location.search); if (m) return m[1] === '1';
    try { return (JSON.parse(localStorage.getItem('wf.prefs') || '{}').gfx || 'real') !== 'pixel'; } catch (e) { return true; }
  })();
  // sui dispositivi a tocco gli sprite si generano a densità 2 (più svelti da preparare), altrove a 3
  // (nel processo a parte la densità arriva dall'indirizzo: ?q=)
  const Q = !REAL ? 1 : (() => {
    const m = /[?&]q=([123])/.exec(location.search); if (m) return +m[1];
    const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
    return touch || (self.devicePixelRatio || 1) < 1.5 ? 2 : 3;
  })();
  let QC = Q;   // densità con cui si sta disegnando adesso
  const mk = (w, h) => { if (typeof document === 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const mix = (a, b, t) => [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
  const css = (c, a = 1) => a === 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  const W = [255, 255, 255], K = [0, 0, 0];
  function teamPal(ci) {
    const b = ci < 0 ? [150, 150, 140] : PLAYER_COLORS[ci % PLAYER_COLORS.length].c;
    return { T: b, TL: mix(b, W, 0.38), TD: mix(b, K, 0.4), TDD: mix(b, K, 0.62) };
  }
  const BASE = {
    M: [128, 132, 136], ML: [178, 182, 186], MD: [78, 82, 88], MDD: [48, 50, 56],   // metallo
    TR: [46, 46, 50], TRL: [82, 82, 88],                                          // cingoli
    O: [104, 112, 70], OL: [140, 150, 96], OD: [70, 76, 46],                       // verde oliva
    Y: [232, 190, 40], YD: [170, 130, 20], R: [200, 40, 30], WH: [236, 236, 232], GL: [120, 200, 240], GLD: [50, 110, 160],
    S: [228, 176, 130], SD: [180, 128, 90], BR: [120, 80, 50], BRL: [160, 110, 70], G: [200, 160, 40], GO: [240, 200, 70],
    WD: [150, 110, 70], WDD: [100, 70, 45], C: [160, 160, 150], CL: [196, 196, 186], CD: [112, 112, 104], CDD: [80, 80, 74],
    LT: [255, 230, 150], GLOW: [255, 170, 60], SEA: [40, 70, 120], RED: [230, 60, 40], GRN: [80, 220, 90], CY: [110, 230, 255], OR: [250, 140, 30],
  };
  const palOf = ci => Object.assign({}, BASE, teamPal(ci));

  /* ---------- piccolo motore 3D per sprite in prospettiva isometrica ----------
     I modelli sono fatti di solidi (scatole con tagli inclinati, cilindri e coni, ellissoidi) in pixel:
     x avanti/est, y sud, z in alto. Proiezione isometrica 2:1 come tutto il gioco (ISO): sullo schermo
     sx = x − y, sy = (x + y)/2 − z; la telecamera guarda da sud-est, si vedono tetto, lato sud e lato est.
     Per ogni pixel si lancia un raggio, si prende il primo solido colpito, si illumina col sole (da
     sud-ovest), si guarda se un altro solido gli fa ombra, poi contorno, spigoli scuri e riflessi. */
  const ISO = (x, y, z = 0) => [x - y, (x + y) / 2 - z];
  const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const LV = norm3([-0.62, 0.34, 0.74]);                  // verso il sole: da ovest-sud-ovest, così le ombre cadono a destra e un poco verso chi guarda
  const EMIT = new Set(['GO', 'RED', 'GRN', 'CY', 'LT', 'GLOW']);

  const Pl = (planes, col) => ({ k: 'P', col, planes: planes.map(p => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l, p[3] / l]; }) });
  const box = (x0, y0, z0, x1, y1, z1, col, cuts = []) => Object.assign(Pl([[-1, 0, 0, -x0], [1, 0, 0, x1], [0, -1, 0, -y0], [0, 1, 0, y1], [0, 0, -1, -z0], [0, 0, 1, z1], ...cuts], col), { bb: [x0, y0, z0, x1, y1, z1] });
  const cone = (ax, a, b, r0, r1, lo, hi, col) => {
    const r = Math.max(r0, r1);
    const bb = ax === 'z' ? [a - r, b - r, lo, a + r, b + r, hi] : ax === 'x' ? [lo, a - r, b - r, hi, a + r, b + r] : [a - r, lo, b - r, a + r, hi, b + r];
    return { k: 'C', ax, a, b, r0, r1, lo, hi, col, bb };
  };
  const cyl = (ax, a, b, r, lo, hi, col) => cone(ax, a, b, r, r, lo, hi, col);
  const ell = (x, y, z, rx, ry, rz, col) => ({ k: 'E', c: [x, y, z], r: [rx, ry, rz], col, bb: [x - rx, y - ry, z - rz, x + rx, y + ry, z + rz] });
  // ruota un gruppo di solidi attorno all'asse verticale che passa per (px, py)
  const rotz = (list, px, py, a) => { const c = Math.cos(a), s = Math.sin(a); for (const p of list) p.rot = [px, py, c, s]; return list; };
  const mirrorY = list => list.concat(list.map(p => flipY(p)));
  function flipY(p) {
    const q = Object.assign({}, p);
    if (p.k === 'P') { q.planes = p.planes.map(pl => [pl[0], -pl[1], pl[2], pl[3]]); q.bb = [p.bb[0], -p.bb[4], p.bb[2], p.bb[3], -p.bb[1], p.bb[5]]; }
    else if (p.k === 'E') { q.c = [p.c[0], -p.c[1], p.c[2]]; q.bb = [p.bb[0], -p.bb[4], p.bb[2], p.bb[3], -p.bb[1], p.bb[5]]; }
    else { if (p.ax === 'z' || p.ax === 'x') q.a = p.ax === 'z' ? p.a : -p.a; if (p.ax === 'z') q.b = -p.b; if (p.ax === 'y') { q.lo = -p.hi; q.hi = -p.lo; const r0 = p.r0; q.r0 = p.r1; q.r1 = r0; } q.bb = [p.bb[0], -p.bb[4], p.bb[2], p.bb[3], -p.bb[1], p.bb[5]]; }
    return q;
  }

  const SWZ = { x: [0, 1, 2], y: [1, 0, 2], z: [2, 0, 1] };
  function hitP(pr, o, d) {
    let tn = -1e9, tf = 1e9, ni = -1;
    const pl = pr.planes;
    for (let i = 0; i < pl.length; i++) {
      const q = pl[i], den = q[0] * d[0] + q[1] * d[1] + q[2] * d[2], dist = q[3] - (q[0] * o[0] + q[1] * o[1] + q[2] * o[2]);
      if (den > -1e-9 && den < 1e-9) { if (dist < 0) return null; continue; }
      const t = dist / den;
      if (den < 0) { if (t > tn) { tn = t; ni = i; } } else if (t < tf) tf = t;
      if (tn > tf) return null;
    }
    if (ni < 0 || tn <= 1e-4) return null;
    return [tn, pl[ni][0], pl[ni][1], pl[ni][2]];
  }
  function hitC(pr, o, d) {
    const sw = SWZ[pr.ax];
    const os = o[sw[0]], ou = o[sw[1]] - pr.a, ov = o[sw[2]] - pr.b, ds = d[sw[0]], du = d[sw[1]], dv = d[sw[2]];
    const m = (pr.r1 - pr.r0) / (pr.hi - pr.lo), R = pr.r0 + m * (os - pr.lo), Q = m * ds;
    let best = 1e9, bs = 0, bu = 0, bv = 0, found = false;
    const A = du * du + dv * dv - Q * Q, B = 2 * (ou * du + ov * dv - R * Q), C = ou * ou + ov * ov - R * R;
    if (A > 1e-12 || A < -1e-12) {
      const disc = B * B - 4 * A * C;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        for (const t of [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) {
          if (t <= 1e-4 || t >= best) continue;
          const s = os + ds * t, r = R + Q * t;
          if (s < pr.lo || s > pr.hi || r < 0) continue;
          best = t; bs = -m * r; bu = ou + du * t; bv = ov + dv * t; found = true;
        }
      }
    }
    if (ds > 1e-9 || ds < -1e-9) for (let c = 0; c < 2; c++) {
      const sc = c ? pr.lo : pr.hi, rc = c ? pr.r0 : pr.r1, t = (sc - os) / ds;
      if (t <= 1e-4 || t >= best) continue;
      const uu = ou + du * t, vv = ov + dv * t;
      if (uu * uu + vv * vv <= rc * rc) { best = t; bs = c ? -1 : 1; bu = 0; bv = 0; found = true; }
    }
    if (!found) return null;
    const n = [0, 0, 0]; n[sw[0]] = bs; n[sw[1]] = bu; n[sw[2]] = bv;
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    return [best, n[0] / l, n[1] / l, n[2] / l];
  }
  function hitE(pr, o, d) {
    const c = pr.c, r = pr.r;
    const ox = (o[0] - c[0]) / r[0], oy = (o[1] - c[1]) / r[1], oz = (o[2] - c[2]) / r[2], dx = d[0] / r[0], dy = d[1] / r[1], dz = d[2] / r[2];
    const A = dx * dx + dy * dy + dz * dz, B = 2 * (ox * dx + oy * dy + oz * dz), C = ox * ox + oy * oy + oz * oz - 1, disc = B * B - 4 * A * C;
    if (disc < 0) return null;
    const t = (-B - Math.sqrt(disc)) / (2 * A);
    if (t <= 1e-4) return null;
    const n = norm3([(ox + dx * t) / r[0], (oy + dy * t) / r[1], (oz + dz * t) / r[2]]);
    return [t, n[0], n[1], n[2]];
  }
  // primo solido colpito dal raggio (o, d) – le parti sotto terra non si vedono
  function trace(prims, o, d, any) {
    let best = null, bi = -1;
    for (let i = 0; i < prims.length; i++) {
      const pr = prims[i];
      let oo = o, dd = d, h;
      if (pr.rot) {
        const [px, py, c, s] = pr.rot, x = o[0] - px, y = o[1] - py;
        oo = [c * x + s * y + px, -s * x + c * y + py, o[2]]; dd = [c * d[0] + s * d[1], -s * d[0] + c * d[1], d[2]];
      }
      h = pr.k === 'P' ? hitP(pr, oo, dd) : pr.k === 'C' ? hitC(pr, oo, dd) : hitE(pr, oo, dd);
      if (!h || (best && h[0] >= best[0])) continue;
      if (o[2] + d[2] * h[0] < -0.02) continue;
      if (pr.rot) { const [, , c, s] = pr.rot, nx = h[1], ny = h[2]; h[1] = c * nx - s * ny; h[2] = s * nx + c * ny; h.lp = [oo[0] + dd[0] * h[0], oo[1] + dd[1] * h[0], oo[2] + dd[2] * h[0]]; }
      if (any) return h;
      best = h; bi = i;
    }
    if (best) best.i = bi;
    return best;
  }
  function colorAt(pr, p, n, fr, pal) {
    let c = pr.col;
    if (typeof c === 'function') c = c(p, n, fr);
    if (c && typeof c === 'object' && !Array.isArray(c)) c = n[2] > 0.6 ? c.t : n[1] > 0.6 ? (c.s || c.o) : (c.o || c.s);
    if (typeof c === 'function') c = c(p, n, fr);
    if (typeof c === 'string') return { rgb: pal[c] || [255, 0, 255], em: EMIT.has(c) };
    return { rgb: c, em: c.length > 3 };
  }
  function bounds(prims) {
    let R = 4, Z = 2;
    for (const p of prims) {
      const b = p.bb; if (!b) continue;
      const off = p.rot ? Math.hypot(p.rot[0], p.rot[1]) : 0;
      for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) {
        const r = p.rot ? Math.hypot(x - p.rot[0], y - p.rot[1]) + off : Math.hypot(x, y);
        if (r > R) R = r;
      }
      if (b[5] > Z) Z = b[5];
    }
    return { R, Z };
  }
  // disegna i solidi su una tela W×H; il punto a terra (0,0) del modello cade nel pixel (ax, ay); ang = rotazione
  function render3(prims, LW, LH, ax, ay, ang, pal, fr = 0, out) {
    const W = LW * QC, H = LH * QC;
    const cv = out || mk(W, H), ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), D = img.data;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const toM = (x, y) => [ca * x + sa * y, -sa * x + ca * y];
    const dm = toM(-1, -1), dir = [dm[0], dm[1], -1];
    const lm = toM(LV[0], LV[1]), Lm = [lm[0], lm[1], LV[2]];
    const N = W * H, id = new Int16Array(N).fill(-1), dep = new Float32Array(N), nzs = new Float32Array(N), rgb = new Float32Array(N * 3);
    const T0 = 140;
    // realistico: direzione a metà tra sole e occhio (riflessi), grana del materiale
    const VW = norm3([1, 1, 1]), HV = norm3([LV[0] + VW[0], LV[1] + VW[1], LV[2] + VW[2]]);
    const grain = (x, y, z) => { let n = (Math.floor(x * 2.3) * 374761393 + Math.floor(y * 2.3) * 668265263 + Math.floor(z * 2.3) * 1442695041) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
    if (REAL) { renderReal(); ctx.putImageData(img, 0, 0); cv.ax = ax; cv.ay = ay; cv.q = QC; cv.lw = LW; cv.lh = LH; return cv; }
    /* Grafica realistica: per ogni pixel un raggio; luce del cielo + sole con ombre portate, occlusione ambientale
       (tre raggi corti: gli angoli e i punti riparati si scuriscono), riflessi su metallo e vetro, vetri che
       riflettono il cielo. Poi i bordi: dove cambia il pezzo o la profondità si lanciano altri quattro raggi dentro
       il pixel (bordi lisci, sagoma con trasparenza vera), gli spigoli in luce prendono un filo chiaro e la sagoma
       un filo scuro, così l'oggetto stacca dal terreno. */
    function renderReal() {
      const nrm = new Float32Array(N * 3);
      const shade = (fx, fy) => {
        const sx = fx / QC - ax, sy = fy / QC - ay, gx = sy + sx / 2, gy = sy - sx / 2;
        const m = toM(gx + T0, gy + T0), o = [m[0], m[1], T0];
        const h = trace(prims, o, dir);
        if (!h) return null;
        const pr = prims[h.i];
        const p = [o[0] + dir[0] * h[0], o[1] + dir[1] * h[0], o[2] + dir[2] * h[0]], n = [h[1], h[2], h[3]];
        const cc = colorAt(pr, h.lp || p, pr.rot ? [h.ln || n[0], n[1], n[2]] : n, fr, pal);
        let r = cc.rgb[0], g = cc.rgb[1], b = cc.rgb[2];
        const nw = [ca * n[0] - sa * n[1], sa * n[0] + ca * n[1], n[2]];
        if (!cc.em) {
          const dot = nw[0] * LV[0] + nw[1] * LV[1] + nw[2] * LV[2];
          const q = [p[0] + n[0] * 0.45, p[1] + n[1] * 0.45, p[2] + n[2] * 0.45];
          const shadowed = dot > 0 && trace(prims, q, Lm, true);
          // occlusione ambientale: tre raggi attorno alla normale, pesati sulla distanza
          let t1 = Math.abs(n[2]) < 0.9 ? [-n[1], n[0], 0] : [1, 0, 0]; t1 = norm3(t1);
          const t2 = [n[1] * t1[2] - n[2] * t1[1], n[2] * t1[0] - n[0] * t1[2], n[0] * t1[1] - n[1] * t1[0]];
          let ao = 0;
          for (let i = 0; i < 3; i++) {
            const a = i * 2.094 + 0.5, cx = Math.cos(a) * 0.75, cy = Math.sin(a) * 0.75;
            const d = norm3([n[0] * 0.66 + t1[0] * cx + t2[0] * cy, n[1] * 0.66 + t1[1] * cx + t2[1] * cy, n[2] * 0.66 + t1[2] * cx + t2[2] * cy]);
            const hh = trace(prims, q, d);
            if (hh && hh[0] < 9) ao += 1 - hh[0] / 9;
          }
          // il terreno sotto: i muri vicino a terra prendono meno cielo
          const ground = nw[2] < 0.5 ? Math.max(0, 1 - p[2] / 5) * 0.5 : 0;
          const occ = 1 - Math.min(1, ao / 3 * 1.15 + ground * 0.45) * 0.62;
          const lum = (r + g + b) / 3, sat = Math.max(r, g, b) - Math.min(r, g, b);
          const glass = b > r + 50 && b > 150 && g > 120;
          const metal = glass ? 1.6 : sat < 30 && lum > 60 ? 1 : 0.5;
          const sky = (0.50 + 0.20 * nw[2]) * occ, sun = shadowed ? 0 : Math.max(0, dot) * 0.92;
          const gr = 0.965 + grain(p[0], p[1], p[2]) * 0.07;
          const sp = shadowed ? 0 : Math.pow(Math.max(0, nw[0] * HV[0] + nw[1] * HV[1] + nw[2] * HV[2]), glass ? 60 : 30) * (glass ? 150 : 80) * metal;
          if (glass) { const k = 0.55 + 0.45 * Math.min(1, Math.max(0, (p[2] % 6) / 6)); r = r * 0.6 * k + 40; g = g * 0.72 * k + 46; b = b * 0.85 * k + 50; }   // il vetro riflette il cielo: più chiaro in alto
          // un po' di luce che rimbalza dal terreno sulle facce in ombra, e colori più pieni
          const bounce = nw[2] < 0.3 ? 0.07 : 0;
          r = r * gr * (sky * 0.95 + sun * 1.08 + bounce * 1.1) + sp; g = g * gr * (sky * 1.0 + sun * 1.02 + bounce) + sp; b = b * gr * (sky * 1.13 + sun * 0.9 + bounce * 0.7) + sp * 0.92;
          const L2 = (r + g + b) / 3; r = L2 + (r - L2) * 1.12; g = L2 + (g - L2) * 1.12; b = L2 + (b - L2) * 1.12;
        } else { r = r * 1.05 + 10; g = g * 1.05 + 10; b = b * 1.05 + 10; }
        return [r, g, b, h.i, h[0], nw[0], nw[1], nw[2]];
      };
      for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
        const c = shade(px + 0.5, py + 0.5); if (!c) continue;
        const k = py * W + px;
        id[k] = c[3]; dep[k] = c[4]; nzs[k] = c[7];
        rgb[k * 3] = c[0]; rgb[k * 3 + 1] = c[1]; rgb[k * 3 + 2] = c[2];
        nrm[k * 3] = c[5]; nrm[k * 3 + 1] = c[6]; nrm[k * 3 + 2] = c[7];
      }
      const SUB = [[0.2, 0.3], [0.7, 0.15], [0.3, 0.8], [0.8, 0.7]];
      for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
        const k = py * W + px, o = k * 4;
        let sil = false, step = false, crease = 0, any = id[k] >= 0;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const x2 = px + dx, y2 = py + dy, q = x2 < 0 || y2 < 0 || x2 >= W || y2 >= H ? -1 : y2 * W + x2;
          const e = q < 0 || id[q] < 0;
          if (e !== (id[k] < 0)) { sil = true; if (!e) any = true; continue; }
          if (e) continue;
          const dd = dep[q] - dep[k];
          if (Math.abs(dd) > 1.2) { step = true; if (dd < 0) crease = Math.min(crease, -1); }
          else if (id[q] !== id[k] || nrm[q * 3] * nrm[k * 3] + nrm[q * 3 + 1] * nrm[k * 3 + 1] + nrm[q * 3 + 2] * nrm[k * 3 + 2] < 0.9) { if (crease >= 0 && (dy < 0 || dx < 0)) crease = 1; step = step || id[q] !== id[k]; }
        }
        if (!any) continue;
        let r, g, b, al = 255;
        if (sil || step) {
          // bordo: quattro raggi dentro il pixel
          let n = 0; r = g = b = 0;
          for (const [ux, uy] of SUB) { const c = shade(px + ux, py + uy); if (c) { r += c[0]; g += c[1]; b += c[2]; n++; } }
          if (!n) continue;
          r /= n; g /= n; b /= n; al = Math.round(255 * n / 4);
          if (sil) { r *= 0.78; g *= 0.78; b *= 0.82; }   // filo scuro sulla sagoma
        } else { r = rgb[k * 3]; g = rgb[k * 3 + 1]; b = rgb[k * 3 + 2]; }
        if (!sil && crease > 0 && nzs[k] > -0.2) { r = r * 1.1 + 12; g = g * 1.1 + 12; b = b * 1.1 + 12; }   // spigolo in luce
        D[o] = r; D[o + 1] = g; D[o + 2] = b; D[o + 3] = al;
      }
    }
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const sx = (px + 0.5) / QC - ax, sy = (py + 0.5) / QC - ay, gx = sy + sx / 2, gy = sy - sx / 2;
      const m = toM(gx + T0, gy + T0), o = [m[0], m[1], T0];
      const h = trace(prims, o, dir);
      if (!h) continue;
      const k = py * W + px, pr = prims[h.i];
      const p = [o[0] + dir[0] * h[0], o[1] + dir[1] * h[0], o[2] + dir[2] * h[0]], n = [h[1], h[2], h[3]];
      const cc = colorAt(pr, h.lp || p, pr.rot ? [h.ln || n[0], n[1], n[2]] : n, fr, pal);
      let r = cc.rgb[0], g = cc.rgb[1], b = cc.rgb[2];
      if (!cc.em) {
        const nw = [ca * n[0] - sa * n[1], sa * n[0] + ca * n[1], n[2]];
        const dot = nw[0] * LV[0] + nw[1] * LV[1] + nw[2] * LV[2];
        let lit = dot;
        const shadowed = dot > 0 && trace(prims, [p[0] + n[0] * 0.45, p[1] + n[1] * 0.45, p[2] + n[2] * 0.45], Lm, true);
        if (REAL) {
          // luce del cielo (dall'alto, fredda) + sole (caldo) + riflesso; in basso i muri si scuriscono (sporco, ombra di contatto)
          const sky = 0.46 + 0.18 * nw[2], sun = shadowed ? 0 : Math.max(0, dot) * 0.86;
          const gr = 0.94 + grain(p[0], p[1], p[2]) * 0.12;
          const low = nw[2] < 0.5 ? 0.80 + 0.20 * Math.min(1, p[2] / 7) : 1;
          const lum = (r + g + b) / 3, metal = Math.abs(r - b) < 26 && lum > 60 ? 1 : 0.45;
          const sp = shadowed ? 0 : Math.pow(Math.max(0, nw[0] * HV[0] + nw[1] * HV[1] + nw[2] * HV[2]), 26) * 70 * metal;
          const kk = gr * low;
          r = r * kk * (sky * 0.94 + sun * 1.06) + sp; g = g * kk * (sky * 0.99 + sun * 1.0) + sp; b = b * kk * (sky * 1.12 + sun * 0.9) + sp * 0.9;
        } else {
          if (shadowed) lit = -0.12;
          let sh = 0.6 + 0.44 * lit;
          sh = Math.round(sh * 16) / 16;
          r *= sh; g *= sh; b *= sh;
          if (lit < 0) { r = r * 0.92 + 3; g = g * 0.93 + 4; b = b * 0.96 + 12; }      // ombre un po' fredde
          else if (lit > 0.6) { r += 8; g += 5; }                                         // luci calde
        }
      }
      id[k] = h.i; dep[k] = h[0]; nzs[k] = n[2];
      rgb[k * 3] = r; rgb[k * 3 + 1] = g; rgb[k * 3 + 2] = b;
    }
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const k = py * W + px, o = k * 4;
      if (id[k] < 0) {
        if (REAL) continue;
        const nb = (px > 0 && id[k - 1] >= 0) || (px < W - 1 && id[k + 1] >= 0) || (py > 0 && id[k - W] >= 0) || (py < H - 1 && id[k + W] >= 0);
        if (nb) { D[o] = 14; D[o + 1] = 14; D[o + 2] = 22; D[o + 3] = 225; }
        continue;
      }
      let f = 1;
      if (REAL) {
        // ombra d'angolo: dove un pezzo più vicino copre questo, nei dintorni, il fondo si scurisce (senza linee nette)
        let occ = 0;
        for (const q of [k - QC, k + QC, k - W * QC, k + W * QC, k - QC * 2, k - W * QC * 2]) if (q >= 0 && q < N && id[q] >= 0 && dep[q] < dep[k] - 1.2) occ++;
        f = 1 - occ * 0.07;
        // bordo dello sprite: un filo più scuro e sfumato, per staccarlo dal terreno senza contorno
        const edge = px === 0 || py === 0 || px === W - 1 || py === H - 1 || id[k - 1] < 0 || id[k + 1] < 0 || id[k - W] < 0 || id[k + W] < 0;
        D[o] = rgb[k * 3] * f; D[o + 1] = rgb[k * 3 + 1] * f; D[o + 2] = rgb[k * 3 + 2] * f; D[o + 3] = edge ? 150 : 255;
        continue;
      }
      // spigolo: un vicino molto più vicino alla telecamera → linea scura sul pezzo dietro
      for (const q of [k - 1, k + 1, k - W, k + W]) if (q >= 0 && q < N && id[q] >= 0 && dep[q] < dep[k] - 1.6) { f = 0.62; break; }
      // bordo in luce in alto (riflesso sugli spigoli superiori)
      if (f === 1 && nzs[k] > 0.5 && (py === 0 || id[k - W] < 0 || dep[k - W] > dep[k] + 1.6)) f = 1.22;
      D[o] = rgb[k * 3] * f; D[o + 1] = rgb[k * 3 + 1] * f; D[o + 2] = rgb[k * 3 + 2] * f; D[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    cv.ax = ax; cv.ay = ay; cv.q = QC; cv.lw = LW; cv.lh = LH;
    return cv;
  }
  // ombra sul terreno: dal punto a terra verso il sole, se si incontra un solido
  function shadow3(prims, LW, LH, ax, ay, ang) {
    const W = LW * QC, H = LH * QC;
    let cv = mk(W, H), ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), D = img.data;
    const ca = Math.cos(ang), sa = Math.sin(ang), toM = (x, y) => [ca * x + sa * y, -sa * x + ca * y];
    const lm = toM(LV[0], LV[1]), Lm = [lm[0], lm[1], LV[2]];
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
      const sx = (px + 0.5) / QC - ax, sy = (py + 0.5) / QC - ay, m = toM(sy + sx / 2, sy - sx / 2);
      if (!trace(prims, [m[0], m[1], 0.05], Lm, true)) continue;
      const o = (py * W + px) * 4; D[o] = 8; D[o + 1] = 10; D[o + 2] = 28; D[o + 3] = REAL ? 120 : 96;
    }
    ctx.putImageData(img, 0, 0);
    if (REAL) { const c2 = mk(W, H), x2 = c2.getContext('2d'); x2.filter = 'blur(' + (QC * 0.8) + 'px)'; x2.drawImage(cv, 0, 0); cv = c2; }   // ombra morbida
    cv.ax = ax; cv.ay = ay; cv.q = QC; cv.lw = LW; cv.lh = LH;
    return cv;
  }

  /* ---------- colori con dettagli ---------- */
  const F = (t, s, o) => ({ t, s, o });
  const tread = (p, n, fr) => n[2] > 0.6 ? ((Math.floor(p[0] + fr * 1.5) & 1) ? 'TR' : 'TRL') : ((Math.floor(p[0] * 0.9 + fr * 1.5) & 1) ? 'TR' : 'TRL');
  const hazard = (p) => ((Math.floor(p[0] + p[2] + 40) >> 1) & 1) ? 'Y' : 'MDD';
  // finestre sulla facciata sud: righe da z0 a z1, una ogni sp pixel larga w
  const win = (base, z0, z1, sp, w, glass = 'GL') => (p, n) => (n[1] > 0.6 && p[2] >= z0 && p[2] < z1 && ((Math.floor(p[0]) % sp) + sp) % sp < w) ? glass : base;
  const band = (base, z0, z1, col = 'T') => (p) => (p[2] >= z0 && p[2] < z1) ? col : base;
  const panels = (base, step = 8) => (p) => (((Math.floor(p[0]) % step) + step) % step === 0 || ((Math.floor(p[1]) % step) + step) % step === 0) ? mixK(base) : base;
  const mixK = k => ((k + 'D') in BASE) ? k + 'D' : k === 'T' ? 'TD' : k;
  const concrete = (p, n) => n[2] > 0.6 ? ((Math.floor(p[0]) % 12 === 0 || Math.floor(p[1]) % 12 === 0) ? 'CD' : 'C') : 'CD';
  const wheel = (x, y0, y1, z, r) => [cyl('y', x, z, r, y0, y1, 'TR'), cyl('y', x, z, r * 0.5, y0 - 0.3, y1 + 0.3, 'MD')];
  const tracks = (L, y0, y1, h) => mirrorY([box(-L / 2, y0, 0, L / 2, y1, h, tread, [[1, 0, 1, L / 2 + h * 0.35], [-1, 0, 1, L / 2 + h * 0.35]])]);
  const glassFront = (base) => (p, n) => n[0] > 0.5 ? 'GL' : base;

  /* ---------- mezzi (rivolti a est) ---------- */
  const VM = {
    carroLeggero: fr => [...tracks(16, 3.4, 6.2, 4),
      ...mirrorY([box(-7.8, 3.2, 3.7, 7.8, 6.5, 4.3, 'TD', [[1, 0, 1, 11.4], [-1, 0, 1, 11.4]]),            // parafanghi
        box(7.1, 2.4, 3.8, 7.7, 3.6, 4.6, 'LT'),                                                        // fari
        box(-6.4, 4.7, 4.3, -3.2, 6.2, 5.1, 'OD')]),                                                    // cassette
      box(-7.3, -3.9, 1.5, 8.2, 3.9, 4.5, 'TD', [[1, 0, 1.1, 11.8], [-1, 0, 1.4, 11]]),
      box(-7, -4.5, 4.3, 7.2, 4.5, 5.8, F((p) => p[0] < -4.4 ? ((Math.floor(p[0] * 2) & 1) ? 'MDD' : 'TD') : (Math.abs(p[1]) < 0.35 ? 'TL' : 'T'), band('T', 4.9, 5.3, 'TL'), 'TD'), [[1, 0, 1.4, 13.2], [-1, 0, 2.2, 18.5]]),
      cyl('z', 4, -2.2, 1.1, 5.8, 6.05, 'TDD'),                                                          // portello del pilota
      cyl('x', -3, 5, 0.55, -8.2, -5.6, 'MDD'),                                                          // scarico
      box(-7.8, -2.6, 2.8, -7.2, 2.6, 3.8, 'MDD')],
    carroMedio: fr => [...tracks(19, 4.2, 7.6, 4.6),
      ...mirrorY([box(-9.3, 4, 4.4, 9.3, 7.9, 5.1, 'TD', [[1, 0, 1, 13.6], [-1, 0, 1, 13.6]]),            // parafanghi
        box(8.5, 3.2, 4.5, 9.1, 4.6, 5.4, 'LT'),                                                        // fari
        cyl('x', 3.3, 6.9, 0.65, -9.6, -6.4, 'MDD'),                                                    // scarichi
        box(-7.6, 5.5, 5.1, -3.4, 7.5, 6.3, 'OD')]),                                                    // cassette
      box(-8.7, -4.7, 1.6, 9.5, 4.7, 5.2, 'TD', [[1, 0, 1.1, 13.8], [-1, 0, 1.4, 13]]),
      box(-8.4, -5.5, 5, 8.4, 5.5, 6.7, F((p) => p[0] < -3.6 ? ((Math.floor(p[0] * 2) & 1) ? 'MDD' : 'TD') : (Math.abs(p[1]) < 0.35 ? 'TL' : 'T'), band('T', 5.7, 6.1, 'TL'), 'TD'), [[1, 0, 1.4, 15.4], [-1, 0, 2.2, 21]]),
      cyl('z', 5.4, 2.6, 1.35, 6.7, 7, 'TDD'),                                                           // portello del pilota
      box(-9.1, -3.2, 3.2, -8.5, 3.2, 4.2, 'MDD')],
    carroPesante: fr => [...tracks(20, 4.6, 8.4, 5),
      ...mirrorY([box(-9.8, 4.4, 4.8, 9.8, 8.8, 5.6, 'TD', [[1, 0, 1, 14.6], [-1, 0, 1, 14.6]]),           // parafanghi
        box(-8.6, 8.3, 3, 7, 8.95, 4.9, (p) => (Math.floor(p[0] / 3) & 1) ? 'TDD' : 'TD'),                // minigonne
        box(9, 3.4, 5, 9.7, 5, 6, 'LT'),                                                                // fari
        cyl('x', 7.3, 6.3, 0.8, -10, -5.6, 'MDD'),                                                      // scarichi
        box(-4.4, 6.5, 5.6, 1.2, 8.4, 6.7, 'OD'),                                                       // cassette
        cyl('z', 5.4, 2.9, 1.2, 7.4, 7.65, 'TDD')]),                                                    // portelli
      box(-9.2, -5.6, 1.5, 10.2, 5.6, 5.6, 'TD', [[1, 0, 1.1, 14.8], [-1, 0, 1.4, 14]]),
      box(-9, -6.4, 5.4, 9, 6.4, 7.4, F((p) => p[0] < -4.8 ? ((Math.floor(p[0] * 2) & 1) ? 'MDD' : 'TD') : (Math.abs(Math.abs(p[1]) - 1.6) < 0.35 ? 'TL' : 'T'), band('T', 6.2, 6.7, 'TL'), 'TD'), [[1, 0, 1.4, 17], [-1, 0, 2.2, 23.5]]),
      box(-9.8, -3.8, 3.2, -9.1, 3.8, 4.4, 'MDD')],
    colosso: fr => [...tracks(24, 6, 10.4, 6),
      ...mirrorY([box(-11.8, 5.8, 5.6, 11.8, 10.9, 6.6, 'TD', [[1, 0, 1, 17.4], [-1, 0, 1, 17.4]]),        // parafanghi
        box(-10.5, 10.3, 3.2, 8.5, 11, 5.8, (p) => (Math.floor(p[0] / 3.5) & 1) ? 'TDD' : 'TD'),          // minigonne
        box(11, 4.4, 5.8, 11.7, 6.4, 7, 'LT'),                                                          // fari
        cyl('x', 9.2, 7.6, 1, -12, -6.5, 'MDD'),                                                        // scarichi
        box(-5, 8.2, 6.6, 2.4, 10.5, 8.2, 'OD'),                                                        // cassette
        box(3.4, 8.2, 6.6, 7, 10.3, 7.5, 'MD'),
        cyl('z', 6.6, 3.4, 1.4, 8.6, 8.9, 'TDD')]),                                                     // portelli
      box(-11.2, -7, 1.5, 12.2, 7, 6.6, 'TD', [[1, 0, 1.1, 18], [-1, 0, 1.4, 17]]),
      box(-11, -7.8, 6.4, 11, 7.8, 8.6, F((p) => p[0] < -6.5 ? ((Math.floor(p[0] * 2) & 1) ? 'MDD' : 'TD') : (Math.abs(Math.abs(p[1]) - 2) < 0.4 ? 'TL' : 'T'), band('T', 7.3, 7.9, 'TL'), 'TD'), [[1, 0, 1.4, 20.6], [-1, 0, 2.2, 29]]),
      box(11.6, -6.4, 2, 12.6, 6.4, 3.6, 'MDD'),                                                         // paraurti
      box(-11.8, -4.6, 3.6, -11, 4.6, 5.2, 'MDD')],
    jeep: fr => [...mirrorY([-4.5, 4.5].flatMap(x => [cyl('y', x, 2.2, 2.2, 3, 5, (p, n, f) => Math.abs(n[1]) > 0.6 ? 'TR' : ((Math.floor(Math.atan2(p[2] - 2.2, p[0] - x) * 2.546 + f * 1.5) & 1) ? 'TR' : 'TRL')),
        cyl('y', x, 2.2, 1.2, 2.8, 5.3, (p) => Math.hypot(p[0] - x, p[2] - 2.2) < 0.5 ? 'MDD' : 'ML')])),
      box(-7.2, -3.5, 1.7, 7.6, 3.5, 3.6, 'TD', [[1, 0, 1, 10.4], [-1, 0, 1, 9.8]]),
      box(2.2, -3.4, 3.4, 7.3, 3.4, 5, (p, n) => n[0] > 0.5 ? ((Math.floor(p[1] * 1.5 + 20) & 1) ? 'MDD' : 'MD') : n[2] > 0.6 ? (Math.abs(p[1]) < 0.4 ? 'TL' : 'T') : n[1] > 0.6 ? 'T' : 'TD', [[1, 0, 2.5, 18.6]]),   // cofano
      box(-7, -3.5, 3.4, -2.6, 3.5, 5, F('T', band('T', 4.2, 4.6, 'TL'), 'TD')),                         // cassone
      box(-2.6, -3.5, 3.4, 2.2, 3.5, 4.2, 'MDD'),                                                        // abitacolo
      box(7.5, -3.4, 1.9, 8, 3.4, 2.7, 'MDD'),                                                           // paraurti
      box(1.6, -3.2, 5, 2.2, 3.2, 6.8, 'GL'),                                                            // parabrezza
      box(-3.1, -3.4, 6.9, -2.5, 3.4, 7.4, 'MDD'),                                                       // rollbar
      cyl('z', -5, 0, 1.5, 5, 5.6, F((p) => Math.hypot(p[0] + 5, p[1]) < 0.7 ? 'ML' : 'TR', 'TR', 'TR')),   // ruota di scorta
      cyl('z', -6.5, -3, 0.2, 5, 9.4, 'MDD'),
      ...mirrorY([box(7.2, 1.9, 3.6, 7.6, 2.9, 4.5, 'LT'), box(-2.6, 3.1, 3.4, 2.2, 3.5, 4.9, 'T'),
        box(-2.2, 0.7, 4.2, -1.2, 2.8, 5.8, 'OD'), box(-3.1, 2.8, 5, -2.5, 3.4, 7.4, 'MDD')])],
    blindato: fr => [...mirrorY([-5, 0, 5].flatMap(x => [cyl('y', x, 2.3, 2.3, 3.6, 5.6, (p, n, f) => Math.abs(n[1]) > 0.6 ? 'TR' : ((Math.floor(Math.atan2(p[2] - 2.3, p[0] - x) * 2.546 + f * 1.5) & 1) ? 'TR' : 'TRL')),
        cyl('y', x, 2.3, 1.2, 3.4, 5.9, (p) => Math.hypot(p[0] - x, p[2] - 2.3) < 0.5 ? 'MDD' : 'ML')])),
      box(-8.3, -4.6, 1.8, 8.6, 4.6, 4.4, 'TD', [[1, 0, -1, 5.2], [-1, 0, -1, 5]]),
      box(-8.6, -5, 4.2, 8.8, 5, 7.6, F((p) => p[0] > 0.5 && p[0] < 4 && p[1] > 0.6 && p[1] < 2.8 ? ((Math.floor(p[0] * 2) & 1) ? 'MDD' : 'TD') : 'T',
        (p) => p[2] >= 6 && p[2] < 6.8 && p[0] > -6 && p[0] < 3 && ((Math.floor(p[0]) % 3) + 3) % 3 === 1 ? 'GLD' : p[2] >= 4.6 && p[2] < 5 ? 'TL' : 'T', 'TD'),
        [[1, 0, 1, 13.4], [0, 1, 0.7, 8.6], [0, -1, 0.7, 8.6], [-1, 0, 3, 31]]),
      box(-6.6, -1.4, 7.6, -3, 1.4, 7.85, (p) => Math.abs(p[1]) < 0.2 ? 'MDD' : 'TDD'),                  // portelli della truppa
      cyl('z', 3.2, -1.7, 1.1, 7.6, 7.85, 'TDD'),                                                        // portello del pilota
      box(-9, -2, 2.6, -8.5, 2, 6.2, 'MDD'),                                                             // portellone dietro
      cyl('x', 4.8, 5.4, 0.55, -7.4, -3.4, 'MDD'),                                                       // scarico
      cyl('z', -7, -2.6, 0.2, 7.4, 11.4, 'MDD'),
      ...mirrorY([box(6.2, 0.8, 6, 6.9, 2.8, 6.9, 'GL', [[1, 0, 1, 13.6]]), box(8.6, 2.8, 4.6, 9, 4, 5.4, 'LT')])],
    artiglieria: fr => [...tracks(15, 3.4, 6.2, 4),
      ...mirrorY([box(-7.4, 3.2, 3.7, 7.4, 6.4, 4.3, 'TD', [[1, 0, 1, 10.9], [-1, 0, 1, 10.9]]),           // parafanghi
        box(6.4, 2.2, 3.8, 7, 3.4, 4.6, 'LT'),
        box(-6.8, 4.5, 4.3, -2, 6.2, 5.5, 'OD'),                                                        // casse dei colpi
        cyl('x', 5, 4.9, 0.55, 1, 5, 'MDD')]),                                                          // scarichi
      box(-7.4, -4, 1.5, 7.4, 4, 4.5, 'TD', [[1, 0, 1.1, 11.2], [-1, 0, 1.4, 11.2]]),
      box(-1, -4.3, 4.3, 6.8, 4.3, 5.4, F((p) => p[0] > 2.2 ? 'T' : (Math.floor(p[1] * 2 + 20) & 1) ? 'MDD' : 'TD', 'T', 'TD'), [[1, 0, 1.6, 13.6]]),   // cofano del motore
      box(-7.6, -4.4, 4.3, 2, 4.4, 8.6, F((p) => Math.abs(p[1]) < 0.3 ? 'TL' : 'T', band('T', 6, 6.5, 'TL'), 'TD'), [[1, 0, 0.5, 4.3], [0, 1, 0.25, 5.5], [0, -1, 0.25, 5.5], [-1, 0, 0.4, 10.6]]),   // casamatta
      box(-0.6, -1.9, 6, 1.6, 1.9, 8.7, 'TDD'),                                                          // scudo
      cone('x', 0, 7.4, 1.3, 1, 0.5, 15, 'MD'), cyl('x', 0, 7.4, 1.55, 13.1, 14, 'MDD'), cyl('x', 0, 7.4, 1.55, 14.6, 15.5, 'MDD'),
      cyl('x', 0, 8.9, 0.6, 0, 6.5, 'MDD'),                                                              // recuperatore
      box(5.5, -1.5, 4.4, 6.1, 1.5, 6.5, 'MDD'),                                                         // appoggio della canna
      cyl('z', -4, -1.7, 1.2, 8.6, 8.9, 'TDD'), box(-2.4, 1.5, 8.6, -1.4, 2.6, 9.3, 'GL'),
      cyl('z', -6.6, 2.8, 0.2, 8.4, 10.8, 'MDD'),
      box(-8.4, -3.8, 0.8, -7.5, 3.8, 3, 'MDD')],                                                        // vomere
    lanciamissili: fr => [...mirrorY([-6.5, -1.5, 6].flatMap(x => [cyl('y', x, 2.2, 2.2, 3.4, 5.2, (p, n, f) => Math.abs(n[1]) > 0.6 ? 'TR' : ((Math.floor(Math.atan2(p[2] - 2.2, p[0] - x) * 2.546 + f * 1.5) & 1) ? 'TR' : 'TRL')),
        cyl('y', x, 2.2, 1.2, 3.2, 5.5, (p) => Math.hypot(p[0] - x, p[2] - 2.2) < 0.5 ? 'MDD' : 'ML')])),
      box(-9.2, -4, 1.9, 9.4, 4, 3.6, 'MDD'),
      box(4.6, -4.3, 3.4, 9.6, 4.3, 7.6, F((p) => p[2] < 7.5 && p[2] > 5.8 && Math.abs(p[1]) < 3.8 ? (Math.abs(p[1]) < 0.3 ? 'TD' : 'GL') : 'T',
        (p) => p[0] > 5.6 && p[0] < 7.6 && p[2] > 5.6 && p[2] < 7 ? 'GL' : p[2] >= 4.2 && p[2] < 4.6 ? 'TL' : 'T',
        (p, n) => n[0] > 0.5 ? (Math.abs(p[1]) < 2.6 && p[2] < 5 ? ((Math.floor(p[2] * 2) & 1) ? 'MDD' : 'MD') : 'T') : 'TD'), [[1, 0, 0.9, 14.6]]),   // cabina
      box(9.4, -4.2, 2, 10, 4.2, 3.2, 'MDD'),
      box(-9.2, -4.3, 3.6, 4.2, 4.3, 4.6, F('O', 'OD', 'OD')),                                           // pianale
      box(3.4, -4, 4.6, 4.4, 4, 8.2, F('MD', 'MD', hazard)),                                             // paravampa
      box(-8, -3.4, 4.6, 2, 3.4, 6.2, F('MD', (p) => (Math.floor(p[0] / 2) & 1) ? 'MDD' : 'MD', 'MDD')),  // culla
      cyl('z', 5.4, -3.6, 0.2, 7.6, 10.4, 'MDD'),
      ...mirrorY([box(9.5, 2.9, 3.7, 9.9, 3.9, 4.5, 'LT'),
        cyl('x', 4.3, 2.7, 0.9, 1, 3.8, 'MD'),                                                          // serbatoi
        cyl('x', 1.8, 7.4, 1.3, -8.4, 2.6, (p) => p[0] < -7.2 || (p[0] > -1.4 && p[0] < -0.6) ? 'T' : 'WH'),
        cone('x', 1.8, 7.4, 1.3, 0.2, 2.6, 5.6, 'R'),
        box(-8.6, 1.6, 7.4, -6.6, 2, 9.4, 'R', [[1, 0, 1, 1.6]])])],
    contraerea: fr => [...tracks(15, 3.4, 6.2, 4),
      ...mirrorY([box(-7.4, 3.2, 3.7, 7.4, 6.4, 4.3, 'TD', [[1, 0, 1, 10.9], [-1, 0, 1, 10.9]]),           // parafanghi
        box(6.6, 2.4, 3.8, 7.2, 3.6, 4.6, 'LT'),
        box(-6.4, 4.7, 4.3, -1.5, 6.2, 5.2, 'OD'),
        box(1, 4.7, 4.3, 4.5, 6.2, 5, 'MD')]),
      box(-7.2, -3.9, 1.5, 7.6, 3.9, 4.5, 'TD', [[1, 0, 1.1, 11.4], [-1, 0, 1.4, 11]]),
      box(-7.2, -4.5, 4.3, 7.2, 4.5, 5.6, F((p) => p[0] < -4.6 ? ((Math.floor(p[1] * 2 + 20) & 1) ? 'MDD' : 'TD') : 'T', band('T', 4.8, 5.2, 'TL'), 'TD'), [[1, 0, 1.4, 13.2], [-1, 0, 2.2, 19]]),
      cyl('z', 4.6, 2.2, 1.1, 5.6, 5.85, 'TDD'),
      cyl('x', 3, 5, 0.55, -8, -5.6, 'MDD'),
      box(-7.7, -2.6, 2.8, -7.1, 2.6, 3.8, 'MDD')],
    raccoglitore: fr => [...tracks(20, 5.2, 8.4, 5),
      ...mirrorY([box(-10, 5, 4.8, 10, 8.6, 5.5, 'YD', [[1, 0, 1, 14.4], [-1, 0, 1, 14.4]]),               // parafanghi
        box(8.6, 5.4, 1.6, 12, 6.6, 4.4, 'YD', [[1, 0, 1, 14.6]])]),                                    // bracci della testa
      box(-10, -5.4, 1.5, 9.6, 5.4, 5.5, 'MD', [[1, 0, 1.1, 13.6], [-1, 0, 0.4, 11]]),
      box(-10.2, -6.2, 5.3, 3.6, 6.2, 10, F((p) => p[0] < -9.4 || p[0] > 2.8 || Math.abs(p[1]) > 5.4 ? 'YD' : (Math.floor(p[0] * 0.67 + 20) & 1) ? 'MD' : 'MDD',
        (p) => p[2] < 6.5 ? hazard(p) : p[2] > 9.4 || ((Math.floor(p[0]) % 3) + 3) % 3 === 0 ? 'YD' : 'Y', 'Y'), [[0, 1, -0.35, 3.3], [0, -1, -0.35, 3.3], [-1, 0, -0.47, 5.5]]),   // cassone
      box(-6.5, -2.4, 10, -1, 2.4, 10.5, 'YD'),                                                          // portello di carico
      box(3.8, -5.2, 5.3, 9.4, 0.8, 9.6, F((p) => p[2] < 9.45 && p[2] > 7.8 ? (Math.abs(p[1] + 2.2) < 0.25 ? 'TD' : 'GL') : 'T',
        (p) => p[0] > 4.8 && p[0] < 7 && p[2] > 7.8 && p[2] < 9 ? 'GL' : 'T',
        (p, n) => n[0] > 0.5 ? (p[2] > 6.2 && p[2] < 6.8 ? 'TL' : 'T') : 'TD'), [[1, 0, 0.9, 16.2]]),     // cabina
      box(3.8, 0.8, 5.3, 9.2, 5.2, 7.4, F((p) => (Math.floor(p[0] * 2) & 1) ? 'MDD' : 'YD', 'Y', 'Y'), [[1, 0, 1, 15.6]]),   // motore
      cyl('z', 5.5, 3, 0.7, 7, 12, 'MDD'), cyl('z', 5.5, 3, 0.95, 11.4, 12.2, 'MD'),                     // scarico
      box(9.2, -5.4, 0.6, 10.4, 5.4, 4.6, 'MD'),
      cyl('y', 11.4, 1.9, 1.9, -5.4, 5.4, (p, n, f) => (Math.floor(p[1] * 0.6 + Math.atan2(p[2] - 1.9, p[0] - 11.4) * 1.273 + f + 40) & 1) ? 'M' : 'MDD'),   // rullo dentato
      box(6.6, -4.8, 9.6, 7.3, -3.8, 10.2, 'LT'), cyl('z', 4.8, -1, 0.55, 9.6, 10.4, 'OR'),
      box(-10.8, -3.2, 2, -9.4, 3.2, 4.4, 'MDD')],                                                       // scivolo di scarico
    mcv: fr => [...mirrorY([-8, -2, 8].flatMap(x => [cyl('y', x, 2.6, 2.6, 5, 7.6, (p, n, f) => Math.abs(n[1]) > 0.6 ? 'TR' : ((Math.floor(Math.atan2(p[2] - 2.6, p[0] - x) * 2.546 + f * 1.5) & 1) ? 'TR' : 'TRL')),
        cyl('y', x, 2.6, 1.4, 4.8, 7.9, (p) => Math.hypot(p[0] - x, p[2] - 2.6) < 0.6 ? 'MDD' : 'ML')])),
      box(-12.4, -6.2, 2, 12.4, 6.2, 4, 'MDD'),
      box(6, -6.6, 3.8, 12.6, 6.6, 10, F((p) => p[0] > 10.5 && p[2] < 9.9 && Math.abs(p[1]) < 5.8 ? (Math.abs(p[1]) < 0.3 ? 'TD' : 'GL') : 'T',
        (p) => p[0] > 8 && p[0] < 11.4 && p[2] > 6.8 && p[2] < 9 ? 'GL' : p[2] >= 5.2 && p[2] < 5.7 ? 'TL' : 'T',
        (p, n) => n[0] > 0.5 ? (p[2] > 6.6 && Math.abs(p[1]) < 5.8 ? (Math.abs(p[1]) < 0.3 ? 'TD' : 'GL') : p[2] < 5.6 && Math.abs(p[1]) < 3.6 ? ((Math.floor(p[2] * 2) & 1) ? 'MDD' : 'MD') : p[2] > 5.9 && p[2] < 6.3 ? 'TL' : 'T') : 'TD'), [[1, 0, 1.6, 26.4]]),   // cabina
      box(12.3, -6.4, 2, 13, 6.4, 3.6, (p) => ((Math.floor(p[1] + 40) >> 1) & 1) ? 'Y' : 'MDD'),         // paraurti
      box(-12.4, -6.8, 4, 5.6, 6.8, 10.4, F((p) => ((Math.floor(p[0] + 40) % 6) === 0) ? 'TD' : 'T',
        (p) => p[2] < 5.6 ? hazard(p) : p[2] > 8 && p[2] < 8.5 ? 'TL' : ((Math.floor(p[0] + 40) % 6) === 0) ? 'TD' : 'T',
        (p) => p[2] < 5.6 ? (((Math.floor(p[1] + 40) >> 1) & 1) ? 'Y' : 'MDD') : 'TD'), [[0, 1, 1, 15.6], [0, -1, 1, 15.6]]),   // modulo del cantiere
      box(-10, -1.3, 10.4, 4, 1.3, 12, F('Y', (p) => (Math.floor(p[0] + p[2] + 40) & 1) ? 'Y' : 'YD', 'YD')),   // braccio della gru ripiegato
      box(3.4, -1.7, 10.4, 5, 1.7, 12.4, 'MDD'),
      cyl('y', -9.6, 11.4, 1.5, -2.2, 2.2, 'MD'),                                                        // argano
      ...mirrorY([box(12.5, 4.2, 4.2, 12.9, 5.8, 5.2, 'LT'), box(-12.7, 4.6, 4.4, -12.3, 5.8, 5.2, 'RED'),
        cyl('z', 8, 4.6, 0.6, 10, 10.8, 'OR'),
        cyl('z', -6, 3.5, 1.3, 10.4, 11, F((p) => Math.hypot(p[0] + 6, Math.abs(p[1]) - 3.5) < 0.8 ? 'MDD' : 'MD', 'MD', 'MD')),
        cyl('z', 0, 3.5, 1.3, 10.4, 11, F((p) => Math.hypot(p[0], Math.abs(p[1]) - 3.5) < 0.8 ? 'MDD' : 'MD', 'MD', 'MD')),
        box(-5.3, 6.4, 2.2, -4.7, 7.4, 5, 'MD'),                                                        // stabilizzatori
        cyl('z', 5.8, 5.4, 0.7, 10, 12.6, 'MDD')])],
    posamine: fr => [...tracks(15, 3.4, 6.2, 4),
      ...mirrorY([box(-7.4, 3.2, 3.7, 7.4, 6.4, 4.3, 'TD', [[1, 0, 1, 10.9], [-1, 0, 1, 10.9]]),           // parafanghi
        box(6.8, 2.4, 3.8, 7.4, 3.6, 4.6, 'LT'),
        box(-7.6, 3.5, 5.3, 0.6, 4.1, 7, (p) => p[2] > 6.5 || (Math.floor(p[0] + 20) & 1) ? 'MDD' : 'MD'),   // sponde della rastrelliera
        ...[-5.6, -2.2].map(x => cyl('z', x, 1.6, 1.3, 5.3, 6.4, F((p) => Math.hypot(p[0] - x, Math.abs(p[1]) - 1.6) < 0.55 ? 'RED' : 'MDD', 'MD', 'MD')))]),   // mine
      box(-7.2, -3.9, 1.5, 7.6, 3.9, 4.5, 'TD', [[1, 0, 1.1, 11.6], [-1, 0, 1.4, 11]]),
      box(1, -4.4, 4.3, 7.2, 4.4, 7.4, F((p) => p[0] > 4.9 && p[2] > 5.8 && p[2] < 7.3 && Math.abs(p[1]) < 3.6 ? (Math.abs(p[1]) < 0.3 ? 'TD' : 'GL') : 'T',
        (p) => p[0] > 2 && p[0] < 4.4 && p[2] > 5.8 && p[2] < 6.9 ? 'GL' : p[2] >= 4.7 && p[2] < 5.1 ? 'TL' : 'T', 'TD'), [[1, 0, 1.3, 14.4]]),   // cabina
      box(-7.4, -4.4, 4.3, 1, 4.4, 5.3, F('OD', band('O', 4.7, 5.1, 'TL'), 'OD')),                       // pianale
      box(-9, -2.6, 1.6, -7.2, 2.6, 4.8, (p) => ((Math.floor(p[1] + 40) >> 1) & 1) ? 'Y' : 'MDD', [[-1, 0, 1, 12]]),   // scivolo delle mine
      cyl('z', 2.4, 0, 0.6, 7.4, 8.2, 'OR'),
      cyl('z', 1.8, -3.6, 0.2, 7.2, 9.6, 'MDD'),
      cyl('x', -3, 5, 0.55, 1.5, 5.5, 'MDD')],
    motovedetta: fr => [box(-10, -4.2, 0, 12.5, 4.2, 3.2, (p, n) => n[2] > 0.6 ? 'CL' : p[2] < 0.8 ? 'MDD' : p[2] > 2 && p[2] < 2.7 ? 'T' : 'C',
        [[0.62, 1, 0, 8.4], [0.62, -1, 0, 8.4], [0, 1, -0.3, 3.24], [0, -1, -0.3, 3.24], [1, 0, -0.45, 11.06], [-1, 0, -0.25, 9.2]]),   // scafo svasato
      box(-9.4, -3.5, 3.2, 10.5, 3.5, 3.5, 'M', [[0.62, 1, 0, 7.6], [0.62, -1, 0, 7.6]]),                 // ponte
      box(-5.2, -2.7, 3.5, 1.8, 2.7, 6.8, (p, n) => n[2] > 0.85 ? 'TL' : (p[2] > 5 && p[2] < 6.2 && n[0] > -0.5 && (n[0] > 0.3 || (p[0] + 10) % 2 < 1.4)) ? 'GL' : 'T', [[1, 0, 0.55, 4.34]]),   // plancia
      box(-0.2, -0.5, 6.8, 0.5, 0.5, 7.4, 'LT'),                                                         // faro
      cyl('z', -2.4, 0, 0.35, 6.8, 10.6, 'MD'), box(-3.1, -1.9, 9.3, -1.7, 1.9, 9.9, 'ML'), ell(-2.4, 0, 10.9, 0.45, 0.45, 0.45, 'RED'),   // albero e radar
      ell(-4.1, 0, 7.1, 0.95, 0.95, 0.8, 'WH'),
      box(-8.6, -1.7, 3.5, -5.8, 1.7, 4.5, F('MD', 'MDD', 'MDD')),                                       // cofano motori
      cyl('z', 9.4, 0, 0.5, 3.5, 4.1, 'MDD'),
      ...mirrorY([cyl('x', 2.8, 4.1, 0.6, -8.4, -6.2, 'OR'),                                             // zattere
        cyl('y', -9, 4.1, 0.6, 0.3, 1.5, 'MDD'),                                                         // cariche di profondità
        box(-4.6, 3.3, 3.5, 5.5, 3.5, 4.3, 'ML')])],                                                     // battagliola
    incrociatore: fr => [box(-17, -6.4, 0, 19, 6.4, 4, (p, n) => n[2] > 0.6 ? 'CL' : p[2] < 1 ? 'MDD' : p[2] > 2.8 && p[2] < 3.5 ? 'T' : 'CD',
        [[0.55, 1, 0, 15.2], [0.55, -1, 0, 15.2], [0, 1, -0.3, 5.2], [0, -1, -0.3, 5.2], [1, 0, -0.5, 17], [-1, 0, -0.3, 15.8]]),   // scafo svasato
      box(-16.2, -5.6, 4, 17, 5.6, 4.4, 'M', [[0.55, 1, 0, 14.2], [0.55, -1, 0, 14.2]]),                 // ponte
      cyl('z', 10, 0, 3.5, 4.4, 4.9, 'MD'), cyl('z', -11.5, 0, 3.5, 4.4, 4.9, 'MD'),                     // barbette
      box(14, -2.6, 4.4, 14.5, 2.6, 5.2, 'C'), cyl('z', 16, 0, 0.6, 4.4, 5, 'MDD'),                      // frangiflutti, argano
      box(-8, -3, 4.4, -5, 3, 5.2, F((p) => ((Math.floor(p[0] * 1.2 + 40) + Math.floor(p[1] * 1.2 + 40)) & 1) ? 'MD' : 'MDD', 'C', 'C')),   // celle dei missili
      box(-5, -4, 4.4, 5.6, 4, 7.8, (p, n) => n[2] > 0.85 ? 'C' : (p[2] > 6 && p[2] < 6.9 && n[2] < 0.3 && Math.floor(p[0] + p[1] + 40) % 3 === 0) ? 'GLD' : 'CL', [[1, 0, 0.5, 8.9]]),
      box(0.2, -3.2, 7.8, 5, 3.2, 11, (p, n) => n[2] > 0.85 ? 'T' : (p[2] > 9.3 && p[2] < 10.4 && (n[0] > 0.3 || (p[0] + p[1] + 40) % 1.6 < 1.2)) ? 'GL' : 'CL', [[1, 0, 0.6, 10.6]]),   // plancia
      box(1, -4.7, 7.8, 3, 4.7, 8.3, 'C'),                                                               // alette di plancia
      ell(3.2, 0, 11.7, 1.15, 1.15, 1.15, 'WH'),                                                         // cupola radar
      cone('z', 0.9, 0, 0.8, 0.3, 11, 18.6, 'MD'), box(0.6, -2.6, 15.1, 1.2, 2.6, 15.5, 'MD'), box(1.1, -1.7, 16.1, 1.5, 1.7, 17.8, 'ML'), ell(0.9, 0, 18.9, 0.45, 0.45, 0.45, 'RED'),   // albero
      box(-5.8, -1.7, 7.8, -1.4, 1.7, 13, (p, n) => (n[2] > 0.6 || p[2] > 12.2) ? 'MDD' : (p[2] > 10.5 && p[2] < 11.6) ? 'T' : 'C', [[1, 0, 0.25, 0.55], [-1, 0, -0.25, 2.45]]),   // fumaiolo
      ...mirrorY([cyl('x', 4.7, 5, 0.6, -3.8, -1.8, 'OR'), cyl('x', 4.7, 5, 0.6, -1.2, 0.8, 'OR'),       // zattere
        cyl('z', -3, 3, 0.75, 7.8, 8.6, 'MD'), cyl('x', 3, 8.3, 0.22, -5.2, -3, 'MDD'),                  // mitragliere
        box(-15.6, 4.9, 4.4, -9, 5.1, 5.2, 'ML')])],                                                     // battagliola
    sottomarino: fr => [ell(0, 0, 0.7, 13.5, 3.5, 2.5, (p) => p[2] > 2.1 ? 'MD' : 'MDD'),
      box(-9.5, -1.3, 2.3, 9, 1.3, 3.25, F((p) => (p[0] < -4 && p[0] > -9 && Math.abs(p[1]) < 0.8 && (Math.floor(p[0] * 1.1 + 40) & 1)) ? 'MDD' : 'M', 'MD', 'MD'), [[1, 1.4, 0, 9], [1, -1.4, 0, 9], [-1, 1.4, 0, 9.5], [-1, -1.4, 0, 9.5]]),   // coperta con portelli
      box(-3.2, -1.25, 3, 2.6, 1.25, 6.6, (p, n) => n[2] > 0.6 ? 'TD' : (n[0] > 0.2 && p[2] > 5.5 && p[2] < 6.2) ? 'GL' : p[2] > 5.2 ? 'T' : 'TD',
        [[1, 0, 0.35, 3.65], [-1, 0, 0.2, 3.8], [1, 1.2, 0, 3.1], [1, -1.2, 0, 3.1]]),                   // torretta
      box(-1.2, -3.6, 4.4, 0.6, 3.6, 4.8, 'MDD', [[1, 0.25, 0, 1], [1, -0.25, 0, 1]]),                   // timoni di profondità
      cyl('z', -0.6, 0, 0.32, 6.6, 9.1, 'ML'), box(-1, -0.4, 9.1, -0.1, 0.4, 9.8, (p, n) => n[0] > 0.5 ? 'GL' : 'MDD'),   // periscopio
      cyl('z', -1.9, 0.45, 0.2, 6.6, 8.5, 'MDD'), cyl('z', 0.7, -0.35, 0.35, 6.6, 7.5, 'MD'),
      cyl('z', 5.5, 0, 0.75, 3.2, 3.4, 'MDD'),                                                           // portello
      box(-13.2, -0.3, 0.8, -10.2, 0.3, 4.6, 'MDD', [[1, 0, 0.8, -8.32]]),                               // timone
      box(-13, -3.2, 0.9, -11, 3.2, 1.4, 'MDD'), cone('x', 0, 0.7, 0.2, 0.9, -14.4, -13, 'MD')],
    mezzoSbarco: fr => [box(-12, -6, 0, 12, 6, 3.4, (p, n) => n[2] > 0.6 ? 'C' : p[2] < 0.9 ? 'MDD' : 'CD', [[0, 1, -0.25, 5.15], [0, -1, -0.25, 5.15], [1, 0, -0.5, 10.3], [-1, 0, -0.3, 10.98]]),
      box(-6.8, -4.4, 3.4, 10, 4.4, 3.6, (p) => (Math.abs(Math.abs(p[1]) - 2.2) < 0.9 && (Math.floor(p[0] * 1.3 + 40) & 1)) ? 'MDD' : 'MD'),   // fondo della stiva
      box(9.9, -4.4, 2, 13, 4.4, 6.8, (p) => (Math.floor(p[2] * 1.3) & 1) ? 'OD' : 'O', [[1, 0, -0.5, 9.6], [-1, 0, 0.5, -8.9]]),   // rampa
      box(-11.4, -4.4, 3.4, -7, 4.4, 8.4, (p, n) => n[2] > 0.6 ? 'T' : (p[2] > 6.3 && p[2] < 7.5 && (n[0] > 0.5 || (p[0] + p[1] + 40) % 1.7 < 1.25)) ? 'GL' : (p[2] > 4.9 && p[2] < 5.5) ? 'T' : 'CL'),   // timoneria
      cyl('z', -9.6, 0, 0.35, 8.4, 12.4, 'MD'), box(-10.2, -1.7, 11, -9, 1.7, 11.5, 'ML'), ell(-9.6, 0, 12.6, 0.42, 0.42, 0.42, 'RED'),
      box(-7.7, -0.5, 8.4, -7, 0.5, 9, 'LT'), box(-11.2, -3.6, 8.4, -10.2, -2.2, 9.8, 'MDD'),            // faro, scarico
      ...mirrorY([box(-6.8, 4.4, 3.4, 9.6, 6, 5.8, (p, n) => n[2] > 0.6 ? 'CL' : (p[2] > 4.9 && p[2] < 5.5) ? 'T' : 'C'),   // murate
        box(9.2, 4.4, 3.4, 10.4, 6, 6.8, F('CL', 'CD', 'CD')),                                           // montanti della rampa
        cyl('y', -9.2, 6, 0.8, 4.4, 4.65, 'OR'),                                                         // salvagente
        cyl('y', -3, 2.3, 0.9, 5.6, 6.3, 'TR'), cyl('y', 3.5, 2.3, 0.9, 5.6, 6.3, 'TR')])],              // parabordi
    // falco = elicottero d'attacco (il rotore lo disegna il gioco sopra l'albero)
    falco: fr => [ell(1, 0, 4, 6.6, 3, 2.7, (p) => p[2] < 2.7 ? 'TDD' : p[2] < 3.2 ? 'TL' : 'T'),        // fusoliera
      cone('x', 0, 3.7, 1.9, 0.6, 6, 9.8, 'TD'),                                                         // muso
      ell(4.4, 0, 5, 3.1, 2.3, 2.1, 'GL'), ell(4.1, 0, 5, 0.22, 2.4, 2.2, 'TDD'),                        // cabina e montante
      ell(7.2, 0, 2.5, 1, 1, 0.8, 'MDD'), cyl('x', 0, 2.3, 0.3, 7.5, 10.3, 'MDD'),                       // torretta sotto il muso
      box(-4.9, -1.9, 5.8, 3.4, 1.9, 8.2, F('TD', 'T', 'TD'), [[1, 0, 1.2, 11.04], [-1, 0, 1, 11.2], [0, 1, 1.2, 10.94], [0, -1, 1.2, 10.94]]),   // motori
      cyl('z', 0.4, 0, 0.55, 8.2, 9.3, 'MDD'), ell(0.4, 0, 9.3, 1.4, 1.4, 0.35, 'MD'),                   // albero del rotore
      cone('x', 0, 4.6, 0.7, 1.5, -13, -3, (p) => (p[0] < -8.6 && p[0] > -9.6) ? 'TL' : 'T'),            // trave di coda
      box(-13.6, -0.4, 4.4, -10.2, 0.4, 9.4, (p) => p[2] > 8.5 ? 'TL' : 'TD', [[1, 0, 0.36, -8.4]]),     // deriva
      box(-12.2, -2.8, 5, -10.6, 2.8, 5.5, 'TD'),
      cyl('y', -12.6, 7.4, 1.35, 0.45, 0.65, 'ML'), cyl('y', -12.6, 7.4, 0.4, 0.4, 0.8, 'MDD'),                                                        // rotore di coda
      ell(-12.6, 0, 9.5, 0.4, 0.4, 0.35, 'RED'), box(-0.6, -6.45, 3.55, 0.2, -6.2, 4.05, 'RED'), box(-0.6, 6.2, 3.55, 0.2, 6.45, 4.05, 'GRN'),
      ...mirrorY([cyl('x', 5.4, 2.6, 0.5, -3.4, -2.2, 'MDD'), cyl('x', 1.5, 7, 0.55, -5.6, -4, 'MDD'),   // scarichi
        box(-2, 2.2, 3.5, 1.6, 6.2, 4.1, 'TD'),                                                          // alette
        cyl('x', 5.4, 2.6, 0.95, -2.6, 2, 'O'), cone('x', 5.4, 2.6, 0.95, 0.3, 2, 3.2, 'OD'),            // razziere
        cyl('x', 3.5, 2.9, 0.45, -1.8, 2.4, 'WH'), cone('x', 3.5, 2.9, 0.45, 0.1, 2.4, 3.3, 'R'),        // missili
        cyl('x', 2.6, 0.45, 0.4, -4.6, 5.4, 'MDD'), box(-2.6, 2.3, 0.5, -2, 2.9, 3.2, 'MDD'), box(2, 2.3, 0.5, 2.6, 2.9, 3.2, 'MDD')])],   // pattini
    // corvo = aereo a reazione con ala a delta
    corvo: fr => [cyl('x', 0, 3.6, 2, -9.6, 5.5, (p) => p[2] < 2.6 ? 'TDD' : (p[0] > -4.6 && p[0] < -3.8) ? 'TL' : 'T'),
      cone('x', 0, 3.6, 2, 0.25, 5.5, 12.6, (p) => p[0] > 10.4 ? 'MDD' : 'TD'),                          // muso
      ell(4.6, 0, 5.1, 3.3, 1.3, 1.6, 'GL'), ell(4.2, 0, 5.1, 0.2, 1.38, 1.7, 'TDD'),                    // tettuccio
      box(-7, -1.1, 4.6, 2.5, 1.1, 6, 'TD', [[-0.11, 0, 1, 5.73], [0, 1, 1, 6.6], [0, -1, 1, 6.6]]),     // dorso
      box(-6.8, -11.5, 2.9, 4, 11.5, 3.5, (p) => { const a = Math.abs(p[1]); return a > 10.7 ? 'TDD' : (a > 7 && a < 7.9) ? 'TL' : (p[0] < -5.5 + a * 0.1 && a > 2.4) ? 'TD' : 'T'; },
        [[1, 0.68, 0, 3.9], [1, -0.68, 0, 3.9], [-1, 0.104, 0, 6.8], [-1, -0.104, 0, 6.8]]),             // ala a delta
      box(-11.2, -5, 3.3, -7.2, 5, 3.75, 'TD', [[1, 0.55, 0, -5.6], [1, -0.55, 0, -5.6]]),               // piani di coda
      cone('x', 0, 3.6, 1.5, 1.9, -11.2, -9.6, 'MDD'), cyl('x', 0, 3.6, 1.15, -11.35, -11.2, 'GLOW'),    // ugello
      box(-5.4, -11.75, 2.95, -4.4, -11.4, 3.45, 'RED'), box(-5.4, 11.4, 2.95, -4.4, 11.75, 3.45, 'GRN'),
      ...mirrorY([box(-3, 1.5, 2.3, 4.6, 3.5, 4.5, (p, n) => n[0] > 0.5 ? 'MDD' : 'TD', [[-1, 1, 0, 4.5]]),   // prese d'aria
        box(-10.8, 1.25, 4.4, -6.4, 1.7, 9.8, (p) => p[2] > 8.9 ? 'TL' : 'T', [[1, 0, 0.6, -2.2]]),     // derive
        box(-3.6, 7.2, 2.3, -1.6, 7.6, 2.95, 'MDD'), cyl('x', 7.4, 1.9, 0.45, -5, -0.6, 'WH'), cone('x', 7.4, 1.9, 0.45, 0.08, -0.6, 0.5, 'R'),   // piloni e missili
        ell(-1, 4.6, 2.1, 2.5, 0.75, 0.75, 'OD')])],                                                     // bombe
  };
  // torrette (rivolte a est attorno al centro del mezzo); per l'incrociatore rel = angolo rispetto allo scafo
  const TM = {
    carroLeggero: () => [cyl('z', -0.5, 0, 3.9, 5.7, 6.2, 'TDD'),
      box(-4.6, -3.4, 6.1, 3, 3.4, 8.6, F((p) => Math.abs(p[1]) < 0.3 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1, 9.6], [0, 1, 0.5, 6.6], [0, -1, 0.5, 6.6], [-1, 0, 0.5, 8.2]]),
      box(-6, -2.3, 6.4, -4.4, 2.3, 7.9, 'OD'),                                                          // cestello dietro
      box(2.2, -1.3, 6.4, 4, 1.3, 8, 'TDD'),                                                             // scudo del cannone
      cyl('x', 0, 7.3, 0.65, 3.5, 12, 'MD'), cyl('x', 0, 7.3, 0.95, 11, 12.6, 'MDD'),
      cyl('z', -2, 1, 1.2, 8.6, 9.2, 'TD'), box(-0.8, -2.2, 8.6, 0.4, -1.2, 9.1, 'GL'),
      cyl('z', -3.6, -2, 0.2, 8.4, 11, 'MDD')],
    carroMedio: () => [cyl('z', -1.5, 0, 5.1, 6.4, 7, 'TDD'),
      box(-6.6, -4.4, 6.9, 3.4, 4.4, 9.8, F((p) => Math.abs(p[1]) < 0.3 || Math.abs(p[0] + 1.6) < 0.3 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1, 11.6], [0, 1, 0.55, 8.5], [0, -1, 0.55, 8.5], [-1, 0, 0.5, 10.6]]),
      box(-8.6, -3.1, 7.2, -6.2, 3.1, 9.1, 'OD'),                                                        // cestello dietro
      box(2.6, -1.7, 7.1, 4.9, 1.7, 9.1, 'TDD'),                                                         // scudo del cannone
      cyl('x', 0, 8.1, 0.8, 4, 15, 'MD'), cyl('x', 0, 8.1, 1.25, 9, 11.6, 'MDD'), cyl('x', 0, 8.1, 1.1, 14.6, 16.2, 'MDD'),
      cyl('z', -3, 1.9, 1.55, 9.8, 10.7, 'TD'), ell(-3, 1.9, 10.7, 1.35, 1.35, 0.55, 'TDD'),            // cupola
      box(-0.4, -2.9, 9.8, 1, -1.7, 10.4, 'GL'),                                                         // visore
      cyl('z', -5.4, -3, 0.2, 9.6, 15.5, 'MDD'),                                                         // antenna
      cyl('x', 3.9, 9.4, 0.45, -3.6, -2, 'MDD'), cyl('x', -3.9, 9.4, 0.45, -3.6, -2, 'MDD')],
    carroPesante: () => [cyl('z', -1.5, 0, 5.6, 7.2, 7.8, 'TDD'),
      box(-7, -5, 7.6, 3.6, 5, 10.8, F((p) => Math.abs(p[1]) < 0.3 || Math.abs(p[0] + 1.6) < 0.3 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1.1, 13.4], [0, 1, 0.6, 10.4], [0, -1, 0.6, 10.4], [-1, 0, 0.5, 11.6]]),
      box(-9, -3.6, 8, -6.6, 3.6, 10, 'OD'),                                                             // cestello dietro
      box(2.6, -3.2, 7.9, 5, 3.2, 9.9, 'TDD'),                                                           // scudo dei cannoni
      ...mirrorY([cyl('x', 1.7, 8.8, 0.85, 4.5, 14.5, 'MD'), cyl('x', 1.7, 8.8, 1.2, 8.5, 10.5, 'MDD'), cyl('x', 1.7, 8.8, 1.15, 13.4, 15, 'MDD'),
        cyl('x', 4.8, 9.6, 0.45, -0.5, 1.5, 'MDD')]),
      cyl('z', -3.5, -2, 1.6, 10.8, 11.6, 'TD'), ell(-3.5, -2, 11.6, 1.4, 1.4, 0.5, 'TDD'),              // cupola
      box(-0.6, 1.4, 10.8, 0.8, 3, 11.4, 'GL'),
      cyl('z', -5.6, 3.2, 0.2, 10.6, 13.6, 'MDD')],
    colosso: () => [cyl('z', -1.5, 0, 7, 8.4, 9, 'TDD'),
      box(-8.4, -6.4, 8.9, 4.6, 6.4, 13.2, F((p) => Math.abs(p[1]) < 0.35 || Math.abs(p[0] + 2) < 0.35 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1.1, 16.6], [0, 1, 0.6, 13.2], [0, -1, 0.6, 13.2], [-1, 0, 0.5, 14.2]]),
      box(-10.6, -4.6, 9.4, -8, 4.6, 12, 'OD'),                                                          // cestello dietro
      box(3.4, -4, 9.2, 6.2, 4, 12, 'TDD'),                                                              // scudo dei cannoni
      ...mirrorY([cyl('x', 2.2, 10.6, 1.15, 5.5, 18, 'MD'), cyl('x', 2.2, 10.6, 1.55, 10, 12.5, 'MDD'), cyl('x', 2.2, 10.6, 1.5, 16.6, 18.5, 'MDD'),
        box(-7, 6.2, 9.4, -1.5, 8.8, 12.2, F('OD', 'O', (p, n) => n[0] > 0.5 ? 'MDD' : 'OD')),          // lanciarazzi
        cone('x', 7.5, 10.8, 0.95, 0.2, -1.5, 0, 'R')]),
      cyl('z', -4.5, -2.6, 1.8, 13.2, 14, 'TD'), ell(-4.5, -2.6, 14, 1.6, 1.6, 0.55, 'TDD'),             // cupola
      box(-0.4, 1.8, 13.2, 1.2, 3.8, 13.9, 'GL'),
      cyl('z', -7, 4, 0.2, 13, 15, 'MDD')],
    jeep: () => [cyl('z', 0, 0, 0.6, 4.2, 7.4, 'MD'), box(-2.2, -0.7, 7.2, 1.6, 0.7, 8.3, 'MDD'),
      cyl('x', 0, 7.8, 0.4, 1.6, 5.5, 'MDD'), cyl('x', 0, 7.8, 0.6, 4.8, 5.6, 'MD'),
      box(-1, 0.7, 6.9, 0.6, 1.9, 8, 'OD'),                                                              // cassetta dei colpi
      ...mirrorY([box(1.2, 0.55, 6.8, 1.7, 2, 9, F('T', 'T', 'TD'))])],                                  // scudo
    blindato: () => [box(-3.4, -2.3, 7.6, 1.6, 2.3, 9.6, F((p) => Math.abs(p[1]) < 0.25 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1, 10.2], [0, 1, 0.6, 7.6], [0, -1, 0.6, 7.6], [-1, 0, 0.6, 8.8]]),
      box(0.6, -0.9, 8, 2.2, 0.9, 9.2, 'TDD'),
      cyl('x', 0, 8.6, 0.5, 1, 7.5, 'MDD'), cyl('x', 0, 8.6, 0.72, 6.5, 7.6, 'MD'),
      cyl('z', -1.6, -0.6, 1, 9.6, 9.85, 'TDD'), box(-0.6, 0.6, 9.6, 0.3, 1.5, 10.1, 'GL'),
      ...mirrorY([cyl('x', 2.6, 8.5, 0.4, -1.2, 0.4, 'MDD')])],
    contraerea: () => [cyl('z', 0, 0, 4, 5.5, 6.1, 'TDD'),
      box(-4, -3.6, 6, 3, 3.6, 9.2, F((p) => Math.abs(p[1]) < 0.3 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1, 10.4], [0, 1, 0.5, 7.4], [0, -1, 0.5, 7.4], [-1, 0, 0.6, 8.6]]),
      ...mirrorY([cyl('x', 2, 8.2, 0.5, 1, 11, 'MD'), cone('x', 2, 8.2, 0.5, 0.9, 10, 11.5, 'MDD'), cyl('x', 2, 8.2, 0.85, 1.4, 5.2, 'MDD'),
        cyl('y', -1.5, 7.5, 1.3, 3.3, 4.3, 'OD')]),                                                     // tamburi dei colpi
      box(0, -0.7, 9.2, 1, 0.7, 9.9, 'GL'),
      cyl('z', -2.4, 0, 0.4, 9.2, 10.8, 'MD'), ell(-2.4, 0, 11, 0.55, 2, 1.3, 'ML')],                    // radar
    motovedetta: rel => rotz([cyl('z', 6, 0, 1.9, 3.5, 4, 'MDD'),   // gira sul proprio perno a prua, non attorno al centro dello scafo
      box(4.3, -1.5, 4, 7.8, 1.5, 5.7, F('T', 'T', 'TD'), [[1, 0, 1, 12.2], [0, 1, 0.5, 3.9], [0, -1, 0.5, 3.9]]),
      cyl('x', 0, 4.9, 0.4, 7, 11.4, 'MDD'), cyl('x', 0, 4.9, 0.6, 10.6, 11.5, 'MD'), box(4.8, -0.5, 5.7, 5.8, 0.5, 6.1, 'TDD')], 6, 0, rel || 0),
    incrociatore: rel => {
      // torre binata: px = perno, len = lunghezza delle canne
      const tur = (px, len) => rotz([cyl('z', px, 0, 3.1, 4.9, 5.3, 'MDD'),
        box(px - 3, -2.7, 5.3, px + 3.2, 2.7, 7.6, F('T', 'T', 'TD'), [[1, 0, 1, px + 9.4], [0, 1, 0.5, 5.9], [0, -1, 0.5, 5.9], [-1, 0, 0.6, 6.96 - px]]),
        ...mirrorY([cyl('x', 0.95, 6.3, 0.5, px + 2, px + len, 'MDD'), cyl('x', 0.95, 6.3, 0.8, px + 2, px + 4, 'TD')]),
        box(px - 2.4, -3.1, 5.9, px - 1.2, 3.1, 6.8, 'TDD'),                                             // telemetro
        cyl('z', px - 0.8, 1.1, 0.7, 7.6, 7.9, 'TDD')], px, 0, rel);
      return [...tur(10, 8), ...tur(-11.5, 6.4)];
    },
    torretta: () => [cyl('z', 0, 0, 6.2, 7, 8, 'TDD'),
      box(-6, -4.8, 7.8, 4.5, 4.8, 12, F((p) => Math.abs(p[1]) < 0.35 ? 'TL' : 'T', 'T', 'TD'), [[1, 0, 1, 13.6], [0, 1, 0.6, 10.2], [0, -1, 0.6, 10.2], [-1, 0, 0.6, 12]]),
      box(3.2, -2, 8.2, 5.6, 2, 11, 'TDD'), box(-8, -3.2, 8.2, -5.6, 3.2, 11, 'TD'),                       // scudo e cesta
      cyl('x', 0, 9.6, 1, 5, 15, 'MD'), cyl('x', 0, 9.6, 1.4, 5.4, 8.6, 'MDD'), cyl('x', 0, 9.6, 1.45, 14, 16, 'MDD'),
      cyl('z', -2.5, 2, 1.6, 12, 13, 'TD'), ell(-2.5, 2, 13, 1.4, 1.4, 0.6, 'TDD'),
      box(0.2, -3, 12, 1.4, -1.6, 12.7, 'GL'), cyl('z', -5, -3, 0.2, 11.4, 18, 'MDD')],
    batteriaAA: () => [cyl('z', 0, 0, 5, 7, 8.2, 'TDD'),
      box(-4, -3.6, 8.2, 3, 3.6, 13, F('T', 'T', 'TD'), [[1, 0, 1, 14], [-1, 0, 1, 15]]),
      ...mirrorY([cyl('x', 2, 10.3, 0.55, 2, 13, 'MD'), cyl('x', 2, 10.3, 0.85, 12, 13.8, 'MDD'), cyl('x', 2, 12, 0.55, 2, 13, 'MD'), cyl('x', 2, 12, 0.85, 12, 13.8, 'MDD'),
        cyl('x', 4.7, 10.2, 1.7, -3.4, 0.4, 'OD')]),                                                         // tamburi delle munizioni
      box(-3.6, -1, 13, -1.6, 1, 14.4, F('TD', 'GL', 'GL')), cyl('z', -2.6, 0, 0.35, 14.4, 16, 'MDD'), ell(-2.4, 0, 16.6, 0.7, 2.4, 1.5, 'CL')],
    sam: () => [cyl('z', 0, 0, 4.2, 5, 7, 'TDD'), box(-2.2, -2.2, 7, 2.2, 2.2, 9, 'TD'),
      box(-5.5, -5.8, 9, 5, 5.8, 10, F('T', 'T', 'TD')), box(-4.6, -0.6, 10, -3, 0.6, 16.6, 'TD'), box(2, -0.6, 10, 3.6, 0.6, 16.6, 'TD'),   // culla
      ...mirrorY([cyl('x', 3, 11.6, 1.5, -5.5, 6.5, 'WH'), cone('x', 3, 11.6, 1.5, 0.2, 6.5, 9.5, 'R'), cyl('x', 3, 14.9, 1.5, -5.5, 6.5, 'WH'), cone('x', 3, 14.9, 1.5, 0.2, 6.5, 9.5, 'R')]),
      box(-5.4, -5.6, 11.3, -3.8, 5.6, 11.9, 'MD'), box(-5.4, -5.6, 14.6, -3.8, 5.6, 15.2, 'MD'),
      box(-1, -5.6, 13.1, 0.6, 5.6, 13.5, 'TD')],
  };
  const SIZE = { colosso: 32, incrociatore: 40, mezzoSbarco: 30, sottomarino: 30, corvo: 28, mcv: 28, raccoglitore: 28, falco: 30, carroPesante: 26 };
  const ang = dir => dir / 32 * Math.PI * 2;
  const vbounds = new Map();
  // tela di un mezzo: mezzo largo 2·1,42·R, sopra il punto a terra Z + 0,71·R, sotto 0,71·R
  const dims = (R, Z) => { const hw = Math.ceil(R * 1.42) + 3, dn = Math.ceil(R * 0.71) + 3, up = Math.ceil(Z + R * 0.71) + 3; return { W: hw * 2, H: up + dn, ax: hw, ay: up, R, Z }; };
  function vb(t) {
    if (!vbounds.has(t)) { const b = bounds(VM[t](0).concat(TM[t] ? TM[t](0) : [])); vbounds.set(t, dims(b.R, b.Z)); }
    return vbounds.get(t);
  }
  function body(t, ci, dir, fr = 0) {
    const key = 'b|' + t + '|' + ci + '|' + dir + '|' + fr;
    let c = cache.get(key);
    if (!c) { const D = vb(t); c = render3(VM[t](fr), D.W, D.H, D.ax, D.ay, ang(dir), palOf(ci), fr); cache.set(key, c); }
    return c;
  }
  // ombra a terra: va verso destra (sole da sud-ovest), lunga circa quanto il mezzo è alto
  function shadow(t, dir) {
    const key = 's|' + t + '|' + dir;
    let c = cache.get(key);
    if (!c) {
      const D = vb(t), dn = Math.ceil(D.R * 0.71) + 3, up = dn + Math.ceil(D.Z * 0.1) + 2;
      const ps = VM[t](0).concat(TM[t] && t !== 'incrociatore' ? TM[t](0) : []);
      c = shadow3(ps, D.W + Math.ceil(D.Z * 1.25) + 2, up + dn, D.ax, up, ang(dir)); cache.set(key, c);
    }
    return c;
  }
  function turret(t, ci, dir, hdir = 0) {
    const multi = t === 'incrociatore' || t === 'motovedetta';   // torri con il perno fuori dal centro: girano rispetto allo scafo
    const key = 't|' + t + '|' + ci + '|' + dir + (multi ? '|' + hdir : '');
    let c = cache.get(key);
    if (!c) {
      const D = BUILDINGS[t] ? dims(16, 20) : vb(t);
      c = multi ? render3(TM[t](ang(dir) - ang(hdir)), D.W, D.H, D.ax, D.ay, ang(hdir), palOf(ci))
        : render3(TM[t](), D.W, D.H, D.ax, D.ay, ang(dir), palOf(ci));
      cache.set(key, c);
    }
    return c;
  }
  const hasTurret = t => !!TM[t];


  /* ---------- fanteria in 3D (16 direzioni) ----------
     Modelli piccoli fatti degli stessi solidi dei mezzi: x avanti, y destra, z in alto, piedi in (0,0,0).
     Pose: stand, walk0..walk3 (passo: gambe e braccia avanti e indietro), fire (arma puntata e lampo),
     die0 (in ginocchio), die1/die2 (a terra, con la macchia che si allarga). */
  const INF_LOOK = {
    fante: { suit: 'T', legs: 'TD', hat: 'TD', gun: 5.5, pack: 'OD' },
    razziere: { suit: 'T', legs: 'TD', hat: 'TD', gun: 0, tube: 1, pack: 'OD' },
    geniere: { suit: 'T', legs: 'TD', hat: 'Y', gun: 0, kit: 1 },
    medico: { suit: 'WH', legs: 'CL', hat: 'WH', gun: 0, cross: 1 },
    infiltrato: { suit: 'MD', legs: 'MDD', hat: null, gun: 3.6 },
    incursore: { suit: 'OD', legs: 'OD', hat: 'MDD', gun: 7.5, pack: 'MDD' },
    lanciafiamme: { suit: 'T', legs: 'TD', hat: 'TD', gun: 4.4, tank: 1 },
  };
  function infModel(t, frame) {
    const L = INF_LOOK[t] || INF_LOOK.fante;
    if (frame.startsWith('die')) {
      const k = +frame[3] || 0;
      if (k === 0) return [   // in ginocchio, piegato in avanti
        box(-1.6, -1.4, 0, 0.8, 1.4, 2.2, L.legs), box(-0.8, -1.6, 2.2, 1.2, 1.6, 6, F(L.suit, L.suit, L.suit)),
        ell(1.4, 0, 6.8, 1.3, 1.3, 1.3, 'S'), L.hat ? ell(1.5, 0, 7.4, 1.5, 1.5, 0.9, L.hat) : ell(1.3, 0, 7.5, 1.3, 1.3, 0.7, 'BR')];
      const pool = k === 2 ? [cyl('z', 0.5, 1.5, 3.2, 0, 0.25, 'R')] : [cyl('z', 0.5, 1, 1.8, 0, 0.25, 'R')];
      return [...pool, box(-5.4, -1.5, 0, -4.4, 1.5, 1.6, 'MDD'), box(-4.6, -1.5, 0, -0.4, 1.5, 2, L.legs), box(-0.4, -2, 0, 3.6, 2, 2.5, L.suit), ell(5.1, 0, 1.5, 1.5, 1.55, 1.5, 'S'),
        L.hat ? ell(5.6, 0, 1.6, 1.1, 1.8, 1.6, L.hat) : ell(5.6, 0, 1.6, 0.9, 1.55, 1.5, 'BR'), box(0, 2.3, 0, 3.2, 3.2, 1, L.suit)];
    }
    // proporzioni da pixel art: gambe corte, busto largo, testa grande (si legge meglio a pochi pixel)
    const ph = frame.startsWith('walk') ? +frame[4] : -1, fire = frame === 'fire';
    const sw = ph < 0 ? 0 : [1, 0, -1, 0][ph] * 1.4, lift = ph === 1 || ph === 3 ? 0.5 : 0;
    // gamba inclinata dall'anca al piede, con lo scarpone
    const leg = (y0, y1, d) => { const k = d / 3.7, c = d * 4.9 / 3.7; return [box(-0.9 + d, y0, 0, 1.35 + d, y1, 1.2, 'MDD'), box(-2.4, y0 + 0.05, 1.2, 2.4, y1 - 0.05, 4.9, L.legs, [[1, 0, k, c + 0.8], [-1, 0, -k, 0.75 - c]])]; };
    const torso = (p, n) => (L.cross && n[0] > 0.5 && ((Math.abs(p[1]) < 0.5 && p[2] > 5.7 && p[2] < 8.3) || (Math.abs(p[2] - 7) < 0.5 && Math.abs(p[1]) < 1.4))) ? 'R'
      : p[2] < 5.4 ? (L.kit ? 'BR' : 'MDD') : (L.kit && p[2] > 6.5 && p[2] < 7.2) ? 'Y' : L.suit;
    const hz = lift * 0.3, hd = 10.1 + hz;
    const l = [...leg(-1.6, -0.2, sw), ...leg(0.2, 1.6, -sw),
      box(-1.25, -2.05, 4.7, 1.25, 2.05, 8.7 + hz, torso, [[0, 1, 0.6, 6.85 + hz * 0.6], [0, -1, 0.6, 6.85 + hz * 0.6]]),
      ell(0.15, 0, hd, 1.55, 1.5, 1.55, 'S')];
    // copricapo secondo il ruolo
    if (t === 'infiltrato') l.push(cyl('z', 0, 0, 2.1, hd + 0.45, hd + 0.7, 'MDD'), cyl('z', -0.1, 0, 1.4, hd + 0.7, hd + 1.9, F('MDD', 'TR', 'TR')), box(1.25, -1.1, hd - 0.15, 1.75, 1.1, hd + 0.3, 'TR'));   // cappello e occhiali
    else if (t === 'incursore') l.push(ell(-0.2, 0.45, hd + 0.95, 1.8, 1.95, 0.8, L.hat));                                      // basco
    else if (t === 'geniere') l.push(ell(0, 0, hd + 0.8, 1.75, 1.7, 1.15, L.hat), box(0.6, -1.3, hd + 0.35, 2.5, 1.3, hd + 0.65, 'YD'));   // elmetto da cantiere
    else if (L.cross) l.push(ell(-0.05, 0, hd + 0.7, 1.9, 1.85, 1.25, (p) => (p[2] > hd + 1.2 && (Math.abs(p[0]) < 0.45 || Math.abs(p[1]) < 0.45)) ? 'R' : 'WH'));
    else l.push(ell(-0.05, 0, hd + 0.7, 1.9, 1.85, 1.25, L.hat), cyl('z', -0.05, 0, 1.95, hd + 0.3, hd + 0.6, L.hat));        // elmetto con bordo
    if (t === 'lanciafiamme') l.push(box(1.2, -1.1, hd - 0.9, 1.8, 1.1, hd + 0.2, 'MDD'));                                     // maschera
    if (t === 'infiltrato' || t === 'incursore') l.push(cyl('z', 0, 0, 1.35, 8.6 + hz, 9.1 + hz, 'T'));                        // fazzoletto del colore della squadra
    if (t === 'infiltrato') l.push(box(-1.35, -2.1, 3.3, 1.35, 2.1, 4.7, 'MD'));                                               // cappotto lungo
    const armed = L.gun > 0, aim = fire || armed;
    // braccio sinistro (y < 0) e destro (y > 0), con le mani
    if (aim) l.push(box(0, -2.2, 6.6, 2.6, -1.3, 7.5, L.suit), ell(2.8, -1.6, 7.05, 0.55, 0.55, 0.55, 'S'));
    else l.push(box(-0.55 - sw * 0.6, -2.9, 5.3, 0.55 - sw * 0.6, -2, 8.3, L.suit), ell(-sw * 0.6, -2.45, 5.1, 0.55, 0.5, 0.55, 'S'));
    if (aim || L.tube) l.push(box(-0.4, 1.3, 6.4 + (L.tube ? 1 : 0), 1.8, 2.2, 7.5 + (L.tube ? 1 : 0), L.suit), ell(2, 1.7, 6.95 + (L.tube ? 1 : 0), 0.55, 0.55, 0.55, 'S'));
    else l.push(box(-0.55 + sw * 0.6, 2, 5.3, 0.55 + sw * 0.6, 2.9, 8.3, L.suit), ell(sw * 0.6, 2.45, 5.1, 0.55, 0.5, 0.55, 'S'));
    if (L.pack) l.push(box(-2.5, -1.4, 5.5, -1.25, 1.4, 8.2 + hz, L.pack), cyl('y', -1.9, 8.5 + hz, 0.6, -1.5, 1.5, 'O'));     // zaino e telo arrotolato
    if (armed) {
      if (t === 'infiltrato') l.push(box(2, 0.4, 6.9, L.gun, 1, 7.6, 'MDD'), box(2, 0.45, 6.2, 2.6, 0.95, 6.9, 'MDD'));       // pistola
      else if (t === 'lanciafiamme') l.push(cyl('x', 0.7, 7.1, 0.45, -0.6, 3.8, 'MD'), cyl('x', 0.7, 7.1, 0.7, 3.6, L.gun, 'MDD'), ell(L.gun + 0.2, 0.7, 7.1, 0.4, 0.4, 0.4, 'GLOW'), box(-1.4, 0.5, 6, -0.4, 0.9, 7, 'MDD'));   // lancia e tubo
      else {
        l.push(box(-1.7, 0.4, 6.5, 0.2, 1, 7.5, t === 'fante' ? 'WDD' : 'MDD'), box(0.2, 0.35, 6.8, 2.8, 1.05, 7.75, 'MDD'), box(2.8, 0.42, 7.05, L.gun, 0.98, 7.6, 'MD'), box(1, 0.45, 5.9, 1.7, 0.95, 6.8, 'MDD'));   // calcio, corpo, canna, caricatore
        if (t === 'incursore') l.push(cyl('x', 0.7, 8.1, 0.38, 0.5, 2.8, 'MD'), cyl('x', 0.7, 7.32, 0.5, 5.6, L.gun, 'MDD'));  // ottica e silenziatore
      }
      if (fire) l.push(t === 'lanciafiamme' ? ell(L.gun + 2, 0.7, 7.2, 2, 1.3, 1.1, 'GO') : ell(L.gun + 0.8, 0.7, 7.3, 1, 0.8, 0.8, 'GO'));
    }
    if (L.tank) l.push(cyl('z', -2, -0.9, 0.9, 5, 8.5 + hz, 'OR'), cyl('z', -2, 0.9, 0.9, 5, 8.5 + hz, 'OR'), ell(-2, -0.9, 8.5 + hz, 0.9, 0.9, 0.5, 'MD'), ell(-2, 0.9, 8.5 + hz, 0.9, 0.9, 0.5, 'MD'));   // bombole
    if (L.tube) {
      l.push(cyl('x', 1.5, 8.9, 0.85, -3.4, 3.4, 'O'), cyl('x', 1.5, 8.9, 1, 3, 3.7, 'OD'), cone('x', 1.5, 8.9, 1.15, 0.85, -4.1, -3.3, 'OD'), box(0.6, 1.2, 7.6, 1.2, 1.8, 8.3, 'MDD'));   // tubo di lancio
      if (fire) l.push(ell(4.8, 1.5, 8.9, 1.1, 0.9, 0.9, 'GO'), ell(-4.9, 1.5, 8.9, 1.3, 1.1, 1.1, 'CL'));
      else l.push(cone('x', 1.5, 8.9, 0.7, 0.1, 3.7, 5, 'R'));                                                                  // razzo pronto
    }
    if (L.kit) l.push(box(-0.9 + sw * 0.6, 2.2, 2.9, 1.5 + sw * 0.6, 3.4, 4.7, F('ML', 'MD', 'MD')), box(-0.2 + sw * 0.6, 2.6, 4.7, 0.8 + sw * 0.6, 3, 5, 'Y'));   // cassetta degli attrezzi
    if (L.cross && !fire) l.push(box(-2.6, -1.2, 5.4, -1.25, 1.2, 8.1, F('WH', (p) => Math.abs(p[1]) < 0.35 || Math.abs(p[2] - 6.75) < 0.35 ? 'R' : 'WH', (p, n) => (n[0] < -0.5 && (Math.abs(p[1]) < 0.4 || Math.abs(p[2] - 6.75) < 0.4)) ? 'R' : 'WH')),
      box(-0.8 + sw * 0.6, 2.2, 3.1, 1.2 + sw * 0.6, 3.2, 4.8, (p) => Math.abs(p[2] - 3.95) < 0.3 ? 'R' : 'WH'));              // zaino e borsa
    if (fire && L.cross) l.push(ell(3.2, 0, 7.2, 0.9, 0.9, 0.9, 'GRN'));
    return l;
  }
  function dogModel(frame) {
    if (frame.startsWith('die')) return [cyl('z', 0, 0, 2.2 + (+frame[3] || 0) * 0.6, 0, 0.25, 'R'), ell(0, 0, 1.4, 3.8, 1.6, 1.4, 'BR'), ell(3.8, 0.4, 1.2, 1.6, 1.2, 1.1, 'BRL')];
    const ph = frame.startsWith('walk') ? +frame[4] : -1, sw = ph < 0 ? 0 : [1, 0, -1, 0][ph] * 1.3, up = ph === 1 || ph === 3 ? 0.5 : 0;
    const leg = (x, y, d) => box(x - 0.5 + d, y - 0.45, 0, x + 0.5 + d, y + 0.45, 3.8, (p) => p[2] < 0.9 ? 'BRL' : 'BR');
    return [leg(2.3, -0.85, sw), leg(2.3, 0.85, -sw), leg(-2.5, -0.85, -sw), leg(-2.5, 0.85, sw),
      ell(-0.2, 0, 4.4 + up, 3.5, 1.5, 1.45, (p) => p[2] > 5 + up ? 'WDD' : p[2] < 3.6 + up ? 'BRL' : 'BR'),        // corpo con la sella scura
      ell(2.3, 0, 4.9 + up, 1.6, 1.4, 1.7, 'BR'),                                                                   // petto
      cyl('x', 0, 5.6 + up, 1.25, 2.6, 3.3, 'T'),                                                                   // collare
      ell(3.9, 0, 6.3 + up, 1.5, 1.2, 1.25, 'BR'), box(4.6, -0.6, 5.4 + up, 6.3, 0.6, 6.4 + up, F('BRL', 'BRL', 'BRL'), [[1, 0, 1.2, 13.3 + up * 1.2]]), box(5.9, -0.35, 5.9 + up, 6.5, 0.35, 6.4 + up, 'MDD'),   // testa, muso, naso
      cone('z', 3.4, -0.75, 0.5, 0.05, 7 + up, 8.6 + up, 'WDD'), cone('z', 3.4, 0.75, 0.5, 0.05, 7 + up, 8.6 + up, 'WDD'),   // orecchie
      cone('x', 0, 5 + up + (ph >= 0 ? 0.6 : 0), 0.15, 0.55, -6.3, -3.2, 'WDD'),                                    // coda
      ...(frame === 'fire' ? [box(6.2, -0.5, 5 + up, 7, 0.5, 5.6 + up, 'R')] : [])];
  }
  const INF_D = dims(7, 12.5);
  // dir = una delle 32 direzioni del mondo (come i mezzi): si disegna nella più vicina delle 16
  function inf(t, ci, dir, frame) {
    const d16 = ((dir + 1) >> 1) & 15, key = 'i|' + t + '|' + ci + '|' + d16 + '|' + frame;
    let c = cache.get(key);
    if (c) return c;
    const m = t === 'cane' ? dogModel(frame) : infModel(t, frame);
    c = render3(m, INF_D.W, INF_D.H, INF_D.ax, INF_D.ay, d16 * Math.PI / 8, palOf(ci));
    cache.set(key, c); return c;
  }

  /* ---------- edifici ---------- */
  /* ---------- edifici in 3D (origine = angolo in alto a sinistra dell'impronta, a terra) ---------- */
  const HT = 58;   // spazio sopra l'impronta per l'altezza degli edifici (fino a z ≈ 53)
  // tela di un edificio w×h celle: il rombo dell'impronta più l'altezza; (ax, ay) = angolo nord dell'impronta
  const bdims = d => { const Wf = d.w * CELL, Hf = d.h * CELL; return { W: Wf + Hf + 4, H: HT + (Wf + Hf) / 2 + 3, ax: Hf + 2, ay: HT }; };   // spazio sopra l'impronta per l'altezza degli edifici (fino a z ≈ 53)
  const pad = (w, h, z = 1.2) => box(0, 0, 0, w, h, z, concrete);
  const roofP = (base, step = 8) => (p) => (((Math.floor(p[0]) % step) + step) % step === 0) ? (base === 'M' ? 'MD' : base === 'T' ? 'TD' : base === 'C' ? 'CD' : base) : base;
  const light = (on, a = 'RED', b = 'R') => on ? a : b;
  // pezzi e colori ricorrenti degli edifici
  const md = (v, m) => ((Math.floor(v) % m) + m) % m;
  const hz = (p, n) => ((Math.floor((n[2] > 0.6 ? p[0] + p[1] : Math.abs(n[0]) > 0.6 ? p[1] + p[2] : p[0] + p[2]) + 80) >> 1) & 1) ? 'Y' : 'MDD';
  // muro: zoccolo scuro, finestre tra w0 e w1 (una ogni sp, larghe ww), fascia della squadra da zt in su
  const wall = (base, dk, zt, w0, w1, sp = 4, ww = 2, gl = 'LT') => (p, n) => {
    const s = n[1] > 0.6;
    if (p[2] >= zt) return s ? 'T' : 'TD';
    if (p[2] >= w0 && p[2] < w1 && md(s ? p[0] : p[1], sp) < ww) return gl;
    return p[2] < 2.2 ? 'MDD' : s ? base : dk;
  };
  const lattice = (a, b, st = 2.5) => (p) => ((Math.floor(p[2] / st) + Math.floor((p[0] + p[1]) / st)) & 1) ? a : b;
  const truss = (a, b) => (p, n) => { const u = Math.abs(n[1]) > 0.6 ? p[0] : p[1]; return (md(u + p[2], 5) < 1 || md(u - p[2], 5) < 1 || md(p[2] - 1, 7.5) < 1) ? a : b; };
  const slats = (p) => md(p[2], 3) ? 'MD' : 'MDD';
  const acu = (x, y, z, w = 5, d = 4) => [box(x, y, z, x + w, y + d, z + 2.2, F('ML', (p) => (Math.floor(p[2] * 2.5) & 1) ? 'MD' : 'M', 'MD')), cyl('z', x + w / 2, y + d / 2, Math.min(w, d) * 0.34, z + 2.2, z + 2.6, 'MDD')];
  const vent = (x, y, z, h = 2.5) => [cyl('z', x, y, 0.9, z, z + h, 'ML'), cone('z', x, y, 1.7, 0.7, z + h, z + h + 1, 'MD')];
  const mast = (x, y, z0, z1, on, a, b) => [cyl('z', x, y, 0.45, z0, z1, 'MD'), ell(x, y, z1 + 0.7, 1, 1, 1, light(on, a, b))];
  const skyl = (x0, y0, x1, y1, z) => box(x0, y0, z, x1, y1, z + 0.7, F('GL', 'ML', 'ML'));
  // serbatoio verticale: fasce, banda della squadra, orlo, cupola e scaletta sul lato sud
  const tank = (x, y, r, h, zb = h * 0.62) => {
    const sh = (p) => p[2] >= zb && p[2] < zb + 2.2 ? 'T' : p[2] < 2.4 ? 'CD' : md(p[2], 5) === 0 ? 'C' : 'CL';
    return [cyl('z', x, y, r, 1, h, F('CL', sh, sh)), cyl('z', x, y, r + 0.35, h - 0.5, h + 0.3, 'MD'), ell(x, y, h + 0.3, r - 0.6, r - 0.6, r * 0.3, 'CL'), cyl('z', x, y, r * 0.16, h + r * 0.26, h + r * 0.3 + 1, 'MD'),
      box(x - 0.9, y + r - 0.2, 1, x + 0.9, y + r + 0.5, h + 0.3, (p) => md(p[2] * 1.5, 2) ? 'MD' : 'MDD')];
  };
  const BM = {
    cantiere: (fr) => {
      const s = [0, 4, 8, 4][fr & 3], w = wall('M', 'MD', 15, 6, 10, 5, 3), aw = wall('M', 'MD', 8.6, 4, 7, 4, 2);
      const hall = (p, n) => {
        if (n[1] > 0.6 && p[0] > 23.5 && p[0] < 48.5 && p[2] < 14.5) return (p[0] > 25 && p[0] < 47 && p[2] < 13) ? slats(p) : hazard(p);   // portone
        return w(p, n);
      };
      const tw = (p, n) => { const so = n[1] > 0.6; return p[2] < 2.2 ? 'MDD' : (p[2] > 6 && p[2] < 27 && md(p[2] - 6, 6) < 3 && md(so ? p[0] : p[1], 4) < 2) ? 'GL' : so ? 'T' : 'TD'; };
      const gls = (p, n) => md(n[1] > 0.6 ? p[0] : p[1], 4) === 0 ? 'MD' : 'GL';
      return [pad(72, 72),
        box(22, 62, 1, 50, 71, 1.5, F(hz, 'MDD', 'MDD')),                                                   // piazzale del portone
        box(5, 26, 1, 62, 62, 17, F(roofP('MD'), hall, hall)),                                             // capannone
        box(10, 31, 17, 44, 43, 19.5, F(roofP('M'), 'ML', 'MD')), skyl(12, 33, 42, 36, 19.5), skyl(12, 38, 42, 41, 19.5),
        ...acu(49, 30, 17), ...acu(49, 38, 17), ...vent(52, 50, 17), ...vent(57, 50, 17),
        box(62, 38, 1, 69, 62, 10, F(roofP('MD'), aw, aw)), cyl('z', 65.5, 44, 2.4, 10, 13.5, 'CL'), ell(65.5, 44, 13.5, 2.4, 2.4, 1, 'CL'),
        box(7, 6, 1, 27, 26, 30, F('TD', tw, tw)), box(6, 5, 30, 28, 27, 31.2, 'TD'),                        // torre degli uffici
        box(9, 8, 31.2, 25, 24, 35.5, F('TD', gls, gls)), box(8, 7, 35.5, 26, 25, 36.7, F('T', 'TD', 'TD')),
        ...mast(13, 12, 36.7, 44, fr & 2), cyl('z', 21, 19, 0.4, 36.7, 39, 'MD'), ell(21, 19, 39.5, 2.8, 2.8, 0.9, 'CL'),
        box(53, 7, 1, 61, 15, 3.5, 'CD'), box(55, 9, 3.5, 59, 13, 46, lattice('Y', 'YD', 2)),               // gru a torre
        box(24, 9.8, 46, 60, 12.2, 48, (p) => md(p[0], 4) === 0 ? 'YD' : 'Y'), box(60, 9, 44, 68, 13, 48, 'CD'),
        box(55, 13, 41, 59, 16.5, 45, F('MD', 'GL', 'GL')), box(55.5, 9.5, 48, 58.5, 12.5, 50, 'YD'), ell(57, 11, 50.7, 1, 1, 1, light(!(fr & 2))),
        box(29.5 + s, 9.4, 44.6, 33.5 + s, 12.6, 46, 'MD'), box(31.2 + s, 10.7, 30, 31.8 + s, 11.3, 44.6, 'MDD'),
        box(30 + s, 9.8, 28, 33 + s, 12.2, 30, F('Y', 'YD', 'YD')), box(27.5 + s, 10.2, 26, 35.5 + s, 11.8, 28, 'ML'),
        box(62, 20, 1, 70, 26, 4, (p, n) => n[2] > 0.6 ? (md(p[1], 2) ? 'WD' : 'WDD') : 'WDD'), box(63, 28, 1, 69, 34, 4.4, (p) => md(p[1], 2) ? 'T' : 'TD'),
        box(6, 64, 1, 18, 69.5, 5.5, (p, n) => n[2] > 0.6 ? 'O' : md(p[0], 2) ? 'O' : 'OD')];
    },
    centrale: (fr) => { const tws = (p) => p[2] >= 23 && p[2] < 25.5 ? 'T' : p[2] < 3 ? 'CD' : (Math.floor(p[2] / 4.5) & 1) ? 'C' : 'CL', tw = F('MDD', tws, tws);
      const tower = (x, y) => [cone('z', x, y, 10, 6.6, 1, 18, tw), cone('z', x, y, 6.6, 7.7, 18, 28, tw), cyl('z', x, y, 6.5, 27.7, 28.1, 'MDD'),
        cyl('y', x, 4.2, 1.4, y + 7, 28, 'ML'), cyl('y', x, 4.2, 1.9, 24.5, 25.5, 'MD')];
      return [pad(48, 48),
        box(3, 27, 1, 45, 45, 10, F(roofP('M'), (p, n) => p[2] >= 8.6 ? 'T' : (n[1] > 0.6 && p[2] >= 3.5 && p[2] < 6.8 && ((Math.floor(p[0]) % 4) + 4) % 4 < 2) ? 'LT' : p[2] < 2 ? 'MDD' : 'MD', (p) => p[2] >= 8.6 ? 'TD' : 'MDD')),
        box(5.5, 29.5, 10, 42.5, 42.5, 10.9, 'MD'),
        box(8, 31.5, 10.9, 40, 34, 11.6, F('GL', 'ML', 'ML')), box(8, 38, 10.9, 40, 40.5, 11.6, F('GL', 'ML', 'ML')),      // lucernari
        box(20, 44.6, 1, 28, 45.4, 7, F('MDD', hazard, 'MDD')),                                                             // portone
        ...tower(14, 15), ...tower(34, 15),
        box(21, 3.5, 1.2, 27, 9.5, 5.2, F('MD', panels('M', 3), 'MD')),                                                     // trasformatore
        cyl('z', 22.5, 5, 0.7, 5.2, 7.6, 'CL'), cyl('z', 24, 6.5, 0.7, 5.2, 7.6, 'CL'), cyl('z', 25.5, 8, 0.7, 5.2, 7.6, 'CL'),
        box(26.4, 9, 2.5, 27.1, 9.6, 3.6, light(fr % 2, 'GRN', 'OD')),
        cyl('z', 43, 23.5, 1.1, 1, 21, F('CL', band('CL', 16, 18.5, 'T'), band('CL', 16, 18.5, 'T'))), ell(43, 23.5, 21.4, 0.9, 0.9, 0.9, light(fr % 2)),   // ciminiera con luce
        box(3.4, 45, 1, 4.6, 47, 9, 'MDD'), box(43.4, 45, 1, 44.6, 47, 9, 'MDD')]; },
    centraleAv: (fr) => {
      const w = wall('MD', 'MDD', 9, 4, 6.6, 6, 4, 'CY');
      const hw = (p, n) => (n[1] > 0.6 && p[0] > 19 && p[0] < 29 && p[2] < 8) ? ((p[0] > 20 && p[0] < 28 && p[2] < 7) ? slats(p) : hazard(p)) : w(p, n);
      // ciminiera a fasce con ballatoio, tubo e flangia verso la sala turbine
      const stack = (x, y, h) => { const sf = (p) => p[2] > h - 2.5 ? 'MDD' : (p[2] >= h - 10 && p[2] < h - 7.5) ? 'T' : p[2] < 3.4 ? 'CD' : md(p[2], 8) < 4 ? 'C' : 'CL', zg = h * 0.55;
        return [cone('z', x, y, 6.2, 4.2, 1, h, F('MDD', sf, sf)), cyl('z', x, y, 4.5, h - 0.4, h, 'MDD'), cyl('z', x, y, 6.2 - 2 * (zg - 1) / (h - 1) + 0.9, zg, zg + 0.8, 'MD'), cyl('z', x, y, 7, 1, 2.6, 'CD'),
          cyl('y', x, 5, 1.3, y + 5.5, 29, 'ML'), cyl('y', x, 5, 1.9, 25, 26, 'MD')]; };
      const rib = (p) => md(p[0], 4) === 0 ? 'MD' : 'ML';
      return [pad(48, 48),
        box(2, 29, 1, 46, 46, 11, F(roofP('MD'), hw, hw)),
        ...stack(10.5, 14, 34), ...stack(24, 12, 38), ...stack(37.5, 14, 34),
        cyl('x', 34, 11, 3.1, 5, 29, rib), cyl('x', 41.5, 11, 3.1, 5, 29, rib),                              // turbine
        box(4, 30.5, 11, 5, 45, 12.6, 'T'), box(29, 30.5, 11, 30, 45, 12.6, 'T'),
        cyl('z', 38, 37.5, 5, 11, 13.6, F('MD', panels('M', 3), 'MDD')), cyl('z', 38, 37.5, 3.7, 13.6, 14, light(fr % 2, 'CY', 'GL')),   // nocciolo
        ...mast(44, 31, 11, 19, fr % 2),
        box(3, 46, 1, 4.4, 47.5, 9, 'MDD'), box(43.6, 46, 1, 45, 47.5, 9, 'MDD')];
    },
    raffineria: (fr) => {
      const w = wall('M', 'MD', 16, 7, 11, 5, 3);
      const bw = (p, n) => (n[1] > 0.6 && p[0] > 11.5 && p[0] < 32.5 && p[2] < 13.5) ? ((p[0] > 13 && p[0] < 31 && p[2] < 12) ? slats(p) : hazard(p)) : w(p, n);
      const chf = (p) => p[2] > 32.5 ? 'MDD' : md(p[2], 5) < 2.5 ? 'CL' : 'CD';
      const col = (x, y, r, h, zs) => [cyl('z', x, y, r, 1, h, (p) => md(p[2], 6) === 0 ? 'MD' : 'ML'), ell(x, y, h, r, r, r * 0.6, 'ML'), ...zs.map(z => cyl('z', x, y, r + 1.1, z, z + 0.7, 'Y'))];
      return [pad(72, 72),
        box(16, 57, 0, 56, 72, 1.8, F((p, n) => (p[0] < 18.5 || p[0] > 53.5 || p[1] < 59.5 || p[1] > 69.5) ? hz(p, n) : md(p[0], 4) === 0 ? 'MDD' : 'CDD', 'MDD', 'MDD')),   // baia di scarico
        box(3, 20, 1, 40, 55, 18, F(roofP('M'), bw, bw)),
        skyl(6, 39, 37, 42, 18), skyl(6, 46, 37, 49, 18), ...acu(30, 24, 18), ...vent(22, 27, 18), ...vent(22, 32, 18),
        cone('z', 12, 28, 2.6, 1.8, 18, 34.5, F('MDD', chf, chf)), cyl('z', 12, 28, 2.2, 34.1, 34.5, 'MDD'),        // ciminiera
        ...col(21, 10, 3.2, 37, [14, 24, 32]), ...mast(21, 10, 38.5, 42, fr & 2, 'GO', 'YD'),                       // colonne di distillazione
        ...col(32, 11, 2.4, 27, [12, 21]),
        cyl('x', 10.5, 20, 0.8, 21, 32, 'MD'), cyl('y', 21, 6, 1.1, 12, 20, 'ML'), cyl('y', 21, 6, 1.6, 16, 17, 'MD'),
        ...tank(56, 25, 11, 26), ...tank(57, 48, 8, 15),
        cyl('x', 26, 9, 1.3, 40, 46, 'ML'), cyl('x', 26, 9, 1.9, 42.5, 43.5, 'MD'), cyl('x', 48, 6, 1.3, 40, 50, 'ML'), cyl('x', 48, 6, 1.9, 44, 45, 'MD'),
        cyl('z', 67, 5, 0.7, 1, 34, 'MD'), cone('z', 67, 5, 0.7, 1.3, 34, 35.5, 'MDD'), ell(67, 5, 36.8, 1.1, 1.1, (fr & 1) ? 2.2 : 1.7, 'GLOW')];   // torcia
    },
    silo: () => [pad(24, 24),
      ...tank(12, 11.5, 8.5, 16),
      cyl('x', 11.5, 3.6, 1, 20, 22.6, 'ML'), cyl('x', 11.5, 3.6, 1.6, 21.6, 22.3, 'MD'),
      box(2, 19, 1, 5.5, 22.5, 4.4, F('MD', 'M', 'MD')), box(2.6, 22.5, 2.6, 3.6, 22.8, 3.5, 'GRN')],
    caserma: (fr) => {
      const wv = fr & 1;
      const sand = []; for (const i of [0, 1, 2, 6, 7, 8]) sand.push(ell(4 + i * 5, 44.5, 1.3, 2.9, 1.7, 1.5, 'BRL'));
      for (const i of [0.5, 1.5, 6.5, 7.5]) sand.push(ell(4 + i * 5, 44.5, 3.4, 2.8, 1.6, 1.3, 'BR'));
      const hut = (p, n) => {
        if (n[0] > 0.6) { const dy = Math.abs(p[1] - 22); return Math.hypot(dy, p[2] - 1) > 13.6 ? 'OD' : (dy < 3 && p[2] < 8.5) ? 'MDD' : (Math.abs(dy - 8) < 2 && p[2] > 5 && p[2] < 8) ? 'LT' : 'OL'; }
        return (p[0] >= 21 && p[0] < 25) ? 'T' : md(p[0] - 4, 6) === 0 ? 'OD' : 'O';
      };
      const porch = (p) => (p[0] > 20.5 && p[0] < 25.5 && p[2] < 8.5) ? 'MDD' : (p[0] > 22 && p[0] < 24 && p[2] > 9.2 && p[2] < 10.2) ? 'LT' : 'O';
      return [pad(48, 48),
        cyl('x', 22, 1, 15, 4, 42, hut),
        box(17, 33, 1, 29, 39, 11, F('OD', porch, 'OD')), box(16.4, 32, 11, 29.6, 39.6, 12, F('T', 'TD', 'TD')),
        box(7, 33, 5, 13, 37.2, 8.6, F('OD', 'LT', 'OD')), box(33, 33, 5, 39, 37.2, 8.6, F('OD', 'LT', 'OD')),
        ...vent(11, 22, 15.4, 1.6), ...vent(34, 22, 15.4, 1.6), cyl('z', 37, 14, 0.8, 12, 19, 'MDD'),
        box(19, 39, 1.1, 27, 48, 1.4, (p) => p[0] < 19.7 || p[0] > 26.3 ? 'WH' : 'CDD'),
        ...sand,
        cyl('z', 41, 5, 1.5, 1, 2.2, 'CD'), cyl('z', 41, 5, 0.5, 2.2, 28, 'MD'), ell(41, 5, 28.4, 0.8, 0.8, 0.8, 'GO'),
        box(41.5, 4.7, 21.5 + wv, 44.8, 5.3, 26.5 + wv, 'T'), box(44.8, 4.7, 22.5 - wv, 48, 5.3, 27.5 - wv, 'T'),
        ...mast(8, 12, 12, 21, wv)];
    },
    officina: (fr) => {
      const open = [0, 5, 10, 5][fr & 3], w = wall('M', 'MD', 19.5, 6, 10, 5, 3), aw = wall('M', 'MD', 11.5, 5, 8.5, 4, 2);
      const hw = (p, n) => {
        if (n[1] > 0.6 && p[0] > 14 && p[0] < 52 && p[2] < 19) {
          if (p[0] < 16 || p[0] > 50) return 'MDD';
          if (p[2] >= 17) return hazard(p);
          return p[2] < 1 + open ? 'MDD' : (p[2] > 9 && p[2] < 10.5) ? 'T' : slats(p);
        }
        return w(p, n);
      };
      const saw = []; for (let i = 0; i < 4; i++) { const y0 = 10 + i * 13; saw.push(box(3, y0, 22, 62, y0 + 13, 28.5, F((p) => (p[1] - y0 < 3.5 && p[2] > 26.4) ? (md(p[0], 6) ? 'GL' : 'MD') : (md(p[0], 8) ? 'M' : 'MD'), 'MD', 'MD'), [[0, 0.5, 1, 22 + 0.5 * (y0 + 13)]])); }
      return [pad(72, 72),
        box(14, 62, 1, 52, 71, 1.5, F((p, n) => (p[1] > 69 || p[0] < 16 || p[0] > 50) ? hz(p, n) : (Math.abs(p[0] - 33) < 0.6 && md(p[1], 4) < 2) ? 'WH' : 'CDD', 'MDD', 'MDD')),
        box(3, 10, 1, 62, 62, 22, F('M', hw, hw)),
        ...saw,
        box(62, 34, 1, 70, 62, 13, F(roofP('MD'), aw, aw)), ...acu(63.5, 38, 13), ...vent(66, 56, 13), ...mast(68, 47, 13, 21, fr & 2),
        cyl('z', 66, 15, 1.7, 1, 33, (p) => p[2] > 31 ? 'MDD' : (p[2] > 24 && p[2] < 27) ? 'T' : 'ML'), cyl('z', 66, 15, 2.2, 1, 3, 'CD'),   // camino della fucina
        cyl('y', 66, 4.5, 3, 21, 31, (p) => (p[1] > 25 && p[1] < 27) ? 'T' : 'CL'), box(63.5, 22.5, 1, 68.5, 24, 3, 'MD'), box(63.5, 28, 1, 68.5, 29.5, 3, 'MD'),
        cyl('z', 12.5, 65, 0.9, 1, 4.5, 'Y'), cyl('z', 53.5, 65, 0.9, 1, 4.5, 'Y'),
        cyl('z', 57, 65, 1.2, 1, 4.2, 'OR'), cyl('z', 59.8, 66, 1.2, 1, 4.2, 'OR'), cyl('z', 58, 68, 1.2, 1, 4.2, 'O')];
    },
    radar: (fr) => {
      const a = fr / 8 * Math.PI * 2, w = wall('M', 'MD', 11.4, 5, 8.5, 5, 3, 'GL');
      const bw = (p, n) => (n[1] > 0.6 && p[0] > 32 && p[0] < 40 && p[2] < 8.6) ? ((p[0] > 33 && p[0] < 39 && p[2] < 7.8) ? 'MDD' : 'Y') : w(p, n);
      const cw = (p, n) => (p[2] >= 15 && p[2] < 17.6 && md(n[1] > 0.6 ? p[0] : p[1], 4) > 0) ? 'GL' : n[1] > 0.6 ? 'M' : 'MD';
      const dish = (p) => { const r = Math.hypot(p[1] - 31, (p[2] - 31) * 11 / 8.5); return r > 9.9 ? 'T' : p[0] < 17 ? 'MD' : (Math.abs(r - 3.5) < 0.35 || Math.abs(r - 7) < 0.35) ? 'C' : 'CL'; };
      return [pad(48, 48),
        box(4, 22, 1, 44, 45, 13, F(roofP('M'), bw, bw)), box(31, 45, 1, 41, 47, 1.8, 'CD'),
        box(30, 23, 13, 43, 33, 19, F('MD', cw, cw)), box(29.4, 22.4, 19, 43.6, 33.6, 20, F('T', 'TD', 'TD')),      // sala di controllo
        ell(37, 39.5, 13, 4.4, 4.4, 5.6, (p) => (md(p[2] - 13, 2.4) < 0.5 || md(Math.atan2(p[1] - 39.5, p[0] - 37) * 9 + 30, 4) < 0.6) ? 'CL' : 'WH'),   // cupola
        cyl('z', 33, 25, 0.25, 20, 27, 'MDD'), ...acu(6, 40, 13),
        cone('z', 17, 31, 4.2, 2.4, 13, 21, F('MD', panels('M', 4), 'MD')), cyl('z', 17, 31, 1.5, 21, 27, 'MD'),
        ...rotz([ell(17, 31, 31, 1.8, 11, 8.5, dish), cyl('x', 31, 31, 2.4, 14.6, 17, 'MD'), box(11, 29.6, 29.6, 14.6, 32.4, 32.4, 'MDD'),
          cyl('x', 31, 31, 0.45, 17, 25, 'MD'), ell(25.4, 31, 31, 1, 1, 1, light(fr & 4)), box(15.6, 29, 26.5, 18.4, 33, 28, 'MD')], 17, 31, a),
        box(38, 6, 1, 42, 10, 33, truss('ML', 'MDD')), cyl('x', 8, 26, 1.8, 42, 43.2, 'WH'), cyl('x', 8, 20, 1.4, 42, 43, 'WH'),   // traliccio radio
        ell(40, 8, 33.8, 1, 1, 1, light(fr & 2))];
    },
    riparazioni: (fr) => {
      const s = [0, 3, 6, 3][fr & 3], bx = 21 + s;
      const deck = (p, n) => {
        if (p[0] < 6.5 || p[0] > 45.5 || p[1] < 8.5 || p[1] > 41.5) return hz(p, n);
        const dx = p[0] - 26, dy = p[1] - 25, r = Math.hypot(dx, dy);
        if (r > 10 && r < 11.3) return 'Y';
        if ((Math.abs(dx) < 1.2 && Math.abs(dy) < 6) || (Math.abs(dy) < 1.2 && Math.abs(dx) < 6)) return 'WH';
        return (md(p[0], 6) === 0 || md(p[1], 6) === 0) ? 'CDD' : 'CD';
      };
      const post = (x, y) => box(x, y, 2.4, x + 3, y + 3, 21, (p, n) => p[2] < 6 ? hz(p, n) : n[1] > 0.6 ? 'Y' : 'YD');
      const sw = (p, n) => {
        if (p[2] >= 13) return n[1] > 0.6 ? 'T' : 'TD';
        if (n[1] > 0.6) return ((Math.abs(p[0] - 60) < 1.3 && p[2] > 3.5 && p[2] < 11.5) || (Math.abs(p[2] - 7.5) < 1.3 && p[0] > 56 && p[0] < 64)) ? 'WH' : p[2] < 2.2 ? 'MDD' : 'M';
        return (p[1] > 19 && p[1] < 33 && p[2] < 10.5) ? ((p[1] > 20 && p[1] < 32 && p[2] < 9.5) ? slats(p) : 'Y') : p[2] < 2.2 ? 'MDD' : 'MD';
      };
      return [pad(72, 48),
        box(4, 6, 1, 48, 44, 2.4, F(deck, 'MDD', 'MDD')),
        post(6, 7), post(43, 7), post(6, 40), post(43, 40),
        box(6, 7.4, 19, 46, 9.6, 21.5, F('Y', 'Y', 'YD')), box(6, 40.4, 19, 46, 42.6, 21.5, F('Y', 'Y', 'YD')),
        box(bx, 7, 21.5, bx + 4, 43, 23.2, F('YD', 'Y', 'YD')), box(bx - 0.6, 22, 19.4, bx + 4.6, 28, 21.5, 'MD'),      // carroponte
        box(bx + 1.7, 24.7, 11, bx + 2.3, 25.3, 19.4, 'MDD'), box(bx + 1, 24, 9, bx + 3, 26, 11, 'Y'),
        ell(7.5, 43.2, 20, 0.9, 0.5, 0.9, 'LT'), ell(44.5, 43.2, 20, 0.9, 0.5, 0.9, 'LT'),
        box(50, 9, 1, 70, 43, 15, F(roofP('T'), sw, sw)), skyl(53, 22, 67, 26, 15), ...acu(54, 12, 15), ...vent(65, 34, 15),
        ell(60, 39, 15.8, 1.2, 1.2, 1.2, light(fr & 2, 'GRN', 'OD')),
        cyl('z', 53, 45.5, 1.2, 1, 4.2, 'OR'), cyl('z', 56, 45.5, 1.2, 1, 4.2, 'OR'), box(60, 44, 1, 66, 47, 3.6, F('WD', 'WD', 'WDD'))];
    },
    tecnologico: (fr) => {
      const w = wall('ML', 'M', 8.6, 3.6, 6.6, 5, 4, 'GL');
      const bw = (p, n) => (n[1] > 0.6 && p[0] > 30 && p[0] < 38 && p[2] < 7.4) ? ((p[0] > 31 && p[0] < 37 && p[2] < 6.6) ? (Math.abs(p[0] - 34) < 0.3 ? 'MD' : 'GLD') : 'MD') : w(p, n);
      const w2 = (p, n) => { const so = n[1] > 0.6; return (p[2] >= 12 && p[2] < 15) ? (md(so ? p[0] : p[1], 5) < 4 ? 'GL' : 'M') : p[2] >= 15.8 ? 'CY' : so ? 'ML' : 'M'; };
      const tw = (p, n) => { const so = n[1] > 0.6; return p[2] > 24 ? (so ? 'T' : 'TD') : (md(p[2], 4) === 0 || md(so ? p[0] : p[1], 4) === 0) ? 'MD' : 'GL'; };
      const geo = (p) => { const dx = p[0] - 15.5, dy = p[1] - 33, dz = p[2] - 10; return (md(Math.atan2(dy, dx) * 57.3 + 360, 30) < 3 || md(Math.atan2(dz, Math.hypot(dx, dy)) * 57.3, 22) < 2.5) ? 'ML' : 'GL'; };
      return [pad(48, 48),
        box(3, 22, 1, 45, 45, 10, F(roofP('M'), bw, bw)), box(29, 45, 7.4, 39, 47.4, 8.2, F('T', 'TD', 'TD')),
        box(27, 24, 10, 43, 39, 17, F('M', w2, w2)), box(26.4, 23.4, 17, 43.6, 39.6, 18, F('T', 'TD', 'TD')),
        cyl('z', 15.5, 33, 11.6, 10, 11, 'MD'), ell(15.5, 33, 10.6, 11, 10.6, 11, geo),                               // cupola a spicchi
        box(30, 6, 1, 42, 20, 27, F('TD', tw, tw)), box(29.4, 5.4, 27, 42.6, 20.6, 28, 'TD'),                          // torre
        ...mast(33, 9, 28, 38, fr & 2), cyl('z', 38, 16, 0.4, 28, 30, 'MD'), ell(38, 16, 30.5, 2.4, 2.4, 0.8, 'CL'),
        ...tank(11, 12, 4.5, 13), ...acu(38, 40.4, 10, 5, 3.6), ...vent(30, 42.5, 10, 1.6), ...vent(34, 42.5, 10, 1.6)];
    },
    eliporto: (fr) => {
      const tw = (p, n) => { const so = n[1] > 0.6; return p[2] < 2.2 ? 'MDD' : (so && p[0] > 41.5 && p[0] < 44.5 && p[2] < 7) ? 'MDD' : (p[2] > 9 && p[2] < 20 && md(p[2] - 9, 5.5) < 2.5 && md(so ? p[0] : p[1], 3) > 0) ? 'GL' : so ? 'T' : 'TD'; };
      const gls = (p, n) => md(n[1] > 0.6 ? p[0] : p[1] + 1, 3) === 0 ? 'MD' : 'GL';
      return [pad(48, 48),
        cyl('z', 21, 27, 17, 1, 2.2, (p, n) => {
          if (n[2] < 0.6) return 'CDD';
          const dx = p[0] - 21, dy = p[1] - 27, r = Math.hypot(dx, dy);
          if (r > 15.6) return md(Math.atan2(dy, dx) * 57.3 + 371, 45) < 8 ? 'GRN' : 'Y';
          if (r > 11 && r < 12.2) return 'WH';
          return ((Math.abs(dx + 4) < 1.3 || Math.abs(dx - 4) < 1.3) && Math.abs(dy) < 6.5) || (Math.abs(dy) < 1.2 && Math.abs(dx) < 4) ? 'WH' : 'CDD';
        }),
        box(39, 3, 1, 47, 13, 22, F('TD', tw, tw)), box(38.2, 2.2, 22, 47.8, 13.8, 26, F('TD', gls, gls)), box(37.6, 1.6, 26, 48, 14.4, 27.3, F('T', 'TD', 'TD')),   // torre di controllo
        ...mast(40, 4, 27.3, 34, fr & 2), cyl('z', 44.5, 10, 0.4, 27.3, 29.4, 'MD'), ell(44.5, 10, 29.8, 2.4, 2.4, 0.8, 'CL'),
        cyl('y', 43.5, 4.2, 2.6, 17, 27, (p) => (p[1] > 21 && p[1] < 23) ? 'T' : 'CL'), box(41.5, 18.5, 1, 45.5, 20, 2.8, 'MD'), box(41.5, 24, 1, 45.5, 25.5, 2.8, 'MD'),   // carburante
        cyl('y', 43.5, 2, 0.6, 27, 31, 'MD'),
        box(40, 31, 1, 47, 38, 5.5, F('MD', (p) => p[2] > 4.3 ? 'T' : md(p[0], 2) ? 'M' : 'MD', 'MD')),
        cyl('z', 44, 44, 0.35, 1, 12, 'MD'), cone('x', 44, 11.2, 1.2, 0.5, 44.2, 47.8, (p) => md(p[0] - 44.2, 1.8) < 0.9 ? 'OR' : 'WH')];   // manica a vento
    },
    aeroporto: (fr) => {
      const run = (p, n, f) => {
        if (Math.abs(p[1] - 32.3) < 0.7 || Math.abs(p[1] - 45.7) < 0.7) return md(p[0], 12) < 1.4 ? (((Math.floor(p[0] / 12) + f) & 1) ? 'GO' : 'YD') : 'WH';
        if (p[0] > 3 && p[0] < 9 && p[1] > 34 && p[1] < 44) return md(p[1] - 34, 2.5) < 1.4 ? 'WH' : 'CDD';
        return (Math.abs(p[1] - 39) < 0.7 && p[0] > 12 && md(p[0], 8) < 5) ? 'WH' : 'CDD';
      };
      const hang = (p, n) => {
        if (n[1] > 0.6) { const dx = Math.abs(p[0] - 21);
          if (Math.hypot(dx, p[2] - 1) > 12.1) return 'T';
          if (dx < 9.5 && p[2] < 10.8) return (dx < 8.5 && p[2] < 9.6) ? (md(p[0], 3) === 0 ? 'MDD' : 'MD') : hazard(p);
          return (p[2] > 11.4 && p[2] < 12.8 && md(p[0], 3) > 0) ? 'LT' : 'M'; }
        return Math.abs(p[0] - 21) < 1.5 ? 'T' : md(p[1] - 4, 5) === 0 ? 'MD' : 'ML';
      };
      const tw = (p, n) => { const so = n[1] > 0.6; return p[2] < 2.2 ? 'MDD' : (p[2] > 6 && p[2] < 21 && md(p[2] - 6, 5) < 2.4 && md(so ? p[0] : p[1], 3) > 0) ? 'GL' : so ? 'M' : 'MD'; };
      const gls = (p, n) => md(n[1] > 0.6 ? p[0] : p[1], 3) === 0 ? 'MD' : 'GL';
      const tm = wall('ML', 'M', 6.8, 3, 5.6, 4, 3, 'GL');
      return [pad(72, 48),
        box(0, 31, 0, 72, 47, 1.8, F(run, 'MDD', 'MDD')),                                                     // pista
        cyl('y', 21, 1, 13.5, 4, 29, hang),                                                                   // aviorimessa
        box(37, 9, 1, 53, 22, 8, F(roofP('M'), tm, tm)), skyl(39, 13, 51, 16, 8), ...acu(40, 17.6, 8, 5, 3.4),
        box(53, 6, 1, 62, 15, 23, F('MD', tw, tw)), box(51.6, 4.6, 23, 63.4, 16.4, 27.4, F('TD', gls, gls)), box(51, 4, 27.4, 64, 17, 28.7, F('T', 'TD', 'TD')),   // torre di controllo
        ...mast(61, 7, 28.7, 36, fr & 2), cyl('z', 55.5, 12, 0.5, 28.7, 31, 'MD'), box(51.8, 11.5, 31, 59.2, 12.5, 32.6, F('ML', 'CL', 'MD')),
        ...tank(67.5, 8, 3.6, 9),
        cyl('z', 67.5, 24, 1, 1, 5, 'MD'), ell(67.5, 24, 5.6, 1.2, 1.2, 1.2, light(fr & 1, 'GRN', 'OD')),
        cyl('z', 45, 27, 0.35, 1, 11, 'MD'), cone('x', 27, 10.2, 1.2, 0.5, 45.2, 49, (p) => md(p[0] - 45.2, 1.8) < 0.9 ? 'OR' : 'WH')];
    },
    cantiereNavale: (fr) => {
      const s = (fr & 3) * 6;
      const quay = (p, n) => {
        if (n[2] > 0.6) return (p[0] > 10.8 && p[1] > 10.8 && p[1] < 61.2) ? 'Y' : (md(p[0], 12) === 0 || md(p[1], 12) === 0) ? 'CD' : 'C';
        if (p[2] > 2.2) return 'CD';
        if (n[1] > 0.6 && p[1] < 20 && Math.hypot(md(p[0], 10) - 5, p[2] - 1.2) < 1.3) return 'TR';      // parabordi
        return md(n[1] > 0.6 ? p[0] : p[1], 4) < 1 ? 'WDD' : 'MDD';
      };
      const ow = wall('ML', 'M', 12.2, 6.5, 10, 4, 2, 'GL'), shw = wall('M', 'MD', 8.6, 5, 7.4, 4, 2);
      const lat = lattice('Y', 'YD', 2.5);
      return [box(0, 0, 0, 72, 12, 3, quay), box(0, 12, 0, 12, 60, 3, quay), box(0, 60, 0, 72, 72, 3, quay),
        cyl('z', 30, 10, 1, 3, 4.8, 'MDD'), cyl('z', 62, 10, 1, 3, 4.8, 'MDD'), cyl('z', 30, 62, 1, 3, 4.8, 'MDD'), cyl('z', 62, 62, 1, 3, 4.8, 'MDD'),   // bitte
        box(2, 1, 3, 26, 10, 14, F(roofP('T'), ow, ow)), ...acu(5, 3, 14), ...mast(22, 4, 14, 23, fr & 2),
        box(52, 2.5, 3, 59, 9.5, 4.6, 'CD'), box(53.5, 4, 4.6, 57.5, 8, 27, lat),                                    // gru a torre sulla banchina nord: il braccio corre lungo la banchina, fuori dal bacino
        box(53, 3.5, 27, 58, 8.5, 30.4, F('TD', 'GL', 'GL')), box(36, 5.2, 30.4, 70, 6.8, 32, (p) => md(p[0], 4) === 0 ? 'YD' : 'Y'), box(56, 4.4, 32, 62, 7.6, 34.2, 'MDD'), ell(55.5, 6, 31, 1, 1, 1, light(!(fr & 2))),
        box(38.7 + s * 0.5, 5.7, 19, 39.3 + s * 0.5, 6.3, 30.4, 'MDD'), box(38 + s * 0.5, 5, 17, 40 + s * 0.5, 7, 19, 'Y'),
        box(3, 34, 3, 9, 40, 5.5, 'CD'), cyl('z', 6, 37, 1.6, 5.5, 23, (p) => md(p[2], 4) < 2 ? 'Y' : 'YD'),          // gru a braccio
        box(3.4, 34.4, 23, 8.6, 39.6, 26.6, F('TD', 'GL', 'GL')), box(5.2, 37, 26.6, 6.8, 58, 28.2, (p) => md(p[1], 4) === 0 ? 'YD' : 'Y'), box(4.5, 31.5, 26.6, 7.5, 36, 29, 'MDD'),   // braccio lungo la banchina ovest
        box(5.7, 55.7, 16, 6.3, 56.3, 26.6, 'MDD'), box(5, 55, 14, 7, 57, 16, 'Y'),
        box(2, 44, 3, 10, 49, 6.6, (p) => md(p[0], 2) ? 'T' : 'TD'), box(2, 50, 3, 10, 55, 6.6, (p) => md(p[0], 2) ? 'O' : 'OD'), box(2.4, 46, 6.6, 10, 51.5, 10.2, (p) => md(p[0], 2) ? 'Y' : 'YD'),
        box(14, 62, 3, 34, 70, 10, F(roofP('M'), shw, shw)), ...vent(19, 66, 10, 1.6), ...vent(29, 66, 10, 1.6)];
    },
    portale: (fr) => {
      const gl = [0.5, 0.75, 1, 0.75][fr & 3];
      const ring = (p, n, f) => {
        const dx = p[0] - 24, dz = p[2] - 23, r = Math.hypot(dx, dz), a = md(Math.atan2(dz, dx) * 57.3 + 360, 30);
        if (n[1] < 0.6 && n[1] > -0.6) return a < 4 ? 'MDD' : 'ML';
        if (r < 12.5) { const k = gl * (0.6 + 0.4 * Math.sin(r * 0.9 - Math.atan2(dz, dx) * 2 - f * 1.57)); return [Math.round(60 + 140 * k), Math.round(150 + 100 * k), 255, 1]; }
        if (r < 13.6) return 'MDD';
        if (r > 16.4) return 'TD';
        return a < 4 ? 'MDD' : (a > 12 && a < 18 && r > 14.5 && r < 15.6) ? 'CY' : 'T';
      };
      const pyl = (x) => [box(x, 31, 1, x + 6, 39, 18, F('MD', (p) => p[2] > 15.5 ? 'T' : (p[2] > 5 && p[2] < 13 && Math.abs(p[0] - x - 3) < 0.7) ? 'CY' : 'M', 'MD')), box(x + 1, 32, 18, x + 5, 38, 19, light(fr & 2, 'CY', 'GL'))];
      const coil = (x) => [cyl('z', x, 19, 3, 1, 15, (p) => md(p[2], 3) < 1 ? 'MDD' : 'OR'), ell(x, 19, 15, 3, 3, 1.6, 'ML')];
      return [pad(48, 48),
        box(3, 26, 1, 45, 45, 4, F(panels('M', 7), 'MD', 'MDD')), box(7, 29, 4, 41, 41, 6.5, F('MD', band('M', 5, 5.8, 'T'), 'MDD')),
        box(16, 41, 1, 32, 47, 6.5, F((p) => (p[0] < 17.5 || p[0] > 30.5) ? 'YD' : md(p[1] * 1.5, 2) ? 'MD' : 'M', 'MD', 'MD'), [[0, 5.5 / 6, 1, 6.5 + 5.5 / 6 * 41]]),   // rampa
        cyl('y', 24, 23, 17.5, 32, 37, ring),
        ...pyl(4), ...pyl(38), ...coil(9), ...coil(39),
        box(22.5, 33, 40, 25.5, 36, 41.4, 'MD'), ell(24, 34.5, 42, 1, 1, 1, light(fr & 2))];
    },
    siloMissili: (fr) => {
      const top = (p, n) => {
        if (p[2] < 4.95) return hz(p, n);
        const r = Math.hypot(p[0] - 24, p[1] - 24);
        return (r < 16.6 && r > 15) ? 'Y' : (md(p[0], 8) === 0 || md(p[1], 8) === 0) ? 'CDD' : 'CD';
      };
      const lid = (p) => { const dx = Math.abs(p[0] - 24); return dx < 0.5 ? 'MDD' : Math.hypot(dx, p[1] - 24) > 11.3 ? 'MD' : Math.abs(dx - 6) < 1.2 ? 'T' : md(p[1], 5) === 0 ? 'MD' : 'M'; };
      const sd = (p) => p[2] < 2.2 ? 'CDD' : 'CD';
      return [pad(48, 48),
        box(5, 5, 1, 43, 43, 5, F(top, sd, sd), [[1, 0, 1, 46.5], [-1, 0, 1, -1.5], [0, 1, 1, 46.5], [0, -1, 1, -1.5]]),
        cyl('z', 24, 24, 14, 5, 6.2, F('MD', 'MDD', 'MDD')), cyl('z', 24, 24, 12.6, 6.2, 7, F(lid, 'MD', 'MD')),          // portelli
        box(8.6, 20, 5, 11, 28, 7.6, 'MDD'), box(37, 20, 5, 39.4, 28, 7.6, 'MDD'),
        ell(9, 9, 5.5, 1.1, 1.1, 1.1, light(fr & 2)), ell(39, 39, 5.5, 1.1, 1.1, 1.1, light(fr & 2)), ell(39, 9, 5.5, 1.1, 1.1, 1.1, light(!(fr & 2))), ell(9, 39, 5.5, 1.1, 1.1, 1.1, light(!(fr & 2))),
        box(31, 7, 5, 37, 10.5, 8, F('MD', (p) => md(p[2] * 2, 2) ? 'MDD' : 'M', 'MD')), ...vent(14, 9, 5, 3)];
    },
    stasi: (fr) => {
      const gl = [0.5, 0.75, 1, 0.75][fr & 3];
      const tf = (p) => (p[2] >= 12 && p[2] < 14) ? 'T' : (md(p[2], 4) === 0 || md(Math.atan2(p[1] - 24, p[0] - 24) * 57.3 + 382, 45) < 3) ? 'MDD' : 'M';
      const fin = F('TD', 'T', 'TD');
      return [pad(48, 48),
        box(6, 6, 1, 42, 42, 4.5, F((p) => { const r = Math.hypot(p[0] - 24, p[1] - 24); return (r > 15 && r < 16.5) ? 'T' : (md(p[0], 6) === 0 || md(p[1], 6) === 0) ? 'MDD' : 'MD'; }, 'M', 'MD'), [[1, 1, 0, 74], [-1, 1, 0, 26], [1, -1, 0, 26], [-1, -1, 0, -22]]),
        cone('z', 24, 24, 12, 7, 4.5, 24, F('MD', tf, tf)), cyl('z', 24, 24, 8.6, 24, 25.5, F('T', 'T', 'T')),
        cone('z', 24, 24, 6.5, 4, 25.5, 33, (p) => md(p[2] - 25.5, 2.5) < 0.8 ? 'MD' : 'ML'), cone('z', 24, 24, 4, 6.5, 33, 35.5, 'MDD'),
        ell(24, 24, 39.5, 5, 5, 5, [255, Math.round(70 + 90 * gl), 40, 1]),
        box(17.6, 23.3, 34, 18.8, 24.7, 41, 'ML'), box(29.2, 23.3, 34, 30.4, 24.7, 41, 'ML'), box(23.3, 17.6, 34, 24.7, 18.8, 41, 'ML'), box(23.3, 29.2, 34, 24.7, 30.4, 41, 'ML'),
        box(31, 22.5, 4.5, 41, 25.5, 20, fin, [[1.6, 0, 1, 20 + 1.6 * 31]]), box(7, 22.5, 4.5, 17, 25.5, 20, fin, [[-1.6, 0, 1, 20 - 1.6 * 17]]),
        box(22.5, 31, 4.5, 25.5, 41, 20, fin, [[0, 1.6, 1, 20 + 1.6 * 31]]), box(22.5, 7, 4.5, 25.5, 17, 20, fin, [[0, -1.6, 1, 20 - 1.6 * 17]])];
    },
    pozzo: (fr) => {
      const nod = [0, 2, 4, 2][fr & 3], k = 30 / 7, t = nod - 2, sl = t / 10.5, wv = fr & 1;
      const lat = truss('ML', 'MDD');
      const shw = wall('M', 'MD', 6.8, 3.6, 5.6, 4, 2);
      return [pad(48, 48),
        box(4, 4, 1, 22, 22, 2.8, F('MD', hazard, 'MDD')),
        box(5, 5, 1, 21, 21, 31, lat, [[k, 0, 1, 31 + k * 13], [-k, 0, 1, 31 - k * 13], [0, k, 1, 31 + k * 13], [0, -k, 1, 31 - k * 13]]),   // torre di trivellazione
        box(9.6, 9.6, 30, 16.4, 16.4, 31, 'Y'), box(11.2, 11.2, 31, 14.8, 14.8, 32.6, 'MD'), ...mast(13, 13, 32.6, 36, fr & 2),
        box(29, 9.2, 1, 34, 12.8, 11.5, F('MD', 'M', 'MD'), [[6, 0, 1, 11.5 + 6 * 32.3], [-6, 0, 1, 11.5 - 6 * 30.7]]),          // pompa a bilanciere
        box(23, 9.6, 5, 43, 11.4, 19, 'Y', [[-sl, 0, 1, 12.9 - sl * 31.5], [sl, 0, -1, -(11.1 - sl * 31.5)]]),
        box(41, 8.8, 7.5 + t, 45, 12.2, 15.5 + t, F('YD', 'Y', 'YD'), [[1, 0, -0.5, 45 - 0.5 * (9.5 + t)]]), box(43.7, 10.2, 1, 44.3, 10.8, 8 + t, 'ML'),
        cyl('z', 44, 10.5, 1.4, 1, 4, 'Y'), cyl('y', 24.5, 9.5 - t * 0.9, 2.3, 8.8, 12.2, 'MDD'), box(25, 13.5, 1, 30, 17, 4.6, F('MD', 'O', 'OD')),
        ...tank(36, 35, 7, 12),
        cyl('y', 40, 2.6, 0.8, 12, 29.6, 'ML'), cyl('x', 12, 2.6, 0.8, 40, 44, 'ML'), cyl('y', 40, 2.6, 1.3, 20, 21, 'MD'),
        box(5, 27, 1, 17, 36, 8, F(roofP('M'), shw, shw)),
        cyl('z', 7, 41, 1.3, 1, 4.4, 'OR'), cyl('z', 10, 41.6, 1.3, 1, 4.4, 'OR'), cyl('z', 8.6, 44, 1.3, 1, 4.4, 'O'),
        cyl('x', 41, 1.8, 0.8, 14, 26, 'ML'), cyl('x', 42.7, 1.8, 0.8, 14, 26, 'ML'), cyl('x', 41.85, 3.2, 0.8, 14, 26, 'ML'),
        cyl('z', 44, 3, 0.4, 1, 19, 'MD'), box(44.4, 2.7, 14 + wv, 48, 3.3, 18.4 + wv, F('TL', 'T', 'TD'))];
    },
    muro: (fr, mask) => {
      const blk = (p, n) => n[2] > 0.6 ? 'C' : p[2] < 1.5 ? 'CDD' : (p[2] >= 8.6 && p[2] < 9.8) ? 'TD' : md(p[2], 4) === 0 ? 'CD' : 'C';
      const cap = F((p) => (md(p[0], 8) === 4 || md(p[1], 8) === 4) ? 'CD' : 'C', 'CL', 'CD');
      const l = [box(4, 4, 0, 20, 20, 11, blk), box(3.2, 3.2, 11, 20.8, 20.8, 12.6, cap), box(8, 8, 12.6, 16, 16, 13.8, F('CD', 'C', 'CD'))];
      if (mask & 1) l.push(box(4, 0, 0, 20, 4, 11, blk), box(3.2, 0, 11, 20.8, 3.2, 12.6, cap)); if (mask & 2) l.push(box(20, 4, 0, 24, 20, 11, blk), box(20.8, 3.2, 11, 24, 20.8, 12.6, cap));
      if (mask & 4) l.push(box(4, 20, 0, 20, 24, 11, blk), box(3.2, 20.8, 11, 20.8, 24, 12.6, cap)); if (mask & 8) l.push(box(0, 4, 0, 4, 20, 11, blk), box(0, 3.2, 11, 3.2, 20.8, 12.6, cap));
      return l;
    },
    bunker: () => {
      const col = (p, n) => {
        if (n[2] > 0.9) return (md(p[0], 6) === 0 || md(p[1], 6) === 0) ? 'CDD' : 'CD';
        if (n[2] > 0.5) return 'C';
        const slit = p[2] > 4.4 && p[2] < 5.8 && (n[1] > 0.9 ? Math.abs(p[0] - 12) < 3 : n[0] > 0.9 ? Math.abs(p[1] - 12) < 3 : false);
        return slit ? 'MDD' : p[2] < 1.2 ? 'CDD' : (p[2] > 3.6 && p[2] < 6.6 && (n[1] > 0.9 ? Math.abs(p[0] - 12) < 3.8 : n[0] > 0.9 ? Math.abs(p[1] - 12) < 3.8 : false)) ? 'CD' : 'C';
      };
      return [box(2, 2, 0, 22, 22, 9, col, [[1, 1, 0, 38.5], [-1, -1, 0, -9.5], [1, -1, 0, 14.5], [-1, 1, 0, 14.5], [1, 0, 1.6, 33.6], [0, 1, 1.6, 33.6], [-1, 0, 1.6, 9.6], [0, -1, 1.6, 9.6], [1, 1, 2.2, 54.4]]),
        cyl('z', 11, 11, 3, 9, 9.8, F('T', 'TD', 'TD')), ell(11, 11, 9.9, 1.2, 1.2, 0.6, 'TD'), cyl('z', 15.5, 7.5, 0.4, 9, 12.5, 'MDD'),
        ell(4.6, 20.6, 1.2, 2.6, 1.7, 1.4, 'BRL'), ell(8.4, 22.3, 1.2, 2.6, 1.5, 1.4, 'BRL'), ell(6.4, 21.6, 3.2, 2.4, 1.5, 1.2, 'BR')];
    },
    torretta: () => { const lo = (p) => p[2] < 1.2 ? 'CDD' : 'C', up = (p) => (p[2] >= 5 && p[2] < 6.2) ? 'TD' : 'C';
      return [box(1.5, 1.5, 0, 22.5, 22.5, 3.2, F('CD', lo, lo), [[1, 1, 0, 40], [-1, 1, 0, 16], [1, -1, 0, 16], [-1, -1, 0, -8]]),
        box(4, 4, 3.2, 20, 20, 7, F('C', up, up), [[1, 1, 0, 36.5], [-1, 1, 0, 12.5], [1, -1, 0, 12.5], [-1, -1, 0, -11.5]]),
        cyl('z', 12, 12, 6.6, 7, 7.4, 'MDD'), box(17, 19.4, 3.2, 20.4, 21.6, 5, 'O')]; },
    batteriaAA: () => { const hzr = (p) => p[2] < 1 ? 'CDD' : md(Math.atan2(p[1] - 12, p[0] - 12) * 57.3 + p[2] * 8 + 720, 30) < 15 ? 'Y' : 'MDD';
      return [cyl('z', 12, 12, 10.5, 0, 3, F('CD', hzr, hzr)), cyl('z', 12, 12, 8.2, 3, 7, F('C', band('C', 5, 6.2, 'TD'), band('C', 5, 6.2, 'TD'))),
        cyl('z', 12, 12, 6, 7, 7.4, 'MDD'), box(1.6, 17.6, 0, 6, 22, 3.6, F('O', 'O', 'OD')), box(2.2, 18.2, 3.6, 5.4, 21.4, 5.6, F('OD', 'O', 'OD'))]; },
    disturbo: (fr) => {
      const cab = (p, n) => { const so = n[1] > 0.6; return p[2] >= 5.2 ? (so ? 'T' : 'TD') : (so && p[0] > 5 && p[0] < 9 && p[2] < 4.6) ? 'MDD' : (so && p[0] > 12 && p[0] < 19 && p[2] > 2 && p[2] < 4) ? 'LT' : (!so && md(p[2] * 2, 2) && p[1] > 14 && p[1] < 20 && p[2] > 1.6 && p[2] < 4.4) ? 'MDD' : so ? 'C' : 'CD'; };
      const pan = (p) => (md(p[0] - 3.5, 2.8) < 0.5 || md(p[2] - 25.5, 2.75) < 0.5) ? 'TDD' : 'T';
      return [box(2, 11, 0, 22, 23, 6.5, F('CD', cab, cab)), box(1.5, 10.5, 6.5, 22.5, 23.5, 7.3, F('CD', 'MD', 'MDD')),
        cone('z', 12, 15, 2.2, 1.1, 7.3, 27, lattice('ML', 'MD', 1.8)), cyl('z', 12, 15, 3, 7.3, 8.3, 'MD'),
        ell(18.5, 20, 8, 2.2, 2.2, 0.8, 'CL'),
        ...rotz([box(3.5, 14.4, 25.5, 20.5, 15.6, 31, pan), cyl('z', 4, 15, 1.2, 24.6, 32, 'MDD'), cyl('z', 20, 15, 1.2, 24.6, 32, 'MDD')], 12, 15, fr * Math.PI / 4 + 0.4),
        cyl('z', 12, 15, 0.6, 27, 32.4, 'MD'), ell(12, 15, 33, 1.4, 1.4, 1.4, light(fr & 2, 'CY', 'GL'))];
    },
    torreFiamme: () => {
      const tk = (p) => (p[2] >= 12 && p[2] < 13.4) ? 'MDD' : 'OR';
      const tnk = (x) => [cyl('z', x, 6.5, 2.8, 4, 16.5, F('OR', tk, tk)), ell(x, 6.5, 16.5, 2.8, 2.8, 1.6, 'OR'), cyl('z', x, 6.5, 0.7, 17.6, 18.8, 'MD')];
      return [box(3, 3, 0, 21, 22, 4, F('CD', hazard, (p) => p[2] < 1.2 ? 'CDD' : 'C')),
        box(5, 9.5, 4, 19, 21, 12, F('MD', (p) => p[2] < 6 ? 'T' : 'M', (p) => p[2] < 6 ? 'TD' : 'MDD'), [[0, 1, 1.2, 30.6], [1, 0, 2.5, 46], [-1, 0, 2.5, 22]]),   // casamatta
        cyl('y', 12, 8, 1.6, 18, 22.6, 'MDD'), cone('y', 12, 8, 1.6, 2.3, 22.6, 23.4, 'MD'), ell(12, 23.3, 8, 1, 0.5, 1, 'GLOW'),                              // lancia
        ...tnk(7), ...tnk(17),
        cyl('x', 7.6, 14.5, 0.6, 7, 17, 'ML'), cyl('z', 12, 10.4, 0.7, 11.5, 14.5, 'ML'), cyl('y', 12, 14.5, 0.6, 7.6, 10.4, 'ML')];
    },
    torreArco: (fr) => {
      const on = fr & 2, f = (fr & 1) ? -1 : 1, arc = on ? [215, 245, 255, 1] : [110, 190, 255, 1];
      const pf = (p) => md(p[2] - 4, 5) < 1.6 ? 'CL' : 'MD';
      const bf = (p, n) => p[2] >= 2.8 ? (n[1] > 0.6 ? 'T' : 'TD') : p[2] < 1 ? 'MDD' : 'MD';
      // tratto di scarica tra due punti (x0, z0) e (x1, z1)
      const seg = (x0, z0, x1, z1) => { const s = (z1 - z0) / (x1 - x0); return box(x0, 11.55, Math.min(z0, z1) - 0.6, x1, 12.45, Math.max(z0, z1) + 0.6, arc, [[-s, 0, 1, z0 - s * x0 + 0.45], [s, 0, -1, -(z0 - s * x0 - 0.45)]]); };
      return [box(2, 3, 0, 22, 21, 4, F('MDD', bf, bf)),
        box(8, 7, 4, 16, 17, 9, F('MD', (p) => (p[2] > 5.6 && p[2] < 7.2 && md(p[0], 2)) ? 'CY' : 'M', 'MDD')), cyl('x', 12, 6.2, 1, 5.5, 18.5, 'MDD'),   // condensatore
        cyl('z', 5.5, 12, 3.1, 4, 5.2, 'T'), cyl('z', 18.5, 12, 3.1, 4, 5.2, 'T'),
        cone('z', 5.5, 12, 2.5, 1.2, 5.2, 29, pf), cone('z', 18.5, 12, 2.5, 1.2, 5.2, 29, pf),                                                     // elettrodi
        ell(5.5, 12, 30.4, 2.1, 2.1, 2.1, 'ML'), ell(18.5, 12, 30.4, 2.1, 2.1, 2.1, 'ML'),
        seg(7.4, 30.4, 10.4, 30.4 + 2.2 * f), seg(10.4, 30.4 + 2.2 * f, 13.6, 30.4 - 1.8 * f), seg(13.6, 30.4 - 1.8 * f, 16.6, 30.4)];
    },
    sam: () => {
      const top = (p, n) => (p[0] < 2.8 || p[0] > 45.2 || p[1] < 2.8 || p[1] > 21.2) ? hz(p, n) : (md(p[0], 8) === 0) ? 'CDD' : 'CD';
      const sd = (p) => p[2] < 1 ? 'CDD' : 'C';
      return [box(1, 1, 0, 47, 23, 3, F(top, sd, sd)), cyl('z', 24, 12, 8, 3, 5, F('CD', 'C', 'C')), cyl('z', 24, 12, 5, 5, 5.3, 'MDD'),
        box(37.5, 4, 3, 45, 13, 8, F('TD', (p) => (p[2] > 5 && p[2] < 6.8 && p[0] > 39 && p[0] < 43.5) ? 'LT' : 'T', 'TD')), cyl('z', 43, 6, 0.3, 8, 13, 'MDD'), ell(40, 9, 8.4, 2, 2, 0.7, 'CL'),   // cabina di tiro
        box(3, 4.5, 3, 12.5, 19.5, 4, 'MD'),                                                                         // missili di riserva
        cyl('x', 8.5, 5.4, 1.4, 3.5, 10.5, 'WH'), cone('x', 8.5, 5.4, 1.4, 0.2, 10.5, 13, 'R'), cyl('x', 15.5, 5.4, 1.4, 3.5, 10.5, 'WH'), cone('x', 15.5, 5.4, 1.4, 0.2, 10.5, 13, 'R')];
    },
  };
  const SMOKE = { centrale: [[14, 15, 28], [34, 15, 28]], centraleAv: [[10.5, 14, 34], [24, 12, 38], [37.5, 14, 34]], raffineria: [[12, 28, 35]] };
  function building(t, ci, fr = 0, dmg = false, mask = 0) {
    const key = 'B|' + t + '|' + ci + '|' + fr + '|' + (dmg ? 1 : 0) + '|' + mask;
    let c = cache.get(key);
    if (c) return c;
    const d = BUILDINGS[t], D = bdims(d), W = D.W, H = D.H;
    const prims = BM[t] ? BM[t](fr, mask) : [pad(d.w * CELL, d.h * CELL), box(2, 8, 1, d.w * CELL - 2, d.h * CELL - 2, 12, F('M', 'MD', 'MD'))];
    c = render3(prims, W, H, D.ax, D.ay, 0, palOf(ci), fr);
    if (dmg) {
      const x = c.getContext('2d');
      x.save(); x.scale(QC, QC);
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = 'rgba(30,20,10,.25)'; x.fillRect(0, 0, W, H);
      const r = mulberry32(hashStr(t));
      for (let i = 0; i < W * H / 90; i++) { x.fillStyle = r() < 0.7 ? 'rgba(15,10,5,.75)' : 'rgba(60,40,20,.6)'; x.fillRect(Math.floor(r() * W), Math.floor(r() * H), 2 + Math.floor(r() * 3), 1 + Math.floor(r() * 2)); }
      x.globalCompositeOperation = 'source-over';
      x.restore();
    }
    let ac = c; if (QC > 1) { ac = mk(W, H); ac.getContext('2d').drawImage(c, 0, 0, W, H); }
    const A = ac.getContext('2d').getImageData(0, 0, W, H).data;
    c.A = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) c.A[i] = A[i * 4 + 3];
    c.top = 0; while (c.top < H - 1) { let f = false; for (let i = 0; i < W; i++) if (A[(c.top * W + i) * 4 + 3] > 60) { f = true; break; } if (f) break; c.top++; }
    cache.set(key, c);
    return c;
  }
  function bshadow(t, mask = 0) {
    const key = 'BS|' + t + '|' + mask;
    let c = cache.get(key); if (c) return c;
    const d = BUILDINGS[t];
    const D = bdims(d);
    c = shadow3(BM[t] ? BM[t](0, mask) : [box(2, 8, 1, d.w * CELL - 2, d.h * CELL - 2, 12, 'M')], D.W + 70, D.H - HT + 10, D.ax, 8, 0);
    cache.set(key, c); return c;
  }
  const B_FRAMES = { cantiere: 4, radar: 8, officina: 4, raffineria: 4, caserma: 2, riparazioni: 4, tecnologico: 4, aeroporto: 4, cantiereNavale: 4, portale: 4, siloMissili: 4, stasi: 4, pozzo: 4, disturbo: 4, torreArco: 4, eliporto: 1 };
  function rubble(w, h, seed) {
    const key = 'R|' + w + '|' + h + '|' + seed;
    let c = cache.get(key); if (c) return c;
    const cw = w * CELL, ch = h * CELL;
    c = mk(cw, ch); const x = c.getContext('2d'), r = mulberry32(seed);
    // terreno bruciato
    const gr = x.createRadialGradient(cw / 2, ch / 2, 2, cw / 2, ch / 2, Math.max(cw, ch) * 0.6);
    gr.addColorStop(0, 'rgba(20,14,10,.75)'); gr.addColorStop(0.7, 'rgba(30,22,14,.45)'); gr.addColorStop(1, 'rgba(30,22,14,0)');
    x.fillStyle = gr; x.fillRect(0, 0, cw, ch);
    // lastre di cemento rotte
    for (let i = 0; i < w * h * 2; i++) {
      const px = 2 + r() * (cw - 14), py = 2 + r() * (ch - 12), sw = 5 + r() * 8, sh = 4 + r() * 6, v = 120 + r() * 40 | 0;
      x.fillStyle = `rgb(${v - 50},${v - 52},${v - 56})`; x.beginPath(); x.moveTo(px, py + 1); x.lineTo(px + sw, py); x.lineTo(px + sw + 1, py + sh); x.lineTo(px + 1, py + sh + 1); x.fill();
      x.fillStyle = `rgb(${v},${v - 2},${v - 6})`; x.beginPath(); x.moveTo(px, py); x.lineTo(px + sw, py - 1); x.lineTo(px + sw, py + sh - 1); x.lineTo(px, py + sh); x.fill();
      x.fillStyle = `rgba(255,255,255,.18)`; x.fillRect(px | 0, py | 0, sw | 0, 1);
    }
    // calcinacci e travi contorte
    for (let i = 0; i < w * h * 14; i++) {
      const px = r() * cw | 0, py = r() * ch | 0, s = 1 + (r() * 3 | 0), v = 60 + r() * 70 | 0;
      x.fillStyle = 'rgba(0,0,0,.4)'; x.fillRect(px + 1, py + 1, s, s);
      x.fillStyle = `rgb(${v},${v - 4},${v - 10})`; x.fillRect(px, py, s, s);
      if (s > 1) { x.fillStyle = `rgb(${v + 40},${v + 36},${v + 30})`; x.fillRect(px, py, s, 1); }
    }
    x.strokeStyle = '#3a2c24'; x.lineWidth = 1;
    for (let i = 0; i < w * h; i++) { const px = r() * cw, py = r() * ch; x.beginPath(); x.moveTo(px, py); x.lineTo(px + 6 + r() * 6, py + (r() - 0.5) * 6); x.lineTo(px + 8 + r() * 6, py - 3 - r() * 4); x.stroke(); }
    cache.set(key, c); return c;
  }

  /* ---------- icone della barra laterale ---------- */
  function icon(t, ci) {
    const key = 'I|' + t + '|' + ci;
    let c = cache.get(key); if (c) return c;
    c = mk(64, 48); const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 48); gr.addColorStop(0, '#3a4048'); gr.addColorStop(1, '#1d2026');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 48);
    x.fillStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i < 64; i += 8) x.fillRect(i, 0, 1, 48);
    x.imageSmoothingEnabled = REAL; x.imageSmoothingQuality = 'high';
    if (BUILDINGS[t]) {
      // si inquadra solo la parte piena dello sprite (la tela ha margini per l'altezza)
      const s = building(t, ci, 0, false, t === 'muro' ? 10 : 0);
      let x0 = s.lw, y0 = s.lh, x1 = 0, y1 = 0;
      for (let yy = 0; yy < s.lh; yy++) for (let xx = 0; xx < s.lw; xx++) if (s.A[yy * s.lw + xx] > 60) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
      const k = Math.min(60 / (x1 - x0 + 1), 44 / (y1 - y0 + 1), 1.6);
      const ox = 32 - (x0 + x1 + 1) / 2 * k, oy = 25 - (y0 + y1 + 1) / 2 * k;
      x.drawImage(s, Math.round(ox), Math.round(oy), Math.round(s.lw * k), Math.round(s.lh * k));
      if (TM[t]) { const tu = turret(t, ci, 28), d = BUILDINGS[t], c0 = ISO(d.w * CELL / 2, d.h * CELL / 2); x.drawImage(tu, Math.round(ox + (s.ax + c0[0] - tu.ax) * k), Math.round(oy + (s.ay + c0[1] - tu.ay) * k), Math.round(tu.lw * k), Math.round(tu.lh * k)); }
    } else if (UNITS[t].cat === 'inf') {
      const s = inf(t, ci, 6, 'stand'), k = 1.9; x.drawImage(s, Math.round(26 - s.ax * k), Math.round(42 - s.ay * k), Math.round(s.lw * k), Math.round(s.lh * k));
      if (t !== 'cane') { const s2 = inf(t, ci, 2, 'stand'), k2 = 1.5; x.drawImage(s2, Math.round(44 - s2.ax * k2), Math.round(42 - s2.ay * k2), Math.round(s2.lw * k2), Math.round(s2.lh * k2)); }
    } else {
      const s = body(t, ci, 28), k = 2.2 * 24 / s.lw * (s.lw > 30 ? 1.25 : 1);
      const ox = 32 - s.lw * k / 2, oy = 24 - s.lh * k / 2;
      x.drawImage(s, Math.round(ox), Math.round(oy), Math.round(s.lw * k), Math.round(s.lh * k));
      if (TM[t]) { const tu = turret(t, ci, 28, 28); x.drawImage(tu, Math.round(ox + (s.ax - tu.ax) * k), Math.round(oy + (s.ay - tu.ay) * k), Math.round(tu.lw * k), Math.round(tu.lh * k)); }
    }
    cache.set(key, c);
    return c;
  }
  const iconURL = new Map();
  function iconSrc(t, ci) { const k = t + '|' + ci; if (!iconURL.has(k)) { const q0 = QC; QC = Math.min(Q, 2); try { iconURL.set(k, icon(t, ci).toDataURL()); } finally { QC = q0; } } return iconURL.get(k); }

  /* ---------- casse, mine ---------- */
  function crate() {
    let c = cache.get('crate'); if (c) return c;
    c = mk(14, 14); const x = c.getContext('2d');
    x.fillStyle = '#6b4a24'; x.fillRect(1, 2, 12, 11); x.fillStyle = '#a0723a'; x.fillRect(2, 3, 10, 9);
    x.fillStyle = '#6b4a24'; x.fillRect(2, 7, 10, 1); x.fillRect(6, 3, 1, 9); x.fillStyle = '#e8c05a'; x.fillRect(5, 6, 3, 3);
    cache.set('crate', c); return c;
  }
  function mine(ci) {
    const key = 'mine|' + ci; let c = cache.get(key); if (c) return c;
    c = mk(10, 10); const x = c.getContext('2d'), P = palOf(ci);
    x.fillStyle = css(P.MDD); x.beginPath(); x.arc(5, 5, 4, 0, Math.PI * 2); x.fill();
    x.fillStyle = css(P.T); x.fillRect(4, 4, 2, 2);
    cache.set(key, c); return c;
  }

  /* ---------- alberi in 3D (solo nella prova realistica) ---------- */
  function tree(r, v, theme, cols) {
    const key = 'TR|' + r + '|' + v + '|' + theme;
    let c = cache.get(key); if (c) return c;
    const rnd = mulberry32(v * 97 + r * 13 + 5), [a, b, d] = cols.tree.map(c => c.map(x => Math.min(255, x * 1.15 + 6))), tk = cols.trunk, P = [];
    if (theme === 'deserto') {
      const hgt = r * 1.8;
      P.push(cyl('z', 0, 0, 1.5, 0, hgt, a), ell(0, 0, hgt, 1.5, 1.5, 1.5, b));
      const arm = (sx, z0, len) => { P.push(cyl('x', 0, z0, 1, Math.min(0, sx * 4), Math.max(0, sx * 4), a), cyl('z', sx * 4, 0, 1, z0, z0 + len, a), ell(sx * 4, 0, z0 + len, 1, 1, 1, b)); };
      arm(rnd() < 0.5 ? 1 : -1, hgt * 0.4, hgt * 0.35); if (r > 7) arm(rnd() < 0.5 ? 1 : -1, hgt * 0.55, hgt * 0.25);
    } else if (theme === 'inverno') {
      P.push(cyl('z', 0, 0, 1, 0, r * 0.7, tk));
      for (let i = 0; i < 3; i++) { const z0 = r * (0.5 + i * 0.62), rr = r * (0.95 - i * 0.24); P.push(cone('z', 0, 0, rr, 0.3, z0, z0 + r * 0.95, i ? b : d)); P.push(cone('z', -0.4, 0.4, rr * 0.55, 0.2, z0 + r * 0.42, z0 + r * 0.97, [236, 242, 250])); }
    } else {
      const hgt = r * 1.05;
      P.push(cone('z', 0, 0, 1.3, 0.8, 0, hgt + 1, tk));
      const n = 5 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) { const an = rnd() * 6.28, rd = i ? r * 0.42 * rnd() + r * 0.12 : 0, rr = r * (0.5 + rnd() * 0.22); P.push(ell(Math.cos(an) * rd, Math.sin(an) * rd, hgt + r * 0.45 + (rnd() - 0.3) * r * 0.5, rr, rr, rr * 0.82, [a, b, d][Math.floor(rnd() * 3)])); }
    }
    const D = dims(r * 1.1 + 2, r * 2.9 + 3);
    c = render3(P, D.W, D.H, D.ax, D.ay, 0, BASE);
    cache.set(key, c); return c;
  }

  /* ---------- sprite definitivi fuori dal filo del gioco ----------
     Nella grafica realistica uno sprite costa da 20 a 90 ms: prepararlo mentre si gioca fa scattare l'immagine.
     Quindi il gioco disegna subito una versione veloce (densità 1) e chiede quella definitiva a un processo a parte
     (js/sprw.js, che ricarica questo stesso file); quando arriva la sostituisce. Senza processo (pagina aperta da
     file, browser vecchio) si prepara qui, ma solo entro un tempo massimo per fotogramma (tick). */
  const RAW = { body, shadow, bshadow, turret, inf, building, tree };
  const hi = new Map(), asked = new Set(), queue = [];
  let workers = null, budget = 0;
  function startWorkers() {
    workers = [];
    if (Q < 2 || typeof Worker === 'undefined' || typeof document === 'undefined' || typeof OffscreenCanvas === 'undefined' || location.protocol === 'file:') return;
    try {
      const me = [...document.scripts].map(x => x.src).find(u => /\/sprites\.js(\?|$)/.test(u)); if (!me) return;
      const v = (me.split('?')[1] || '');
      const n = (navigator.hardwareConcurrency || 2) > 4 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const w = new Worker(me.replace(/sprites\.js.*$/, 'sprw.js') + '?real=1&q=' + Q + (v ? '&' + v : ''));
        w.busy = false;
        w.onmessage = e => { w.busy = false; accept(e.data); pump(); };
        w.onerror = () => { workers = workers.filter(x => x !== w); try { w.terminate(); } catch (e) { /* niente */ } if (!workers.length) { queue.length = 0; asked.clear(); } };
        workers.push(w);
      }
    } catch (e) { workers = []; }
  }
  // Il processo manda i pixel, non un'immagine già pronta: su alcuni browser le immagini passate tra processi
  // arrivavano vuote e gli oggetti sparivano. Qui si controlla anche che il disegno non sia vuoto: se lo è, si
  // tiene la versione veloce e, al secondo caso, si spegne il processo e si prepara tutto qui (come senza Worker).
  let bad = 0;
  function accept(m) {
    let good = false;
    try {
      if (m.buf && m.w > 0 && m.h > 0) {
        const px = new Uint8ClampedArray(m.buf);
        if (px.length === m.w * m.h * 4) {
          let n = 0; for (let i = 3; i < px.length && n < 8; i += 4) if (px[i] > 8) n++;
          if (n >= 8) {
            const c = mk(m.w, m.h); c.getContext('2d').putImageData(new ImageData(px, m.w, m.h), 0, 0);
            hi.set(m.k, Object.assign(c, m.props)); good = true;
          }
        }
      }
    } catch (e) { good = false; }
    if (!good) { asked.delete(m.k); if (++bad >= 2) stopWorkers(); }
  }
  function stopWorkers() { for (const w of workers || []) { try { w.terminate(); } catch (e) { /* niente */ } } workers = []; queue.length = 0; asked.clear(); }
  function pump() { for (const w of workers) { if (w.busy) continue; const j = queue.pop(); if (!j) return; w.busy = true; w.postMessage(j); } }   // le richieste più recenti per prime
  function lazy(name) {
    const raw = RAW[name];
    if (Q < 2 || typeof document === 'undefined') return raw;
    return function (a0, a1, a2, a3, a4) {
      const k = name + '|' + a0 + '|' + a1 + '|' + (name === 'tree' ? a2 : a2 + '|' + a3 + '|' + a4);
      const h = hi.get(k); if (h) return h;
      if (!workers) startWorkers();
      if (workers.length) {
        if (!asked.has(k)) { asked.add(k); queue.push({ k, name, a: [a0, a1, a2, a3, a4] }); pump(); }
      } else if (budget > 0) {
        const t = performance.now(), c = raw(a0, a1, a2, a3, a4); budget -= performance.now() - t; hi.set(k, c); return c;
      }
      QC = 1; try { return raw(a0, a1, a2, a3, a4); } finally { QC = Q; }
    };
  }
  const L = {}; for (const n in RAW) L[n] = lazy(n);
  function tick(ms) { budget = ms; }
  return { REAL, Q, RAW, tick, clear: () => store.clear(), tree: L.tree, body: L.body, shadow: L.shadow, bshadow: L.bshadow, turret: L.turret, inf: L.inf, building: L.building, hasTurret, B_FRAMES, rubble, icon, iconSrc, crate, mine, palOf, mix, css, ISO, SMOKE, SIZE };
})();
