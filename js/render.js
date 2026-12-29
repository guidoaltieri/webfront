'use strict';
/* WebFrontline – grafica della partita: terreno (generato pixel per pixel con bordi irregolari), minerale,
   edifici e unità ordinati per profondità, proiettili, esplosioni e fumo, nebbia di guerra, minimappa.
   La grafica legge lo stato del motore senza modificarlo (usa Math.random liberamente: non conta per il
   determinismo). Disegna a risoluzione "pixel" e il canvas viene ingrandito senza sfumature. */

const Renderer = (() => {
  let cv, ctx, g = null, me = -1, revealAll = false;
  const cam = { x: 0, y: 0, w: 0, h: 0, zoom: 2, shake: 0 };
  let terrain = null, ter2 = null, fogCv = null, fogCtx = null, fogImg = null;
  let vis = null, seen = null, visTick = -1, visDirty = true;
  let parts = [], decals = [], texts = [], corpses = [], fx = [], rubbleList = [], tracks = [], sparkles = [];
  let cloudCv = null, vignCv = null, fogBig = null, treeList = [];
  const lastFire = new Map();
  const ui = { sel: new Set(), hover: 0, place: null, box: null, mode: null, cursor: null, groups: {} };
  const settings = { bars: 'sel' };
  let time = 0, flash = 0;
  const sfx = (n, x, y, v) => { if (typeof SFX !== 'undefined') SFX.at(n, x, y, v); };
  /* Vista isometrica 2:1. Il motore lavora in coordinate del mondo (x est, y sud, pixel); lo schermo
     ("spazio S") ha sx = x − y, sy = (x + y)/2 − z. Le cose a terra (terreno, nebbia, segni) si disegnano
     con la trasformazione affine del canvas, quelle in piedi (edifici, mezzi, alberi) dritte nel punto proiettato. */
  const toS = (x, y, z = 0) => ({ x: x - y, y: (x + y) / 2 - z });
  const toW = (sx, sy) => ({ x: sy + sx / 2, y: sy - sx / 2 });
  // direzione del mondo (32 passi) → una delle 8 direzioni dello schermo per i fanti
  const sdir8 = f => { const v = DIRV[f]; return ((Math.round(Math.atan2((v[0] + v[1]) / 2, v[0] - v[1]) / (Math.PI / 4)) % 8) + 8) % 8; };
  const sdirv = f => { const v = DIRV[f]; return [v[0] - v[1], (v[0] + v[1]) / 2]; };

  /* ---------- palette del terreno per tema ---------- */
  const THEME = {
    temperato: { grass: [[78, 122, 56], [84, 130, 60], [72, 114, 50], [90, 136, 64], [80, 126, 52]], sand: [[200, 180, 122], [190, 170, 112], [208, 190, 134]], road: [[146, 124, 92], [136, 114, 84], [154, 132, 100]],
      water: [[38, 84, 136], [34, 78, 128], [42, 90, 142]], rock: [[118, 112, 104], [132, 126, 116], [104, 98, 92]], tree: [[40, 92, 40], [50, 108, 46], [30, 74, 32]], trunk: [92, 64, 40], foam: [150, 196, 220], mini: { grass: [70, 112, 50], sand: [190, 170, 112], water: [36, 80, 130], rock: [110, 104, 96], tree: [36, 82, 36], road: [140, 118, 88] } },
    deserto: { grass: [[204, 172, 112], [196, 164, 104], [210, 180, 120], [200, 168, 108]], sand: [[222, 200, 146], [214, 192, 138], [228, 208, 156]], road: [[170, 140, 100], [160, 130, 92]],
      water: [[44, 110, 140], [40, 102, 132], [48, 118, 148]], rock: [[160, 104, 74], [176, 118, 84], [140, 90, 64]], tree: [[96, 130, 60], [110, 146, 70], [80, 112, 50]], trunk: [120, 90, 60], foam: [170, 214, 220], mini: { grass: [200, 168, 108], sand: [220, 198, 144], water: [44, 108, 140], rock: [158, 102, 72], tree: [96, 128, 60], road: [166, 136, 96] } },
    inverno: { grass: [[226, 232, 238], [216, 224, 232], [234, 238, 244], [208, 218, 228]], sand: [[170, 160, 150], [160, 150, 140], [180, 172, 162]], road: [[150, 146, 144], [140, 136, 134]],
      water: [[60, 100, 140], [54, 92, 132], [68, 110, 150]], rock: [[110, 116, 124], [126, 132, 140], [96, 102, 110]], tree: [[44, 80, 64], [56, 96, 76], [36, 66, 54]], trunk: [80, 60, 44], foam: [220, 236, 248], mini: { grass: [220, 228, 236], sand: [166, 156, 146], water: [58, 98, 138], rock: [110, 116, 124], tree: [44, 80, 64], road: [146, 142, 140] } },
  };
  let TH = THEME.temperato;

  // PROVA «grafica realistica» (?real=1): la tela è fitta quanto lo schermo (non più a quadrettoni) e tutto il disegno,
  // che resta in pixel di gioco, viene ingrandito di RS; gli sprite a tripla definizione (c.q) si disegnano rimpiccioliti.
  const REAL = Sprites.REAL;
  let RS = 1, grainPat = null;
  // nitidezza automatica (solo grafica realistica): se i fotogrammi sono lenti la tela si disegna a risoluzione più bassa
  let rq = 1, accT = 0, accN = 0, lowQ = false;
  const MAXPIX = 2600000;   // oltre, la tela costa troppo anche a una buona scheda grafica (schermi 4K, retina grandi)
  function init(canvas) {
    cv = canvas; ctx = cv.getContext('2d');
    if (REAL) {
      cv.style.imageRendering = 'auto';
      const st = ctx.setTransform.bind(ctx), di = ctx.drawImage.bind(ctx);
      ctx.setTransform = (a, b, c, d, e, f) => st(a * RS, b * RS, c * RS, d * RS, e * RS, f * RS);
      ctx.drawImage = function (im, a, b, c, d, e, f, g2, h) {
        const q = im.q || 1, n = arguments.length;
        if (n === 3) return q === 1 ? di(im, a, b) : di(im, a, b, im.width / q, im.height / q);
        if (n === 5) return di(im, a, b, c, d);
        return q === 1 ? di(im, a, b, c, d, e, f, g2, h) : di(im, a * q, b * q, c * q, d * q, e, f, g2, h);
      };
    }
    resize();
  }
  function resize() {
    if (!cv) return;
    const dpr = 1;
    const W = Math.max(320, window.innerWidth), H = Math.max(240, window.innerHeight);
    cam.w = Math.ceil(W / cam.zoom * dpr); cam.h = Math.ceil(H / cam.zoom * dpr);
    RS = REAL ? Math.max(1, Math.min(cam.zoom * Math.min(2, window.devicePixelRatio || 1) * rq * (lowQ ? 0.5 : 1), Math.sqrt(MAXPIX / (cam.w * cam.h)))) : 1;
    cv.width = Math.ceil(cam.w * RS); cv.height = Math.ceil(cam.h * RS);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    ctx.imageSmoothingEnabled = REAL; ctx.imageSmoothingQuality = 'medium';
    clampCam();
  }
  // il centro della visuale è in coordinate dello schermo: si rimette lì dopo il cambio (centerOn vuole coordinate
  // del mondo: passandogli quelle dello schermo la visuale saltava in un angolo buio della mappa)
  function setZoom(z) {
    const cx = cam.x + cam.w / 2, cy = cam.y + cam.h / 2;
    cam.zoom = clamp(Math.round(z) || 2, 1, 4); resize();
    cam.x = Math.round(cx - cam.w / 2); cam.y = Math.round(cy - cam.h / 2); clampCam();
  }

  /* ---------- nuova partita ---------- */
  function setGame(game, player, opt = {}) {
    g = game; me = player; revealAll = !!opt.reveal;
    TH = THEME[g.map.theme] || THEME.temperato;
    parts = []; decals = []; texts = []; corpses = []; fx = []; rubbleList = []; tracks = []; sparkles = []; lastFire.clear();
    ui.sel.clear(); ui.groups = {}; ui.place = null; ui.box = null; ui.mode = null;
    vis = new Uint8Array(g.W * g.H); seen = new Uint8Array(g.W * g.H); visTick = -1; visDirty = true;
    buildTerrain();
    fogCv = document.createElement('canvas'); fogCv.width = g.W; fogCv.height = g.H; fogCtx = fogCv.getContext('2d'); fogImg = fogCtx.createImageData(g.W, g.H);
    const p = g.players[me];
    if (p) { const s = g.map.spawns[p.start]; centerOn(s.x * CELL, s.y * CELL); }
    else centerOn(g.W * CELL / 2, g.H * CELL / 2);
  }
  function setReveal(v) { revealAll = v; visDirty = true; }
  function setPlayer(p) { me = p; visDirty = true; seen.fill(0); }

  // rumore a reticolo per la grafica
  function vnoise(seed, step) {
    const r = mulberry32(seed), N = 64, gr = new Float32Array(N * N);
    for (let i = 0; i < gr.length; i++) gr[i] = r();
    return (x, y) => {
      const fx = x / step, fy = y / step, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const a = gr[(iy & 63) * N + (ix & 63)], b = gr[(iy & 63) * N + ((ix + 1) & 63)], c = gr[((iy + 1) & 63) * N + (ix & 63)], d = gr[((iy + 1) & 63) * N + ((ix + 1) & 63)];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  }
  const h2 = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

  // rampe di colore dallo scuro al chiaro per tema (si sceglie col rumore e un leggero retino: chiazze in pixel art)
  const RAMP = {
    temperato: { grass: [[56, 96, 42], [66, 110, 48], [76, 122, 54], [88, 134, 60], [102, 146, 66], [118, 156, 74]], sand: [[176, 156, 104], [192, 172, 118], [206, 188, 132], [218, 202, 148]],
      road: [[118, 98, 72], [134, 112, 84], [148, 126, 96], [160, 140, 108]], rock: [[70, 66, 64], [96, 92, 88], [118, 112, 104], [138, 132, 122], [160, 154, 144]],
      water: [[64, 150, 170], [44, 118, 156], [34, 92, 140], [28, 72, 120], [22, 58, 102]], tuft: [[44, 80, 34], [126, 166, 80]], wet: [150, 128, 88] },
    deserto: { grass: [[178, 142, 90], [190, 154, 100], [200, 166, 110], [210, 178, 120], [220, 190, 132], [228, 202, 146]], sand: [[214, 190, 136], [224, 202, 148], [232, 212, 160], [240, 222, 174]],
      road: [[150, 120, 84], [164, 134, 96], [176, 146, 106], [188, 158, 116]], rock: [[104, 62, 44], [132, 82, 58], [156, 102, 72], [176, 120, 86], [196, 140, 102]],
      water: [[70, 170, 170], [48, 136, 158], [38, 108, 142], [30, 86, 124], [24, 70, 106]], tuft: [[150, 120, 76], [236, 214, 160]], wet: [170, 140, 96] },
    inverno: { grass: [[184, 198, 216], [198, 210, 226], [212, 222, 236], [224, 232, 244], [236, 241, 250], [246, 249, 253]], sand: [[150, 140, 132], [166, 156, 146], [180, 170, 160], [194, 186, 176]],
      road: [[124, 120, 120], [138, 134, 134], [150, 146, 146], [162, 158, 158]], rock: [[64, 70, 80], [86, 92, 104], [108, 114, 126], [130, 136, 146], [176, 184, 196]],
      water: [[90, 150, 180], [64, 120, 160], [48, 96, 140], [38, 78, 122], [30, 62, 104]], tuft: [[160, 176, 198], [255, 255, 255]], wet: [120, 112, 108] },
  };
  let RP = RAMP.temperato;
  const ramp = (arr, v) => arr[Math.max(0, Math.min(arr.length - 1, Math.floor(v * arr.length)))];
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v / 16 - 0.47) * 0.16);

  // distanza (in pixel, chamfer 3-4) dalle sorgenti: src[k] = 1
  function chamfer(src, W, H, cap) {
    const D = new Uint16Array(W * H), INF = cap * 3;
    for (let k = 0; k < W * H; k++) D[k] = src[k] ? 0 : INF;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x; let v = D[k]; if (!v) continue;
      if (x > 0 && D[k - 1] + 3 < v) v = D[k - 1] + 3;
      if (y > 0) { if (D[k - W] + 3 < v) v = D[k - W] + 3; if (x > 0 && D[k - W - 1] + 4 < v) v = D[k - W - 1] + 4; if (x < W - 1 && D[k - W + 1] + 4 < v) v = D[k - W + 1] + 4; }
      D[k] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const k = y * W + x; let v = D[k]; if (!v) continue;
      if (x < W - 1 && D[k + 1] + 3 < v) v = D[k + 1] + 3;
      if (y < H - 1) { if (D[k + W] + 3 < v) v = D[k + W] + 3; if (x < W - 1 && D[k + W + 1] + 4 < v) v = D[k + W + 1] + 4; if (x > 0 && D[k + W - 1] + 4 < v) v = D[k + W - 1] + 4; }
      D[k] = v;
    }
    return D;   // unità: 1/3 di pixel
  }

  function buildTerrain() {
    const W = g.W * CELL, H = g.H * CELL;
    RP = RAMP[g.map.theme] || RAMP.temperato;
    terrain = document.createElement('canvas'); terrain.width = W; terrain.height = H;
    const tc = terrain.getContext('2d'), img = tc.createImageData(W, H), d = img.data;
    const nj1 = vnoise(g.seed ^ 11, 9), nj2 = vnoise(g.seed ^ 22, 9), nb = vnoise(g.seed ^ 33, 90), nm = vnoise(g.seed ^ 66, 26), nf = vnoise(g.seed ^ 44, 5), nw = vnoise(g.seed ^ 77, 14);
    const pt = new Uint8Array(W * H), wat = new Uint8Array(W * H), land = new Uint8Array(W * H);
    const tAt = (cx, cy) => g.ter[clamp(cy, 0, g.H - 1) * g.W + clamp(cx, 0, g.W - 1)];
    // sotto gli alberi: il terreno più comune lì attorno (un albero isolato nella sabbia sta sulla sabbia)
    const under = new Uint8Array(g.W * g.H);
    for (let k = 0; k < g.W * g.H; k++) if (g.ter[k] === T.TREE) {
      const cnt = {}; let best = T.GRASS, bn = 0; const cx = k % g.W, cy = (k / g.W) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const t = tAt(cx + dx, cy + dy); if (t === T.TREE || t === T.WATER || t === T.ROCK) continue; cnt[t] = (cnt[t] || 0) + 1; if (cnt[t] > bn) { bn = cnt[t]; best = t; } }
      under[k] = best;
    }
    const treeGround = (cx, cy) => under[clamp(cy, 0, g.H - 1) * g.W + clamp(cx, 0, g.W - 1)] || T.GRASS;
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      const jx = (nj1(X, Y) - 0.5) * 12, jy = (nj2(X, Y) - 0.5) * 12;
      let t = tAt(Math.floor((X + jx) / CELL), Math.floor((Y + jy) / CELL));
      const own = tAt(Math.floor(X / CELL), Math.floor(Y / CELL));
      if (t === T.TREE) t = treeGround(Math.floor((X + jx) / CELL), Math.floor((Y + jy) / CELL));
      if (own === T.ROCK && t !== T.ROCK && (t === T.WATER)) t = T.ROCK;
      const k = Y * W + X;
      pt[k] = t; if (t === T.WATER) wat[k] = 1; else land[k] = 1;
    }
    const dW = chamfer(wat, W, H, 40), dL = chamfer(land, W, H, 80);   // distanza dall'acqua / dalla terra
    for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
      const k = Y * W + X, t = pt[k];
      const dith = BAYER[(Y & 3) * 4 + (X & 3)], big = nb(X, Y), mid = nm(X, Y), fine = nf(X, Y), r = h2(X, Y);
      let c;
      switch (t) {
        case T.WATER: {
          const dist = dL[k] / 3;                               // pixel dalla riva
          if (dist <= 1.5 + fine * 1.5) { c = g.map.theme === 'inverno' ? [236, 244, 250] : [196, 226, 236]; break; }
          const dep = Math.min(1, dist / 46) * 0.85 + (big - 0.5) * 0.25 + dith;
          c = ramp(RP.water, dep).slice();
          // increspature fisse (diagonali morbide)
          const wv = nw(X + Y * 0.6, Y * 1.8);
          if (wv > 0.7 && dist > 4) c = Sprites.mix(c, [220, 240, 255], (wv - 0.7) * 0.9);
          if (dist < 6) c = Sprites.mix(c, [200, 235, 240], (6 - dist) / 14);
          break;
        }
        case T.ROCK: {
          // parete della scogliera: pixel di roccia con terreno basso poco più giù
          let face = 0; for (let i = 1; i <= 9; i++) if (Y + i < H && pt[k + i * W] !== T.ROCK) { face = i; break; }
          const top = (Y >= 2 && pt[k - 2 * W] !== T.ROCK) || (Y >= 1 && pt[k - W] !== T.ROCK);
          if (face) {
            const strata = h2(X >> 1, 0) * 0.3 + ((Y + (h2(X >> 2, 1) * 3 | 0)) % 4 === 0 ? -0.15 : 0);
            c = ramp(RP.rock, 0.05 + (9 - face) / 9 * 0.35 + strata + dith).slice();
          } else {
            c = ramp(RP.rock, 0.45 + (mid - 0.5) * 0.5 + (fine - 0.5) * 0.35 + dith).slice();
            if (top) c = ramp(RP.rock, 0.95);
          }
          break;
        }
        case T.SAND: c = ramp(RP.sand, 0.5 + (mid - 0.5) * 0.7 + (r - 0.5) * 0.2 + dith).slice(); break;
        case T.ROAD: c = ramp(RP.road, 0.5 + (fine - 0.5) * 0.8 + (r - 0.5) * 0.3 + dith).slice(); break;
        default: c = ramp(RP.grass, 0.5 + (big - 0.5) * 0.65 + (mid - 0.5) * 0.5 + (r - 0.5) * 0.12 + dith).slice();
      }
      if (t !== T.WATER) {
        // riva: sabbia asciutta, poi bagnata vicino all'acqua
        const dw = dW[k] / 3, beach = 5 + fine * 4;
        if (t !== T.ROCK && dw < beach) {
          const sand = ramp(RP.sand, 0.55 + (r - 0.5) * 0.3 + dith);
          c = dw < 2.5 ? Sprites.mix(sand, RP.wet, 0.55) : Sprites.mix(sand, c, Math.max(0, (dw - beach * 0.6) / (beach * 0.4)));
        }
        // ombra delle scogliere sul terreno a destra e in basso
        if (t !== T.ROCK) {
          let sh = 0;
          for (let i = 1; i <= 5; i++) { const xx = X - i, yy = Y - (i >> 1); if (xx >= 0 && yy >= 0 && pt[yy * W + xx] === T.ROCK) { sh = (6 - i) / 6; break; } }
          if (sh) c = Sprites.mix(c, [10, 10, 30], sh * 0.35);
        }
      }
      const o = k * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    }
    tc.putImageData(img, 0, 0);
    // dettagli: ciuffi d'erba, fiori, sassi, arbusti secchi, cristalli di neve
    const rr = mulberry32(g.seed ^ 55), th = g.map.theme;
    const [tDark, tLight] = RP.tuft.map(c => Sprites.css(c));
    for (let i = 0; i < g.W * g.H * 2.2; i++) {
      const X = Math.floor(rr() * W), Y = Math.floor(rr() * H), t = pt[Y * W + X], v = rr();
      if (dW[Y * W + X] < 24) continue;
      if (t === T.GRASS) {
        if (th === 'temperato') {
          if (v < 0.75) { tc.fillStyle = tDark; tc.fillRect(X, Y, 1, 2); tc.fillRect(X + 2, Y, 1, 2); tc.fillStyle = tLight; tc.fillRect(X + 1, Y - 1, 1, 2); }
          else if (v < 0.9) { tc.fillStyle = ['#f0d860', '#f4f0e4', '#e070b0', '#a0b8ff'][Math.floor(rr() * 4)]; tc.fillRect(X, Y, 1, 1); tc.fillStyle = 'rgba(0,0,0,.25)'; tc.fillRect(X, Y + 1, 1, 1); }
          else { tc.fillStyle = '#7c7a70'; tc.fillRect(X, Y, 2, 2); tc.fillStyle = '#a6a498'; tc.fillRect(X, Y, 1, 1); tc.fillStyle = 'rgba(0,0,0,.3)'; tc.fillRect(X + 1, Y + 2, 2, 1); }
        } else if (th === 'deserto') {
          if (v < 0.6) { if (v < 0.3) { tc.fillStyle = 'rgba(110,80,40,.35)'; tc.fillRect(X, Y, 2, 1); tc.fillStyle = 'rgba(255,240,200,.45)'; tc.fillRect(X, Y - 1, 1, 1); } }
          else if (v < 0.7) { tc.fillStyle = '#8a7444'; tc.fillRect(X, Y, 1, 2); tc.fillRect(X - 1, Y - 1, 1, 1); tc.fillRect(X + 1, Y - 1, 1, 1); }
          else { tc.fillStyle = '#9a6a48'; tc.fillRect(X, Y, 3, 2); tc.fillStyle = '#c08a62'; tc.fillRect(X, Y, 2, 1); tc.fillStyle = 'rgba(0,0,0,.25)'; tc.fillRect(X + 1, Y + 2, 3, 1); }
        } else {
          if (v < 0.6) { tc.fillStyle = 'rgba(255,255,255,.9)'; tc.fillRect(X, Y, 1, 1); }
          else if (v < 0.8) { tc.fillStyle = 'rgba(150,166,190,.6)'; tc.fillRect(X, Y, 3, 1); }
          else { tc.fillStyle = '#5c6470'; tc.fillRect(X, Y, 2, 2); tc.fillStyle = '#fff'; tc.fillRect(X, Y, 2, 1); }
        }
      } else if (t === T.SAND && v < 0.5) { tc.fillStyle = 'rgba(100,80,50,.35)'; tc.fillRect(X, Y, 1, 1); }
      else if (t === T.ROCK && v < 0.35) { tc.fillStyle = 'rgba(0,0,0,.25)'; tc.fillRect(X, Y, 2, 1); tc.fillStyle = 'rgba(255,255,255,.2)'; tc.fillRect(X, Y - 1, 1, 1); }
    }
    // alberi (le chiome sporgono verso l'alto: vista 3/4); prima le ombre, poi le piante
    const trees = [];
    for (let k = 0; k < g.W * g.H; k++) if (g.ter[k] === T.TREE) {
      const x = (k % g.W) * CELL, y = Math.floor(k / g.W) * CELL;
      const n = 1 + (h2(k, 7) < 0.7 ? 1 : 0) + (h2(k, 8) < 0.3 ? 1 : 0);
      for (let i = 0; i < n; i++) trees.push([x + 4 + h2(k, i) * 16, y + 7 + h2(i, k) * 14, 6 + h2(k, i + 9) * 4, k * 7 + i]);
    }
    // nel terreno solo le ombre (il sole è a sud-ovest: verso nord-est); le piante si disegnano in piedi
    for (const [x, y, r] of trees) { tc.fillStyle = 'rgba(8,16,24,.28)'; tc.beginPath(); tc.ellipse(x + r * 0.6, y - r * 0.6, r * 1.1, r * 0.8, -0.8, 0, Math.PI * 2); tc.fill(); }
    treeList = trees.map(([x, y, r, sd]) => ({ k: 't', x, y, r: Math.round(r), v: sd & 7, _d: x + y }));
    // giacimenti di minerale (crateri con il minerale che affiora)
    for (const m of g.mines) {
      const x = m.x * CELL + CELL / 2, y = m.y * CELL + CELL / 2, gem = m.kind === 2;
      tc.fillStyle = 'rgba(30,22,14,.5)'; tc.beginPath(); tc.ellipse(x, y + 1, 11, 7, 0, 0, Math.PI * 2); tc.fill();
      tc.fillStyle = 'rgba(60,44,28,.7)'; tc.beginPath(); tc.ellipse(x, y, 8, 5, 0, 0, Math.PI * 2); tc.fill();
      for (let i = 0; i < 5; i++) crystal(tc, x - 5 + i * 2.5, y - 1 + (i & 1) * 2, gem ? 3 : 2.5, gem ? GEMC[i % 3] : GOLD, h2(m.x + i, m.y));
    }
    // colori della minimappa per cella
    ter2 = new Uint8ClampedArray(g.W * g.H * 3);
    for (let k = 0; k < g.W * g.H; k++) {
      const t = g.ter[k], c = t === T.WATER ? TH.mini.water : t === T.ROCK ? TH.mini.rock : t === T.TREE ? TH.mini.tree : t === T.SAND ? TH.mini.sand : t === T.ROAD ? TH.mini.road : TH.mini.grass;
      ter2[k * 3] = c[0]; ter2[k * 3 + 1] = c[1]; ter2[k * 3 + 2] = c[2];
    }
  }
  // chioma a sfere: base scura, tono medio, riflesso in alto a sinistra, puntini di retino
  function blob(tc, x, y, r, cols) {
    tc.fillStyle = Sprites.css(cols[0]); tc.beginPath(); tc.arc(x, y, r, 0, Math.PI * 2); tc.fill();
    tc.fillStyle = Sprites.css(cols[1]); tc.beginPath(); tc.arc(x - r * 0.18, y - r * 0.2, r * 0.78, 0, Math.PI * 2); tc.fill();
    tc.fillStyle = Sprites.css(cols[2]); tc.beginPath(); tc.arc(x - r * 0.38, y - r * 0.42, r * 0.42, 0, Math.PI * 2); tc.fill();
    tc.fillStyle = Sprites.css(cols[3]);
    for (let i = 0; i < r; i++) { const a = h2(x * 3 + i, y) * 6.28, d = h2(y, i + x) * r * 0.6; tc.fillRect(Math.round(x - r * 0.3 + Math.cos(a) * d), Math.round(y - r * 0.35 + Math.sin(a) * d), 1, 1); }
  }
  function drawTree(tc, x, y, r, sd) {
    const [a, b, c] = TH.tree, light = Sprites.mix(b, [255, 255, 220], 0.25);
    const dark = Sprites.mix(c, [0, 0, 20], 0.25);
    if (g.map.theme === 'deserto') {
      // cactus a candelabro
      const hgt = Math.round(r * 1.8), arm = h2(sd, 3) < 0.5 ? -1 : 1;
      const col = (cx, cy, w, h) => { tc.fillStyle = Sprites.css(dark); tc.fillRect(cx - 1, cy, w + 2, h + 1); tc.fillStyle = Sprites.css(a); tc.fillRect(cx, cy, w, h); tc.fillStyle = Sprites.css(light); tc.fillRect(cx, cy + 1, 1, h - 2); tc.fillStyle = Sprites.css(c); tc.fillRect(cx + w - 1, cy + 1, 1, h - 1); };
      col(x - 2, y - hgt, 4, hgt);
      col(x + (arm > 0 ? 3 : -6), y - hgt + 6, 3, 6); tc.fillStyle = Sprites.css(a); tc.fillRect(x + (arm > 0 ? 2 : -3), y - hgt + 10, 2, 2);
      if (r > 7) { col(x + (arm > 0 ? -6 : 3), y - hgt + 9, 3, 5); tc.fillStyle = Sprites.css(a); tc.fillRect(x + (arm > 0 ? -3 : 2), y - hgt + 12, 2, 2); }
      tc.fillStyle = '#f4e0a0'; tc.fillRect(x - 1, y - hgt - 1, 2, 1);
      return;
    }
    if (g.map.theme === 'inverno') {
      // abete innevato a tre piani
      tc.fillStyle = Sprites.css(TH.trunk); tc.fillRect(x - 1, y - 3, 3, 4);
      for (let i = 0; i < 3; i++) {
        const top = y - r * 2.4 + i * r * 0.62, base = y - r * 0.55 + i * r * 0.32, hw = r * (0.55 + i * 0.25);
        tc.fillStyle = Sprites.css(dark); tc.beginPath(); tc.moveTo(x, top - 1); tc.lineTo(x - hw - 1, base + 1); tc.lineTo(x + hw + 1, base + 1); tc.fill();
        tc.fillStyle = Sprites.css(c); tc.beginPath(); tc.moveTo(x, top); tc.lineTo(x - hw, base); tc.lineTo(x + hw, base); tc.fill();
        tc.fillStyle = Sprites.css(a); tc.beginPath(); tc.moveTo(x, top); tc.lineTo(x - hw, base); tc.lineTo(x, base); tc.fill();
        tc.fillStyle = '#f6faff'; tc.beginPath(); tc.moveTo(x, top); tc.lineTo(x - hw * 0.7, base - 2); tc.lineTo(x + hw * 0.3, base - 3); tc.fill();
      }
      return;
    }
    // latifoglia: tronco e 3–4 sfere di chioma
    tc.fillStyle = Sprites.css(Sprites.mix(TH.trunk, [0, 0, 0], 0.3)); tc.fillRect(x - 1, y - 4, 3, 5);
    tc.fillStyle = Sprites.css(TH.trunk); tc.fillRect(x - 1, y - 4, 1, 4);
    const cols = [dark, c, b, light];
    blob(tc, x + r * 0.35, y - r * 0.75, r * 0.7, cols);
    blob(tc, x - r * 0.4, y - r * 0.8, r * 0.72, cols);
    blob(tc, x, y - r * 1.25, r * 0.8, cols);
  }

  /* ---------- minerale ---------- */
  const GOLD = [[120, 82, 18], [206, 150, 34], [240, 196, 64], [255, 240, 170]];
  const GEMC = [[[20, 90, 140], [60, 180, 240], [150, 230, 255], [240, 255, 255]], [[90, 30, 140], [180, 90, 240], [226, 170, 255], [255, 240, 255]], [[20, 110, 70], [70, 210, 140], [170, 250, 200], [240, 255, 245]]];
  // cristallo sfaccettato: contorno scuro, faccia in luce a sinistra, faccia in ombra a destra, riflesso
  function crystal(x, px, py, s, col, rnd) {
    px = Math.round(px); py = Math.round(py);
    const h = Math.round(s * (1.3 + rnd * 0.6)), w = Math.max(1, Math.round(s * 0.8));
    x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(px - w + 1, py + 1, w * 2 + 1, 1);
    x.fillStyle = Sprites.css(col[0]); x.beginPath(); x.moveTo(px, py - h - 1); x.lineTo(px + w + 1, py - h * 0.35); x.lineTo(px + w + 1, py + 1); x.lineTo(px - w - 1, py + 1); x.lineTo(px - w - 1, py - h * 0.35); x.fill();
    x.fillStyle = Sprites.css(col[1]); x.beginPath(); x.moveTo(px, py - h); x.lineTo(px + w, py - h * 0.35); x.lineTo(px + w, py); x.lineTo(px, py); x.fill();
    x.fillStyle = Sprites.css(col[2]); x.beginPath(); x.moveTo(px, py - h); x.lineTo(px - w, py - h * 0.35); x.lineTo(px - w, py); x.lineTo(px, py); x.fill();
    x.fillStyle = Sprites.css(col[3]); x.fillRect(px - w + 1, py - h * 0.35 | 0, 1, Math.max(1, h * 0.4 | 0));
  }
  function nugget(x, px, py, s, rnd) {
    px = Math.round(px); py = Math.round(py); s = Math.max(1, Math.round(s));
    x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(px - s + 1, py + s, s * 2, 1);
    x.fillStyle = Sprites.css(GOLD[0]); x.fillRect(px - s - 1, py - s, s * 2 + 2, s * 2); x.fillRect(px - s, py - s - 1, s * 2, s * 2 + 2);
    x.fillStyle = Sprites.css(GOLD[1]); x.fillRect(px - s, py - s, s * 2, s * 2);
    x.fillStyle = Sprites.css(GOLD[2]); x.fillRect(px - s, py - s, s * 2 - 1, s);
    x.fillStyle = Sprites.css(GOLD[3]); x.fillRect(px - s, py - s, 1, 1);
    if (rnd > 0.5 && s > 1) { x.fillStyle = Sprites.css(GOLD[0]); x.fillRect(px, py, 1, 1); }
  }
  const oreTiles = new Map();
  function oreTile(kind, stage, v) {
    const key = kind + '|' + stage + '|' + v;
    let c = oreTiles.get(key); if (c) return c;
    // tela 48×28 centrata sul centro della cella (24, 14): il rombo della cella è largo 48 e alto 24
    c = document.createElement('canvas'); c.width = 48; c.height = 28;
    const x = c.getContext('2d'), r = mulberry32(kind * 1000 + stage * 10 + v + 1);
    // terreno macchiato dal minerale (ellisse sfumata come il rombo della cella)
    x.save(); x.translate(24, 14); x.scale(1, 0.5);
    const gr = x.createRadialGradient(0, 0, 3, 0, 0, 23);
    gr.addColorStop(0, kind === 2 ? 'rgba(40,60,90,.26)' : 'rgba(90,60,20,.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(-24, -24, 48, 48); x.restore();
    const pts = [], groups = kind === 2 ? 1 + (stage >> 1) : 1 + Math.min(2, stage), per = kind === 2 ? 1 + stage : 2 + stage;
    for (let gI = 0; gI < groups; gI++) {
      const gx = 12 + r() * 24, gy = 10 + r() * 9;
      for (let i = 0; i < per; i++) pts.push([gx + (r() - 0.5) * 11, gy + (r() - 0.5) * 5, r()]);
    }
    pts.sort((a, b) => a[1] - b[1]);
    for (const [px, py, q] of pts) {
      if (kind === 2) crystal(x, px, py, 1.4 + q * 1.4, GEMC[Math.floor(q * 3)], r());
      else nugget(x, px, py, q < 0.55 ? 1 : 2, r());
    }
    oreTiles.set(key, c); return c;
  }

  /* ---------- nebbia di guerra ---------- */
  const circles = [];
  function circle(r) {
    if (circles[r]) return circles[r];
    const out = [];
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) out.push(x, y);
    return (circles[r] = out);
  }
  function stamp(x, y, r) {
    const c = circle(r), W = g.W, H = g.H;
    for (let i = 0; i < c.length; i += 2) {
      const xx = x + c[i], yy = y + c[i + 1];
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      vis[yy * W + xx] = 1; seen[yy * W + xx] = 1;
    }
  }
  const friend = o => me >= 0 && o >= 0 && Game.isAlly(g, me, o);
  function computeVis() {
    if (revealAll || me < 0) { vis.fill(1); seen.fill(1); return; }
    vis.fill(0);
    for (const e of g.ents) {
      if (e.dead || !friend(e.o)) continue;
      const r = e.k === 'u' ? e.d.sight : e.d.sight + Math.max(e.w, e.h) / 2;
      stamp(Math.floor(e.x / CELL), Math.floor(e.y / CELL), Math.ceil(r));
    }
    for (const rv of g.reveals) if (friend(rv.p)) { if (rv.r > 200) { vis.fill(1); seen.fill(1); } else stamp(rv.x, rv.y, rv.r); }
    const p = g.players[me];
    if (p) for (const v of p.spied) for (const b of g.blds) if (b.o === v) stamp(Math.floor(b.x / CELL), Math.floor(b.y / CELL), 2);
    // generatori di disturbo nemici: rimettono il buio
    for (const b of g.blds) {
      if (!b.d.gap || friend(b.o) || b.o < 0 || g.players[b.o].low) continue;
      const c = circle(b.d.gap), x = Math.floor(b.x / CELL), y = Math.floor(b.y / CELL);
      for (let i = 0; i < c.length; i += 2) {
        const xx = x + c[i], yy = y + c[i + 1]; if (xx < 0 || yy < 0 || xx >= g.W || yy >= g.H) continue;
        const k = yy * g.W + xx; vis[k] = 0; seen[k] = 0;
      }
    }
  }
  // nebbia morbida: l'opacità per casella viene sfumata due volte (filtro 1-2-1 in orizzontale e in verticale, quasi
  // gaussiano), poi ingrandita con interpolazione due volte di seguito: i bordi sono curve dolci, non quadratini
  let fogA = null, fogB = null;
  function blurFog(a, t, W, H) {
    for (let y = 0; y < H; y++) { const r = y * W; for (let x = 0; x < W; x++) t[r + x] = (a[r + (x > 0 ? x - 1 : 0)] + 2 * a[r + x] + a[r + (x < W - 1 ? x + 1 : x)]) * 0.25; }
    for (let y = 0; y < H; y++) { const u = (y > 0 ? y - 1 : 0) * W, r = y * W, v = (y < H - 1 ? y + 1 : y) * W; for (let x = 0; x < W; x++) a[r + x] = (t[u + x] + 2 * t[r + x] + t[v + x]) * 0.25; }
  }
  function updateFog() {
    const d = fogImg.data, W = g.W, H = g.H, N = W * H;
    const fog = g.opts.fog !== false;
    if (!fogA || fogA.length !== N) { fogA = new Float32Array(N); fogB = new Float32Array(N); }
    for (let k = 0; k < N; k++) fogA[k] = vis[k] ? 0 : seen[k] ? (fog ? 110 : 0) : 255;
    blurFog(fogA, fogB, W, H); blurFog(fogA, fogB, W, H);
    for (let k = 0; k < N; k++) {
      const o = k * 4;
      d[o] = 8; d[o + 1] = 8; d[o + 2] = 12;
      // la parte visibile resta pulita: il passaggio sfumato cade verso il buio
      d[o + 3] = vis[k] ? Math.max(0, fogA[k] * 1.4 - 70) : Math.min(255, fogA[k] * 1.15 + 12);
    }
    fogCtx.putImageData(fogImg, 0, 0);
    if (!fogBig || fogBig.width !== W * 4 + 8) { fogBig = document.createElement('canvas'); fogBig.width = W * 4 + 8; fogBig.height = H * 4 + 8; }
    const fb = fogBig.getContext('2d');
    fb.clearRect(0, 0, fogBig.width, fogBig.height);
    fb.imageSmoothingEnabled = true; fb.imageSmoothingQuality = 'high';
    fb.drawImage(fogCv, 0, 0, W, H, 4, 4, W * 4, H * 4);
    // bordo fuori mappa: come le caselle del bordo
    fb.drawImage(fogCv, 0, 0, W, 1, 4, 0, W * 4, 4); fb.drawImage(fogCv, 0, H - 1, W, 1, 4, H * 4 + 4, W * 4, 4);
    fb.drawImage(fogCv, 0, 0, 1, H, 0, 4, 4, H * 4); fb.drawImage(fogCv, W - 1, 0, 1, H, W * 4 + 4, 4, 4, H * 4);
  }
  const visibleCell = (x, y) => { const k = clamp(Math.floor(y / CELL), 0, g.H - 1) * g.W + clamp(Math.floor(x / CELL), 0, g.W - 1); return vis[k] === 1; };
  function canSee(e) {
    if (revealAll || me < 0) return true;
    if (friend(e.o)) return true;
    if (e.k === 'b') { const k = e.by * g.W + e.bx; return seen[k] === 1 || seen[(e.by + e.h - 1) * g.W + e.bx + e.w - 1] === 1; }
    if (e.sub && e.lay === 'nav' && e.surf < 0) return false;
    return visibleCell(e.x, e.y);
  }

  /* ---------- telecamera ---------- */
  function clampCam() {
    if (!g) return;
    if (!isFinite(cam.x) || !isFinite(cam.y)) { cam.x = 0; cam.y = 0; }
    // la mappa sullo schermo è un rombo: da −H·CELL a W·CELL in orizzontale, da 0 a (W+H)·CELL/2 in verticale
    const x0 = -g.H * CELL - 40, x1 = g.W * CELL + 160, y0 = -70, y1 = (g.W + g.H) * CELL / 2 + 40;
    cam.x = cam.w > x1 - x0 ? (x0 + x1 - cam.w) / 2 : clamp(cam.x, x0, x1 - cam.w);
    cam.y = cam.h > y1 - y0 ? (y0 + y1 - cam.h) / 2 : clamp(cam.y, y0, y1 - cam.h);
  }
  function centerOn(x, y) { const p = toS(x, y); cam.x = Math.round(p.x - cam.w / 2); cam.y = Math.round(p.y - cam.h / 2); clampCam(); }
  function pan(dx, dy) { cam.x += dx; cam.y += dy; clampCam(); }
  const screenToWorld = (sx, sy) => toW(sx / cam.zoom + cam.x, sy / cam.zoom + cam.y);
  const onScreen = (x, y, m = 40) => { const p = toS(x, y); return p.x > cam.x - m && p.x < cam.x + cam.w + m && p.y > cam.y - m && p.y < cam.y + cam.h + m * 2; };
  // cosa c'è sotto il puntatore (in coordinate del mondo a terra): unità vicine al punto sullo schermo, poi edifici
  // guardando i pixel pieni dello sprite (un clic sul tetto prende l'edificio anche se a terra c'è un'altra cella)
  function pick(wx, wy) {
    if (!g) return null;
    const P = toS(wx, wy);
    let best = null, bd = 1e9;
    for (const e of g.ents) {
      if (e.dead || e.k !== 'u' || !canSee(e)) continue;
      const q = toS(e._x != null ? e._x : e.x, e._y != null ? e._y : e.y, (e._z != null ? e._z : e.z) || 0);
      const inf = e.d.cat === 'inf', r = inf ? 7 : 13, d = Math.hypot(q.x - P.x, q.y - (inf ? 5 : 6) - P.y);
      if (d < r && d < bd) { bd = d; best = e; }
    }
    if (best) return best;
    let bb = null, bz = -1e9;
    for (const b of g.blds) {
      if (b.dead || !canSee(b)) continue;
      const s = Sprites.building(b.t, colorOf(b.o), 0, false, 0), q = toS(b.bx * CELL, b.by * CELL);
      const px = Math.floor(P.x - q.x + s.ax), py = Math.floor(P.y - q.y + s.ay);
      if (px < 0 || py < 0 || px >= s.lw || py >= s.lh || s.A[py * s.lw + px] < 60) continue;
      const z = b.bx + b.by + b.w + b.h;
      if (z > bz) { bz = z; bb = b; }
    }
    return bb;
  }

  /* ---------- eventi del motore → effetti e suoni ---------- */
  // le particelle vivono sullo schermo (il fumo sale davvero verso l'alto): si passano in coordinate del mondo
  // con l'altezza h e si proiettano qui
  function addPart(p) { if (parts.length >= 1500) return; const q = toS(p.x, p.y, p.h || 0); p.x = q.x; p.y = q.y; parts.push(p); }
  function smoke(x, y, n = 1, big = 1, h = 0) {
    for (let i = 0; i < n; i++) addPart({ h, x: x + (Math.random() - 0.5) * 6 * big, y: y + (Math.random() - 0.5) * 4 * big, vx: (Math.random() - 0.5) * 0.2, vy: -0.25 - Math.random() * 0.3, life: 0, max: 50 + Math.random() * 40, s: (2 + Math.random() * 2) * big, k: 'smoke' });
  }
  function explosion(x, y, s, kind, h = 0) {
    const n = Math.min(60, 6 + s * 1.2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() * (0.6 + s / 18);
      addPart({ x, y, h, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.7 - 0.2, life: 0, max: 14 + Math.random() * 14, s: 1 + Math.random() * (1 + s / 10), k: kind === 'arc' ? 'arcp' : kind === 'fire' ? 'fire' : 'fire' });
    }
    smoke(x, y, Math.ceil(s / 6), Math.max(1, s / 14), h);
    if (kind !== 'arc') {
      fx.push({ k: 'core', x, y, h, r: Math.max(3, s * 0.45), life: 0, dur: 7 + Math.min(8, s / 4) });
      if (s >= 10) for (let i = 0; i < Math.min(10, s / 3); i++) { const a = Math.random() * Math.PI * 2, v = 0.4 + Math.random() * s / 25; addPart({ x, y, h, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6, z: 0, vz: 1 + Math.random() * 1.6, life: 0, max: 40, s: 1 + (Math.random() < 0.4 ? 1 : 0), k: 'chunk' }); }
    }
    fx.push({ k: 'ring', x, y, h, r: 2, max: Math.max(6, s * 0.9), life: 0, dur: 10, col: kind === 'arc' ? '160,220,255' : '255,220,140' });
    if (s >= 12 && !h && visibleCell(x, y)) {
      const k = Game.cellOf(g, x, y);
      if (g.ter[k] !== T.WATER) decals.push({ x, y, r: Math.min(14, s * 0.4), a: 0.55, born: time, bl: Array.from({ length: 5 }, () => [(Math.random() - 0.5) * s * 0.5, (Math.random() - 0.5) * s * 0.3, 0.4 + Math.random() * 0.5]) });
      else for (let i = 0; i < 6; i++) addPart({ x, y, vx: (Math.random() - 0.5) * 0.8, vy: -1 - Math.random(), life: 0, max: 22, s: 2, k: 'water' });
    }
  }
  function consume(evs) {
    for (const e of evs) {
      const onScr = e.x === undefined || onScreen(e.x, e.y, 60);
      const seeIt = e.x === undefined || revealAll || me < 0 || visibleCell(e.x, e.y) || friend(e.o);
      switch (e.e) {
        case 'shot':
          if (e.s) lastFire.set(e.s, time);
          if (!seeIt) break;
          if (e.p === 'bullet') { fx.push({ k: 'tracer', x: e.x, y: e.y, tx: e.tx, ty: e.ty, life: 0, dur: 3 }); fx.push({ k: 'flash', x: e.x, y: e.y, life: 0, dur: 2 }); }
          else if (e.p === 'arc') { fx.push({ k: 'bolt', x: e.x, y: e.y, h: 12, tx: e.tx, ty: e.ty, life: 0, dur: 8 }); explosion(e.tx, e.ty, 6, 'arc'); }
          else if (e.p === 'heal') { for (let i = 0; i < 4; i++) addPart({ x: e.tx, y: e.ty - 4, vx: (Math.random() - 0.5) * 0.3, vy: -0.4, life: 0, max: 20, s: 1, k: 'heal' }); }
          else if (e.p === 'shell' || e.p === 'arty' || e.p === 'missile' || e.p === 'rocket') { fx.push({ k: 'flash', x: e.x, y: e.y, life: 0, dur: 3, big: e.p !== 'rocket' }); if (e.p !== 'rocket') smoke(e.x, e.y, 1); }
          if (onScr && e.snd) sfx(e.snd, e.x, e.y);
          break;
        case 'boom':
          if (!seeIt) break;
          explosion(e.x, e.y, e.s || 4, e.fx);
          if (onScr) sfx(e.fx === 'mine' ? 'boomB' : e.s >= 20 ? 'boomB' : e.s >= 8 ? 'boom' : 'hit', e.x, e.y);
          if (e.s >= 30) cam.shake = Math.max(cam.shake, 4);
          break;
        case 'die':
          if (!seeIt) break;
          if (e.inf) { corpses.push({ x: e.x, y: e.y, t: e.t, o: e.o, f: e.f, born: time }); if (onScr) sfx(e.t === 'cane' ? 'yelp' : 'scream', e.x, e.y); }
          else {
            explosion(e.x, e.y, 16, 'he', e.z || 0);
            if (!e.z && UNITS[e.t].cat !== 'nav') corpses.push({ x: e.x, y: e.y, t: e.t, o: e.o, f: e.f, born: time, husk: 1 });
            if (onScr) sfx('boomB', e.x, e.y);
          }
          break;
        case 'bdie':
          for (let i = 0; i < e.w * e.h + 2; i++) setTimeout(() => explosion(e.x + (Math.random() - 0.5) * e.w * CELL * 0.8, e.y + (Math.random() - 0.5) * e.h * CELL * 0.8, 14 + Math.random() * 10, 'he'), i * 90);
          rubbleList.push({ bx: e.bx, by: e.by, w: e.w, h: e.h, seed: (e.bx * 7 + e.by * 13) | 0 });
          if (onScr) { sfx('boomB', e.x, e.y); setTimeout(() => sfx('boomB', e.x, e.y), 250); cam.shake = Math.max(cam.shake, 3); }
          break;
        case 'place': for (let i = 0; i < 12; i++) addPart({ x: e.x + (Math.random() - 0.5) * 40, y: e.y + (Math.random() - 0.3) * 30, vx: (Math.random() - 0.5) * 0.5, vy: -0.2, life: 0, max: 30, s: 3, k: 'dust' }); if (e.o === me) sfx('place'); break;
        case 'sold': for (let i = 0; i < 10; i++) addPart({ x: e.x + (Math.random() - 0.5) * 30, y: e.y + (Math.random() - 0.5) * 20, vx: 0, vy: -0.3, life: 0, max: 30, s: 3, k: 'dust' }); break;
        case 'sell': if (e.o === me) sfx('cash'); break;
        case 'squish': if (seeIt) { corpses.push({ x: e.x, y: e.y, t: 'fante', o: -1, f: 0, born: time, flat: 1 }); sfx('squish', e.x, e.y); } break;
        case 'crate': if (seeIt) { texts.push({ x: e.x, y: e.y - 10, s: e.m, col: '#ffe680', life: 0 }); if (e.o === me) sfx('crate'); } break;
        case 'cash': if (e.o === me && onScr && Math.random() < 0.3) texts.push({ x: e.x + (Math.random() - 0.5) * 20, y: e.y - 20, s: '$', col: '#9f6', life: 0, small: 1 }); break;
        case 'dig': if (seeIt && onScr && Math.random() < 0.4) addPart({ x: e.x + (Math.random() - 0.5) * 16, y: e.y + 6, vx: (Math.random() - 0.5) * 0.4, vy: -0.3, life: 0, max: 18, s: 2, k: 'dust' }); break;
        case 'capture': if (seeIt) texts.push({ x: e.x, y: e.y - 20, s: 'Catturato!', col: '#fff', life: 0 }); if (e.o === me || e.from === me) sfx('capture'); break;
        case 'tele': fx.push({ k: 'tele', x: e.x, y: e.y, life: 0, dur: 20 }); sfx('tele', e.x, e.y); break;
        case 'shield': fx.push({ k: 'shield', x: e.x, y: e.y, life: 0, dur: 40 }); sfx('shield', e.x, e.y); break;
        case 'plane': fx.push({ k: 'plane', x: e.x, y: e.y, life: 0, dur: 60, o: e.o }); sfx('jet'); break;
        case 'nukeLaunch': fx.push({ k: 'nukeTarget', x: e.x, y: e.y, life: 0, dur: 90 }); break;
        case 'nuke': flash = 1; cam.shake = 14; for (let i = 0; i < 40; i++) setTimeout(() => explosion(e.x + (Math.random() - 0.5) * 120, e.y + (Math.random() - 0.5) * 90, 30, 'he'), i * 25); sfx('nuke'); break;
        case 'c4': texts.push({ x: e.x, y: e.y - 20, s: 'Carica piazzata!', col: '#f84', life: 0 }); sfx('c4', e.x, e.y); break;
        case 'spy': if (e.o === me) texts.push({ x: e.x, y: e.y - 20, s: 'Infiltrazione riuscita', col: '#8cf', life: 0 }); break;
        case 'fix': if (onScr && seeIt) for (let i = 0; i < 3; i++) addPart({ x: e.x + (Math.random() - 0.5) * 20, y: e.y, vx: 0, vy: -0.5, life: 0, max: 16, s: 1, k: 'spark' }); break;
        case 'mine': if (e.o === me) sfx('click'); break;
        case 'load': case 'unload': if (e.o === me) sfx('click'); break;
      }
    }
  }

  /* ---------- disegno ---------- */
  const dir8 = f => ((f + 2) >> 2) & 7;
  const lerp = (a, b, t) => a + (b - a) * t;
  function frame(alpha, dt) {
    Sprites.tick(5);
    if (REAL && dt > 0 && dt < 0.5) {
      // media su un secondo e mezzo: sotto i 42 fotogrammi al secondo la tela scende di un gradino
      accT += dt; accN++;
      if (accT > 1.5) { if (!lowQ && accN / accT < 42 && rq > 0.34) { rq = rq > 0.7 ? 0.67 : rq > 0.5 ? 0.5 : 0.33; resize(); } accT = 0; accN = 0; }
    }
    if (!g) return;
    time += dt;
    if (visDirty || g.tick !== visTick) { if (g.tick % 3 === 0 || visDirty) { computeVis(); updateFog(); visDirty = false; } visTick = g.tick; }
    const sx = cam.shake > 0 ? Math.round((Math.random() - 0.5) * cam.shake) : 0, sy = cam.shake > 0 ? Math.round((Math.random() - 0.5) * cam.shake) : 0;
    cam.shake = Math.max(0, cam.shake - dt * 20);
    const ox = Math.round(cam.x) + sx, oy = Math.round(cam.y) + sy;
    O.x = ox; O.y = oy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0a0a0e'; ctx.fillRect(0, 0, cam.w, cam.h);
    // celle visibili: il riquadro del mondo che contiene i quattro angoli dello schermo
    const cs = [toW(ox, oy), toW(ox + cam.w, oy), toW(ox, oy + cam.h + 60), toW(ox + cam.w, oy + cam.h + 60)];
    const cx0 = Math.max(0, Math.floor(Math.min(...cs.map(p => p.x)) / CELL) - 1), cx1 = Math.min(g.W - 1, Math.floor(Math.max(...cs.map(p => p.x)) / CELL) + 1);
    const cy0 = Math.max(0, Math.floor(Math.min(...cs.map(p => p.y)) / CELL) - 1), cy1 = Math.min(g.H - 1, Math.floor(Math.max(...cs.map(p => p.y)) / CELL) + 1);
    const inView = (x, y) => { const a = x - y - ox, b = (x + y) / 2 - oy; return a > -CELL * 2 && a < cam.w + CELL * 2 && b > -CELL && b < cam.h + CELL * 3; };
    GT();
    // terreno
    ctx.drawImage(terrain, 0, 0);
    if (REAL) {
      // il terreno ingrandito è morbido: sopra va una grana fitta (erba, sabbia, ghiaia) ancorata al suolo
      if (!grainPat) {
        const gc = document.createElement('canvas'); gc.width = gc.height = 256; const gx = gc.getContext('2d'), im = gx.createImageData(256, 256), r = mulberry32(77);
        for (let i = 0; i < 256 * 256; i++) { const v = (r() - 0.5) * 120 + (r() < 0.04 ? (r() - 0.5) * 160 : 0), c = v > 0 ? 255 : 0; im.data[i * 4] = c; im.data[i * 4 + 1] = c; im.data[i * 4 + 2] = c; im.data[i * 4 + 3] = Math.min(255, Math.abs(v) * 0.75); }   // chiaro o scuro semitrasparente: niente fusioni costose
        gx.putImageData(im, 0, 0); grainPat = ctx.createPattern(gc, 'repeat');
      }
      const w0 = toW(ox, oy), w1 = toW(ox + cam.w, oy), w2 = toW(ox, oy + cam.h), w3 = toW(ox + cam.w, oy + cam.h);
      const ax0 = Math.max(0, Math.min(w0.x, w1.x, w2.x, w3.x)), ay0 = Math.max(0, Math.min(w0.y, w1.y, w2.y, w3.y)), ax1 = Math.min(g.W * CELL, Math.max(w0.x, w1.x, w2.x, w3.x)), ay1 = Math.min(g.H * CELL, Math.max(w0.y, w1.y, w2.y, w3.y));
      ctx.save(); ctx.globalAlpha = 0.5;
      ctx.scale(1 / 3, 1 / 3); ctx.fillStyle = grainPat; ctx.fillRect(ax0 * 3, ay0 * 3, (ax1 - ax0) * 3, (ay1 - ay0) * 3);
      ctx.restore();
    }
    // acqua: riflessi che scorrono lenti
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
      const k = y * g.W + x;
      if (g.ter[k] !== T.WATER || !seen[k] || !inView((x + 0.5) * CELL, (y + 0.5) * CELL)) continue;
      for (let j = 0; j < 2; j++) {
        const ph = h2(k, j + 3), sp = 3 + ph * 4, wx = (ph * 97 + time * sp) % (CELL + 8) - 4, wy = Math.floor(h2(k, j + 11) * CELL);
        const a = 0.18 + 0.22 * Math.sin(time * 1.7 + ph * 9);
        if (a <= 0.05) continue;
        ctx.fillStyle = `rgba(225,245,255,${a.toFixed(2)})`;
        ctx.fillRect(Math.round(x * CELL + wx), y * CELL + wy, 3 + (ph * 3 | 0), 1);
      }
    }
    // macerie, crateri
    for (const r of rubbleList) if (seen[r.by * g.W + r.bx]) ctx.drawImage(Sprites.rubble(r.w, r.h, r.seed), r.bx * CELL, r.by * CELL);
    decals = decals.filter(d => time - d.born < 60);
    for (const d of decals) {
      const a = d.a * (1 - (time - d.born) / 60);
      ctx.fillStyle = `rgba(24,16,8,${(a * 0.6).toFixed(3)})`;
      for (const [bx, by, k] of d.bl) { ctx.beginPath(); ctx.ellipse(d.x + bx, d.y + by, d.r * k, d.r * k * 0.8, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = `rgba(12,8,4,${(a * 0.8).toFixed(3)})`; ctx.beginPath(); ctx.arc(d.x, d.y, d.r * 0.45, 0, Math.PI * 2); ctx.fill();
    }
    // mine proprie
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { const m = g.mine[y * g.W + x]; if (m && (friend(m - 1) || revealAll)) ctx.drawImage(Sprites.mine(g.players[m - 1].color), x * CELL + 7, y * CELL + 7); }
    // tracce dei cingoli e delle ruote
    tracks = tracks.filter(t => time - t.born < 14);
    for (const t of tracks) {
      ctx.fillStyle = `rgba(30,22,12,${(0.22 * (1 - (time - t.born) / 14)).toFixed(3)})`;
      ctx.fillRect(Math.round(t.x + t.px), Math.round(t.y + t.py), 2, 2); ctx.fillRect(Math.round(t.x - t.px), Math.round(t.y - t.py), 2, 2);
    }
    UT();
    // minerale (in piedi: pepite e cristalli)
    for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) {
      const k = y * g.W + x, a = g.ore[k];
      if (!a || !seen[k]) continue;
      const p = toS((x + 0.5) * CELL, (y + 0.5) * CELL);
      const kind = g.gem[k] === 2 ? 2 : 1, st = kind === 2 ? Math.min(3, a >> 1) : Math.min(3, (a - 1) / 3 | 0);
      ctx.drawImage(oreTile(kind, st, (x * 7 + y * 3) & 3), p.x - 24, p.y - 14);
      if (kind === 2 && vis[k] && h2(k, Math.floor(time * 2)) < 0.06) sparkles.push({ x: p.x - 12 + h2(k, 1) * 24, y: p.y - 8 + h2(k, 2) * 12, t: 0 });
    }
    // casse
    for (const c of g.crates) { const p = toS(((c.k % g.W) + 0.5) * CELL, (Math.floor(c.k / g.W) + 0.5) * CELL); if (vis[c.k]) ctx.drawImage(Sprites.crate(), p.x - 7, p.y - 10 + Math.round(Math.sin(time * 3) * 1)); }
    // corpi e carcasse
    corpses = corpses.filter(c => time - c.born < (c.husk ? 12 : 8));
    // oggetti in piedi ordinati per profondità (x + y del punto a terra)
    const list = [], airs = [];
    for (const e of g.ents) {
      if (e.dead) continue;
      if (e.k === 'b') {
        const q = toS(e.bx * CELL, e.by * CELL);
        if (q.x - e.h * CELL > ox + cam.w || q.x + e.w * CELL < ox || q.y - 60 > oy + cam.h || q.y + (e.w + e.h) * CELL / 2 < oy) continue;
        if (!canSee(e)) continue;
        e._d = (e.bx + e.w / 2 + e.by + e.h / 2) * CELL;
        list.push(e);
      } else {
        const x = lerp(e.ox != null ? e.ox : e.x, e.x, alpha), y = lerp(e.oy != null ? e.oy : e.y, e.y, alpha);
        if (!inView(x, y)) continue;
        if (!canSee(e)) continue;
        e._x = x; e._y = y; e._z = lerp(e.oz != null ? e.oz : e.z, e.z, alpha); e._d = x + y;
        if (e._z > 3) airs.push(e); else list.push(e);
      }
    }
    for (const t of treeList) if (inView(t.x, t.y)) list.push(t);
    for (const c of corpses) { c.k = 'c'; if (inView(c.x, c.y)) list.push(c); }
    for (const e of list) if (e.k === 'b' && g.tick - e.built >= 20 && !e.sell) { const sh = Sprites.bshadow(e.t), q = toS(e.bx * CELL, e.by * CELL); ctx.drawImage(sh, q.x - sh.ax, q.y - sh.ay); }
    late.length = 0;
    for (const e of depthSort(list)) { if (e.k === 'b') drawBuilding(e); else if (e.k === 't') drawTreeAt(e); else if (e.k === 'c') drawCorpse(e); else drawUnit(e); }
    // proiettili
    for (const pr of g.projs) drawProj(pr, alpha);
    // aerei: ombra poi sagoma
    for (const e of airs) { const s = Sprites.shadow(e.t, e.f), q = toS(e._x, e._y); ctx.drawImage(s, Math.round(q.x - s.ax + e._z * 0.6), Math.round(q.y - s.ay)); }
    for (const e of airs) drawUnit(e);
    // particelle ed effetti
    drawParts(dt);
    drawFx(dt);
    // nebbia (a terra)
    GT();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(fogBig, 0, 0, fogBig.width, fogBig.height, -CELL, -CELL, (g.W + 2) * CELL, (g.H + 2) * CELL);
    ctx.imageSmoothingEnabled = REAL;
    // bordo mappa
    ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, g.W * CELL, g.H * CELL);
    UT();
    // ombre delle nuvole che passano
    drawClouds(ox, oy);
    // scintille sui cristalli
    sparkles = sparkles.filter(p => (p.t += dt) < 0.5);
    for (const p of sparkles) { const k = 1 - Math.abs(p.t - 0.25) * 4, L = Math.round(1 + k * 2); ctx.fillStyle = `rgba(255,255,255,${k.toFixed(2)})`; ctx.fillRect(Math.round(p.x) - L, Math.round(p.y), L * 2 + 1, 1); ctx.fillRect(Math.round(p.x), Math.round(p.y) - L, 1, L * 2 + 1); }
    // barre dell'energia, selezioni, punti di raccolta: sopra a tutto, mai coperti da un edificio davanti
    for (const f of late) f();
    // interfaccia sul campo
    drawOverlay();
    // testi volanti
    texts = texts.filter(t => (t.life += dt) < 1.6);
    ctx.font = 'bold 8px Inter, sans-serif'; ctx.textAlign = 'center';
    for (const t of texts) { const p = toS(t.x, t.y), y = p.y - t.life * 14; ctx.fillStyle = 'rgba(0,0,0,.6)'; const s = I18n.text(t.s); ctx.fillText(s, p.x + 1, y + 1); ctx.fillStyle = t.col; ctx.fillText(s, p.x, y); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    drawVignette();
    if (flash > 0) { ctx.fillStyle = `rgba(255,250,230,${flash})`; ctx.fillRect(0, 0, cam.w, cam.h); flash = Math.max(0, flash - dt * 0.8); }
  }
  // trasformazioni: GT = a terra (coordinate del mondo proiettate), UT = in piedi (coordinate dello schermo S)
  const O = { x: 0, y: 0 }, late = [];
  const GT = () => ctx.setTransform(1, 0.5, -1, 0.5, -O.x, -O.y);
  const UT = () => ctx.setTransform(1, 0, 0, 1, -O.x, -O.y);
  const treeCache = new Map();
  function drawCorpse(c) {
    const age = time - c.born, p = toS(c.x, c.y);
    ctx.globalAlpha = Math.min(1, ((c.husk ? 12 : 8) - age) / 2);
    if (c.husk) {
      const s = Sprites.body(c.t, -1, c.f);
      ctx.filter = 'brightness(.35)'; ctx.drawImage(s, Math.round(p.x - s.ax), Math.round(p.y - s.ay)); ctx.filter = 'none';
      if (Math.random() < 0.15 && age < 8) { addPart({ x: c.x + (Math.random() - 0.5) * 8, y: c.y, h: 4, vx: 0, vy: -0.5, life: 0, max: 16, s: 2, k: 'fire' }); smoke(c.x, c.y, 1, 1, 6); }
    } else if (c.flat) { ctx.fillStyle = '#7a1a10'; ctx.fillRect(p.x - 4, p.y - 1, 8, 3); }
    else { const fr = 'die' + Math.min(2, Math.floor(age * 4)), s = Sprites.inf(c.t, c.o >= 0 ? g.players[c.o].color : -1, c.f, fr); ctx.drawImage(s, Math.round(p.x - s.ax), Math.round(p.y - s.ay)); }
    ctx.globalAlpha = 1;
  }
  /* Ordine di disegno in isometrico. Ogni oggetto ha un'impronta a terra (rettangolo del mondo): A sta dietro B
     se A è tutto a ovest (A.x1 ≤ B.x0) o tutto a nord (A.y1 ≤ B.y0) di B. Solo le coppie che si toccano sullo
     schermo hanno bisogno di un ordine; si ordinano con una visita in profondità (prima ciò che sta dietro).
     Se le impronte si sovrappongono decide la somma x + y del centro. Così un fante accanto all'angolo di un
     edificio grande non finisce né sopra il tetto né sotto la parete sbagliata. */
  function foot(e) {
    let x0, y0, x1, y1, H;
    if (e.k === 'b') { x0 = e.bx * CELL; y0 = e.by * CELL; x1 = x0 + e.w * CELL; y1 = y0 + e.h * CELL; H = 58; }
    else {
      const r = e.k === 't' ? 3 : e.k === 'c' ? (e.husk ? 8 : 4) : e.d.cat === 'inf' ? 3 : (Sprites.SIZE[e.t] || 24) * 0.3;
      const x = e.k === 'u' ? e._x : e.x, y = e.k === 'u' ? e._y : e.y;
      x0 = x - r; y0 = y - r; x1 = x + r; y1 = y + r; H = e.k === 't' ? 30 : e.k === 'c' ? 10 : e.d && e.d.cat === 'inf' ? 14 : 22;
    }
    return { e, x0, y0, x1, y1, d: x0 + y0 + x1 + y1, sx0: x0 - y1 - 2, sx1: x1 - y0 + 2, sy0: (x0 + y0) / 2 - H, sy1: (x1 + y1) / 2 + 2 };
  }
  function depthSort(items) {
    const F = items.map(foot).sort((a, b) => a.d - b.d), n = F.length, behind = F.map(() => []);
    for (let i = 0; i < n; i++) {
      const A = F[i];
      for (let j = i + 1; j < n; j++) {
        const B = F[j];
        if (B.sx0 >= A.sx1 || B.sx1 <= A.sx0 || B.sy0 >= A.sy1 || B.sy1 <= A.sy0) continue;   // non si toccano sullo schermo
        const aBack = A.x1 <= B.x0 || A.y1 <= B.y0, bBack = B.x1 <= A.x0 || B.y1 <= A.y0;
        if (bBack && !aBack) behind[i].push(j); else behind[j].push(i);
      }
    }
    const out = [], mark = new Uint8Array(n);
    const visit = i => { if (mark[i]) return; mark[i] = 1; for (const j of behind[i]) visit(j); out.push(F[i].e); };
    for (let i = 0; i < n; i++) visit(i);
    return out;
  }
  function drawTreeAt(t) {
    const key = TH === THEME.deserto ? 'd' : TH === THEME.inverno ? 'i' : 't', k2 = key + '|' + t.r + '|' + t.v;
    let c = treeCache.get(k2);
    if (!c) { c = document.createElement('canvas'); c.width = 30; c.height = 40; drawTree(c.getContext('2d'), 15, 36, t.r, t.v * 13 + 1); treeCache.set(k2, c); }
    const p = toS(t.x, t.y);
    if (REAL) { const s = Sprites.tree(t.r, t.v, g.map.theme, TH); ctx.drawImage(s, p.x - s.ax, p.y - s.ay); return; }
    ctx.drawImage(c, Math.round(p.x - 15), Math.round(p.y - 36));
  }

  function drawClouds(ox, oy) {
    if (!cloudCv) {
      // trama di nuvole ripetibile: rumore su griglie piccole (8 e 16) che si ripetono esattamente nel riquadro
      cloudCv = document.createElement('canvas'); cloudCv.width = cloudCv.height = 128;
      const cx = cloudCv.getContext('2d'), im = cx.createImageData(128, 128);
      const tn = (N, seed) => { const r = mulberry32(seed), gr = Array.from({ length: N * N }, r), st = 128 / N; return (x, y) => {
        const fx = x / st, fy = y / st, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const G = (i, j) => gr[((j % N + N) % N) * N + ((i % N + N) % N)];
        const a = G(ix, iy), b = G(ix + 1, iy), c = G(ix, iy + 1), d = G(ix + 1, iy + 1);
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; }; };
      const n1 = tn(6, 7), n2 = tn(12, 9);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        const v = n1(x, y) * 0.75 + n2(x, y) * 0.25, a = Math.max(0, Math.min(1, (v - 0.5) * 4));
        const o = (y * 128 + x) * 4; im.data[o] = 10; im.data[o + 1] = 16; im.data[o + 2] = 40; im.data[o + 3] = a * 255 * 0.17;
      }
      cx.putImageData(im, 0, 0);
    }
    const S = 1536, offx = (time * 5) % S, offy = (time * 2.2) % S;
    ctx.imageSmoothingEnabled = true;
    const x0 = Math.floor((ox - offx) / S) * S + offx, y0 = Math.floor((oy - offy) / S) * S + offy;
    for (let y = y0; y < oy + cam.h; y += S) for (let x = x0; x < ox + cam.w; x += S) ctx.drawImage(cloudCv, x, y, S, S);
    ctx.imageSmoothingEnabled = REAL;
  }
  function drawVignette() {
    if (!vignCv || vignCv.width !== cam.w || vignCv.height !== cam.h) {
      vignCv = document.createElement('canvas'); vignCv.width = cam.w; vignCv.height = cam.h;
      const vx = vignCv.getContext('2d'), R = Math.hypot(cam.w, cam.h) / 2;
      const gr = vx.createRadialGradient(cam.w / 2, cam.h / 2, R * 0.55, cam.w / 2, cam.h / 2, R);
      gr.addColorStop(0, 'rgba(0,0,10,0)'); gr.addColorStop(1, 'rgba(0,0,16,.32)');
      vx.fillStyle = gr; vx.fillRect(0, 0, cam.w, cam.h);
    }
    ctx.drawImage(vignCv, 0, 0);
  }
  function colorOf(o) { return o >= 0 && g.players[o] ? g.players[o].color : -1; }
  function bar(x, y, w, frac, kind) {
    ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(x - 1, y - 1, w + 2, 4);
    ctx.fillStyle = kind || (frac > 0.5 ? '#4ce060' : frac > 0.25 ? '#f0d040' : '#f04030');
    ctx.fillRect(x, y, Math.max(1, Math.round(w * frac)), 2);
  }
  function brackets(x0, y0, x1, y1, col = '#fff') {
    ctx.fillStyle = col; const L = 3;
    ctx.fillRect(x0, y0, L, 1); ctx.fillRect(x0, y0, 1, L); ctx.fillRect(x1 - L, y0, L, 1); ctx.fillRect(x1 - 1, y0, 1, L);
    ctx.fillRect(x0, y1 - 1, L, 1); ctx.fillRect(x0, y1 - L, 1, L); ctx.fillRect(x1 - L, y1 - 1, L, 1); ctx.fillRect(x1 - 1, y1 - L, 1, L);
  }
  function drawBuilding(b) {
    const d = b.d, ci = colorOf(b.o), fx = b.bx * CELL, fy = b.by * CELL, N = toS(fx, fy), C = toS(b.x, b.y);
    const nf = Sprites.B_FRAMES[b.t] || 1;
    const fr = nf > 1 ? Math.floor(time * (b.t === 'radar' ? 6 : 4)) % nf : 0;
    const powered = !(b.o >= 0 && g.players[b.o].low && (d.needPower || d.radar || d.sw));
    let mask = 0;
    if (d.wall) {
      const nb = (dx, dy) => { const id = g.bmap[(b.by + dy) * g.W + b.bx + dx]; const o = id && g.byId.get(id); return o && o.d.wall ? 1 : 0; };
      mask = (b.by > 0 ? nb(0, -1) : 0) | (b.bx < g.W - 1 ? nb(1, 0) << 1 : 0) | (b.by < g.H - 1 ? nb(0, 1) << 2 : 0) | (b.bx > 0 ? nb(-1, 0) << 3 : 0);
    }
    const s = Sprites.building(b.t, ci, powered ? fr : 0, b.hp < b.mhp * 0.5, mask), x = N.x - s.ax, y = N.y - s.ay;
    // costruzione o vendita: l'edificio sale dal basso
    const bt = g.tick - b.built, st = b.sell ? g.tick - b.sell : -1;
    let k = 1;
    if (bt < 20) k = Math.max(0.05, bt / 20);
    if (st >= 0) k = Math.max(0.05, 1 - st / 20);
    if (k < 1) {
      const h = Math.round(s.lh * k);
      ctx.drawImage(s, 0, s.lh - h, s.lw, h, x, y + s.lh - h, s.lw, h);
      ctx.fillStyle = 'rgba(255,230,120,.25)'; ctx.fillRect(x, y + s.lh - h, s.lw, 1);
    } else ctx.drawImage(s, x, y);
    if (d.turret && k >= 1) {
      const t = Sprites.turret(b.t, ci, b.tf);
      ctx.drawImage(t, Math.round(C.x - t.ax), Math.round(C.y - t.ay));
    }
    if (b.inv > g.tick) { ctx.globalAlpha = 0.3 + Math.sin(time * 8) * 0.1; ctx.filter = 'brightness(0) sepia(1) saturate(9) hue-rotate(-30deg) brightness(1.4)'; ctx.drawImage(s, x, y); ctx.filter = 'none'; ctx.globalAlpha = 1; }
    // fumo e fiamme se danneggiato
    if (b.hp < b.mhp * 0.5 && Math.random() < 0.08 * b.w) smoke(fx + Math.random() * b.w * CELL, fy + Math.random() * b.h * CELL * 0.6);
    if (b.hp < b.mhp * 0.25 && Math.random() < 0.15 * b.w) addPart({ x: fx + Math.random() * b.w * CELL, y: fy + Math.random() * b.h * CELL * 0.7, vx: 0, vy: -0.4, life: 0, max: 18, s: 2, k: 'fire' });
    // fumo dalle ciminiere
    const sm = Sprites.SMOKE[b.t];
    if (sm && powered && k >= 1 && Math.random() < 0.05 * sm.length) { const p = sm[Math.floor(Math.random() * sm.length)]; smoke(fx + p[0], fy + p[1], 1, 1, p[2]); }
    if (!powered && (d.needPower || d.radar) && Math.floor(time * 2) % 2) { ctx.globalAlpha = 0.4; ctx.filter = 'brightness(0)'; ctx.drawImage(s, x, y); ctx.filter = 'none'; ctx.globalAlpha = 1; }
    if (b.rep && Math.floor(time * 3) % 2) { ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(C.x) - 1, y + s.top - 14, 2, 8); ctx.fillRect(Math.round(C.x) - 4, y + s.top - 11, 8, 2); }
    if (b.c4) { ctx.fillStyle = Math.floor(time * 6) % 2 ? '#f33' : '#600'; ctx.fillRect(Math.round(C.x) - 2, Math.round(C.y) - 2, 4, 4); }
    const sel = ui.sel.has(b.id), hov = ui.hover === b.id;
    if (sel || hov || (settings.bars === 'all' && b.hp < b.mhp && b.o >= 0)) late.push(() => {
      if (sel) brackets(N.x - b.h * CELL - 1, y + s.top - 2, N.x + b.w * CELL + 1, N.y + (b.w + b.h) * CELL / 2 + 1, friend(b.o) ? '#fff' : '#f88');
      const bw = Math.round((b.w + b.h) * CELL * 0.45); bar(Math.round(C.x - bw / 2), y + s.top - 6, bw, b.hp / b.mhp);
    });
    if (sel && b.rally >= 0 && me >= 0 && b.o === me) late.push(() => {
      const R = toS((b.rally % g.W) * CELL + CELL / 2, Math.floor(b.rally / g.W) * CELL + CELL / 2), rx = Math.round(R.x), ry = Math.round(R.y);
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.moveTo(C.x, C.y); ctx.lineTo(rx, ry); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff'; ctx.fillRect(rx, ry - 8, 1, 9); ctx.fillStyle = Sprites.css(Sprites.palOf(ci).T); ctx.fillRect(rx + 1, ry - 8, 5, 3);
    });
    if (me >= 0 && b.o === me && g.players[me].prim && b.d.factory && g.players[me].prim[b.d.factory] === b.id && sel) late.push(() => { ctx.fillStyle = '#ffe680'; ctx.font = 'bold 7px Inter, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(I18n.text('PRIMARIO'), C.x, N.y + (b.w + b.h) * CELL / 2 - 3); });
  }
  function drawUnit(u) {
    const d = u.d, ci = colorOf(u.o), P = toS(u._x, u._y, u._z || 0), x = Math.round(P.x), y = Math.round(P.y);
    const moving = Math.abs(u.x - (u.ox != null ? u.ox : u.x)) + Math.abs(u.y - (u.oy != null ? u.oy : u.y)) > 0.05;
    const fired = time - (lastFire.get(u.id) || -9) < 0.12;
    const hidden = u.sub && u.lay === 'nav' && u.surf < 0;
    if (hidden) ctx.globalAlpha = 0.4;
    // paracadute
    if (u.drop && g.tick - u.drop < 30) {
      const k = 1 - (g.tick - u.drop) / 30;
      ctx.fillStyle = '#eee'; ctx.beginPath(); ctx.ellipse(x, y - 16 - k * 30, 8, 5, 0, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.moveTo(x - 7, y - 16 - k * 30); ctx.lineTo(x, y - 6 - k * 30); ctx.lineTo(x + 7, y - 16 - k * 30); ctx.stroke();
      { const s = Sprites.inf(u.t, ci, 8, 'stand'); ctx.drawImage(s, x - s.ax, y - s.ay - Math.round(k * 30)); }
      return;
    }
    if (d.cat === 'inf') {
      // passo in quattro tempi, sfasato per ogni soldato così non marciano tutti insieme
      const fr = fired ? 'fire' : moving ? 'walk' + (Math.floor(time * (u.t === 'cane' ? 12 : 8) + u.id * 0.37) & 3) : 'stand';
      ctx.fillStyle = 'rgba(8,12,24,.3)'; ctx.beginPath(); ctx.ellipse(x + 2, y + 0.5, 4, 2, 0, 0, Math.PI * 2); ctx.fill();
      const s = Sprites.inf(u.t, ci, u.f, fr); ctx.drawImage(s, x - s.ax, y - s.ay);
    } else {
      if (u.lay === 'nav') { const bob = Math.sin(time * 2 + u.id) * 0.6; if (moving && Math.random() < 0.3) addPart({ x: u._x - DIRV[u.f][0] * 12, y: u._y - DIRV[u.f][1] * 12, vx: 0, vy: 0, life: 0, max: 30, s: 2, k: 'wake' }); ctx.translate(0, bob); }
      if (u.lay === 'land') {
        const sh = Sprites.shadow(u.t, u.f); ctx.drawImage(sh, x - sh.ax, y - sh.ay);
        if (moving && (!u._tr || time - u._tr > 0.09) && tracks.length < 3000) {
          u._tr = time; const k = Game.cellOf(g, u._x, u._y), w = (Sprites.SIZE[u.t] || 24) * 0.22;
          if (g.ter[k] !== T.ROAD) tracks.push({ x: u._x - 1, y: u._y - 1, px: -DIRV[u.f][1] * w, py: DIRV[u.f][0] * w, born: time });
        }
      }
      const s = Sprites.body(u.t, ci, u.f, moving ? Math.floor(time * 10) % 2 : 0);
      ctx.drawImage(s, x - s.ax, y - s.ay);
      if (Sprites.hasTurret(u.t)) { const t = Sprites.turret(u.t, ci, d.turret ? u.tf : u.f, u.f); ctx.drawImage(t, x - t.ax, y - t.ay); }
      if (u.lay === 'nav') UT();
      if (u.t === 'falco') {
        const a = time * 30;
        ctx.strokeStyle = 'rgba(30,30,30,.7)'; ctx.lineWidth = 1;
        const ry = y - 8;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * 12, ry + Math.sin(a) * 9); ctx.lineTo(x - Math.cos(a) * 12, ry - Math.sin(a) * 9);
        ctx.moveTo(x + Math.cos(a + 1.57) * 12, ry + Math.sin(a + 1.57) * 9); ctx.lineTo(x - Math.cos(a + 1.57) * 12, ry - Math.sin(a + 1.57) * 9); ctx.stroke();
      }
      if (fired && d.cat !== 'air') {
        const tf = d.turret ? u.tf : u.f, v = sdirv(tf), r = 11, mx = x + Math.round(v[0] * r), my = y - 7 + Math.round(v[1] * r);
        ctx.fillStyle = 'rgba(255,170,60,.6)'; ctx.beginPath(); ctx.arc(mx, my, 3.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff6c8'; ctx.fillRect(mx - 1, my - 1, 3, 3); ctx.fillRect(mx + Math.round(v[0] * 3), my + Math.round(v[1] * 3), 1, 1);
      }
      if (u.hp < u.mhp * 0.35 && Math.random() < 0.1) smoke(u._x, u._y, 1, 1, (u._z || 0) + 6);
      if (u.t === 'corvo' && u._z > 6 && Math.random() < 0.5) addPart({ x: u._x - DIRV[u.f][0] * 12, y: u._y - DIRV[u.f][1] * 12, h: u._z, vx: 0, vy: 0, life: 0, max: 12, s: 1, k: 'trail' });
    }
    ctx.globalAlpha = 1;
    if (u.inv > g.tick) { ctx.strokeStyle = `rgba(255,70,50,${0.5 + Math.sin(time * 8) * 0.3})`; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.stroke(); }
    const sel = ui.sel.has(u.id), hov = ui.hover === u.id;
    const r = d.cat === 'inf' ? 6 : Math.round((Sprites.SIZE[u.t] || 24) * 0.6) - 3, yc = d.cat === 'inf' ? y : y - 5;
    if (sel || hov || (settings.bars === 'all' && u.hp < u.mhp)) late.push(() => {
      if (sel) brackets(x - r, yc - r - (d.cat === 'inf' ? 4 : 0), x + r, yc + r - (d.cat === 'inf' ? 2 : 0), friend(u.o) ? '#fff' : '#f88');
      bar(x - r, yc - r - (d.cat === 'inf' ? 8 : 4), r * 2, u.hp / u.mhp);
      if (u.hv && sel) bar(x - r, yc + r + (d.cat === 'inf' ? 0 : 1), r * 2, u.hv.load / HARV_CAP, '#e8bc40');
      if (d.ammo && sel) for (let i = 0; i < d.ammo; i++) { ctx.fillStyle = i < u.ammo ? '#ffd040' : 'rgba(0,0,0,.5)'; ctx.fillRect(x - r + i * 3, yc + r + 1, 2, 2); }
      if (u.cargo && u.cargo.length && sel) for (let i = 0; i < d.cap; i++) { ctx.fillStyle = i < u.cargo.length ? '#8f8' : 'rgba(0,0,0,.5)'; ctx.fillRect(x - r + i * 3, yc + r + 1, 2, 2); }
      if (sel && ui.groupOf && ui.groupOf[u.id] != null) { ctx.fillStyle = '#fff'; ctx.font = 'bold 6px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(ui.groupOf[u.id], x + r - 2, yc + r + 2); }
    });
  }
  // particelle: quadratini in pixel art, tonde e morbide nella grafica realistica
  const pRect = REAL ? (x, y, w, h) => { ctx.beginPath(); ctx.ellipse(x + w / 2, y + h / 2, Math.max(0.7, w * 0.62), Math.max(0.7, h * 0.62), 0, 0, 6.3); ctx.fill(); }
    : (x, y, w, h) => ctx.fillRect(x, y, w, h);
  function glow(x, y, r, col) { const gr = ctx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(0.35, col); gr.addColorStop(1, 'rgba(255,200,80,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.3); ctx.fill(); }
  function drawProj(pr, alpha) {
    const x = lerp(pr.ox != null ? pr.ox : pr.x, pr.x, alpha), y = lerp(pr.oy != null ? pr.oy : pr.y, pr.y, alpha);
    if (!revealAll && me >= 0 && !visibleCell(x, y) && !visibleCell(pr.sx, pr.sy)) return;
    const P = toS(x, y, 6);
    switch (pr.p) {
      case 'shell': if (REAL) glow(P.x, P.y, 2.6, 'rgba(255,240,180,1)'); else { ctx.fillStyle = '#ffe9a0'; ctx.fillRect(Math.round(P.x) - 1, Math.round(P.y) - 1, 2, 2); } break;
      case 'rocket': case 'missile': {
        const big = pr.p === 'missile';
        const dx = pr.tx - pr.x, dy = pr.ty - pr.y, l = Math.hypot(dx, dy) || 1;
        // tiro curvo del missile grande
        let z = 6;
        if (big) { const tot = Math.hypot(pr.tx - pr.sx, pr.ty - pr.sy) || 1, k = 1 - l / tot; z += Math.sin(Math.min(1, Math.max(0, k)) * Math.PI) * tot * 0.3; }
        const H = toS(x, y, z), Tl = toS(x - dx / l * (big ? 6 : 3), y - dy / l * (big ? 6 : 3), z), F = toS(x - dx / l * (big ? 7 : 4), y - dy / l * (big ? 7 : 4), z);
        ctx.strokeStyle = big ? '#eee' : '#ccc'; ctx.lineWidth = big ? 3 : 1;
        ctx.beginPath(); ctx.moveTo(Tl.x, Tl.y); ctx.lineTo(H.x, H.y); ctx.stroke(); ctx.lineWidth = 1;
        ctx.fillStyle = '#ffb040'; ctx.fillRect(Math.round(F.x) - 1, Math.round(F.y) - 1, 2, 2);
        if (Math.random() < 0.7) addPart({ x: x - dx / l * 4, y: y - dy / l * 4, h: z, vx: 0, vy: -0.05, life: 0, max: big ? 40 : 18, s: big ? 3 : 1.5, k: 'smoke' });
        break;
      }
      case 'arty': {
        const tot = Math.hypot(pr.tx - pr.sx, pr.ty - pr.sy) || 1, l = Math.hypot(pr.tx - x, pr.ty - y), k = 1 - l / tot;
        const z = Math.sin(Math.min(1, Math.max(0, k)) * Math.PI) * tot * 0.35, G0 = toS(x, y), H = toS(x, y, z);
        ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(Math.round(G0.x) - 1, Math.round(G0.y), 2, 1);
        ctx.fillStyle = '#ffd080'; ctx.fillRect(Math.round(H.x) - 1, Math.round(H.y) - 1, 3, 3);
        break;
      }
      case 'flame': for (let i = 0; i < 3; i++) addPart({ x: x + (Math.random() - 0.5) * 4, y: y + (Math.random() - 0.5) * 4, h: 4, vx: 0, vy: -0.2, life: 0, max: 10, s: 2.5, k: 'fire' }); break;
      case 'torp': { const G0 = toS(x, y); ctx.fillStyle = '#123'; ctx.fillRect(Math.round(G0.x) - 2, Math.round(G0.y), 4, 1); if (Math.random() < 0.6) addPart({ x, y, vx: 0, vy: 0, life: 0, max: 20, s: 1.5, k: 'wake' }); break; }
      case 'bomb': { const k = pr.life / 7, H = toS(x, y, (pr.z || 12) * k); ctx.fillStyle = '#222'; ctx.fillRect(Math.round(H.x) - 1, Math.round(H.y) - 2, 3, 4); break; }
    }
  }
  function drawParts(dt) {
    const n = [];
    for (const p of parts) {
      p.life += dt * 60;
      if (p.life >= p.max) continue;
      p.x += p.vx; p.y += p.vy;
      const t = p.life / p.max;
      switch (p.k) {
        case 'smoke': { const v = 60 + t * 50; ctx.fillStyle = `rgba(${v},${v},${v + 4},${0.5 * (1 - t)})`; const s = p.s * (1 + t * 1.5); pRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), Math.ceil(s), Math.ceil(s)); p.vx *= 0.98; break; }
        case 'fire': { ctx.fillStyle = t < 0.2 ? '#fffbe0' : t < 0.45 ? '#ffc840' : t < 0.7 ? '#f07a20' : '#a83010'; const s = Math.max(1, p.s * (1 - t * 0.6)); pRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), Math.ceil(s), Math.ceil(s)); p.vx *= 0.92; p.vy *= 0.92; break; }
        case 'arcp': ctx.fillStyle = t < 0.5 ? '#e8f8ff' : '#70b8ff'; pRect(Math.round(p.x), Math.round(p.y), 1, 1); break;
        case 'dust': ctx.fillStyle = `rgba(150,130,100,${0.5 * (1 - t)})`; pRect(Math.round(p.x - p.s / 2), Math.round(p.y - p.s / 2), p.s, p.s); break;
        case 'water': p.vy += 0.08; ctx.fillStyle = `rgba(200,230,255,${1 - t})`; pRect(Math.round(p.x), Math.round(p.y), 1, 2); break;
        case 'wake': ctx.fillStyle = `rgba(230,245,255,${0.5 * (1 - t)})`; pRect(Math.round(p.x - 1), Math.round(p.y), 2 + t * 3, 1); break;
        case 'heal': ctx.fillStyle = `rgba(120,255,140,${1 - t})`; pRect(Math.round(p.x), Math.round(p.y), 1, 3); pRect(Math.round(p.x) - 1, Math.round(p.y) + 1, 3, 1); break;
        case 'spark': ctx.fillStyle = '#ffe080'; pRect(Math.round(p.x), Math.round(p.y), 1, 1); break;
        case 'chunk': {
          p.vz -= 0.12; p.z = Math.max(0, p.z + p.vz); p.vx *= 0.97; p.vy *= 0.97;
          if (p.z === 0) { p.vx *= 0.6; p.vy *= 0.6; p.vz = Math.abs(p.vz) * 0.3; }
          ctx.fillStyle = 'rgba(0,0,0,.3)'; pRect(Math.round(p.x), Math.round(p.y), p.s, 1);
          ctx.fillStyle = t < 0.25 ? '#ffd070' : '#3a342e'; pRect(Math.round(p.x), Math.round(p.y - p.z), p.s, p.s);
          if (t < 0.6 && Math.random() < 0.3) addPart({ x: p.x, y: p.y - p.z, vx: 0, vy: -0.1, life: 0, max: 20, s: 1.5, k: 'smoke' });
          break;
        }
        case 'trail': ctx.fillStyle = `rgba(230,230,230,${0.4 * (1 - t)})`; pRect(Math.round(p.x), Math.round(p.y), 2, 1); break;
      }
      n.push(p);
    }
    parts = n;
  }
  function drawFx(dt) {
    const n = [];
    for (const f of fx) {
      f.life += dt * 60;
      if (f.life >= f.dur) continue;
      const t = f.life / f.dur, P = toS(f.x, f.y, f.h || 0);
      switch (f.k) {
        case 'tracer': { const A = toS(f.x, f.y, 6), B = toS(lerp(f.x, f.tx, 0.4 + t * 0.6), lerp(f.y, f.ty, 0.4 + t * 0.6), 6); ctx.strokeStyle = `rgba(255,240,150,${1 - t})`; ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.stroke(); break; }
        case 'flash': { const Q = toS(f.x, f.y, 7); if (REAL) { glow(Q.x, Q.y, (f.big ? 7 : 4) * (1 - t * 0.5), `rgba(255,246,190,${(1 - t).toFixed(2)})`); break; } ctx.fillStyle = '#fff6b0'; ctx.fillRect(Math.round(Q.x) - (f.big ? 2 : 1), Math.round(Q.y) - (f.big ? 2 : 1), f.big ? 4 : 2, f.big ? 4 : 2); break; }
        case 'bolt': {
          const B = toS(f.tx, f.ty);
          ctx.strokeStyle = `rgba(200,235,255,${1 - t * 0.7})`; ctx.lineWidth = 2;
          for (let pass = 0; pass < 2; pass++) {
            ctx.beginPath(); ctx.moveTo(P.x, P.y);
            for (let i = 1; i < 7; i++) ctx.lineTo(lerp(P.x, B.x, i / 7) + (Math.random() - 0.5) * 10, lerp(P.y, B.y, i / 7) + (Math.random() - 0.5) * 10);
            ctx.lineTo(B.x, B.y); ctx.stroke(); ctx.lineWidth = 1; ctx.strokeStyle = '#fff';
          }
          break;
        }
        case 'core': {
          const R = f.r * (0.6 + t * 0.7);
          const layers = [[1, `rgba(255,120,30,${(0.85 * (1 - t)).toFixed(2)})`], [0.7, `rgba(255,200,80,${(1 - t).toFixed(2)})`], [0.4 * (1 - t), 'rgba(255,255,230,1)']];
          for (const [m, col] of layers) { if (m * R < 0.6) continue; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(P.x, P.y - R * 0.3, m * R * 1.2, m * R * 0.9, 0, 0, Math.PI * 2); ctx.fill(); }
          break;
        }
        // cerchi a terra: un cerchio del mondo diventa un'ellisse larga √2 e alta √2/2
        case 'ring': { const r = lerp(f.r, f.max, t); ctx.strokeStyle = `rgba(${f.col},${0.6 * (1 - t)})`; ctx.beginPath(); ctx.ellipse(P.x, P.y, r * 1.41, r * 0.71, 0, 0, Math.PI * 2); ctx.stroke(); break; }
        case 'tele': ctx.strokeStyle = `rgba(140,220,255,${1 - t})`; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.ellipse(P.x, P.y - i * 5 * t, 14 * (1 - t) + 3, 6, 0, 0, Math.PI * 2); ctx.stroke(); } break;
        case 'shield': ctx.strokeStyle = `rgba(255,80,50,${1 - t})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(P.x, P.y, CELL * 3 * t, CELL * 1.5 * t, 0, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 1; break;
        case 'plane': {
          const Q = toS(f.x - 300 + t * 600, f.y, 30);
          { const s = Sprites.body('corvo', colorOf(f.o), 0); ctx.drawImage(s, Math.round(Q.x - s.ax), Math.round(Q.y - s.ay)); }
          break;
        }
        case 'nukeTarget': if (Math.floor(f.life / 6) % 2) { ctx.strokeStyle = '#f33'; ctx.beginPath(); ctx.ellipse(P.x, P.y, 28, 14, 0, 0, Math.PI * 2); ctx.moveTo(P.x - 36, P.y); ctx.lineTo(P.x + 36, P.y); ctx.moveTo(P.x, P.y - 18); ctx.lineTo(P.x, P.y + 18); ctx.stroke(); } break;
      }
      n.push(f);
    }
    fx = n;
  }
  function drawOverlay() {
    // anteprima della posa di un edificio
    const pl = ui.place;
    if (pl) {
      const d = BUILDINGS[pl.t];
      const s = Sprites.building(pl.t, colorOf(me), 0, false, 0), N = toS(pl.x * CELL, pl.y * CELL);
      GT();
      for (let yy = 0; yy < d.h; yy++) for (let xx = 0; xx < d.w; xx++) {
        ctx.fillStyle = pl.ok ? 'rgba(80,255,120,.3)' : 'rgba(255,60,60,.4)';
        ctx.fillRect((pl.x + xx) * CELL + 1, (pl.y + yy) * CELL + 1, CELL - 2, CELL - 2);
      }
      UT();
      ctx.globalAlpha = 0.55; ctx.drawImage(s, N.x - s.ax, N.y - s.ay); ctx.globalAlpha = 1;
    }
    if (ui.box) {
      const A = toS(ui.box.x0, ui.box.y0), B = toS(ui.box.x1, ui.box.y1), b = { x0: A.x, y0: A.y, x1: B.x, y1: B.y };
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1;
      ctx.strokeRect(Math.min(b.x0, b.x1) + 0.5, Math.min(b.y0, b.y1) + 0.5, Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(Math.min(b.x0, b.x1), Math.min(b.y0, b.y1), Math.abs(b.x1 - b.x0), Math.abs(b.y1 - b.y0));
    }
    if (ui.marker && time - ui.marker.t < 0.5) {
      const m = ui.marker, k = (time - m.t) / 0.5;
      const P = toS(m.x, m.y), r = 8 * (1 - k) + 2;
      ctx.strokeStyle = m.col; ctx.beginPath(); ctx.ellipse(P.x, P.y, r * 1.41, r * 0.71, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (ui.cursor && ui.cursorPos) {
      const { x, y } = toS(ui.cursorPos.x, ui.cursorPos.y), c = ui.cursor;
      ctx.strokeStyle = c === 'attack' || c === 'fire' ? '#ff5040' : c === 'enter' || c === 'capture' ? '#60c0ff' : c === 'deploy' ? '#ffd040' : c === 'sell' ? '#7f7' : c === 'repair' ? '#7cf' : c === 'no' ? '#f55' : '#8f8';
      ctx.lineWidth = 1;
      if (c === 'attack' || c === 'fire' || c === 'amove') { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.moveTo(x - 8, y); ctx.lineTo(x - 3, y); ctx.moveTo(x + 3, y); ctx.lineTo(x + 8, y); ctx.moveTo(x, y - 8); ctx.lineTo(x, y - 3); ctx.moveTo(x, y + 3); ctx.lineTo(x, y + 8); ctx.stroke(); if (c === 'amove') { ctx.fillStyle = '#ff5040'; ctx.fillText('A', x + 8, y - 6); } }
      else if (c === 'move' || c === 'harvest') { ctx.beginPath(); ctx.moveTo(x - 5, y - 3); ctx.lineTo(x, y + 2); ctx.lineTo(x + 5, y - 3); ctx.stroke(); }
      else if (c === 'no') { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.moveTo(x - 4, y + 4); ctx.lineTo(x + 4, y - 4); ctx.stroke(); }
      else { ctx.strokeRect(x - 5, y - 5, 10, 10); ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 7px Inter, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(I18n.text({ enter: 'Entra', capture: 'Cattura', deploy: 'Apri', sell: '$', repair: 'Ripara', spy: 'Infiltra', c4: 'Carica' }[c] || ''), x + 8, y + 3); }
    }
  }

  /* ---------- minimappa ---------- */
  let miniImg = null;
  function minimap(mc, active) {
    const mx = mc.getContext('2d');
    if (!g) return;
    if (!active) {
      const im = mx.createImageData(mc.width, mc.height);
      for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 50; im.data[i] = v; im.data[i + 1] = v + 6; im.data[i + 2] = v + 4; im.data[i + 3] = 255; }
      mx.putImageData(im, 0, 0);
      return;
    }
    if (!miniImg || miniImg.width !== g.W) miniImg = mx.createImageData(g.W, g.H);
    const d = miniImg.data;
    for (let k = 0; k < g.W * g.H; k++) {
      const o = k * 4;
      if (!seen[k]) { d[o] = 0; d[o + 1] = 0; d[o + 2] = 0; d[o + 3] = 255; continue; }
      let r = ter2[k * 3], gg = ter2[k * 3 + 1], b = ter2[k * 3 + 2];
      if (g.ore[k]) { if (g.gem[k] === 2) { r = 110; gg = 220; b = 255; } else { r = 220; gg = 180; b = 60; } }
      if (!vis[k]) { r >>= 1; gg >>= 1; b >>= 1; }
      d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255;
    }
    const put = (k, c) => { const o = k * 4; d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; };
    for (const e of g.ents) {
      if (e.dead || !canSee(e)) continue;
      const c = e.o >= 0 ? PLAYER_COLORS[g.players[e.o].color].c : [200, 200, 200];
      if (e.k === 'b') { for (let yy = 0; yy < e.h; yy++) for (let xx = 0; xx < e.w; xx++) put((e.by + yy) * g.W + e.bx + xx, c); }
      else put(Game.cellOf(g, e.x, e.y), Sprites.mix(c, [255, 255, 255], 0.3));
    }
    const tmp = minimap._c || (minimap._c = document.createElement('canvas'));
    tmp.width = g.W; tmp.height = g.H; tmp.getContext('2d').putImageData(miniImg, 0, 0);
    mx.imageSmoothingEnabled = false;
    mx.setTransform(1, 0, 0, 1, 0, 0);
    mx.fillStyle = '#000'; mx.fillRect(0, 0, mc.width, mc.height);
    // a rombo come il campo: k = pixel della minimappa per cella lungo x − y
    const k = Math.min(mc.width / (g.W + g.H), 2 * mc.height / (g.W + g.H)), x0 = (mc.width - (g.W + g.H) * k) / 2 + g.H * k, y0 = (mc.height - (g.W + g.H) * k / 2) / 2;
    mx.setTransform(k, k / 2, -k, k / 2, x0, y0);
    mx.drawImage(tmp, 0, 0);
    mx.setTransform(1, 0, 0, 1, 0, 0);
    mx.strokeStyle = '#fff'; mx.lineWidth = 1;
    mx.strokeRect(x0 + cam.x / CELL * k + 0.5, y0 + cam.y / CELL * k + 0.5, cam.w / CELL * k, cam.h / CELL * k);
    minimap.k = k; minimap.x0 = x0; minimap.y0 = y0;
  }
  function miniToWorld(mx, my) { const k = minimap.k || 1; return toW((mx - (minimap.x0 || 0)) / k * CELL, (my - (minimap.y0 || 0)) / k * CELL); }

  return {
    setLow(v) { if (lowQ !== !!v) { lowQ = !!v; accT = accN = 0; resize(); } },
    init, resize, setGame, setReveal, setPlayer, frame, consume, centerOn, pan, screenToWorld, minimap, miniToWorld, setZoom, toS, toW, onScreen, pick, depthSort,
    track() { if (g && visTick !== g.tick) { visTick = g.tick; computeVis(); visDirty = true; } },   // tiene aggiornata la zona esplorata senza disegnare
    setSeen(a) { if (seen && a && a.length === seen.length) { seen.set(a); visDirty = true; } },
    cam, ui, settings, canSee, visibleCell, get vis() { return vis; }, get seen() { return seen; }, get me() { return me; },
  };
})();
