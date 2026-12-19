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

test('apply: Node-раннер з native fs, шляхи без shell-екранування', () => {
  const dir = tmpDir();
  const appDir = path.join(dir, 'Робочий стіл', 'Logika Offline 100%');
  const fakeSpawn = () => ({ unref() {} });
  updater.launchApply({ tmpDir: dir, newDir: path.join(dir, 'new'), appDir, exePath: path.join(appDir, 'Logika Offline.exe'), deletedFiles: ['resources/old.js', '../evil'], platform: 'win32', pid: 1234, spawnFn: fakeSpawn });
  const script = fs.readFileSync(path.join(dir, 'apply-update.js'), 'utf8');
  assert.ok(script.includes('copyTreeRobust') && script.includes('fs.copyFileSync'), script);
  assert.ok(!/robocopy|cmd\.exe|xcopy|wscript/i.test(script), script);
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'apply-update.json'), 'utf8'));
  assert.equal(cfg.appDir, appDir);
  assert.equal(cfg.pid, 1234);
  assert.deepEqual(cfg.deletedFiles, ['resources/old.js']);
  assert.equal(cfg.backupDir, path.join(dir, 'update-backup')); assert.ok(!cfg.backupDir.startsWith(appDir));
});


test('apply-раннер: порядок бекап→delete→replace, повна заміна дерева, rollback, lock', async () => {
  const dir = tmpDir();
  const appDir = path.join(dir, 'Робочий стіл', 'Новая папка');
  const newDir = path.join(dir, 'staging', 'new');
  const tmp = path.join(dir, 'logika-offline-TEMP', 'staging');
  const guardFile = path.join(dir, 'update-guard.json');
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(newDir, 'resources'), { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'old-only.txt'), 'old');
  fs.writeFileSync(path.join(appDir, 'keep.txt'), 'old-keep');
  fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'old-asar');
  fs.writeFileSync(path.join(appDir, 'Logika Offline.exe'), 'old-exe');
  fs.writeFileSync(path.join(newDir, 'keep.txt'), 'new-keep');
  fs.writeFileSync(path.join(newDir, 'resources', 'app.asar'), 'new-asar');
  fs.writeFileSync(path.join(newDir, 'Logika Offline.exe'), 'new-exe');
  const script = path.join(tmp, 'apply-update.js');
  const cfgFile = path.join(tmp, 'apply-update.json');
  const log = path.join(tmp, 'update-apply.log');
  fs.writeFileSync(script, updater.applyRunnerSource(), 'utf8');
  fs.writeFileSync(cfgFile, JSON.stringify({ pid: 999999, newDir, appDir, exePath: path.join(appDir, 'Logika Offline.exe'), backupDir: path.join(tmp, 'update-backup'), deletedFiles: ['keep.txt'], log, script, guardFile, fromVersion: '1', toVersion: '2', fakeLaunch: true }), 'utf8');
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, [script, cfgFile], { timeout: 30000, encoding: 'utf8', env: Object.assign({}, process.env, { LOGIKA_APPLY_SETTLE_MS: '300' }) });
  assert.equal(r.status, 0, r.stderr);
  const logText = fs.readFileSync(log, 'utf8');
  assert.ok(logText.includes('backup ok, applying'), logText);
  assert.ok(logText.includes('apply done'), logText);
  // повна заміна дерева: старого файлу немає
  assert.equal(fs.existsSync(path.join(appDir, 'old-only.txt')), false);
  assert.equal(fs.readFileSync(path.join(appDir, 'keep.txt'), 'utf8'), 'new-keep');
  assert.equal(fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8'), 'new-asar');
  assert.equal(fs.readFileSync(path.join(appDir, 'Logika Offline.exe'), 'utf8'), 'new-exe');
  // бекап і staging прибрані після успіху, lock знятий
  assert.equal(fs.existsSync(path.join(tmp, 'update-backup')), false);
  assert.equal(fs.existsSync(path.join(tmp, 'apply.lock')), false);
  assert.equal(JSON.parse(fs.readFileSync(guardFile, 'utf8')).state, 'done');
});

test('apply-раннер: новий exe не стартує → rollback відновлює старий стан і бекап', async () => {
  const dir = tmpDir();
  const appDir = path.join(dir, 'app');
  const newDir = path.join(dir, 'new');
  const tmp = path.join(dir, 'tmp');
  const guardFile = path.join(dir, 'update-guard.json');
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.mkdirSync(path.join(newDir, 'resources'), { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  fs.writeFileSync(path.join(appDir, 'resources', 'app.asar'), 'old-asar');
  fs.writeFileSync(path.join(appDir, 'Logika Offline.exe'), 'old-exe');
  fs.writeFileSync(path.join(newDir, 'resources', 'app.asar'), 'new-asar');
  fs.writeFileSync(path.join(newDir, 'Logika Offline.exe'), 'new-exe');
  const script = path.join(tmp, 'apply-update.js');
  const cfgFile = path.join(tmp, 'apply-update.json');
  const log = path.join(tmp, 'update-apply.log');
  fs.writeFileSync(script, updater.applyRunnerSource(), 'utf8');
  fs.writeFileSync(cfgFile, JSON.stringify({ pid: 999999, newDir, appDir, exePath: path.join(appDir, 'Logika Offline.exe'), backupDir: path.join(tmp, 'update-backup'), deletedFiles: [], log, script, guardFile, fromVersion: '1', toVersion: '2' }), 'utf8');
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, [script, cfgFile], { timeout: 30000, encoding: 'utf8', env: Object.assign({}, process.env, { LOGIKA_APPLY_SETTLE_MS: '300' }) });
  assert.equal(r.status, 0, r.stderr);
  const logText = fs.readFileSync(log, 'utf8');
  assert.ok(logText.includes('new version did not stay alive'), logText);
  assert.ok(logText.includes('rollback ok'), logText);
  assert.equal(fs.readFileSync(path.join(appDir, 'resources', 'app.asar'), 'utf8'), 'old-asar');
  assert.equal(fs.readFileSync(path.join(appDir, 'Logika Offline.exe'), 'utf8'), 'old-exe');
  assert.equal(JSON.parse(fs.readFileSync(guardFile, 'utf8')).state, 'failed');
});
