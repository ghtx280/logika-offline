'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const patchCore = require('../src/core/patch');
const updater = require('../src/core/updater');

const BS = String.fromCharCode(92);
function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'patch-test-')); }
function writeTree(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
}

test('crc32: еталонне значення', () => {
  assert.equal(patchCore.crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('isSafeRel: відсікає виходи за межі дерева', () => {
  assert.equal(patchCore.isSafeRel('resources/app.asar'), true);
  assert.equal(patchCore.isSafeRel('../x'), false);
  assert.equal(patchCore.isSafeRel('/x'), false);
  assert.equal(patchCore.isSafeRel('a/../b'), false);
  assert.equal(patchCore.isSafeRel('C:/x'), false);
  assert.equal(patchCore.isSafeRel(''), false);
});

test('diffManifests: змінені, нові та видалені', () => {
  const prev = { 'a.js': { sha256: '1', size: 1 }, 'b.js': { sha256: '2', size: 2 }, 'c.js': { sha256: '3', size: 3 } };
  const next = { 'a.js': { sha256: '1', size: 1 }, 'b.js': { sha256: '9', size: 2 }, 'd.js': { sha256: '4', size: 4 } };
  assert.deepEqual(patchCore.diffManifests(prev, next), { upserted: ['b.js', 'd.js'], deleted: ['c.js'] });
});

test('patch: збірка, застосування на копію старого дерева, контроль хешів', async () => {
  const root = tmpDir();
  const prevDir = path.join(root, 'prev');
  const newDir = path.join(root, 'new');
  writeTree(prevDir, { 'a.txt': 'one', 'keep.bin': Buffer.from([0, 1, 2, 3]), 'old.txt': 'gone', 'sub/deep.txt': 'x' });
  writeTree(newDir, { 'a.txt': 'two changed', 'keep.bin': Buffer.from([0, 1, 2, 3]), 'sub/deep.txt': 'x', 'new.txt': 'hello' });
  const prevManifest = await patchCore.createManifest(prevDir, { version: '1000000000', platform: 'win' });
  const outPath = path.join(root, 'patch.zip');
  const built = await patchCore.buildPatchZip({ prevManifest, newDir, fromVersion: '1000000000', toVersion: '2000000000', platform: 'win', outPath });
  assert.deepEqual(built.upserted, ['a.txt', 'new.txt']);
  assert.deepEqual(built.deleted, ['old.txt']);
  assert.ok(built.patchSize > 0);

  const patchDir = path.join(root, 'patch');
  const count = await updater.extractZip(outPath, patchDir);
  assert.equal(count, 3); // a.txt, new.txt, __patch.json — keep.bin і old.txt у патчі НЕМА
  assert.equal(fs.existsSync(path.join(patchDir, 'keep.bin')), false);
  const meta = JSON.parse(fs.readFileSync(path.join(patchDir, patchCore.PATCH_META_NAME), 'utf8'));
  patchCore.validatePatchMeta(meta, { fromVersion: '1000000000', toVersion: '2000000000', platform: 'win' });
  assert.equal(await patchCore.verifyPatchFiles(patchDir, meta), true);

  fs.writeFileSync(path.join(patchDir, 'a.txt'), 'TWO CHANGED');
  await assert.rejects(patchCore.verifyPatchFiles(patchDir, meta), /Контрольна сума/);
  fs.writeFileSync(path.join(patchDir, 'a.txt'), 'two changed');

  const mergedDir = path.join(root, 'merged');
  fs.cpSync(prevDir, mergedDir, { recursive: true });
  patchCore.applyPatchOverlay(patchDir, mergedDir, meta);
  assert.equal(fs.readFileSync(path.join(mergedDir, 'a.txt'), 'utf8'), 'two changed');
  assert.equal(fs.readFileSync(path.join(mergedDir, 'new.txt'), 'utf8'), 'hello');
  assert.equal(fs.existsSync(path.join(mergedDir, 'old.txt')), false);
  assert.deepEqual([...fs.readFileSync(path.join(mergedDir, 'keep.bin'))], [0, 1, 2, 3]);
  assert.equal(fs.readFileSync(path.join(mergedDir, 'sub', 'deep.txt'), 'utf8'), 'x');
});

test('patch chunked: великий файл — тільки змінені чанки', async () => {
  const root = tmpDir();
  const prevDir = path.join(root, 'prev');
  const newDir = path.join(root, 'new');
  const prevBuf = Buffer.alloc(200000, 65);
  const newBuf = Buffer.from(prevBuf);
  newBuf[100000] = 66; newBuf[100001] = 67; newBuf[150000] = 68;
  writeTree(prevDir, { 'big.bin': prevBuf, 'small.txt': 'same' });
  writeTree(newDir, { 'big.bin': newBuf, 'small.txt': 'same' });
  const opts = { chunkSize: 16384, largeThreshold: 32768 };
  const prevManifest = await patchCore.createManifest(prevDir, { version: '1000000000', platform: 'linux', ...opts });
  const outPath = path.join(root, 'patch.zip');
  const built = await patchCore.buildPatchZip({ prevManifest, newDir, fromVersion: '1000000000', toVersion: '2000000000', platform: 'linux', outPath, ...opts });
  assert.deepEqual(built.upserted, ['big.bin']);
  const patchDir = path.join(root, 'patch');
  const count = await updater.extractZip(outPath, patchDir);
  assert.equal(count, 3); // 2 чанки + __patch.json; цілого big.bin у патчі нема
  assert.equal(fs.existsSync(path.join(patchDir, 'big.bin')), false);
  assert.equal(fs.existsSync(path.join(patchDir, 'big.bin.part-6')), true);
  const meta = JSON.parse(fs.readFileSync(path.join(patchDir, patchCore.PATCH_META_NAME), 'utf8'));
  assert.equal(meta.files['big.bin'].chunked, true);
  assert.deepEqual(meta.files['big.bin'].chunks.map((c) => c.index), [6, 9]);
  assert.equal(await patchCore.verifyPatchFiles(patchDir, meta), true);
  const mergedDir = path.join(root, 'merged');
  fs.cpSync(prevDir, mergedDir, { recursive: true });
  patchCore.applyPatchOverlay(patchDir, mergedDir, meta);
  assert.equal(patchCore.sha256Buffer(fs.readFileSync(path.join(mergedDir, 'big.bin'))), patchCore.sha256Buffer(newBuf));
  assert.ok(built.patchSize < 60000, 'patchSize=' + built.patchSize);
});

test('checkForUpdate: вибирає patch-асет саме від поточної версії', async () => {
  const release = {
    tag_name: 'v2612200000',
    assets: [
      { name: 'LogikaOffline-2612200000-win-x64.zip', browser_download_url: 'https://example/full.zip', size: 10 },
      { name: 'LogikaOffline-patch-2612191306-2612200000-win-x64.zip', browser_download_url: 'https://example/patch.zip', size: 2 },
    ],
  };
  const fakeFetch = async () => release;
  const res = await updater.checkForUpdate({ current: '2612191306', platform: 'win32', arch: 'x64', fetchJson: fakeFetch });
  assert.equal(res.available, true);
  assert.equal(res.currentVersion, 2612191306);
  assert.equal(res.patch.name, 'LogikaOffline-patch-2612191306-2612200000-win-x64.zip');
  assert.equal(res.asset.name, 'LogikaOffline-2612200000-win-x64.zip');

  const older = await updater.checkForUpdate({ current: '2612190000', platform: 'win32', arch: 'x64', fetchJson: fakeFetch });
  assert.equal(older.patch, null); // патча від цієї версії нема — клієнт завантажить повний zip
  assert.equal(updater.patchAssetName(2612191306, 2612200000, 'win32', 'x64'), 'LogikaOffline-patch-2612191306-2612200000-win-x64.zip');
});

test('apply-скрипти: видалення файлів перед копіюванням', () => {
  const dir = tmpDir();
  const fakeSpawn = () => ({ unref() {} });
  updater.launchApply({ tmpDir: dir, newDir: dir, appDir: dir, exePath: path.join(dir, 'x.exe'), deletedFiles: ['resources/old.js'], platform: 'win32', spawnFn: fakeSpawn });
  const cmd = fs.readFileSync(path.join(dir, 'apply-update.cmd'), 'utf8');
  assert.ok(cmd.includes('rmdir /S /Q "%DST%' + BS + 'resources' + BS + 'old.js"'), cmd);
  assert.ok(cmd.includes('del /F /Q "%DST%' + BS + 'resources' + BS + 'old.js"'), cmd);
  assert.ok(cmd.indexOf('rmdir /S /Q "%DST%') < cmd.indexOf('robocopy '), cmd);

  updater.launchApply({ tmpDir: dir, newDir: dir, appDir: dir, exePath: path.join(dir, 'x'), deletedFiles: ["a'b.js"], platform: 'linux', spawnFn: fakeSpawn });
  const sh = fs.readFileSync(path.join(dir, 'apply-update.sh'), 'utf8');
  assert.ok(sh.includes('rm -rf -- "$DST"/' + "'a'" + BS + "''b.js'"), sh);
  assert.ok(sh.indexOf('rm -rf -- "$DST"/') < sh.indexOf('cp -a '), sh);
});
