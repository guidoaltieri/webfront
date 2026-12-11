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
  const LV = norm3([-0.45, 0.55, 0.85]);                  // verso il sole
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
      box(-7.5, -6.6, 3.6, 7.5, 6.6, 4.6, 'TD', [[1, 0, 1, 11.6]]),
      box(-7, -4.2, 1.5, 8, 4.2, 5.8, F('T', 'T', 'TD'), [[1, 0, 1.3, 13], [-1, 0, 1, 12]])],
    carroMedio: fr => [...tracks(18, 4, 7.2, 4.5),
      box(-8.5, -7.6, 4, 8.5, 7.6, 5.2, 'TD', [[1, 0, 1, 13]]),
      box(-8, -5, 1.5, 9, 5, 6.2, F('T', 'T', 'TD'), [[1, 0, 1.2, 15], [-1, 0, 1, 14]]),
      box(-8.6, -3, 5, -7.6, 3, 6.6, 'MDD')],
    carroPesante: fr => [...tracks(20, 4.6, 8.4, 5),
      box(-9.5, -8.8, 4.4, 9.5, 8.8, 5.8, 'TD', [[1, 0, 1, 14.5]]),
      box(-9, -5.8, 1.5, 10, 5.8, 7, F('T', 'T', 'TD'), [[1, 0, 1.2, 17], [-1, 0, 1, 15.5]]),
      ...mirrorY([cyl('x', 3.5, 7.4, 1.1, -8, -3, 'MDD')])],
    colosso: fr => [...tracks(24, 6, 10.4, 6),
      box(-11.5, -10.8, 5.2, 11.5, 10.8, 6.8, 'TD', [[1, 0, 1, 18]]),
      box(-11, -7, 1.5, 12, 7, 8, F('T', 'T', 'TD'), [[1, 0, 1.2, 20.5], [-1, 0, 1, 18.5]]),
      ...mirrorY([box(-10, 6.6, 6, 6, 8.6, 9, 'O')])],
    jeep: fr => [...wheel(-4.5, 3, 5, 2.2, 2.2), ...wheel(4.5, 3, 5, 2.2, 2.2), ...wheel(-4.5, -5, -3, 2.2, 2.2), ...wheel(4.5, -5, -3, 2.2, 2.2),
      box(-7, -3.6, 1.6, 7.5, 3.6, 4.6, F('T', 'T', 'TD'), [[1, 0, 1, 11], [-1, 0, 1, 10.5]]),
      box(1, -3.3, 4.6, 2, 3.3, 6.6, 'GL'), box(-4.5, -3.4, 4.6, -3.5, -2.6, 7.4, 'MDD'), box(-4.5, 2.6, 4.6, -3.5, 3.4, 7.4, 'MDD'), box(-4.5, -3.4, 6.8, -3.5, 3.4, 7.4, 'MDD')],
    blindato: fr => [...wheel(-5, 3.6, 5.6, 2.3, 2.3), ...wheel(0, 3.6, 5.6, 2.3, 2.3), ...wheel(5, 3.6, 5.6, 2.3, 2.3), ...wheel(-5, -5.6, -3.6, 2.3, 2.3), ...wheel(0, -5.6, -3.6, 2.3, 2.3), ...wheel(5, -5.6, -3.6, 2.3, 2.3),
      box(-8.5, -5, 1.8, 8.5, 5, 7.5, F('T', 'T', 'TD'), [[1, 0, 1, 14], [0, 1, 1, 10], [0, -1, 1, 10], [-1, 0, 1.4, 17]]),
      box(-8.7, -2, 2.5, -8, 2, 5.5, 'MDD')],
    artiglieria: fr => [...tracks(15, 3.4, 6.2, 4),
      box(-7.5, -4.3, 1.5, 5, 4.3, 5.5, F('T', 'T', 'TD'), [[1, 0, 1, 9.5]]),
      box(-2, -3.4, 5, 3, 3.4, 8.5, 'TD', [[1, 0, 1.5, 14]]),
      cone('x', 0, 7.4, 1.4, 1.1, 0, 15, 'MD'), cyl('x', 0, 7.4, 1.6, 13.5, 15.5, 'MDD'), cyl('x', 0, 5.6, 0.6, 0, 9, 'MDD')],
    lanciamissili: fr => [...wheel(-6.5, 3.4, 5.2, 2.2, 2.2), ...wheel(-1.5, 3.4, 5.2, 2.2, 2.2), ...wheel(6, 3.4, 5.2, 2.2, 2.2), ...wheel(-6.5, -5.2, -3.4, 2.2, 2.2), ...wheel(-1.5, -5.2, -3.4, 2.2, 2.2), ...wheel(6, -5.2, -3.4, 2.2, 2.2),
      box(-9, -4.4, 2, 4, 4.4, 4.2, 'O'),
      box(4, -4.2, 1.8, 9.5, 4.2, 7.5, glassFront('T'), [[1, 0, 1, 15]]),
      box(-8.5, -3.6, 4.2, 3, 3.6, 5.8, 'MD'),
      ...mirrorY([cyl('x', 1.7, 7.2, 1.4, -8.5, 3, 'WH'), cone('x', 1.7, 7.2, 1.4, 0.2, 3, 6, 'R')])],
    contraerea: fr => [...tracks(15, 3.4, 6.2, 4),
      box(-7, -4.2, 1.5, 7.5, 4.2, 5.6, F('T', 'T', 'TD'), [[1, 0, 1, 11.5]]), box(-7.5, -6.4, 3.6, 7, 6.4, 4.6, 'TD')],
    raccoglitore: fr => [...tracks(20, 5.2, 8.4, 5),
      box(-10, -5.8, 1.5, 4, 5.8, 9.5, F('YD', hazard, 'Y'), [[-1, 0, 1, 18]]),
      box(-9, -4.6, 9.5, 3, 4.6, 10.3, (p) => (Math.floor(p[0]) & 1) ? 'MD' : 'MDD'),
      box(4, -5.4, 1.5, 9.5, 1, 9.5, glassFront('T'), [[1, 0, 1, 16.5]]),
      box(4, 1, 1.5, 9, 5.4, 5.5, 'Y'),
      box(9.2, -6.6, 0.4, 12, 6.6, 3.2, 'MD', [[1, 0, 1, 13.5]]),
      cyl('z', -1, 4, 0.8, 9, 13, 'MDD')],
    mcv: fr => [...wheel(-8, 5, 7.6, 2.6, 2.6), ...wheel(-2, 5, 7.6, 2.6, 2.6), ...wheel(8, 5, 7.6, 2.6, 2.6), ...wheel(-8, -7.6, -5, 2.6, 2.6), ...wheel(-2, -7.6, -5, 2.6, 2.6), ...wheel(8, -7.6, -5, 2.6, 2.6),
      box(5.5, -6.8, 1.8, 12.5, 6.8, 10, glassFront('T'), [[1, 0, 1, 20]]),
      box(-12.5, -6.8, 2.2, 5, 6.8, 10.5, F('T', hazard, hazard)),
      box(-11, -2, 10.5, 3, 2, 12.5, 'Y'), box(-11, -5.5, 10.5, -8, -2.5, 11.5, 'MD'), box(-4, 2.5, 10.5, 0, 5.5, 12, 'ML')],
    posamine: fr => [...tracks(15, 3.4, 6.2, 4),
      box(-7, -4.2, 1.5, 7.5, 4.2, 5.4, F('T', 'T', 'TD'), [[1, 0, 1, 11.5]]),
      box(-7.5, -3.6, 5.4, 0, 3.6, 6.6, 'O'),
      cyl('z', -5.5, -1.6, 1.3, 6.6, 7.6, 'MDD'), cyl('z', -5.5, 1.6, 1.3, 6.6, 7.6, 'MDD'), cyl('z', -2, -1.6, 1.3, 6.6, 7.6, 'MDD'), cyl('z', -2, 1.6, 1.3, 6.6, 7.6, 'MDD'),
      box(4, -3, 5.4, 6, 3, 7.2, 'GL')],
    motovedetta: fr => [box(-10, -4.2, 0, 12.5, 4.2, 3.2, F('C', 'CD', 'CD'), [[0.62, 1, 0, 8.4], [0.62, -1, 0, 8.4]]),
      box(-9.5, -3.4, 3.2, 7, 3.4, 3.6, 'CL', [[0.62, 1, 0, 7.4], [0.62, -1, 0, 7.4]]),
      box(-5, -2.6, 3.6, 1.5, 2.6, 7, F('T', win('T', 5, 6.5, 2, 1), win('T', 5, 6.5, 2, 1)), [[1, 0, 1, 7.6]]),
      cyl('z', -2, 0, 0.4, 7, 11, 'MD'), box(-2.6, -1.8, 10, -1.4, 1.8, 10.6, 'MD')],
    incrociatore: fr => [box(-17, -6.4, 0, 19, 6.4, 4, F('CD', 'CDD', 'CDD'), [[0.55, 1, 0, 15.2], [0.55, -1, 0, 15.2]]),
      box(-16.5, -5.6, 4, 17, 5.6, 4.5, 'C', [[0.55, 1, 0, 14.2], [0.55, -1, 0, 14.2]]),
      box(-6, -3.8, 4.5, 4, 3.8, 9.5, F('CL', win('C', 6.5, 8, 3, 2), 'C')),
      box(-1, -3, 9.5, 3.5, 3, 12.5, F('T', win('CL', 10.5, 12, 2, 1), 'CL')),
      cone('z', -4, 0, 2.2, 1.7, 9.5, 15, F('MDD', band('CD', 13, 14), band('CD', 13, 14))),
      cyl('z', 1, 0, 0.45, 12.5, 19, 'MD'), box(0.4, -2.5, 17, 1.6, 2.5, 17.6, 'MD')],
    sottomarino: fr => [ell(0, 0, 0.6, 13.5, 3.6, 2.4, 'MDD'),
      box(-3, -1.2, 1.5, 2.5, 1.2, 6.2, F('TD', 'MDD', 'MDD'), [[1, 0, 1, 8]]),
      box(-1, -3.4, 4.2, 0.6, 3.4, 4.8, 'MDD'), cyl('z', -1.5, 0, 0.35, 6.2, 8.5, 'MD'),
      box(-13, -3, 0.8, -11.5, 3, 1.4, 'MDD')],
    mezzoSbarco: fr => [box(-12, -6, 0, 12, 6, 3.4, F('CD', 'CDD', 'CDD')),
      box(-11.5, -5.2, 3.4, 9, 5.2, 3.8, 'C'),
      box(9, -5.6, 0, 12.8, 5.6, 5, F('O', 'OD', 'OD'), [[1, 0, 1, 15.5]]),
      box(-11.5, -4.2, 3.8, -7, 4.2, 8.5, F('T', win('CL', 6, 7.5, 2, 1), 'CL')),
      cyl('z', -9, 0, 0.35, 8.5, 12, 'MD')],
    falco: fr => [ell(1, 0, 4.2, 6.5, 3.4, 3.4, 'T'),
      ell(4.3, 0, 4.8, 3, 2.5, 2.4, 'GL'),
      cone('x', 0, 4.8, 0.7, 1.5, -13, -3, 'TD'),
      box(-13.5, -0.45, 4.5, -11, 0.45, 9, 'TD', [[-1, 0, 1.2, 21]]), box(-13, -2.6, 5, -11.5, 2.6, 5.6, 'TD'),
      ...mirrorY([cyl('x', 3.2, 0.6, 0.45, -4.5, 5.5, 'MDD'), box(-2, 2.6, 0.6, -1.4, 3.2, 2.5, 'MDD'), box(2, 2.6, 0.6, 2.6, 3.2, 2.5, 'MDD'),
        box(-1.5, 2.8, 3.4, 1.5, 6, 4, 'MD'), cyl('x', 5.6, 3.3, 0.9, -2.5, 2.5, 'O')]),
      cyl('z', 1, 0, 0.7, 7.4, 9, 'MDD')],
    corvo: fr => [cyl('x', 0, 3.4, 2.1, -10, 5.5, 'T'), cone('x', 0, 3.4, 2.1, 0.2, 5.5, 12.5, 'TD'),
      ell(4, 0, 5, 2.8, 1.3, 1.5, 'GL'),
      box(-6.5, -11.5, 2.6, 3.5, 11.5, 3.6, 'T', [[1, 0.68, 0, 3.8], [1, -0.68, 0, 3.8]]),
      box(-11, -5, 3, -7, 5, 3.7, 'TD', [[1, 0.55, 0, -5.6], [1, -0.55, 0, -5.6]]),
      box(-11, -0.45, 4, -7.5, 0.45, 9.5, 'TD', [[1, 0, 0.6, -2.2]]),
      cyl('x', 0, 3.4, 1.6, -11.2, -10, 'MDD')],
  };
  // torrette (rivolte a est attorno al centro del mezzo); per l'incrociatore rel = angolo rispetto allo scafo
  const TM = {
    carroLeggero: () => [cone('z', -1, 0, 3.9, 3, 5.8, 8.8, F('T', 'TD', 'TD')), cyl('x', 0, 7.3, 0.75, 2, 12, 'MD'), cyl('x', 0, 7.3, 1.05, 11, 12.6, 'MDD')],
    carroMedio: () => [cone('z', -1.5, 0, 4.9, 3.9, 6.2, 9.8, F('T', 'TD', 'TD')), cyl('z', -3, 1.6, 1.2, 9.8, 10.8, 'TD'), cyl('x', 0, 8, 0.9, 3, 14, 'MD'), box(13, -1.4, 6.8, 15, 1.4, 9.2, 'MDD')],
    carroPesante: () => [box(-6.5, -4.8, 7, 3.5, 4.8, 10.6, F('T', 'TD', 'TD'), [[1, 0, 1.2, 15.5], [0, 1, 1, 14], [0, -1, 1, 14]]), ...mirrorY([cyl('x', 1.7, 8.8, 0.85, 2, 14.5, 'MD'), cyl('x', 1.7, 8.8, 1.1, 13.5, 15, 'MDD')]), cyl('z', -4, -2, 1, 10.6, 11.6, 'TD')],
    colosso: () => [box(-8, -6.4, 8, 4.5, 6.4, 13, F('T', 'TD', 'TD'), [[1, 0, 1, 16], [0, 1, 1.3, 22], [0, -1, 1.3, 22]]), ...mirrorY([cyl('x', 2.2, 10.6, 1.15, 3, 18, 'MD'), cyl('x', 2.2, 10.6, 1.45, 16.5, 18.5, 'MDD'), box(-7, 6.4, 9, -2, 8.6, 12, 'O'), cone('x', 7.5, 11, 0.8, 0.2, -2, -0.5, 'R')])],
    jeep: () => [cyl('z', -2.5, 0, 0.7, 4.6, 7.4, 'MD'), box(-3.6, -0.8, 7.2, 1, 0.8, 8.4, 'MDD'), cyl('x', 0, 7.8, 0.4, 1, 5.5, 'MDD')],
    blindato: () => [cyl('z', -1, 0, 2.3, 7.5, 9.6, F('T', 'TD', 'TD')), cyl('x', 0, 8.6, 0.5, 1, 7.5, 'MDD')],
    contraerea: () => [box(-3.4, -3.6, 5.6, 3, 3.6, 9, F('T', 'TD', 'TD'), [[1, 0, 1, 11]]), ...mirrorY([cyl('x', 2, 8.2, 0.55, 1, 11, 'MD'), cyl('x', 2, 8.2, 0.75, 10, 11.5, 'MDD')]), box(-3, -1, 9, -1, 1, 10.5, 'GL')],
    motovedetta: () => [cyl('z', 6, 0, 1.6, 3.6, 5, 'T'), cyl('x', 0, 4.4, 0.4, 6, 11, 'MDD')],
    incrociatore: rel => [...rotz([cyl('z', 10, 0, 3, 4.5, 7, F('T', 'TD', 'TD')), ...mirrorY([cyl('x', 0.9, 5.9, 0.5, 10, 18, 'MDD')])], 10, 0, rel),
      ...rotz([cyl('z', -11.5, 0, 3, 4.5, 7, F('T', 'TD', 'TD')), ...mirrorY([cyl('x', 0.9, 5.9, 0.5, -11.5, -3.5, 'MDD')])], -11.5, 0, rel)],
    torretta: () => [cone('z', 0, 0, 6, 4.8, 7, 11.5, F('T', 'TD', 'TD')), cyl('x', 0, 9.6, 1.1, 3, 15, 'MD'), cyl('x', 0, 9.6, 1.4, 14, 16, 'MDD'), box(-3.5, -1.5, 11.5, -0.5, 1.5, 12.5, 'TD')],
    batteriaAA: () => [cyl('z', 0, 0, 4.6, 7, 10, F('T', 'TD', 'TD')), box(-3, -3.4, 10, 3, 3.4, 12.5, 'TD'), ...mirrorY([cyl('x', 2, 11.6, 0.6, 2, 13, 'MD'), cyl('x', 2, 11.6, 0.8, 12, 13.5, 'MDD')])],
    sam: () => [cyl('z', 0, 0, 4, 5, 7, 'TD'), box(-5, -5.5, 7, 4, 5.5, 9.5, F('T', 'TD', 'TD')), ...mirrorY([cyl('x', 2.8, 11.4, 1.6, -5, 6.5, 'WH'), cone('x', 2.8, 11.4, 1.6, 0.2, 6.5, 9.5, 'R')])],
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
    const multi = t === 'incrociatore';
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
    fante: { suit: 'T', legs: 'TD', hat: 'TD', gun: 5.5 },
    razziere: { suit: 'T', legs: 'TD', hat: 'TD', gun: 0, tube: 1 },
    geniere: { suit: 'T', legs: 'TD', hat: 'Y', gun: 0, kit: 1 },
    medico: { suit: 'WH', legs: 'CL', hat: 'WH', gun: 0, cross: 1 },
    infiltrato: { suit: 'MD', legs: 'MDD', hat: null, gun: 2.5 },
    incursore: { suit: 'OD', legs: 'OD', hat: 'MDD', gun: 7.5 },
    lanciafiamme: { suit: 'T', legs: 'TD', hat: 'TD', gun: 4, tank: 1 },
  };
  function infModel(t, frame) {
    const L = INF_LOOK[t] || INF_LOOK.fante;
    if (frame.startsWith('die')) {
      const k = +frame[3] || 0;
      if (k === 0) return [   // in ginocchio, piegato in avanti
        box(-1.6, -1.4, 0, 0.8, 1.4, 2.2, L.legs), box(-0.8, -1.6, 2.2, 1.2, 1.6, 6, F(L.suit, L.suit, L.suit)),
        ell(1.4, 0, 6.8, 1.3, 1.3, 1.3, 'S'), L.hat ? ell(1.5, 0, 7.4, 1.5, 1.5, 0.9, L.hat) : ell(1.3, 0, 7.5, 1.3, 1.3, 0.7, 'BR')];
      const pool = k === 2 ? [cyl('z', 0.5, 1.5, 3.2, 0, 0.25, 'R')] : [cyl('z', 0.5, 1, 1.8, 0, 0.25, 'R')];
      return [...pool, box(-4.6, -1.5, 0, -0.4, 1.5, 2, L.legs), box(-0.4, -2, 0, 3.6, 2, 2.5, L.suit), ell(5.1, 0, 1.5, 1.5, 1.55, 1.5, 'S'),
        L.hat ? ell(5.6, 0, 1.6, 1.1, 1.8, 1.6, L.hat) : ell(5.6, 0, 1.6, 0.9, 1.55, 1.5, 'BR'), box(0, 2.3, 0, 3.2, 3.2, 1, L.suit)];
    }
    // proporzioni da pixel art: gambe corte, busto largo, testa grande (si legge meglio a pochi pixel)
    const ph = frame.startsWith('walk') ? +frame[4] : -1, fire = frame === 'fire';
    const sw = ph < 0 ? 0 : [1, 0, -1, 0][ph] * 1.4, lift = ph === 1 || ph === 3 ? 0.5 : 0;
    const leg = (y0, y1, d) => [box(-0.8 + d, y0, 0, 1.1 + d, y1, 1, 'MDD'), box(-0.7 + d, y0, 1, 0.8 + d, y1, 2.8, L.legs), box(-0.7 + d * 0.5, y0, 2.8, 0.8 + d * 0.5, y1, 4.8, L.legs)];
    const torso = (p, n) => (L.cross && n[0] > 0.5 && ((Math.abs(p[1]) < 0.5 && p[2] > 5.6 && p[2] < 8.2) || (Math.abs(p[2] - 6.9) < 0.5 && Math.abs(p[1]) < 1.4))) ? 'R' : (p[2] < 5.4 ? 'MDD' : L.suit);
    const hz = lift * 0.3;
    const l = [...leg(-1.6, -0.2, sw), ...leg(0.2, 1.6, -sw),
      box(-1.2, -2, 4.6, 1.2, 2, 8.6 + hz, torso),
      ell(0.15, 0, 10.2 + hz, 1.6, 1.55, 1.6, 'S'),
      L.hat ? ell(0, 0, 10.9 + hz, 1.85, 1.8, 1.15, L.hat) : ell(-0.15, 0, 10.9 + hz, 1.6, 1.55, 1, 'BR')];
    const armed = L.gun > 0, aim = fire || armed;
    l.push(aim ? box(0, -2.2, 6.6, 2.8, -1.3, 7.5, L.suit) : box(-0.55 - sw * 0.6, -2.9, 5, 0.55 - sw * 0.6, -2, 8.3, L.suit));
    l.push(aim ? box(-0.4, 1.3, 6.4, 1.9, 2.2, 7.5, L.suit) : box(-0.55 + sw * 0.6, 2, 5, 0.55 + sw * 0.6, 2.9, 8.3, L.suit));
    if (armed) {
      l.push(box(-1.4, 0.35, 6.8, L.gun, 1.05, 7.7, 'MDD'));
      if (t === 'incursore') l.push(box(1.5, 0.4, 7.7, 2.7, 1, 8.3, 'MD'));
      if (fire) l.push(t === 'lanciafiamme' ? ell(L.gun + 2, 0.7, 7.2, 2, 1.3, 1.1, 'GO') : ell(L.gun + 0.8, 0.7, 7.2, 1, 0.8, 0.8, 'GO'));
    }
    if (L.tank) l.push(cyl('z', -1.9, -0.85, 0.85, 4.8, 8.6, 'OR'), cyl('z', -1.9, 0.85, 0.85, 4.8, 8.6, 'OR'));
    if (L.tube) { l.push(cyl('x', 1.5, 8.9, 0.85, -3.5, 3.5, 'O'), cyl('x', 1.5, 8.9, 0.95, 3.2, 4, 'OD')); if (fire) l.push(ell(4.8, 1.5, 8.9, 1.1, 0.9, 0.9, 'GO'), ell(-4.6, 1.5, 8.9, 1.3, 1.1, 1.1, 'CL')); }
    if (L.kit) l.push(box(-0.6 + sw * 0.6, 2.3, 3.4, 1.4 + sw * 0.6, 3.5, 5.4, 'MD'));
    if (L.cross && !fire) l.push(box(-2.6, -1, 5.4, -1.2, 1, 8, F('WH', (p) => Math.abs(p[1]) < 0.35 || Math.abs(p[2] - 6.7) < 0.35 ? 'R' : 'WH', 'WH')));
    if (fire && L.cross) l.push(ell(3, 0, 7.2, 0.9, 0.9, 0.9, 'GRN'));
    return l;
  }
  function dogModel(frame) {
    if (frame.startsWith('die')) return [cyl('z', 0, 0, 2.2 + (+frame[3] || 0) * 0.6, 0, 0.25, 'R'), ell(0, 0, 1.4, 3.8, 1.6, 1.4, 'BR'), ell(3.8, 0.4, 1.2, 1.6, 1.2, 1.1, 'BRL')];
    const ph = frame.startsWith('walk') ? +frame[4] : -1, sw = ph < 0 ? 0 : [1, 0, -1, 0][ph] * 1.3, up = ph === 1 || ph === 3 ? 0.5 : 0;
    const leg = (x, y, d) => box(x - 0.45 + d, y - 0.45, 0, x + 0.45 + d, y + 0.45, 3.6, 'BR');
    return [leg(2.2, -0.8, sw), leg(2.2, 0.8, -sw), leg(-2.2, -0.8, -sw), leg(-2.2, 0.8, sw),
      ell(0, 0, 4.4 + up, 3.6, 1.5, 1.5, F('BR', 'BR', 'BR')), box(1.6, -1.2, 4.6 + up, 2.4, 1.2, 5.6 + up, 'T'),
      ell(3.7, 0, 6 + up, 1.5, 1.15, 1.25, 'BRL'), box(4.4, -0.6, 5.2 + up, 6, 0.6, 6.2 + up, F('BRL', 'BRL', 'BRL')), box(5.6, -0.35, 5.9 + up, 6.2, 0.35, 6.4 + up, 'MDD'),
      box(3.2, -1.1, 6.8 + up, 3.8, -0.5, 8 + up, 'BR'), box(3.2, 0.5, 6.8 + up, 3.8, 1.1, 8 + up, 'BR'),
      cyl('x', 0, 5.6 + up + (ph >= 0 ? 0.5 : 0), 0.4, -6, -3.4, 'BR'),
      ...(frame === 'fire' ? [box(6, -0.5, 4.8 + up, 6.8, 0.5, 5.4 + up, 'R')] : [])];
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
  const BM = {
    cantiere: (fr) => {
      const s = [0, 4, 8, 4][fr & 3];
      return [pad(72, 72),
        box(5, 22, 1, 66, 64, 19, F(roofP('MD'), (p, n) => (p[0] > 25 && p[0] < 47 && p[2] < 14) ? (p[2] > 13 ? 'Y' : ((Math.floor(p[2]) % 3) ? 'MDD' : 'MD')) : win('M', 15, 17.5, 5, 3)(p, n), 'M')),
        box(6, 61, 1, 25, 66, 3, hazard), box(47, 61, 1, 66, 66, 3, hazard),
        box(42, 28, 19, 52, 36, 23, 'ML'), box(54, 28, 19, 60, 34, 22, 'MD'),
        box(7, 6, 1, 26, 24, 33, F('T', win('TD', 22, 30, 4, 2), 'TD')),
        box(6, 5, 33, 27, 25, 34.5, 'TD'),
        cyl('z', 16, 14, 0.6, 34.5, 44, 'MD'), ell(16, 14, 44.6, 1, 1, 1, light(fr & 2)),
        box(56, 9, 1, 59, 12, 50, (p) => (Math.floor(p[2] / 3) & 1) ? 'Y' : 'YD'),
        box(26 + s, 9, 48, 63, 12, 50.5, 'Y'), box(58, 8, 50.5, 62, 13, 53, 'MD'),
        box(31 + s, 10.2, 32, 31.6 + s, 10.8, 48, 'MDD'), box(29.5 + s, 9, 29, 33 + s, 12, 32, 'MD')];
    },
    centrale: (fr) => [pad(48, 48),
      box(3, 27, 1, 45, 45, 9, F(roofP('M'), win(band('MD', 7, 9), 3.5, 6.5, 4, 2, 'LT'), 'MD')),
      cone('z', 14, 15, 9.5, 6.8, 1, 28, F('CDD', band('CL', 19, 21.5), band('CL', 19, 21.5))),
      cone('z', 34, 15, 9.5, 6.8, 1, 28, F('CDD', band('CL', 19, 21.5), band('CL', 19, 21.5))),
      cyl('x', 34, 5, 1.2, 4, 44, 'MD')],
    centraleAv: (fr) => [pad(48, 48),
      box(2, 29, 1, 46, 46, 11, F(roofP('MD'), win(band('MDD', 9, 11), 4, 7.5, 4, 2, 'LT'), 'MDD')),
      cone('z', 10.5, 14, 7, 5.2, 1, 34, F('CDD', band('CL', 24, 26.5), band('CL', 24, 26.5))),
      cone('z', 24, 12, 7, 5.2, 1, 38, F('CDD', band('CL', 28, 30.5), band('CL', 28, 30.5))),
      cone('z', 37.5, 14, 7, 5.2, 1, 34, F('CDD', band('CL', 24, 26.5), band('CL', 24, 26.5)))],
    raffineria: (fr) => [pad(72, 72),
      box(16, 57, 0, 56, 72, 2.2, F(hazard, 'MDD', 'MDD')),
      box(3, 18, 1, 42, 56, 21, F(roofP('M'), win('MD', 11, 16, 5, 3), 'MD')),
      box(5, 20, 21, 40, 24, 22, 'T'),
      cyl('z', 57, 24, 11, 1, 29, F('YD', band('Y', 20, 22.5, 'YD'), band('Y', 20, 22.5, 'YD'))), ell(57, 24, 29, 11, 11, 3.5, 'Y'),
      cyl('z', 57, 52, 9, 1, 17, F('YD', 'Y', 'Y')), ell(57, 52, 17, 9, 9, 3, 'Y'),
      cyl('x', 40, 13, 1.6, 42, 48, 'MD'), cyl('y', 46, 13, 1.6, 35, 42, 'MD'),
      cone('z', 12, 28, 2.4, 1.7, 21, 34, 'MD'), ell(12, 28, 34.5, 1, 1, 1, light(fr & 2, 'GO', 'YD'))],
    silo: () => [pad(24, 24),
      cyl('z', 12, 13, 8.5, 1, 16, F('CL', band('CL', 10, 12), band('CL', 10, 12))), ell(12, 13, 16, 8.5, 8.5, 3.5, 'CL'), cyl('z', 12, 13, 1.2, 18, 20, 'CD')],
    caserma: (fr) => {
      const wv = fr & 1;
      const sand = []; for (let i = 0; i < 6; i++) sand.push(ell(5 + i * 7.6, 45, 1.2, 3.6, 2, 2, 'BRL'));
      return [pad(48, 48),
        cyl('x', 24, 1, 16, 4, 44, (p) => (((Math.floor(p[0]) - 4) % 8) === 0) ? 'OD' : 'O'),
        box(19, 36, 1, 29, 41.5, 12, F('OD', (p) => (p[0] > 20.5 && p[0] < 27.5 && p[2] < 10) ? 'MDD' : 'OD', 'OD')),
        box(8, 37, 6, 13, 40, 9, 'GL'), box(35, 37, 6, 40, 40, 9, 'GL'),
        ...sand,
        cyl('z', 43, 7, 0.5, 1, 27, 'MD'), box(43.5, 6.7, 21 + wv, 50, 7.3, 26 + wv, 'T')];
    },
    officina: (fr) => {
      const open = [0, 5, 10, 5][fr & 3];
      const saw = []; for (let i = 0; i < 4; i++) { const y0 = 10 + i * 13.5; saw.push(box(2, y0, 24, 70, y0 + 13.5, 31, F((p) => (p[1] - y0 < 3.5 && p[2] > 28) ? ((Math.floor(p[0]) % 6) ? 'GL' : 'MD') : ((Math.floor(p[0]) % 8) ? 'M' : 'MD'), 'MD', 'MD'), [[0, 7 / 13.5, 1, 24 + 7 / 13.5 * (y0 + 13.5)]])); }
      return [pad(72, 72),
        box(2, 10, 1, 70, 64, 24, F('M', (p, n) => (p[0] > 17 && p[0] < 55 && p[2] < 19) ? (p[2] < 1 + open ? 'MDD' : ((Math.floor(p[2]) % 3) ? 'MD' : 'MDD')) : (p[2] >= 19 && p[2] < 21 && p[0] > 15 && p[0] < 57 ? hazard(p) : band('MD', 21, 23)(p)), 'MD')),
        ...saw, box(1, 63, 0, 71, 66, 2, 'CD')];
    },
    radar: (fr) => {
      const a = fr / 8 * Math.PI * 2;
      return [pad(48, 48),
        box(5, 22, 1, 43, 45, 14, F(roofP('M'), win('MD', 6, 10, 5, 3), 'MD')), box(5, 22, 14, 43, 25, 15, 'T'),
        cyl('z', 24, 30, 1.4, 14, 27, 'MD'),
        ...rotz([ell(24, 30, 31, 1.6, 11, 8, F('CL', 'CD', 'CD')), cyl('x', 30, 31, 0.5, 24, 31, 'MD'), ell(31.5, 30, 31, 1, 1, 1, light(fr & 4))], 24, 30, a)];
    },
    riparazioni: (fr) => [pad(72, 48),
      box(5, 7, 1, 47, 43, 2.6, (p, n) => (p[0] < 7 || p[0] > 45 || p[1] < 9 || p[1] > 41) ? hazard(p) : 'CD'),
      box(6, 7, 1, 9, 10, 21, 'Y'), box(43, 7, 1, 46, 10, 21, 'Y'), box(6, 40, 1, 9, 43, 21, 'Y'), box(43, 40, 1, 46, 43, 21, 'Y'),
      box(6, 7, 19, 46, 10, 21.5, 'Y'), box(6, 40, 19, 46, 43, 21.5, 'Y'), box(24, 7, 21.5, 28, 43, 23, 'YD'),
      box(50, 9, 1, 70, 43, 16, F('T', (p) => (Math.abs(p[0] - 60) < 1.2 && p[2] > 5 && p[2] < 13) || (Math.abs(p[2] - 9) < 1.2 && p[0] > 56 && p[0] < 64) ? 'WH' : 'M', 'M')),
      ell(60, 14, 16.5, 1.2, 1.2, 1.2, light(fr & 2, 'GRN', 'MD'))],
    tecnologico: (fr) => [pad(48, 48),
      box(3, 20, 1, 45, 45, 12, F(roofP('M'), win('MD', 4, 9, 5, 3), 'MD')), box(3, 42, 11, 45, 45, 12.5, 'T'),
      ell(22, 30, 12, 14, 12, 13, (p, n) => (n[0] < -0.3 && n[1] < -0.2) ? 'GL' : 'GLD'),
      cyl('z', 40, 26, 0.6, 12, 32, 'MD'), ell(40, 26, 32.6, 1.2, 1.2, 1.2, light(fr & 2))],
    eliporto: (fr) => [pad(48, 48),
      cyl('z', 21, 26, 17, 1, 2.2, (p, n) => {
        if (n[2] < 0.6) return 'CD';
        const dx = p[0] - 21, dy = p[1] - 26, r = Math.hypot(dx, dy);
        if (r > 15) return 'Y'; if (r > 13.5) return 'CD';
        return ((Math.abs(dx + 5) < 1.6 || Math.abs(dx - 5) < 1.6) && Math.abs(dy) < 8) || (Math.abs(dy) < 1.4 && Math.abs(dx) < 5) ? 'WH' : 'CDD';
      }),
      box(39, 3, 1, 47, 13, 23, F('T', win('TD', 6, 20, 3, 1), 'TD')), box(38, 2, 23, 48, 14, 27, 'GL'), box(37.5, 1.5, 27, 48.5, 14.5, 28.5, 'TD'),
      ell(43, 8, 29.4, 1, 1, 1, light(fr & 2))],
    aeroporto: (fr) => [pad(72, 48),
      box(0, 31, 0, 72, 47, 1.8, (p) => (Math.abs(p[1] - 39) < 0.8 && (Math.floor(p[0] / 5) & 1)) ? 'WH' : 'CDD'),
      cyl('x', 16, 1, 14, 3, 42, (p) => (((Math.floor(p[0]) - 3) % 7) === 0) ? 'OD' : 'O'),
      box(10, 27, 1, 34, 30.5, 11, F('OD', (p) => (p[0] > 12 && p[0] < 32 && p[2] < 9.5) ? 'MDD' : 'OD', 'OD')),
      box(52, 5, 1, 62, 15, 25, F('M', win('MD', 6, 22, 4, 2), 'MD')), box(51, 4, 25, 63, 16, 29, 'GL'), box(50.5, 3.5, 29, 63.5, 16.5, 30.5, 'T'),
      cyl('z', 57, 10, 0.4, 30.5, 36, 'MD'), ell(57, 10, 36.6, 1, 1, 1, light(fr & 2)), box(66, 20, 1, 69, 23, 4, light(fr & 1))],
    cantiereNavale: (fr) => {
      const s = (fr & 3) * 3, plank = (p, n) => n[2] > 0.6 ? ((Math.floor(p[0] + p[1]) % 6 === 0) ? 'WDD' : 'WD') : 'WDD';
      return [box(0, 0, 0, 72, 11, 3, plank), box(0, 61, 0, 72, 72, 3, plank), box(0, 0, 0, 11, 72, 3, plank),
        box(2, 1, 3, 24, 15, 15, F('T', win('M', 7, 11, 4, 2), 'M'), []), box(2, 1, 15, 24, 15, 16, 'TD'),
        box(31, 62, 3, 34, 70, 27, 'Y'), box(46, 62, 3, 49, 70, 27, 'Y'), box(30, 60, 27, 50, 71, 33, F('Y', win('YD', 28, 32, 4, 2), 'YD')),
        box(38, 14, 30, 42, 60, 32.5, (p) => (Math.floor(p[1] / 3) & 1) ? 'Y' : 'YD'), box(37, 22 + s * 2, 27, 43, 27 + s * 2, 30, 'MD'), box(39.7, 24 + s * 2, 14, 40.3, 25 + s * 2, 27, 'MDD')];
    },
    portale: (fr) => {
      const gl = [0.5, 0.75, 1, 0.75][fr & 3];
      return [pad(48, 48),
        box(3, 30, 1, 45, 45, 6, F(roofP('M'), 'MD', 'MD')),
        cyl('y', 24, 22, 18, 33, 37, (p, n) => Math.hypot(p[0] - 24, p[2] - 22) > 15.5 ? 'T' : 'ML'),
        cyl('y', 24, 22, 13, 32.4, 33, () => [Math.round(110 + 120 * gl), Math.round(190 + 60 * gl), 255, 1]),
        box(4, 32, 1, 9, 38, 12, 'MD'), box(39, 32, 1, 44, 38, 12, 'MD')];
    },
    siloMissili: (fr) => [pad(48, 48),
      box(5, 5, 1, 43, 43, 6, F((p) => (p[0] < 8 || p[0] > 40 || p[1] < 8 || p[1] > 40) ? hazard(p) : (Math.abs(p[0] - 24) < 0.8 ? 'MDD' : ((Math.floor(p[1]) % 5) ? 'MD' : 'MDD')), 'CD', 'CD')),
      box(9, 9, 6, 39, 39, 6.6, (p) => Math.abs(p[0] - 24) < 0.8 ? 'MDD' : 'M'),
      ell(3, 3, 3, 1.4, 1.4, 1.4, light(fr & 2))],
    stasi: (fr) => {
      const gl = [0.5, 0.75, 1, 0.75][fr & 3], k = 36 / 20;
      return [pad(48, 48),
        box(4, 4, 1, 44, 44, 37, (p) => (p[2] > 14 && p[2] < 16.5) || (p[2] > 26 && p[2] < 28) ? 'T' : 'M', [[k, 0, 1, 37 + k * 24], [-k, 0, 1, 37 - k * 24], [0, k, 1, 37 + k * 24], [0, -k, 1, 37 - k * 24]]),
        ell(24, 24, 40, 5, 5, 5, [255, Math.round(70 + 90 * gl), 40, 1])];
    },
    pozzo: (fr) => {
      const nod = [0, 2, 4, 2][fr & 3], k = 30 / 7;
      return [pad(48, 48),
        cyl('z', 36, 36, 7, 1, 12, 'CL'), ell(36, 36, 12, 7, 7, 2.5, 'CL'),
        box(5, 5, 1, 21, 21, 31, (p) => ((Math.floor(p[2] / 3) + Math.floor((p[0] + p[1]) / 3)) & 1) ? 'MD' : 'MDD', [[k, 0, 1, 31 + k * 13], [-k, 0, 1, 31 - k * 13], [0, k, 1, 31 + k * 13], [0, -k, 1, 31 - k * 13]]),
        box(29, 8, 1, 32, 13, 11, 'MD'), box(20, 9.5, 10 + nod, 42, 11.5, 12 + nod, 'BR'), box(40, 8.5, 6 + nod, 44, 12.5, 13 + nod, 'MD'),
        cyl('z', 44, 28, 0.4, 1, 18, 'MD'), box(44.4, 27.7, 13 + (fr & 1), 48, 28.3, 17 + (fr & 1), 'T')];
    },
    muro: (fr, mask) => {
      const blk = (p, n) => n[2] > 0.6 ? 'CL' : ((Math.floor(p[2]) % 4 === 0) ? 'CD' : 'C');
      const l = [box(4, 4, 0, 20, 20, 12, blk)];
      if (mask & 1) l.push(box(4, 0, 0, 20, 4, 12, blk)); if (mask & 2) l.push(box(20, 4, 0, 24, 20, 12, blk));
      if (mask & 4) l.push(box(4, 20, 0, 20, 24, 12, blk)); if (mask & 8) l.push(box(0, 4, 0, 4, 20, 12, blk));
      return l;
    },
    bunker: () => [ell(12, 13, 0, 11, 10, 9, (p, n) => (p[2] > 3.5 && p[2] < 5 && n[1] > 0.2) ? 'MDD' : 'C'), ell(12, 12, 7.5, 3.5, 3.2, 2.4, 'T')],
    torretta: () => [box(1.5, 1.5, 0, 22.5, 22.5, 7, F('CD', 'C', 'C'), [[1, 1, 0, 40], [-1, 1, 0, 16], [1, -1, 0, 16], [-1, -1, 0, -8]])],
    batteriaAA: () => [box(1.5, 1.5, 0, 22.5, 22.5, 7, F('CD', hazard, hazard), [[1, 1, 0, 40], [-1, 1, 0, 16], [1, -1, 0, 16], [-1, -1, 0, -8]])],
    disturbo: (fr) => [box(3, 12, 0, 21, 23, 6, F('CD', 'C', 'C')), cyl('z', 12, 15, 1.6, 0, 30, 'MD'),
      ...rotz([box(4, 14.5, 26, 20, 15.5, 31, F('T', 'TD', 'TD'))], 12, 15, fr * Math.PI / 4), ell(12, 15, 32.5, 1.4, 1.4, 1.4, light(fr & 2, 'CY', 'GL'))],
    torreFiamme: () => [box(3, 5, 0, 21, 23, 12, F('MD', 'MDD', 'MDD'), [[0, -1, 1, 4]]), cyl('y', 12, 8, 2.2, 21, 25, 'MDD'),
      cyl('z', 7, 9, 2.6, 8, 17, 'OR'), cyl('z', 17, 9, 2.6, 8, 17, 'OR'), box(3, 20, 4, 21, 23, 6, 'T')],
    torreArco: (fr) => {
      const gl = (fr & 2) ? 1 : 0.6, l = [box(3, 3, 0, 21, 21, 5, F('MDD', 'T', 'T'))];
      for (let i = 0; i < 5; i++) l.push(cyl('z', 12, 12, i % 2 ? 4.6 : 3, 5 + i * 5, 10 + i * 5, i % 2 ? 'CD' : 'MD'));
      l.push(ell(12, 12, 33, 4.5, 4.5, 4.5, [Math.round(140 * gl + 60), Math.round(200 * gl + 40), 255, 1]));
      return l;
    },
    sam: () => [box(1, 1, 0, 47, 23, 5, F('CD', hazard, 'C'))],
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
