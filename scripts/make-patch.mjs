// Генерація дельта-патчу оновлення та маніфесту файлів збірки.
//
// Маніфест поточної (нової) збірки:
//   node scripts/make-patch.mjs --manifest-only --new-dir dist/win-unpacked \
//     --platform win --to <NEWVERSION> --out-manifest dist/manifest-<NEW>-win.json
//
// Патч від попередньої версії до нової:
//   node scripts/make-patch.mjs --platform win \
//     --prev-manifest dist/manifest-<PREV>-win.json \
//     --new-dir dist/win-unpacked --to <NEWVERSION> \
//     --out dist/patches/LogikaOffline-patch-<PREV>-<NEW>-win-x64.zip \
//     --out-manifest dist/manifest-<NEW>-win.json
// Замість --prev-manifest можна дати --prev-dir (дерево попередньої збірки) —
// маніфест для нього побудується на льоту, версія візьметься з --from.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const patch = require('../src/core/patch.js');

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) continue;
  const next = argv[i + 1];
  if (next != null && !next.startsWith('--')) { args[a.slice(2)] = next; i++; }
  else args[a.slice(2)] = true;
}
const get = (k) => (typeof args[k] === 'string' ? args[k] : undefined);
const platform = get('platform');
const newDir = get('new-dir');
const toVersion = get('to');
if (!platform || !newDir || !toVersion) {
  console.error('Обовʼязкові аргументи: --platform win|linux --new-dir <dir> --to <version>');
  process.exit(2);
}

const writeManifest = async (manifestPath, manifest) => {
  fs.mkdirSync(path.dirname(path.resolve(manifestPath)), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 1) + '\n');
  console.log('manifest:', manifestPath, '(' + Object.keys(manifest.files).length + ' файлів)');
};

if (args['manifest-only']) {
  if (!get('out-manifest')) { console.error('Треба --out-manifest <path>'); process.exit(2); }
  const manifest = await patch.createManifest(newDir, { version: toVersion, platform });
  await writeManifest(get('out-manifest'), manifest);
  process.exit(0);
}

if (!get('out')) { console.error('Треба --out <patch.zip> (або --manifest-only)'); process.exit(2); }
let prevManifest;
if (get('prev-manifest')) {
  prevManifest = JSON.parse(fs.readFileSync(get('prev-manifest'), 'utf8'));
} else if (get('prev-dir')) {
  prevManifest = await patch.createManifest(get('prev-dir'), { version: get('from') || '', platform });
} else {
  console.error('Треба --prev-manifest <path> або --prev-dir <dir>');
  process.exit(2);
}
const fromVersion = get('from') || prevManifest.version;
if (!fromVersion) { console.error('Не знаю версію "з" — дай --from або маніфест із версією'); process.exit(2); }

const result = await patch.buildPatchZip({
  prevManifest, newDir, fromVersion, toVersion, platform, outPath: get('out'),
});
if (get('out-manifest')) await writeManifest(get('out-manifest'), result.newManifest);
const mb = (n) => (n / 1048576).toFixed(1) + ' МБ';
console.log('patch:', result.outPath, mb(result.patchSize));
console.log('змінено/нових файлів:', result.upserted.length, ' видалено:', result.deleted.length);
console.log('від:', fromVersion, ' до:', toVersion, ' платформа:', platform);
