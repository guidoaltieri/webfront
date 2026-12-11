// Rifà le icone del gioco in img/ partendo dal disegno di tools/icon.html.
// Uso: node tools/make-icons.mjs   (serve Playwright con Chromium: è uno strumento per chi sviluppa, il gioco non ne ha bisogno;
// i PNG prodotti stanno nel repository)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(path.join(root, 'tools/icon.html')).href);
const png = async (size, full) => Buffer.from((await page.evaluate(([s, f]) => window.iconPNG(s, f), [size, full])).split(',')[1], 'base64');
const out = { 'favicon-32.png': [32, false], 'icon-192.png': [192, false], 'icon-512.png': [512, false], 'icon-180.png': [180, true] };   // 180 = iPhone/iPad: sfondo pieno, gli angoli li taglia il telefono
for (const [name, [size, full]] of Object.entries(out)) fs.writeFileSync(path.join(root, 'img', name), await png(size, full));
// favicon.ico: un file ICO che contiene i PNG da 16, 32 e 48
const parts = [await png(16, false), await png(32, false), await png(48, false)], sizes = [16, 32, 48];
const head = Buffer.alloc(6 + 16 * parts.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(parts.length, 4);
let off = head.length;
parts.forEach((p, i) => { const o = 6 + 16 * i; head[o] = sizes[i]; head[o + 1] = sizes[i]; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(p.length, o + 8); head.writeUInt32LE(off, o + 12); off += p.length; });
fs.writeFileSync(path.join(root, 'img/favicon.ico'), Buffer.concat([head, ...parts]));
await browser.close();
console.log('Icone pronte in img/: ' + [...Object.keys(out), 'favicon.ico'].join(', '));
