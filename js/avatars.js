'use strict';
/* WebFrontline – avatar dei giocatori in pixel art (disegnati dal codice, 16×16).
   Tre reparti (Concordia, Dominio, Mercenari) con sei copricapi ciascuno, più sei insegne.
   Nel profilo si salva solo l'identificativo (es. "c3"): il disegno si rifà su ogni dispositivo. */
const Avatars = (() => {
  const PAL = {
    c: { theme: 'concordia', bg: '#22407a', gear: '#5b8fe8', lite: '#9cc0ff', uni: '#3a6ac0' },
    d: { theme: 'dominio', bg: '#6e2016', gear: '#e84a32', lite: '#ff9a7a', uni: '#b8301e' },
    m: { theme: 'mercenari', bg: '#34401f', gear: '#8a9a4a', lite: '#c3d07a', uni: '#5f6f35' },
  };
  const SKIN = [['#f0c8a0', '#d2a078'], ['#c8946a', '#a87650'], ['#8d5a3b', '#6f432a'], ['#f4d6b8', '#dab592'], ['#b07c54', '#8f6040'], ['#e0b088', '#c08f66']];
  const HEAD = ['Elmetto', 'Basco', 'Ufficiale', 'Carrista', 'Pilota', 'Incursore'];
  const WHO = { c: 'di Concordia', d: 'del Dominio', m: 'mercenario' };
  const DARK = '#1c1c22', GOLD = '#f2c94c', GLASS = '#7fd6e8', LEATHER = '#4a3626';
  function soldier(P, h) {
    const [sk, sh] = SKIN[h], r = [];
    const R = (x, y, w, hh, c) => r.push([x, y, w, hh, c]);
    R(0, 0, 16, 16, P.bg); R(0, 12, 16, 4, 'rgba(0,0,0,.18)');
    R(3, 13, 10, 3, P.uni); R(2, 14, 12, 2, P.uni); R(6, 13, 4, 1, DARK); R(7, 11, 2, 2, sh);
    R(5, 5, 6, 7, sk); R(4, 8, 1, 2, sh); R(11, 8, 1, 2, sh); R(5, 11, 6, 1, sh);
    R(6, 8, 1, 1, DARK); R(9, 8, 1, 1, DARK); R(7, 10, 2, 1, sh);
    if (h === 0) { R(4, 3, 8, 3, P.gear); R(5, 2, 6, 1, P.gear); R(5, 3, 3, 1, P.lite); R(4, 6, 1, 2, DARK); R(11, 6, 1, 2, DARK); }
    else if (h === 1) { R(4, 3, 8, 2, P.gear); R(5, 2, 7, 1, P.gear); R(11, 4, 2, 2, P.gear); R(6, 3, 1, 1, GOLD); R(5, 5, 6, 1, DARK); }
    else if (h === 2) { R(4, 2, 8, 2, P.gear); R(5, 1, 6, 1, P.gear); R(3, 4, 10, 1, DARK); R(7, 2, 2, 1, GOLD); R(5, 12, 1, 1, GOLD); R(10, 12, 1, 1, GOLD); }
    else if (h === 3) { R(4, 2, 8, 3, LEATHER); R(3, 5, 2, 5, LEATHER); R(11, 5, 2, 5, LEATHER); R(5, 4, 6, 2, DARK); R(5, 4, 2, 1, GLASS); R(9, 4, 2, 1, GLASS); R(5, 2, 6, 1, P.gear); }
    else if (h === 4) { R(4, 2, 8, 4, P.gear); R(3, 5, 1, 5, P.gear); R(12, 5, 1, 5, P.gear); R(5, 3, 4, 1, P.lite); R(5, 7, 6, 2, GLASS); R(5, 7, 6, 1, '#b8f0ff'); R(7, 10, 2, 2, DARK); }
    else { R(4, 4, 8, 8, DARK); R(5, 3, 6, 1, DARK); R(5, 8, 6, 1, sk); R(6, 8, 1, 1, DARK); R(9, 8, 1, 1, DARK); R(4, 5, 8, 1, P.gear); R(12, 5, 2, 1, P.gear); }
    return r;
  }
  // insegne: disegni 8×8 ingranditi due volte
  const EMB = [
    ['Stella', '#22407a', GOLD, ['00011000', '00011000', '11111111', '01111110', '00111100', '01111110', '01100110', '11000011']],
    ['Scudo', '#3d2a5c', '#c0c8d8', ['01111110', '11111111', '11100111', '11000011', '11100111', '01111110', '00111100', '00011000']],
    ['Fulmine', '#1f3a3a', '#ffe14a', ['00001110', '00011100', '00111000', '01111110', '00011100', '00111000', '01110000', '01000000']],
    ['Ingranaggio', '#40362a', '#d0a060', ['00100100', '01111110', '11111111', '01100110', '01100110', '11111111', '01111110', '00100100']],
    ['Razzo', '#3a1f2a', '#f08a5a', ['00011000', '00111100', '00111100', '00111100', '01111110', '01111110', '01011010', '00011000']],
    ['Aquila', '#262c38', '#e8e8f0', ['10000001', '11000011', '11100111', '01111110', '00111100', '00111100', '01011010', '00011000']],
  ];
  function emblem(e) {
    const r = [[0, 0, 16, 16, e[1]], [0, 12, 16, 4, 'rgba(0,0,0,.18)'], [1, 1, 14, 1, 'rgba(255,255,255,.12)']];
    e[3].forEach((row, y) => { for (let x = 0; x < 8; x++) if (row[x] === '1') { r.push([x * 2 + 1, y * 2 + 1, 2, 2, 'rgba(0,0,0,.35)']); r.push([x * 2, y * 2, 2, 2, e[2]]); } });
    return r;
  }
  const LIST = [], draw = {};
  for (const k of ['c', 'd', 'm']) for (let h = 0; h < 6; h++) { const id = k + (h + 1); LIST.push({ id, name: HEAD[h] + ' ' + WHO[k], theme: PAL[k].theme }); draw[id] = () => soldier(PAL[k], h); }
  EMB.forEach((e, i) => { const id = 'i' + (i + 1); LIST.push({ id, name: e[0], theme: 'insegne' }); draw[id] = () => emblem(e); });
  const cache = {};
  const valid = id => typeof id === 'string' && !!draw[id];
  const byId = id => LIST.find(a => a.id === id) || LIST[0];
  function defaultFor(name) { let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return LIST[h % 18].id; }
  function svg(id, cls) {
    if (!valid(id)) id = LIST[0].id;
    const body = cache[id] || (cache[id] = draw[id]().map(([x, y, w, h, c]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`).join(''));
    return `<svg class="${cls || 'avatar'}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`;
  }
  return { LIST, valid, byId, defaultFor, svg, THEMES: [['concordia', 'Concordia'], ['dominio', 'Dominio'], ['mercenari', 'Mercenari'], ['insegne', 'Insegne']] };
})();
