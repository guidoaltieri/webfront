'use strict';
/* WebFront – sprite in pixel art generati via canvas (nessuna immagine esterna).
   Mezzi, navi e aerei: forme vettoriali "rasterizzate" pixel per pixel in 32 direzioni, con luce fissa
   dall'alto a sinistra e bordo scuro (aspetto da gioco anni '90). Fanteria disegnata a mano pixel per pixel.
   Edifici in vista 3/4 con tetto, facciata, dettagli e colori della squadra. Cache per tipo/colore/direzione. */

const Sprites = (() => {
  const cache = new Map();
  const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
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
    SEA: [40, 70, 120], RED: [230, 60, 40], GRN: [80, 220, 90], CY: [110, 230, 255], OR: [250, 140, 30],
  };
  const palOf = ci => Object.assign({}, BASE, teamPal(ci));

  /* ---------- rasterizzatore di forme ---------- */
  // forme: { r: [x0,y0,x1,y1] } | { c: [x,y,r] } | { e: [x,y,rx,ry] } | { p: [[x,y]…] }, col: chiave o funzione(lx,ly,fr)
  function inside(s, x, y) {
    if (s.r) return x >= s.r[0] && x < s.r[2] && y >= s.r[1] && y < s.r[3];
    if (s.c) { const dx = x - s.c[0], dy = y - s.c[1]; return dx * dx + dy * dy <= s.c[2] * s.c[2]; }
    if (s.e) { const dx = (x - s.e[0]) / s.e[2], dy = (y - s.e[1]) / s.e[3]; return dx * dx + dy * dy <= 1; }
    if (s.p) {
      let c = false; const p = s.p;
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        if (((p[i][1] > y) !== (p[j][1] > y)) && (x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])) c = !c;
      }
      return c;
    }
    return false;
  }
  function raster(shapes, size, ang, pal, fr = 0, shadow = false) {
    const cv = mk(size, size), ctx = cv.getContext('2d'), img = ctx.createImageData(size, size), d = img.data;
    const ca = Math.cos(ang), sa = Math.sin(ang), h = size / 2;
    const idx = new Int16Array(size * size).fill(-1), col = new Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - h, dy = y + 0.5 - h;
      const lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
      for (let i = shapes.length - 1; i >= 0; i--) {
        const s = shapes[i];
        if (inside(s, lx, ly)) { idx[y * size + x] = i; col[y * size + x] = typeof s.col === 'function' ? s.col(lx, ly, fr) : s.col; break; }
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const k = y * size + x, o = k * 4;
      if (idx[k] < 0) {
        // bordo scuro attorno alla sagoma
        const n = (x > 0 && idx[k - 1] >= 0) || (x < size - 1 && idx[k + 1] >= 0) || (y > 0 && idx[k - size] >= 0) || (y < size - 1 && idx[k + size] >= 0);
        if (n && !shadow) { d[o] = 18; d[o + 1] = 18; d[o + 2] = 22; d[o + 3] = 200; }
        continue;
      }
      if (shadow) { d[o] = 8; d[o + 1] = 10; d[o + 2] = 26; d[o + 3] = 100; continue; }
      let c = pal[col[k]] || [255, 0, 255];
      const s = shapes[idx[k]];
      if (!s.flat) {
        const lg = -(x + y - size) / size;   // luce dall'alto a sinistra
        c = lg > 0 ? mix(c, W, lg * 0.16) : mix(c, K, -lg * 0.22);
        const ul = x > 0 && y > 0 ? idx[k - size - 1] : -1, dr = x < size - 1 && y < size - 1 ? idx[k + size + 1] : -1;
        if (ul < idx[k]) c = mix(c, W, 0.22); else if (dr < idx[k]) c = mix(c, K, 0.25);
      }
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return cv;
  }

  /* ---------- modelli dei mezzi (rivolti a est, origine al centro) ---------- */
  const trk = (x0, y0, x1, y1) => ({ r: [x0, y0, x1, y1], col: (lx, ly, fr) => ((Math.floor(lx + 20 + fr * 1.5) & 1) ? 'TR' : 'TRL') });
  const BODY = {
    carroLeggero: [trk(-7, -6, 7, -3), trk(-7, 3, 7, 6), { r: [-6, -4, 7, 4], col: 'T' }, { r: [5, -3, 7, 3], col: 'TD' }],
    carroMedio: [trk(-8, -7, 8, -4), trk(-8, 4, 8, 7), { r: [-7, -5, 8, 5], col: 'T' }, { r: [-7, -5, -5, 5], col: 'TD' }, { r: [6, -4, 8, 4], col: 'TD' }],
    carroPesante: [trk(-9, -8, 9, -4), trk(-9, 4, 9, 8), { r: [-8, -5, 9, 5], col: 'T' }, { r: [-8, -5, -6, 5], col: 'TD' }, { r: [7, -4, 9, 4], col: 'TD' }],
    colosso: [trk(-11, -10, 11, -5), trk(-11, 5, 11, 10), { r: [-10, -6, 11, 6], col: 'T' }, { r: [-10, -6, -7, 6], col: 'TD' }, { r: [8, -5, 11, 5], col: 'TD' }],
    jeep: [{ r: [-6, -5, -3, -3], col: 'TR' }, { r: [3, -5, 6, -3], col: 'TR' }, { r: [-6, 3, -3, 5], col: 'TR' }, { r: [3, 3, 6, 5], col: 'TR' },
      { p: [[-7, -3], [5, -3], [7, -1], [7, 1], [5, 3], [-7, 3]], col: 'T' }, { r: [1, -3, 3, 3], col: 'GL', flat: 1 }],
    blindato: [trk(-8, -6, 8, -4), trk(-8, 4, 8, 6), { p: [[-8, -4], [6, -4], [8, -2], [8, 2], [6, 4], [-8, 4]], col: 'T' }, { r: [-7, -3, -4, 3], col: 'TD' }],
    artiglieria: [trk(-7, -6, 6, -3), trk(-7, 3, 6, 6), { r: [-7, -4, 5, 4], col: 'T' }, { r: [-4, -3, 1, 3], col: 'TD' }, { r: [0, -1, 13, 1], col: 'MD' }, { r: [11, -1.5, 14, 1.5], col: 'MDD' }],
    lanciamissili: [{ r: [-8, -5, -5, -4], col: 'TR' }, { r: [2, -5, 5, -4], col: 'TR' }, { r: [-8, 4, -5, 5], col: 'TR' }, { r: [2, 4, 5, 5], col: 'TR' },
      { r: [-9, -4, 7, 4], col: 'O' }, { r: [5, -4, 9, 4], col: 'T' }, { r: [7, -3, 9, 3], col: 'GL', flat: 1 },
      { r: [-8, -2, 4, 2], col: 'WH' }, { p: [[4, -2], [7, 0], [4, 2]], col: 'R' }],
    contraerea: [trk(-7, -6, 7, -3), trk(-7, 3, 7, 6), { r: [-6, -4, 7, 4], col: 'T' }, { r: [-6, -4, -4, 4], col: 'TD' }],
    raccoglitore: [trk(-9, -8, 9, -5), trk(-9, 5, 9, 8), { r: [-9, -6, 5, 6], col: 'Y' }, { r: [-8, -4, 3, 4], col: 'YD' }, { r: [5, -5, 9, 5], col: 'T' }, { r: [7, -3, 9, 3], col: 'GL', flat: 1 },
      { r: [9, -7, 11, 7], col: 'MD' }],
    mcv: [trk(-10, -8, 10, -5), trk(-10, 5, 10, 8), { r: [-10, -6, 10, 6], col: 'T' }, { r: [-9, -5, 3, 5], col: (x, y) => ((Math.floor(x + y + 30) >> 1) & 1) ? 'Y' : 'MDD' },
      { r: [4, -5, 10, 5], col: 'TD' }, { r: [7, -3, 10, 3], col: 'GL', flat: 1 }],
    posamine: [trk(-7, -6, 7, -3), trk(-7, 3, 7, 6), { r: [-7, -4, 7, 4], col: 'T' }, { r: [-6, -3, 2, 3], col: 'O' }, { r: [-5, -2, 1, 2], col: 'OD' }, { r: [4, -2, 7, 2], col: 'GL', flat: 1 }],
    motovedetta: [{ p: [[-10, -4], [6, -4], [12, 0], [6, 4], [-10, 4]], col: 'C' }, { r: [-8, -2, 2, 2], col: 'T' }, { r: [-4, -2, 0, 2], col: 'TD' }],
    incrociatore: [{ p: [[-17, -6], [10, -6], [18, 0], [10, 6], [-17, 6]], col: 'CD' }, { r: [-14, -4, 8, 4], col: 'C' }, { r: [-4, -3, 3, 3], col: 'T' }, { r: [-2, -2, 1, 2], col: 'GL', flat: 1 }],
    sottomarino: [{ e: [0, 0, 13, 3.5], col: 'MDD' }, { e: [-1, 0, 4, 2], col: 'TDD' }, { r: [-12, -1, -9, 1], col: 'MD' }],
    mezzoSbarco: [{ p: [[-12, -6], [9, -6], [12, -4], [12, 4], [9, 6], [-12, 6]], col: 'CD' }, { r: [-10, -4, 8, 4], col: 'C' }, { r: [-11, -3, -7, 3], col: 'T' }, { r: [9, -4, 12, 4], col: 'O' }],
    falco: [{ r: [-12, -1, -2, 1], col: 'TD' }, { r: [-13, -3, -11, 3], col: 'TD' }, { e: [1, 0, 6, 3.5], col: 'T' }, { e: [4, 0, 2.5, 2], col: 'GL', flat: 1 }, { r: [-3, -5, 1, -4], col: 'MD' }, { r: [-3, 4, 1, 5], col: 'MD' }],
    corvo: [{ p: [[11, 0], [-3, -10], [-6, -10], [-2, -2], [-9, -2], [-11, -5], [-12, -5], [-11, 0], [-12, 5], [-11, 5], [-9, 2], [-2, 2], [-6, 10], [-3, 10]], col: 'T' },
      { r: [-8, -1, 9, 1], col: 'TD' }, { e: [5, 0, 2.5, 1.2], col: 'GL', flat: 1 }],
  };
  const TUR = {
    carroLeggero: [{ c: [0, 0, 3], col: 'TL' }, { r: [1, -0.7, 9, 0.7], col: 'MD' }],
    carroMedio: [{ c: [-1, 0, 3.6], col: 'TL' }, { r: [1, -0.8, 11, 0.8], col: 'MD' }],
    carroPesante: [{ r: [-4, -3.5, 3, 3.5], col: 'TL' }, { r: [2, -2.4, 11, -1], col: 'MD' }, { r: [2, 1, 11, 2.4], col: 'MD' }],
    colosso: [{ r: [-5, -5, 5, 5], col: 'TL' }, { r: [-6, -6.5, -1, -3.5], col: 'O' }, { r: [-6, 3.5, -1, 6.5], col: 'O' }, { r: [4, -3, 14, -1.4], col: 'MD' }, { r: [4, 1.4, 14, 3], col: 'MD' }],
    jeep: [{ c: [-1, 0, 1.6], col: 'MD' }, { r: [-1, -0.6, 5, 0.6], col: 'MDD' }],
    blindato: [{ c: [0, 0, 2.2], col: 'TL' }, { r: [0, -0.6, 6, 0.6], col: 'MDD' }],
    contraerea: [{ r: [-3, -3, 3, 3], col: 'TL' }, { r: [1, -2, 9, -1], col: 'MD' }, { r: [1, 1, 9, 2], col: 'MD' }],
    motovedetta: [{ c: [5, 0, 1.8], col: 'TL' }, { r: [5, -0.6, 10, 0.6], col: 'MDD' }],
    incrociatore: [{ c: [9, 0, 3], col: 'TL' }, { r: [9, -1.6, 17, -0.6], col: 'MDD' }, { r: [9, 0.6, 17, 1.6], col: 'MDD' }, { c: [-10, 0, 3], col: 'TL' }, { r: [-10, -1.6, -2, -0.6], col: 'MDD' }, { r: [-10, 0.6, -2, 1.6], col: 'MDD' }],
    torretta: [{ c: [0, 0, 4.5], col: 'TL' }, { r: [2, -1, 12, 1], col: 'MD' }],
    batteriaAA: [{ c: [0, 0, 4], col: 'TL' }, { r: [1, -2.5, 10, -1], col: 'MD' }, { r: [1, 1, 10, 2.5], col: 'MD' }],
    sam: [{ r: [-5, -5, 4, 5], col: 'TD' }, { r: [-4, -4, 8, -1.5], col: 'WH' }, { r: [-4, 1.5, 8, 4], col: 'WH' }, { p: [[8, -4], [10, -2.7], [8, -1.5]], col: 'R' }, { p: [[8, 1.5], [10, 2.7], [8, 4]], col: 'R' }],
  };
  const SIZE = { colosso: 32, incrociatore: 40, mezzoSbarco: 30, sottomarino: 30, corvo: 28, mcv: 28, raccoglitore: 28, falco: 30 };
  const ang = dir => dir / 32 * Math.PI * 2;

  function body(t, ci, dir, fr = 0) {
    const key = 'b|' + t + '|' + ci + '|' + dir + '|' + fr;
    let c = cache.get(key);
    if (!c) { c = raster(BODY[t], SIZE[t] || 24, ang(dir), palOf(ci), fr); cache.set(key, c); }
    return c;
  }
  function shadow(t, dir) {
    const key = 's|' + t + '|' + dir;
    let c = cache.get(key);
    if (!c) { c = raster(BODY[t], SIZE[t] || 24, ang(dir), BASE, 0, true); cache.set(key, c); }
    return c;
  }
  function turret(t, ci, dir) {
    const key = 't|' + t + '|' + ci + '|' + dir;
    let c = cache.get(key);
    if (!c) { c = raster(TUR[t], t === 'incrociatore' ? 40 : 30, ang(dir), palOf(ci)); cache.set(key, c); }
    return c;
  }
  const hasTurret = t => !!TUR[t];

  /* ---------- fanteria (12×14, 8 direzioni) ---------- */
  function inf(t, ci, dir8, frame) {
    const key = 'i|' + t + '|' + ci + '|' + dir8 + '|' + frame;
    let c = cache.get(key);
    if (c) return c;
    c = mk(14, 16); const x = c.getContext('2d');
    const P = palOf(ci);
    const px = (a, b, col, w = 1, h = 1) => { x.fillStyle = css(Array.isArray(col) ? col : P[col]); x.fillRect(a, b, w, h); };
    const a = dir8 * Math.PI / 4, dx = Math.cos(a), dy = Math.sin(a);
    if (t === 'cane') {
      if (frame.startsWith('die')) { px(3, 10, 'BR', 7, 2); px(9, 9, 'BRL', 2, 2); px(5, 12, 'R', 3, 1); }
      else {
        const side = Math.abs(dx) > 0.3 ? (dx > 0 ? 1 : -1) : 1;
        const run = frame === 'walk0' ? 1 : 0;
        // corpo di profilo
        px(3, 8, 'BR', 7, 3); px(side > 0 ? 10 : 1, 6, 'BRL', 3, 3); px(side > 0 ? 12 : 1, 7, 'MDD');
        px(3 + run, 11, 'BR', 1, 2); px(5 - run, 11, 'BR', 1, 2); px(8 + run, 11, 'BR', 1, 2); px(9 - run, 11, 'BR', 1, 2);
        px(side > 0 ? 2 : 10, 7, 'BR', 1, 2); px(5, 8, 'T', 3, 1);
      }
      cache.set(key, c); return c;
    }
    const sk = 'S', helmet = t === 'geniere' ? 'Y' : t === 'medico' ? 'WH' : t === 'incursore' ? 'MDD' : t === 'infiltrato' ? 'MD' : 'TD';
    const suit = t === 'medico' ? 'WH' : t === 'infiltrato' ? 'MD' : t === 'incursore' ? 'OD' : 'T';
    if (frame.startsWith('die')) {
      const k = +frame[3] || 0;
      x.globalAlpha = 1;
      px(2, 10, suit, 8, 3); px(10, 10, sk, 2, 2); px(10, 9, helmet, 2, 1); px(0, 11, 'TR', 2, 1);
      if (k >= 1) px(4, 13, 'R', 3, 1);
      if (k >= 2) px(7, 12, 'R', 2, 1);
      cache.set(key, c); return c;
    }
    const up = dy < -0.3, step = frame === 'walk0' ? 1 : frame === 'walk1' ? -1 : 0;
    // ombra
    x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(3, 13, 7, 2);
    // gambe
    px(5, 10 + (step > 0 ? 0 : 0), 'TDD', 1, step > 0 ? 3 : 4); px(7, 10, 'TDD', 1, step < 0 ? 3 : 4);
    // zaino lanciafiamme sul dorso
    if (t === 'lanciafiamme') px(up ? 4 : 4, 5, 'OR', 4, 4);
    // corpo
    px(4, 5, suit, 5, 5); px(4, 9, 'TDD', 5, 1);
    if (t === 'medico') { px(6, 6, 'R', 1, 3); px(5, 7, 'R', 3, 1); }
    if (t === 'geniere') px(4, 7, 'BR', 5, 1);
    if (t === 'incursore') { px(4, 5, 'BR', 1, 1); px(5, 6, 'BR', 1, 1); px(6, 7, 'BR', 1, 1); px(7, 8, 'BR', 1, 1); }
    // testa
    px(5, 2, up ? helmet : sk, 3, 3); px(4, 2, helmet, 5, 1);
    if (!up) { px(5, 3, 'SD', 1, 1); px(7, 3, 'SD', 1, 1); }
    if (t === 'incursore') px(4, 1, 'MDD', 5, 1);
    // arma
    const wcol = t === 'razziere' ? 'O' : t === 'lanciafiamme' ? 'MD' : 'MDD';
    const len = t === 'razziere' ? 7 : t === 'incursore' ? 7 : t === 'medico' || t === 'geniere' ? 0 : 5;
    const ox = 6.5, oy = t === 'razziere' ? 5 : 7;
    x.fillStyle = css(P[wcol]);
    for (let i = 1; i <= len; i++) x.fillRect(Math.round(ox + dx * i - 0.5), Math.round(oy + dy * i * 0.7 - 0.5), t === 'razziere' ? 2 : 1, t === 'razziere' ? 2 : 1);
    if (len) px(Math.round(ox + dx * 2), Math.round(oy + dy * 1.4), sk);
    if (frame === 'fire' && len) { x.fillStyle = '#ffe680'; x.fillRect(Math.round(ox + dx * (len + 1)) - 1, Math.round(oy + dy * (len + 1) * 0.7) - 1, 2, 2); }
    if (t === 'geniere') px(9, 7, 'MD', 2, 2);
    cache.set(key, c); return c;
  }

  /* ---------- edifici ---------- */
  const HT = 16;   // altezza in più sopra l'impronta (vista 3/4)
  function bctx(w, h) {
    const c = mk(w * CELL, h * CELL + HT), x = c.getContext('2d');
    x.translate(0, HT);
    return { c, x };
  }
  function drawB(x, P) {
    const f = (col, a = 1) => css(Array.isArray(col) ? col : P[col], a);
    const rect = (a, b, w, h, col) => { x.fillStyle = f(col); x.fillRect(a, b, w, h); };
    // scatola 3/4: tetto (a,b,w,d) sollevato di hgt, facciata sotto
    const box = (a, b, w, d, hgt, roof, wall) => {
      rect(a, b + d - hgt, w, hgt, wall);                 // facciata
      rect(a, b - hgt, w, d, roof);                        // tetto
      rect(a, b - hgt, w, 1, mix(P[roof] || roof, W, 0.3));
      rect(a, b - hgt, 1, d, mix(P[roof] || roof, W, 0.18));
      rect(a + w - 1, b - hgt, 1, d + hgt, mix(P[wall] || wall, K, 0.25));
      rect(a, b + d - 1, w, 1, mix(P[wall] || wall, K, 0.35));
      rect(a, b + d - hgt, w, 1, mix(P[wall] || wall, K, 0.2));
      // pannelli del tetto, bocchette e nervature della facciata
      const rc = P[roof] || roof, wc = P[wall] || wall;
      if (w >= 14 && d >= 10) {
        for (let i = a + 8; i < a + w - 3; i += 8) { rect(i, b - hgt + 2, 1, d - 3, mix(rc, K, 0.14)); rect(i + 1, b - hgt + 2, 1, d - 3, mix(rc, W, 0.08)); }
        const nv = Math.floor(w * d / 900);
        for (let i = 0; i < nv; i++) {
          const vx = a + 3 + ((a * 7 + b * 13 + i * 29) % Math.max(1, w - 9)), vy = b - hgt + 3 + ((a * 5 + i * 17) % Math.max(1, d - 8));
          rect(vx, vy, 4, 3, mix(rc, K, 0.35)); rect(vx, vy, 4, 1, mix(rc, W, 0.35)); rect(vx + 1, vy + 1, 2, 1, mix(rc, K, 0.55));
        }
      }
      if (hgt >= 8) for (let i = a + 3; i < a + w - 1; i += 4) rect(i, b + d - hgt + 1, 1, hgt - 2, mix(wc, K, 0.1));
    };
    const cyl = (cx, cy, r, hgt, col, top) => {
      x.fillStyle = f(col); x.fillRect(cx - r, cy - hgt, r * 2, hgt);
      x.fillStyle = f(mix(P[col] || col, W, 0.25)); x.fillRect(cx - r, cy - hgt, Math.max(1, r * 0.5), hgt);
      x.fillStyle = f(mix(P[col] || col, K, 0.3)); x.fillRect(cx + r - Math.max(1, r * 0.4), cy - hgt, Math.max(1, r * 0.4), hgt);
      x.fillStyle = f(top || mix(P[col] || col, W, 0.15)); x.beginPath(); x.ellipse(cx, cy - hgt, r, r * 0.45, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = f(col); x.beginPath(); x.ellipse(cx, cy, r, r * 0.45, 0, 0, Math.PI); x.fill();
    };
    const pad = (a, b, w, h) => {
      rect(a, b, w, h, 'C'); rect(a, b + h - 2, w, 2, 'CD'); rect(a, b, w, 1, 'CL');
      x.fillStyle = f('CD', 0.5); for (let i = a + 12; i < a + w; i += 12) x.fillRect(i, b, 1, h); for (let j = b + 12; j < b + h; j += 12) x.fillRect(a, j, w, 1);
    };
    const win = (a, b, n, gap = 4, col = 'GL') => { for (let i = 0; i < n; i++) rect(a + i * gap, b, 2, 2, col); };
    const stripe = (a, b, w, h) => { for (let i = 0; i < w; i++) rect(a + i, b, 1, h, ((i >> 1) & 1) ? 'Y' : 'MDD'); };
    const flag = (a, b, fr) => { rect(a, b - 12, 1, 13, 'MD'); const wv = fr & 1; rect(a + 1, b - 12 + wv, 5, 3, 'T'); rect(a + 6, b - 11 + (1 - wv), 1, 2, 'TD'); };
    return { rect, box, cyl, pad, win, stripe, flag, f };
  }
  const BDRAW = {
    cantiere(x, D, fr) {
      D.pad(0, 0, 72, 72);
      D.box(4, 10, 64, 52, 16, 'MD', 'M');
      D.stripe(4, 52, 64, 3);
      D.rect(24, 40, 24, 22, 'MDD'); D.rect(26, 42, 20, 2, 'Y');
      D.box(10, 4, 20, 18, 10, 'T', 'TD');
      D.win(13, 8, 4, 4, 'GL');
      // gru
      const s = [0, 1, 2, 1][fr & 3];
      D.rect(54, -14, 3, 40, 'Y'); D.rect(30 + s * 3, -14, 30, 3, 'Y'); D.rect(32 + s * 3, -11, 1, 14 + s * 2, 'MDD'); D.rect(30 + s * 3, 3 + s * 2, 5, 3, 'MD');
      D.rect(60, 14, 6, 6, 'T');
    },
    centrale(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(4, 18, 40, 26, 10, 'M', 'MD'); D.win(8, 32, 8, 4, 'Y');
      D.cyl(14, 22, 8, 22, 'CL', 'CDD'); D.cyl(34, 22, 8, 22, 'CL', 'CDD');
      D.rect(6, 6, 16, 2, 'T'); D.rect(26, 6, 16, 2, 'T');
    },
    centraleAv(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(3, 16, 42, 28, 12, 'MD', 'MDD'); D.win(7, 32, 9, 4, 'Y');
      D.cyl(11, 20, 6, 26, 'CL', 'CDD'); D.cyl(24, 20, 6, 30, 'CL', 'CDD'); D.cyl(37, 20, 6, 26, 'CL', 'CDD');
      D.rect(5, 4, 38, 2, 'T');
    },
    raffineria(x, D, fr) {
      D.pad(0, 0, 72, 72);
      D.rect(18, 56, 36, 16, 'MDD'); D.stripe(18, 56, 36, 2);
      D.box(4, 22, 40, 34, 16, 'M', 'MD'); D.win(8, 42, 8, 4, 'GL');
      D.cyl(56, 26, 10, 26, 'Y', 'YD'); D.cyl(56, 52, 9, 14, 'Y', 'YD');
      D.rect(40, 18, 10, 3, 'MD'); D.rect(10, 0, 26, 4, 'T');
      D.rect(30, 6, 4, 4, (fr & 2) ? 'GO' : 'YD');
    },
    silo(x, D) { D.pad(0, 0, 24, 24); D.cyl(12, 18, 9, 18, 'CL', 'CD'); D.rect(5, 6, 14, 2, 'T'); },
    caserma(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(4, 12, 40, 30, 12, 'O', 'OD'); D.rect(20, 32, 8, 10, 'MDD'); D.win(8, 30, 3, 4, 'GL'); D.win(32, 30, 3, 4, 'GL');
      D.rect(4, 0, 40, 3, 'T');
      for (let i = 0; i < 6; i++) D.rect(2 + i * 7, 43, 6, 4, i & 1 ? 'BRL' : 'BR');
      D.flag(40, 0, fr);
    },
    officina(x, D, fr) {
      D.pad(0, 0, 72, 72);
      D.box(2, 8, 68, 56, 20, 'M', 'MD');
      for (let i = 0; i < 4; i++) D.rect(8 + i * 15, -6, 10, 4, 'GL');
      D.rect(18, 40, 36, 24, 'MDD');
      const open = [0, 4, 8, 4][fr & 3];
      for (let i = 0; i < 24 - open * 2; i += 3) D.rect(18, 40 + i, 36, 2, 'MD');
      D.stripe(18, 38, 36, 2); D.rect(2, -10, 68, 3, 'T');
    },
    radar(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(6, 16, 36, 28, 12, 'M', 'MD'); D.win(10, 34, 7, 4, 'GL'); D.rect(6, 2, 36, 2, 'T');
      // parabola che gira
      const a = fr / 8 * Math.PI * 2, w = Math.abs(Math.cos(a)) * 13 + 3;
      D.rect(23, -6, 2, 12, 'MD');
      x.fillStyle = D.f('CL'); x.beginPath(); x.ellipse(24, -8, w, 8, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = D.f('CD'); x.beginPath(); x.ellipse(24 + Math.cos(a) * 2, -8, Math.max(1, w - 4), 5, 0, 0, Math.PI * 2); x.fill();
      D.rect(23 + Math.round(Math.cos(a) * 6), -9, 2, 2, 'R');
    },
    riparazioni(x, D, fr) {
      D.pad(0, 0, 72, 48);
      D.rect(4, 8, 44, 36, 'CD');
      for (let i = 0; i < 44; i += 4) D.rect(4 + i, 8, 2, 36, 'C');
      D.stripe(4, 8, 44, 2); D.stripe(4, 42, 44, 2);
      D.box(50, 12, 20, 30, 14, 'M', 'MD'); D.rect(55, 20, 10, 3, 'T');
      D.rect(57, 30, 6, 2, 'WH'); D.rect(59, 28, 2, 6, 'WH');
      D.rect(24, 24, 4, 4, (fr & 2) ? 'GRN' : 'MD');
    },
    tecnologico(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(4, 16, 40, 28, 8, 'M', 'MD');
      x.fillStyle = D.f('GLD'); x.beginPath(); x.ellipse(24, 14, 16, 12, 0, Math.PI, 0); x.fill();
      x.fillStyle = D.f('GL'); x.beginPath(); x.ellipse(20, 10, 7, 5, 0, Math.PI, 0); x.fill();
      D.rect(23, -10, 2, 12, 'MD'); D.rect(22, -12, 4, 3, (fr & 2) ? 'RED' : 'R');
      D.rect(6, 36, 36, 2, 'T');
    },
    eliporto(x, D, fr) {
      D.pad(0, 0, 48, 48);
      x.fillStyle = D.f('CD'); x.beginPath(); x.arc(22, 26, 18, 0, Math.PI * 2); x.fill();
      x.fillStyle = D.f('Y'); x.beginPath(); x.arc(22, 26, 15, 0, Math.PI * 2); x.fill();
      x.fillStyle = D.f('CD'); x.beginPath(); x.arc(22, 26, 13, 0, Math.PI * 2); x.fill();
      D.rect(16, 18, 3, 16, 'WH'); D.rect(26, 18, 3, 16, 'WH'); D.rect(16, 25, 13, 3, 'WH');
      D.box(40, 8, 7, 10, 18, 'T', 'TD'); D.rect(41, -9, 5, 2, 'GL');
    },
    aeroporto(x, D, fr) {
      D.pad(0, 0, 72, 48);
      D.rect(2, 22, 68, 22, 'CDD');
      for (let i = 6; i < 66; i += 10) D.rect(i, 32, 6, 2, 'WH');
      D.box(6, 6, 28, 16, 14, 'O', 'OD'); D.rect(10, 12, 20, 10, 'MDD');
      D.box(50, 4, 12, 12, 20, 'M', 'MD'); D.rect(50, -16, 12, 4, 'GL');
      D.rect(54, -22, 1, 6, 'MD'); D.rect(55, -22, 4, 3, 'T');
      D.rect(64, 18, 3, 3, (fr & 2) ? 'RED' : 'R');
    },
    cantiereNavale(x, D, fr) {
      x.fillStyle = 'rgba(0,0,0,.15)'; x.fillRect(0, 0, 72, 72);
      D.rect(0, 0, 72, 10, 'WD'); D.rect(0, 62, 72, 10, 'WD'); D.rect(0, 0, 10, 72, 'WD');
      for (let i = 0; i < 72; i += 6) { D.rect(i, 0, 1, 10, 'WDD'); D.rect(i, 62, 1, 10, 'WDD'); }
      D.box(2, 2, 22, 14, 12, 'M', 'MD'); D.rect(4, -6, 18, 2, 'T');
      const s = fr & 3;
      D.rect(60, -10, 3, 72, 'Y'); D.rect(30 + s * 2, -10, 34, 3, 'Y'); D.rect(34 + s * 2, -7, 1, 30, 'MDD');
    },
    portale(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.box(4, 24, 40, 20, 6, 'M', 'MD');
      x.strokeStyle = D.f('ML'); x.lineWidth = 5; x.beginPath(); x.ellipse(24, 12, 16, 16, 0, Math.PI, 0); x.stroke();
      x.strokeStyle = D.f('T'); x.lineWidth = 2; x.beginPath(); x.ellipse(24, 12, 16, 16, 0, Math.PI, 0); x.stroke();
      const g = (fr & 3) / 3;
      x.fillStyle = `rgba(${130 + g * 100},${200 + g * 50},255,.85)`; x.beginPath(); x.ellipse(24, 14, 11, 10, 0, Math.PI, 0); x.fill();
    },
    siloMissili(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.rect(6, 6, 36, 36, 'CD'); D.rect(8, 8, 32, 32, 'CDD');
      D.rect(9, 9, 14, 30, 'MD'); D.rect(25, 9, 14, 30, 'MD'); D.rect(23, 9, 2, 30, 'MDD');
      D.stripe(6, 4, 36, 2); D.stripe(6, 42, 36, 2);
      D.rect(2, 2, 4, 4, (fr & 2) ? 'RED' : 'R');
    },
    stasi(x, D, fr) {
      D.pad(0, 0, 48, 48);
      x.fillStyle = D.f('MD'); x.beginPath(); x.moveTo(4, 44); x.lineTo(24, -6); x.lineTo(44, 44); x.fill();
      x.fillStyle = D.f('M'); x.beginPath(); x.moveTo(4, 44); x.lineTo(24, -6); x.lineTo(24, 44); x.fill();
      const g = [0.5, 0.75, 1, 0.75][fr & 3];
      x.fillStyle = `rgba(255,${60 + g * 80},40,${g})`; x.beginPath(); x.arc(24, 22, 6, 0, Math.PI * 2); x.fill();
      D.rect(8, 40, 32, 3, 'T');
    },
    pozzo(x, D, fr) {
      D.pad(0, 0, 48, 48);
      D.cyl(36, 38, 8, 14, 'CL', 'CD');
      const nod = [0, 2, 4, 2][fr & 3];
      D.rect(12, 14, 3, 26, 'MDD'); D.rect(18, 14, 3, 26, 'MDD');
      D.rect(4, 10 + nod, 26, 4, 'BR'); D.rect(26, 8 + nod, 6, 8, 'MD');
      D.rect(6, 14 + nod, 2, 24 - nod, 'MD');
      D.flag(42, 20, fr);
    },
    muro(x, D, fr, mask) {
      const n = mask & 1, e = mask & 2, s = mask & 4, w = mask & 8;
      D.rect(4, 4, 16, 16, 'C'); D.rect(4, -2, 16, 6, 'CL');
      if (n) D.rect(4, -8, 16, 12, 'C');
      if (e) { D.rect(20, 4, 4, 16, 'C'); D.rect(20, -2, 4, 6, 'CL'); }
      if (w) { D.rect(0, 4, 4, 16, 'C'); D.rect(0, -2, 4, 6, 'CL'); }
      if (s) D.rect(4, 20, 16, 4, 'C');
      D.rect(4, 18, 16, 2, 'CD'); D.rect(18, -2, 2, 22, 'CD');
    },
    bunker(x, D) {
      x.fillStyle = D.f('CD'); x.beginPath(); x.ellipse(12, 15, 11, 8, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = D.f('C'); x.beginPath(); x.ellipse(12, 11, 10, 8, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = D.f('CL'); x.beginPath(); x.ellipse(10, 8, 5, 3, 0, 0, Math.PI * 2); x.fill();
      D.rect(5, 13, 14, 2, 'MDD'); D.rect(9, 4, 6, 2, 'T');
    },
    torretta(x, D) { D.rect(2, 6, 20, 16, 'CD'); D.rect(2, 2, 20, 6, 'C'); D.rect(2, 20, 20, 2, 'CDD'); },
    batteriaAA(x, D) { D.rect(2, 6, 20, 16, 'CD'); D.rect(2, 2, 20, 6, 'C'); D.stripe(2, 20, 20, 2); },
    disturbo(x, D, fr) {
      D.rect(4, 14, 16, 8, 'CD'); D.rect(10, -12, 4, 28, 'MD');
      const s = [6, 3, 0, 3][fr & 3];
      D.rect(12 - s - 1, -14, s * 2 + 2, 4, 'T'); D.rect(11, -18, 2, 4, (fr & 2) ? 'CY' : 'GL');
    },
    torreFiamme(x, D) {
      D.box(3, 8, 18, 14, 10, 'MD', 'MDD'); D.rect(10, -6, 4, 6, 'MDD'); D.rect(5, 0, 4, 2, 'OR'); D.rect(15, 0, 4, 2, 'OR'); D.rect(3, 18, 18, 2, 'T');
    },
    torreArco(x, D, fr) {
      D.rect(4, 14, 16, 8, 'MDD'); D.rect(8, -10, 8, 26, 'MD'); D.rect(9, -10, 2, 26, 'ML');
      for (let i = 0; i < 4; i++) D.rect(5, -6 + i * 6, 14, 2, 'CD');
      x.fillStyle = (fr & 2) ? '#bfe8ff' : '#7fc4ff'; x.beginPath(); x.arc(12, -13, 4, 0, Math.PI * 2); x.fill();
      D.rect(4, 18, 16, 2, 'T');
    },
    sam(x, D) { D.rect(2, 4, 44, 18, 'CD'); D.rect(2, 2, 44, 4, 'C'); D.stripe(2, 20, 44, 2); },
  };
  // edificio: anim = fotogramma, dmg = danneggiato, mask = vicini (muri)
  function building(t, ci, fr = 0, dmg = false, mask = 0) {
    const key = 'B|' + t + '|' + ci + '|' + fr + '|' + (dmg ? 1 : 0) + '|' + mask;
    let c = cache.get(key);
    if (c) return c;
    const d = BUILDINGS[t], o = bctx(d.w, d.h), P = palOf(ci);
    const D = drawB(o.x, P);
    (BDRAW[t] || ((x, D) => D.box(2, 8, d.w * CELL - 4, d.h * CELL - 12, 10, 'M', 'MD')))(o.x, D, fr, mask);
    if (dmg) {
      const x = o.x, cw = d.w * CELL, ch = d.h * CELL;
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = 'rgba(30,20,10,.28)'; x.fillRect(0, -HT, cw, ch + HT);
      const r = mulberry32(hashStr(t));
      x.fillStyle = 'rgba(15,10,5,.7)';
      for (let i = 0; i < cw * ch / 60; i++) x.fillRect(Math.floor(r() * cw), Math.floor(r() * (ch + HT)) - HT, 2 + Math.floor(r() * 3), 1 + Math.floor(r() * 2));
      x.globalCompositeOperation = 'source-over';
    }
    finish(o.c, hashStr(t) ^ fr);
    c = o.c; cache.set(key, c);
    return c;
  }
  // rifinitura: grana del materiale e contorno scuro attorno alla sagoma (come i mezzi)
  function finish(c, seed) {
    const x = c.getContext('2d'), W2 = c.width, H2 = c.height, im = x.getImageData(0, 0, W2, H2), d = im.data;
    const a = new Uint8Array(W2 * H2);
    for (let k = 0; k < W2 * H2; k++) a[k] = d[k * 4 + 3] > 100 ? 1 : 0;
    for (let y = 0; y < H2; y++) for (let xx = 0; xx < W2; xx++) {
      const k = y * W2 + xx, o = k * 4;
      if (a[k]) {
        let h = Math.imul(xx * 73856093 ^ y * 19349663 ^ seed, 0x45d9f3b); h ^= h >>> 15;
        const n = ((h & 255) / 255 - 0.5) * 14;
        d[o] = clamp(d[o] + n, 0, 255); d[o + 1] = clamp(d[o + 1] + n, 0, 255); d[o + 2] = clamp(d[o + 2] + n, 0, 255);
      } else if ((xx > 0 && a[k - 1]) || (xx < W2 - 1 && a[k + 1]) || (y > 0 && a[k - W2]) || (y < H2 - 1 && a[k + W2])) {
        d[o] = 16; d[o + 1] = 16; d[o + 2] = 22; d[o + 3] = 170;
      }
    }
    x.putImageData(im, 0, 0);
  }
  // ombra proiettata dal sole (alto a sinistra): la sagoma si allunga sul terreno verso destra
  function bshadow(t) {
    const key = 'BS|' + t;
    let c = cache.get(key); if (c) return c;
    const s = building(t, -1, 0, false, t === 'muro' ? 15 : 0), w = s.width, h = s.height;
    c = mk(w + 40, h); const x = c.getContext('2d');
    const src = s.getContext('2d').getImageData(0, 0, w, h).data, im = x.createImageData(w + 40, h), d = im.data;
    const base = h;   // la riga del terreno è il fondo dello sprite
    for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
      if (src[(y * w + xx) * 4 + 3] < 100) continue;
      const up = base - y, sx = Math.round(xx + up * 0.55), sy = Math.round(base - up * 0.45);
      for (let j = 0; j < 2; j++) { const yy = sy - j; if (yy < 0 || yy >= h || sx >= w + 40) continue; const o = (yy * (w + 40) + sx) * 4; d[o] = 8; d[o + 1] = 10; d[o + 2] = 26; d[o + 3] = 92; }
    }
    x.putImageData(im, 0, 0);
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
    x.imageSmoothingEnabled = false;
    if (BUILDINGS[t]) {
      const s = building(t, ci, 0, false, t === 'muro' ? 10 : 0), k = Math.min(56 / s.width, 44 / s.height, 1.5);
      x.drawImage(s, Math.round(32 - s.width * k / 2), Math.round(24 - s.height * k / 2), Math.round(s.width * k), Math.round(s.height * k));
      if (TUR[t]) { const tu = turret(t, ci, 28), k2 = k; x.drawImage(tu, Math.round(32 - tu.width * k2 / 2), Math.round(24 - tu.height * k2 / 2 + 2), Math.round(tu.width * k2), Math.round(tu.height * k2)); }
    } else if (UNITS[t].cat === 'inf') {
      const s = inf(t, ci, 1, 'stand'); x.drawImage(s, 18, 4, 28, 32);
      if (t !== 'cane') { const s2 = inf(t, ci, 3, 'stand'); x.globalAlpha = 0.7; x.drawImage(s2, 34, 14, 21, 24); x.globalAlpha = 1; }
    } else {
      const s = body(t, ci, 28), k = 2.2 * 24 / s.width * (s.width > 30 ? 1.25 : 1);
      x.drawImage(s, Math.round(32 - s.width * k / 2), Math.round(24 - s.height * k / 2), Math.round(s.width * k), Math.round(s.height * k));
      if (TUR[t]) { const tu = turret(t, ci, 28); x.drawImage(tu, Math.round(32 - tu.width * k / 2), Math.round(24 - tu.height * k / 2), Math.round(tu.width * k), Math.round(tu.height * k)); }
    }
    cache.set(key, c);
    return c;
  }
  const iconURL = new Map();
  function iconSrc(t, ci) { const k = t + '|' + ci; if (!iconURL.has(k)) iconURL.set(k, icon(t, ci).toDataURL()); return iconURL.get(k); }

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

  return { body, shadow, bshadow, turret, hasTurret, inf, building, B_FRAMES, rubble, icon, iconSrc, crate, mine, palOf, mix, css, HT, BODY, SIZE };
})();
