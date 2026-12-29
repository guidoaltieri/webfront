// Crea il plugin WordPress installabile: dist/webfrontline/ e dist/webfrontline-wordpress.zip
// Uso: node tools/build-wp.mjs
// Solo moduli standard di Node: lo zip è scritto a mano (deflate di zlib + CRC32).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, 'dist');
const out = path.join(dist, 'webfrontline');
const copyto = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'game'), { recursive: true });
for (const f of ['webfrontline.php', 'sync.php', 'rt.php', 'uninstall.php']) copyto(path.join(root, 'wordpress', f), path.join(out, f));
for (const f of ['index.html', 'manifest.webmanifest', 'sw.js']) copyto(path.join(root, f), path.join(out, 'game', f));
copyto(path.join(root, 'i18n', 'mail.json'), path.join(out, 'mail-text.json'));   // testi delle email (letti da sync.php)
for (const d of ['js', 'css', 'img']) {
  for (const f of fs.readdirSync(path.join(root, d)).sort()) {
    const p = path.join(root, d, f);
    if (fs.statSync(p).isFile()) copyto(p, path.join(out, 'game', d, f));
  }
}
fs.writeFileSync(path.join(out, 'game/index.php'), '<?php\n// Silence is golden.\n');
fs.writeFileSync(path.join(out, 'index.php'), '<?php\n// Silence is golden.\n');

// elenco ricorsivo dei file da mettere nello zip
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else files.push(p);
  }
})(out);

// scrittura dello zip (formato PKZIP, compressione deflate)
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = buf => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const now = new Date();
const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
const parts = [], central = [];
let offset = 0;
for (const f of files) {
  const name = Buffer.from('webfrontline/' + path.relative(out, f).split(path.sep).join('/'));
  const data = fs.readFileSync(f), comp = zlib.deflateRawSync(data, { level: 9 }), crc = crc32(data);
  const loc = Buffer.alloc(30);
  loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(0x0800, 6); loc.writeUInt16LE(8, 8);
  loc.writeUInt16LE(dosTime, 10); loc.writeUInt16LE(dosDate, 12); loc.writeUInt32LE(crc, 14);
  loc.writeUInt32LE(comp.length, 18); loc.writeUInt32LE(data.length, 22); loc.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
  cen.writeUInt16LE(8, 10); cen.writeUInt16LE(dosTime, 12); cen.writeUInt16LE(dosDate, 14); cen.writeUInt32LE(crc, 16);
  cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(name.length, 28);
  cen.writeUInt32LE(offset, 42);
  parts.push(loc, name, comp); central.push(cen, name);
  offset += loc.length + name.length + comp.length;
}
const cenBuf = Buffer.concat(central), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
const zipFile = path.join(dist, 'webfrontline-wordpress.zip');
fs.writeFileSync(zipFile, Buffer.concat([...parts, cenBuf, end]));
console.log(`Plugin pronto: ${zipFile} (${files.length} file, ${Math.round(fs.statSync(zipFile).size / 1024)} KB)`);
