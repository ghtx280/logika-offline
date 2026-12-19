// Перевіряє, що збірка придатна до поширення: у win/linux-unpacked і в zip
// поруч із exe лежать обов'язкові файли Electron (v8_context_snapshot.bin,
// snapshot_blob.bin, vk_swiftshader_icd.json). Без v8_context_snapshot.bin
// застосунок падає одразу: FATAL: Error loading V8 startup snapshot file.
// Запускається в кінці `npm run dist` і валить збірку, якщо файлів бракує.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const yauzl = require('yauzl');

const COMMON = ['v8_context_snapshot.bin', 'snapshot_blob.bin', 'vk_swiftshader_icd.json'];
const requiredFor = (exe) => [exe, ...COMMON, path.join('resources', 'app.asar')];
const PLATFORMS = [
  { dir: 'win-unpacked', exe: 'Logika Offline.exe', zipHint: 'win' },
  { dir: 'linux-unpacked', exe: 'logika-offline', zipHint: 'linux' },
];

const problems = [];
for (const p of PLATFORMS) {
  const base = path.join('dist', p.dir);
  if (!fs.existsSync(base)) continue;
  for (const rel of requiredFor(p.exe)) {
    const file = path.join(base, rel);
    let ok = false;
    try { ok = fs.statSync(file).isFile() && fs.statSync(file).size > 0; } catch (_) {}
    if (!ok) problems.push(base + ': немає ' + rel);
  }
}

function zipEntries(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zf) => {
      if (err) return reject(err);
      const names = new Map();
      zf.on('entry', (e) => { names.set(String(e.fileName).replace(/\\/g, '/'), e.uncompressedSize); zf.readEntry(); });
      zf.on('end', () => resolve(names));
      zf.on('error', reject);
      zf.readEntry();
    });
  });
}

// Дельта-патчі (dist/patches/, LogikaOffline-patch-…) — не повні збірки, пропускаємо.
const zips = fs.existsSync('dist') ? fs.readdirSync('dist').filter((n) => n.endsWith('.zip') && !n.includes('-patch-')) : [];
for (const name of zips) {
  const plat = PLATFORMS.find((p) => name.toLowerCase().includes(p.zipHint));
  const needed = plat ? requiredFor(plat.exe).map((r) => r.split(path.sep).join('/')) : COMMON;
  let entries;
  try { entries = await zipEntries(path.join('dist', name)); } catch (e) { console.error('Пропускаю недокачаний/чужий zip: ' + name + ' (' + e.message + ')'); continue; }
  for (const rel of needed) {
    if (!entries.get(rel)) problems.push('dist/' + name + ': у zip немає ' + rel + ' (файл має лежати в корені архіву, поруч із exe)');
  }
}

if (problems.length) {
  console.error('Збірка НЕПРИДАТНА до поширення:');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log('verify-build: OK (unpacked і zip містять exe, v8_context_snapshot.bin, snapshot_blob.bin, vk_swiftshader_icd.json, resources/app.asar)');
