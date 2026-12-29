// Lingue dell'interfaccia (vedi js/i18n.js).
// Uso: node tools/i18n.mjs            → rifà i18n/source.json (testi italiani del gioco, con dove compaiono),
//                                       controlla i18n/<lingua>.json e genera js/lang-<lingua>.js
//      node tools/i18n.mjs --mancanti en   → stampa i testi senza traduzione (JSON)
// i18n/<lingua>.json = { "testo italiano": "traduzione" }. I segnaposto {0}, {1}… vanno lasciati (anche in ordine diverso).
import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['en', 'pt', 'es'];

/* ---------- lettura dei letterali di un file JS (stringhe e template, anche annidati) ---------- */
function literals(src) {
  const out = []; let i = 0; const n = src.length;
  const line = p => src.slice(0, p).split('\n').length;
  const regexStart = () => {
    let j = i - 1; while (j >= 0 && /\s/.test(src[j])) j--;
    return j < 0 || '(,=:[!&|?{};+-*%<>~^'.includes(src[j]) || /(return|typeof|case|in|of)$/.test(src.slice(Math.max(0, j - 6), j + 1));
  };
  function tpl(at) {
    let s = '';
    while (i < n) {
      const c = src[i];
      if (c === '\\') { s += src[i + 1]; i += 2; continue; }
      if (c === '`') { i++; break; }
      if (c === '$' && src[i + 1] === '{') { i += 2; const inner = code('}'); s += /<|ICON|avImg|Avatars|[sS]tars?\(|\brow\(|[hH][tT][mM][lL]|svg|SVG|[fF]lag|[bB]adge|\bcontact\b|\bowner\b|[iI]con|[bB]tn|kitSw|swatch|chip|pill|\bk\(/.test(inner) ? '\u0001' : '\u0002'; continue; }
      s += c; i++;
    }
    out.push({ s, at });
  }
  function code(end) {
    let depth = 0; const start = i;
    while (i < n) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === "'" || c === '"') {
        const q = c, at = line(i); i++; let s = '';
        while (i < n && src[i] !== q) { if (src[i] === '\\') { s += src[i + 1] === 'n' ? '\n' : src[i + 1]; i += 2; } else s += src[i++]; }
        i++; out.push({ s, at }); continue;
      }
      if (c === '`') { const at = line(i); i++; tpl(at); continue; }
      if (c === '/' && regexStart()) { i++; let cls = false; while (i < n && (src[i] !== '/' || cls) && src[i] !== '\n') { if (src[i] === '\\') i++; else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; i++; } i++; continue; }
      if ('{(['.includes(c)) depth++;
      if ('})]'.includes(c)) { if (depth === 0 && c === end) { const s = src.slice(start, i); i++; return s; } depth--; }
      i++;
    }
    return src.slice(start);
  }
  code(null);
  return out;
}
const ENT = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&times;': '×', '&middot;': '·', '&hellip;': '…', '&rsaquo;': '›', '&lsaquo;': '‹' };
const decode = s => s.replace(/&[a-z#0-9]+;/g, e => ENT[e] ?? e);
const TECH = /^(btn|pill|row|dim|small|glass|hidden|active|open|sel|suggested|destructive|flat|tint|accent|badge|card|list|title|sub|icon|none|auto|inherit|center|bold|text|link|warn|ok|err|error|block|inline|flex|grid|nowrap|wrap|relative|absolute|fixed|sticky|solid|dashed|transparent|white|black|red|green|blue|yellow|orange|purple|pink|teal|gray|grey|true|false|null|undefined|number|string|object|function|click|change|input|keydown|keyup|pointerup|pointerdown|touchend|touchstart|resize|blur|focus|load|error|message|close|open|left|right|top|bottom|middle|start|end|before|after|replace|patch|private|public|same-origin|cors|default|space|enter|escape|tab|shift|alt|control|meta|arrowup|arrowdown|arrowleft|arrowright|home|online|offline|host|guest|cpu|human|play|sub|career|league|tour|match|pick|setup|prefs|teams|edit|hub|tactics|welcome|auth|lobby|tours|leagues|consent|privacy|forgot|reset|saves|replays|avatar|players|ranking|howto|single|versus|demo|pens|shoot|save|mix|free|easy|auto|normal|hard|wet|mud|snow|frozen|wind|fog|plain|stripes|hoops|sleeves|sash|cross|half|nordic|slav|latin|med|ocean|cont|nord|hot|trop|south|monospace|serif|middle|alphabetic|round|square|butt|miter|source-over|lighter|multiply|screen|calcio|animali|fantasia|cibo|give|alive|plane|slide|cradle|dance|pile|dive|done|decide|setpiece|offside|tackle|fumble|bounce|whistle|write|knee|halftime|fulltime|intro|late|force|locale|icecandidate|complete|icegatheringstatechange|name|retire|donate|mine|lose|table|role|price|pointermove|invite|turnstile|flexible|create|visibilitychange|prototype|hide|size|safe|todo|visible|people|pointerleave|contextmenu|life|pause|menu|toast)$/;
// è testo per le persone? (non classi, chiavi, codice, colori, indirizzi)
function human(s) {
  if (!/[A-Za-zÀ-ÿ]{2}/.test(s)) return false;
  // classi CSS e chiavi: parole minuscole con trattini, numeri o simboli (una frase minuscola qualunque invece resta)
  const t0 = s.replace(/^[:;,.·()\[\]\s]+|[:;,.·()\[\]\s]+$/g, '');
  if (/^[a-z0-9_.:#\-\/=]+( [a-z0-9_.:#\-\/=]+)*$/.test(t0) && !/[àèéìòù]/.test(t0)) {
    const w = t0.split(' ');
    if (w.length === 1 && !(/^[a-zà-ù]{4,}$/.test(t0) && /[aeiouàèéìòù]$/.test(t0) && !TECH.test(t0))) return false;
    if (w.length === 1) { /* parola italiana */ } else if (w.some(x => /[-_.:#\/\[\]=0-9]/.test(x)) || !w.some(x => x.length > 3 && /^[a-z]+$/.test(x))) return false;
    if (w.length > 1 && w.every(x => TECH.test(x))) return false;
    if (false && w.every(x => /^(btn|pill|row|dim|small|glass|hidden|active|open|sel|suggested|destructive|flat|tint|accent|badge|card|list|title|sub|icon|me|on|off|up|down|left|right|big|wide|grid|item|box|center|bold|text|link|warn|ok|err|error|hi|lo|sv|av|sm|lg|md|cell|head|body|foot|main|nav|bar|tab|tabs|chip|tag|label|value|name|num|pos|neg|win|loss|draw|live|done|todo|busy|empty|full|soft|hard|mini|tiny|wrap|nowrap|pad|gap|flex|col|cols|span|block|inline|grow|shrink|fill|ghost|primary|secondary|disabled|selected|checked|current|focus|hover|visible|invisible|show|hide|strong|em|mute|muted|caps|mono|serif|sans|round|square|circle|dot|dots|line|lines|arrow|chev|plus|minus|star|stars|heart|play|stop|pause|next|prev|back|home|menu|more|less|info|help|note|tip|alert|toast|banner|dialog|scrim|modal|popup|sheet|panel|pane|view|page|screen|stage|scene|layer|over|under|top|bottom|start|end|first|last|odd|even|new|old|hot|cold|gold|silver|bronze|red|green|blue|yellow|white|black|grey|gray|orange|purple|pink|teal|clamp|narrow|legal|consent|welcome|group|boxed|activatable|expander|exp|inner|mine|other|them|us|you|stats|stat|meta|desc|kicker|quote|rep|np|fig|face|photo|team|teams|player|players|match|ball|goal|goals|score|scores|time|clock|half|cpu|human|host|guest|online|offline|ready|wait|waiting|lost|found|net|code|link|share|copy)$/.test(x))) return false;
  }
  if (/=>|===|!==|\bfunction\b|\bconst\b|\breturn\b|^\w+\(|;\s*$|^\s*[.#][\w-]+\s*\{|https?:\/\/|^data:|^#[0-9a-f]{3,8}$|^rgba?\(|^\w+:\s*[\w#-]+;/.test(s)) return false;
  if (/^[A-Z0-9_]+$/.test(s) && s.length > 4) return false;   // costanti
  if (/^[a-z]+[A-Z]\w*$|^[A-Z]{2,}[0-9]\w*$|^[a-z]+[0-9]|^[a-z]+PO$/.test(s)) return false;   // identificatori
  if (/^[A-Z]{2,5}$/.test(s) && !['POR', 'DIF', 'CEN', 'ATT', 'REF', 'MED'].includes(s)) return false;   // sigle
  if (/^[\w.-]+\.(js|css|png|jpg|svg|json|html|php)$/.test(s)) return false;
  if (/^(GET|POST|PUT|DELETE)\b|^api\/|^use strict$/.test(s)) return false;
  if (/^[#.][\w-]+(\s|$)|gradient\(|^\{\d+\}(\s*\{\d+\})*$/.test(s)) return false;   // selettori CSS, stili
  return true;
}
// segnaposto numerati e segmenti fra i tag HTML; anche i valori di title/placeholder/aria-label/alt
function segments(lit) {
  const res = [];
  const s = lit.replace(/\b(title|placeholder|aria-label|alt)="([^"]*)"/g, (_, a, v) => { res.push(v); return ''; });
  for (const raw of s.split(/<[^>]*>|\u0001|<[^>]*$|^[^<]*>/)) res.push(raw);
  const out = [];
  for (let x of res) {
    let k = 0; x = decode(x).replace(/\u0002/g, () => `{${k++}}`).replace(/\s+/g, ' ').trim();
    x = x.replace(/^[·•–\-|,;]+\s*|\s*[·•–\-|,;]+$/g, '').trim();
    // il numero dei segnaposto riparte da 0 dopo i tagli
    let j = 0; const map = {}; x = x.replace(/\{(\d+)\}/g, (_, d) => `{${map[d] ?? (map[d] = j++)}}`);
    if (!human(x.replace(/\{\d+\}/g, ''))) continue;
    out.push(x);
    // pezzi uniti con « · »: anche separati (a volte nella pagina finiscono in nodi diversi)
    if (x.includes(' · ')) for (const p of x.split(' · ')) { let q = 0; const mp = {}; const y = p.trim().replace(/\{(\d+)\}/g, (_, d) => `{${mp[d] ?? (mp[d] = q++)}}`); if (human(y.replace(/\{\d+\}/g, ''))) out.push(y); }
  }
  return out;
}

const SKIP = new Set(['i18n.js', 'sprites.js', 'sprw.js', 'path.js', 'map.js', 'util.js']);
const src = new Map();   // testo → luoghi
const addS = (s, at) => { if (!src.has(s)) src.set(s, []); const a = src.get(s); if (a.length < 3) a.push(at); };
for (const f of fs.readdirSync(path.join(root, 'js')).sort()) {
  if (!f.endsWith('.js') || SKIP.has(f) || f.startsWith('lang-')) continue;
  const code = fs.readFileSync(path.join(root, 'js', f), 'utf8');
  for (const L of literals(code)) for (const s of segments(L.s)) addS(s, `js/${f}:${L.at}`);
}
// messaggi d'errore dei server che il gioco mostra
for (const m of fs.readFileSync(path.join(root, 'server.js'), 'utf8').matchAll(/\berror: ['`]([^'`]+)['`]/g)) for (const s of segments(m[1])) addS(s, 'server.js');
for (const m of fs.readFileSync(path.join(root, 'wordpress/webfrontline.php'), 'utf8').matchAll(/'(?:error|err)' => '((?:[^'\\]|\\.)+)'/g)) for (const s of segments(m[1].replace(/\\'/g, "'"))) addS(s, 'webfrontline.php');
// pagina
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, '');
for (const s of segments(html)) addS(s, 'index.html');

const list = [...src.entries()].map(([s, at]) => ({ s, at })).sort((a, b) => a.at[0].localeCompare(b.at[0], 'it', { numeric: true }));
fs.mkdirSync(path.join(root, 'i18n'), { recursive: true });
fs.writeFileSync(path.join(root, 'i18n/source.json'), JSON.stringify(list, null, 1) + '\n');

const arg = process.argv.indexOf('--mancanti');
if (arg > 0) {
  const l = process.argv[arg + 1], f = path.join(root, `i18n/${l}.json`), d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
  console.log(JSON.stringify(list.filter(x => !(x.s in d)), null, 1));
  process.exit(0);
}

const ph = s => (s.match(/\{\d+\}/g) || []).sort().join();
let bad = 0;
for (const l of LANGS) {
  const f = path.join(root, `i18n/${l}.json`);
  if (!fs.existsSync(f)) { console.log(`${l}: nessun dizionario (i18n/${l}.json)`); continue; }
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const miss = list.filter(x => !(x.s in d)).length;
  const wrong = Object.entries(d).filter(([k, v]) => typeof v !== 'string' || ph(k) !== ph(v));
  for (const [k, v] of wrong.slice(0, 10)) console.log(`  ✗ ${l}: segnaposto diversi: ${JSON.stringify(k)} → ${JSON.stringify(v)}`);
  bad += wrong.length;
  const ok = Object.fromEntries(Object.entries(d).filter(([k, v]) => typeof v === 'string' && ph(k) === ph(v) && v !== ''));
  // «contatto: {0}» → anche «contatto:» quando al posto di {0} c'è un elemento (link, icona): solo se la traduzione ha lo stesso segnaposto allo stesso bordo
  for (const [k, v] of Object.entries(ok)) {
    let m = /^(.*\S)\s*(\{\d+\})[.,:;!?)]*$/s.exec(k), n = m && new RegExp('^(.*\\S)\\s*' + m[2].replace(/[{}]/g, '\\$&') + '[.,:;!?)]*$', 's').exec(v);
    if (m && n && !/\{\d+\}/.test(m[1]) && !(m[1] in ok)) ok[m[1]] = n[1];
    m = /^(\{\d+\})\s*(\S.*)$/s.exec(k); n = m && new RegExp('^' + m[1].replace(/[{}]/g, '\\$&') + '\\s*(\\S.*)$', 's').exec(v);
    if (m && n && !/\{\d+\}/.test(m[2]) && !(m[2] in ok)) ok[m[2]] = n[1];
  }
  fs.writeFileSync(path.join(root, `js/lang-${l}.js`),
    `/* Generato da tools/i18n.mjs a partire da i18n/${l}.json: non modificarlo a mano. */\n'use strict';\nI18n.add('${l}', ${JSON.stringify(ok)});\n`);
  console.log(`${l}: ${Object.keys(ok).length} traduzioni, ${miss} testi senza traduzione su ${list.length}`);
}
console.log(`i18n/source.json: ${list.length} testi`);
if (bad) process.exitCode = 1;
