/* Lingue dell'interfaccia: italiano (quella in cui è scritto il gioco), inglese, portoghese e spagnolo.
   Il gioco è scritto in italiano; per le altre lingue js/lang-<xx>.js porta un dizionario «testo italiano →
   traduzione», generato da tools/i18n.mjs a partire da i18n/<xx>.json. Le frasi con parti che cambiano (numeri, nomi)
   hanno dei segnaposto {0}, {1}…: «Partita di {0}» → «{0}'s game»; i pezzi catturati si traducono a loro volta.
   I testi si traducono sulla pagina mentre compaiono (MutationObserver su testi e attributi title/placeholder/
   aria-label/alt), così il resto del codice non deve cambiare; I18n.t(testo, ...valori) serve per i testi che non
   passano dall'HTML (scritte disegnate sul campo, voce). Si sceglie dal menù (Preferenze → Lingua); la scelta sta in
   localStorage (wf.lang) e cambiandola si ricarica la pagina. Stesso sistema di WebSoccer. */
'use strict';
const I18n = (() => {
  const LANGS = [['it', 'Italiano'], ['en', 'English'], ['pt', 'Português'], ['es', 'Español']];
  const LOCALE = { it: 'it-IT', en: 'en-GB', pt: 'pt-PT', es: 'es-ES' };
  const KEY = 'wf.lang';
  const ok = l => LANGS.some(x => x[0] === l);
  function initial() {
    try { const s = localStorage.getItem(KEY); if (ok(s)) return s; } catch (e) { /* ignora */ }
    const nav = (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [];
    for (const n of nav) { const l = String(n || '').slice(0, 2).toLowerCase(); if (ok(l)) return l; }
    return nav.length ? 'en' : 'it';
  }
  const lang = initial();
  const D = {};   // dizionari caricati: lingua → { testo italiano: traduzione }
  let exact = new Map(), pre = new Map(), suf = new Map(), gen = [];

  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // indice dei modelli con segnaposto: per i primi o gli ultimi 3 caratteri fissi, gli altri in fila
  let VALS = new Set();   // traduzioni (per non segnalarle come mancanti)
  function index() {
    if (MISS) VALS = new Set(Object.values(D[lang] || {}));
    exact = new Map(); pre = new Map(); suf = new Map(); gen = [];
    const d = D[lang] || {};
    for (const [src, dst] of Object.entries(d)) {
      if (!dst || dst === src && !/\{\d+\}/.test(src)) { if (dst) exact.set(src, dst); continue; }
      if (!/\{\d+\}/.test(src)) { exact.set(src, dst); continue; }
      const parts = src.split(/\{(\d+)\}/), fixed = parts.filter((_, i) => i % 2 === 0);
      if (!fixed.join('').replace(/[\s.,:;·()–—\-+/%!?]/g, '')) continue;   // solo segnaposto: inutile
      const order = parts.filter((_, i) => i % 2 === 1).map(Number);
      const re = new RegExp('^' + parts.map((p, i) => (i % 2 ? '(.*?)' : esc(p))).join('') + '$', 's');
      const T = { re, order, dst, fix: fixed.join('').length };
      if (fixed[0].length >= 3) { const k = fixed[0].slice(0, 3); (pre.get(k) || pre.set(k, []).get(k)).push(T); }
      else if (fixed[fixed.length - 1].length >= 3) { const k = fixed[fixed.length - 1].slice(-3); (suf.get(k) || suf.set(k, []).get(k)).push(T); }
      else gen.push(T);
    }
    // prima i modelli più precisi (più testo fisso): «Coppe europee – Gironi, giornata {0}» prima di «Coppe europee – {0}»
    const by = (a, b) => b.fix - a.fix;
    for (const l of pre.values()) l.sort(by);
    for (const l of suf.values()) l.sort(by);
    gen.sort(by);
  }
  function tryT(list, s, depth) {
    if (!list) return null;
    for (const T of list) {
      const m = T.re.exec(s); if (!m) continue;
      const val = {}; T.order.forEach((n, i) => { val[n] = m[i + 1]; });
      return T.dst.replace(/\{(\d+)\}/g, (_, n) => { const v = val[n]; return v == null ? '' : depth < 3 ? (tr(v, depth + 1) ?? v) : v; });
    }
    return null;
  }
  // traduzione di un testo già ripulito degli spazi esterni; null = non è nel dizionario
  function tr(s, depth = 0) {
    if (!s || lang === 'it') return null;
    const e = exact.get(s); if (e != null) return e;
    if (s.length < 2 || !/[A-Za-zÀ-ÿ]/.test(s)) return null;
    let r = tryT(pre.get(s.slice(0, 3)), s, depth) ?? tryT(suf.get(s.slice(-3)), s, depth) ?? tryT(gen, s, depth);
    if (r != null) return r;
    // frasi unite con « · » o con «: »: si traducono i pezzi
    for (const sep of [' · ', ' – ', ': ']) {
      if (!s.includes(sep)) continue;
      const ps = s.split(sep); let any = false;
      const out = ps.map(p => { const q = p.trim(); const x = q ? tr(q, depth + 1) : null; if (x != null) { any = true; return p.replace(q, x); } return p; });
      if (any) return out.join(sep);
    }
    // punteggiatura in più o in meno all'inizio o alla fine («· contatto:», «Partita…»)
    // maiuscola iniziale diversa («sessione estiva» / «Sessione estiva»)
    if (depth < 3) {
      const f = s[0], g = f === f.toLowerCase() ? f.toUpperCase() : f.toLowerCase();
      if (g !== f) { const x = exact.get(g + s.slice(1)); if (x != null) return (g === f.toUpperCase() ? x[0].toLowerCase() : x[0].toUpperCase()) + x.slice(1); }
    }
    const lead = /^([·•–\-|,;:.(]+\s*)(.+)$/s.exec(s);
    if (lead) { const x = exact.get(lead[2]) ?? (depth < 3 ? tr(lead[2], depth + 1) : null); if (x != null) return lead[1] + x; }
    const m = /^([·•–\-|,;:.(\s]*)(.*?)([·•–\-|,;:.!?…)\s]*)$/s.exec(s);
    if (m && m[2] && m[2] !== s) { const x = exact.get(m[2]) ?? (depth < 3 ? tr(m[2], depth + 1) : null); if (x != null) return m[1] + x + m[3]; }
    return null;
  }
  const memo = new Map();
  // per le prove: localStorage wf.i18nDebug = 1 → I18n.missing() elenca i testi rimasti senza traduzione
  let MISS = null; try { if (localStorage.getItem('wf.i18nDebug')) MISS = new Set(); } catch (e) { /* ignora */ }
  function text(s) {
    if (lang === 'it' || !s) return s;
    const c = memo.get(s); if (c !== undefined) return c;
    const r = text1(s);
    if (memo.size > 4000) memo.clear();
    memo.set(s, r); return r;
  }
  function text1(s) {
    const a = s.match(/^\s*/)[0], b = s.match(/\s*$/)[0], core = s.trim();
    if (!core) return s;
    let x = tr(core);
    // nel codice le frasi lunghe vanno a capo: nel dizionario gli spazi sono uno solo; i suggerimenti su più righe si traducono riga per riga
    if (x == null && /\s\s|\n/.test(core)) {
      x = tr(core.replace(/\s+/g, ' '));
      if (x == null && core.includes('\n')) { let any = false; const ls = core.split('\n').map(l => { const q = l.trim(), y = q ? tr(q) : null; if (y != null) any = true; return y ?? l; }); if (any) x = ls.join('\n'); }
    }
    if (x == null && MISS && /[a-zà-ù]{3}/i.test(core) && !VALS.has(core)) MISS.add(core);
    return x == null ? s : a + x + b;
  }
  // per il codice: I18n.t('Partita di {0}', nome)
  function t(s, ...v) {
    let x = lang === 'it' ? s : (exact.get(s) ?? s);
    return v.length ? x.replace(/\{(\d+)\}/g, (_, n) => (v[n] == null ? '' : v[n])) : x;
  }

  /* ---------- traduzione della pagina ---------- */
  const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE']);
  const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
  const done = new WeakMap();   // nodo → testo già messo (per non ritradurre la traduzione)
  function skip(el) { for (let e = el; e && e.nodeType === 1; e = e.parentNode) { if (SKIP.has(e.tagName) || e.isContentEditable || (e.dataset && e.dataset.raw != null)) return true; } return false; }
  function node(n) {
    if (n.nodeType === 3) {
      const v = n.nodeValue; if (done.get(n) === v) return;
      if (!n.parentNode || skip(n.parentNode)) return;
      const x = text(v); if (x !== v) n.nodeValue = x; done.set(n, n.nodeValue);
    } else if (n.nodeType === 1) {
      if (SKIP.has(n.tagName) || (n.dataset && n.dataset.raw != null)) return;
      for (const a of ATTRS) if (n.hasAttribute(a)) { const v = n.getAttribute(a), x = text(v); if (x !== v) n.setAttribute(a, x); }
      if (n.tagName === 'INPUT' && (n.type === 'button' || n.type === 'submit') && n.value) n.value = text(n.value);
      for (let c = n.firstChild; c; c = c.nextSibling) node(c);
    }
  }
  function dom(root) { if (lang !== 'it' && root) node(root); }
  let obs = null;
  function watch() {
    if (lang === 'it' || obs || typeof MutationObserver === 'undefined' || !document.body) return;
    dom(document.body);
    obs = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') node(m.target);
        else if (m.type === 'attributes') { const el = m.target, v = el.getAttribute(m.attributeName); if (v) { const x = text(v); if (x !== v) el.setAttribute(m.attributeName, x); } }
        else m.addedNodes.forEach(node);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    if (document.title) document.title = text(document.title);
  }

  /* ---------- caricamento del dizionario ---------- */
  function add(l, d) { D[l] = Object.assign(D[l] || {}, d); if (l === lang) { index(); memo.clear(); } }
  // il dizionario si carica subito dopo questo file e prima del resto (document.write: blocca come un <script> normale)
  if (lang !== 'it' && typeof document !== 'undefined' && document.currentScript && document.readyState === 'loading') {
    const src = document.currentScript.src.replace(/i18n\.js(\?|$)/, `lang-${lang}.js$1`);
    document.write(`<script src="${src}"></script>`);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else setTimeout(watch, 0);
  }
  function set(l) {
    if (!ok(l) || l === lang) return;
    try { localStorage.setItem(KEY, l); } catch (e) { /* ignora */ }
    location.reload();
  }
  const name = l => (LANGS.find(x => x[0] === l) || LANGS[0])[1];
  return { lang, LANGS, locale: () => LOCALE[lang], t, text, tr, dom, add, set, name, missing: () => (MISS ? [...MISS] : null), has: () => lang === 'it' || !!D[lang] };
})();
if (typeof module !== 'undefined') module.exports = I18n;
