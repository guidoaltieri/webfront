'use strict';
/* WebFrontline – strumenti di base condivisi da motore, IA, grafica e server.
   Il motore deve dare lo stesso risultato su ogni browser (partite online in "lockstep": ogni dispositivo
   calcola la stessa partita a partire dagli stessi comandi). Per questo nella simulazione si usano solo
   + − × ÷ e Math.sqrt (esatti per lo standard IEEE 754) e MAI Math.sin/cos/atan2/random, che possono dare
   risultati diversi da un motore JavaScript all'altro: al loro posto ci sono le approssimazioni qui sotto. */

const CELL = 24;               // lato di una cella in pixel del mondo
const TICKS = 15;              // passi di simulazione al secondo
const TURN_TICKS = 2;          // passi per turno di rete

// generatore a seme (stesso di WebSoccer)
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// arcotangente deterministica (polinomio, errore ~1e-5 rad)
function fatan(z) {
  const z2 = z * z;
  return z * (0.9998660 + z2 * (-0.3302995 + z2 * (0.1801410 + z2 * (-0.0851330 + z2 * 0.0208351))));
}
const PI = 3.141592653589793, TAU = 6.283185307179586;
function fatan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  let a = ax >= ay ? fatan(ay / ax) : PI / 2 - fatan(ax / ay);
  if (x < 0) a = PI - a;
  if (y < 0) a = -a;
  return a < 0 ? a + TAU : a;
}
// seno e coseno deterministici (serie di Taylor dopo la riduzione dell'angolo)
function fsin(a) {
  a = a % TAU; if (a < 0) a += TAU;
  let s = 1; if (a > PI) { a -= PI; s = -1; }
  if (a > PI / 2) a = PI - a;
  const a2 = a * a;
  return s * a * (1 - a2 / 6 * (1 - a2 / 20 * (1 - a2 / 42 * (1 - a2 / 72 * (1 - a2 / 110)))));
}
const fcos = a => fsin(a + PI / 2);

// 32 direzioni: 0 = est, si gira in senso orario sullo schermo (y verso il basso)
const DIRS = 32;
const DIRV = [];
for (let i = 0; i < DIRS; i++) { const a = i * TAU / DIRS; DIRV.push([fcos(a), fsin(a)]); }
function dirTo(dx, dy) { return Math.floor(fatan2(dy, dx) * DIRS / TAU + 0.5) & (DIRS - 1); }
function dirDiff(a, b) { let d = (b - a) & (DIRS - 1); if (d > DIRS / 2) d -= DIRS; return d; }
function turnToward(cur, want, rate) {
  const d = dirDiff(cur, want);
  if (d === 0) return cur;
  if (Math.abs(d) <= rate) return want;
  return (cur + (d > 0 ? rate : -rate) + DIRS) & (DIRS - 1);
}
const dist = (ax, ay, bx, by) => { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// impronta veloce di un numero (per il controllo di coerenza tra dispositivi)
function mixHash(h, v) { h = Math.imul(h ^ (v | 0), 2654435761); return (h ^ (h >>> 13)) | 0; }

if (typeof module !== 'undefined') module.exports = { CELL, TICKS, TURN_TICKS, mulberry32, hashStr, fatan2, fsin, fcos, DIRS, DIRV, dirTo, dirDiff, turnToward, dist, clamp, mixHash, PI, TAU };
