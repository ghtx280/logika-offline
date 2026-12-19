'use strict';
// Автооновлення через GitHub Releases (публічний репозиторій лише з кодом).
// Версії — timestamp YYMMDDHHMM (напр. 2612161856), порівнюються як числа.
// Electron-хук asar перехоплює шляхи *.asar через звичайний fs: читання/
// копіювання app.asar падає з «Invalid package <path>». Тому файлові операції
// в апдейтері — через original-fs; у чистому Node (тести, білд) його нема — fallback.
let fs;
try { fs = require('original-fs'); } catch (_) { fs = require('node:fs'); }
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const yauzl = require('yauzl');
const patchCore = require('./patch');

const DEFAULT_REPO = 'ghtx280/logika-offline';

function parseVersion(v) {
  const s = String(v == null ? '' : v).trim().replace(/^v/i, '').split('.')[0];
  // package.json semver (0.1.0) — не timestamp; вважаємо 0
  if (!/^\d{10}$/.test(s)) return 0;
  return Number(s);
}
function isNewer(remote, current) { return parseVersion(remote) > parseVersion(current); }

function assetName(version, platform, arch) {
  const p = platform === 'win32' ? 'win' : 'linux';
  return 'LogikaOffline-' + version + '-' + p + '-' + (arch || 'x64') + '.zip';
}
function patchAssetName(fromVersion, toVersion, platform, arch) {
  const p = platform === 'win32' ? 'win' : 'linux';
  return 'LogikaOffline-patch-' + fromVersion + '-' + toVersion + '-' + p + '-' + (arch || 'x64') + '.zip';
}
function platformShort(platform) { return platform === 'win32' ? 'win' : platform; }

async function fetchJson(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'logika-offline', Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

// Максимум ланцюжка патчів: v → v1 → v2 → … → latest. Якщо потрібно більше кроків
// (або якоїсь ланки немає) — качаємо повний архів останнього релізу.
const MAX_PATCH_CHAIN = 3;

async function checkForUpdate({ repo = DEFAULT_REPO, current, platform = process.platform, arch = process.arch, fetchJson: fj = fetchJson, releases = null } = {}) {
  // releases — список релізів (від нового до старого), передається з тестів/кешу;
  // інакше: /releases/latest (як раніше, для сумісності з тестами/фейковими fetch)
  // і повний список релізів, потрібний лише коли є проміжні версії.
  let rels;
  if (Array.isArray(releases)) {
    rels = releases;
  } else {
    const latest = await fj('https://api.github.com/repos/' + repo + '/releases/latest', 10000);
    const list = await fj('https://api.github.com/repos/' + repo + '/releases?per_page=30', 10000);
    const arr = Array.isArray(list) ? list : [];
    rels = arr.some(r => r && (r.tag_name || r.name) === (latest && (latest.tag_name || latest.name))) ? arr : [latest].concat(arr);
  }
  rels = rels.filter(r => r && !r.draft).slice().sort((a, b) => parseVersion(b.tag_name || b.name) - parseVersion(a.tag_name || a.name));
  const rel = rels[0];
  const tag = rel && (rel.tag_name || rel.name);
  if (!isNewer(tag, current)) return { available: false, current: String(current || ''), latest: String(tag || '') };
  const assetOf = (r) => {
    const t = parseVersion(r.tag_name || r.name);
    const wanted = assetName(t, platform, arch);
    const assets = (r.assets || []).map(a => ({ name: a.name, url: a.browser_download_url, size: a.size, digest: a.digest || null }));
    const pick = assets.find(a => a.name === wanted) || assets.find(a => /\.zip$/i.test(a.name) && new RegExp('-' + (platform === 'win32' ? 'win' : 'linux') + '[.-]').test(a.name));
    return pick || null;
  };
  const toNum = parseVersion(tag);
  const fromNum = parseVersion(current);
  const latestAsset = assetOf(rel);
  if (!latestAsset) throw new Error('У релізі ' + tag + ' немає архіву для ' + platform + '-' + arch);
  // Шукаємо ланцюжок патчів current → v1 → v2 → … → latest (по зростанню версій).
  // Кожен крок — патч від попередньої версії до наступної; наступна мусить бути
  // реальним релізом (має повний архів), щоб після неї можна було йти далі.
  const chain = [];
  let cur = fromNum;
  const seen = new Set([cur]);
  while (cur < toNum && chain.length < MAX_PATCH_CHAIN) {
    // Наступний реліз після cur: мінімальна версія > cur серед релізів з повним архівом.
    let nextRel = null, nextNum = Infinity;
    for (const r of rels) {
      const t = parseVersion(r.tag_name || r.name);
      if (t > cur && t < nextNum && assetOf(r)) { nextNum = t; nextRel = r; }
    }
    if (!nextRel) break;
    const assets = (nextRel.assets || []).map(a => ({ name: a.name, url: a.browser_download_url, size: a.size, digest: a.digest || null }));
    const patchWanted = patchAssetName(cur, nextNum, platform, arch);
    const p = assets.find(a => a.name === patchWanted);
    if (!p) break;
    chain.push({ from: cur, to: nextNum, asset: p, release: nextRel });
    seen.add(nextNum);
    cur = nextNum;
  }
  const chainComplete = chain.length > 0 && cur === toNum;
  if (chainComplete && chain.length <= MAX_PATCH_CHAIN) {
    return {
      available: true, current: String(current || ''), latest: String(tag || ''), version: toNum, currentVersion: fromNum,
      asset: latestAsset, patch: chain[chain.length - 1].asset, patchChain: chain, mode: 'patch',
    };
  }
  // Ланцюжок неповний (якоїсь ланки немає) або задовгий — повний архів.
  return { available: true, current: String(current || ''), latest: String(tag || ''), version: toNum, currentVersion: fromNum, asset: latestAsset, patch: null, patchChain: null, mode: 'full' };
}

async function downloadFile(url, dest, onProgress, timeoutMs = 120000, signal = null) {
  const ctrl = new AbortController();
  let t = null;
  const arm = () => {
    if (t) clearTimeout(t);
    t = setTimeout(() => ctrl.abort(), timeoutMs);
  };
  arm();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  let out = null;
  let wrote = 0;
  const cleanup = () => {
    if (out) { try { out.destroy(); } catch (_) {} out = null; }
    try { if (fs.existsSync(dest)) fs.rmSync(dest, { force: true }); } catch (_) {}
  };
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'logika-offline' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length') || 0);
    out = fs.createWriteStream(dest);
    // 'error' обов'язково вішаємо одразу: інакше при скасуванні/обриві потік може
    // кинути необроблену ERR_STREAM_DESTROYED (Unhandled 'error' event) і впасти main.
    let streamErr = null;
    let drainWaiter = null;
    out.on('error', (e) => {
      streamErr = e;
      if (drainWaiter) { const w = drainWaiter; drainWaiter = null; w.reject(e); }
    });
    const reader = res.body.getReader();
    let got = 0;
    let loopErr = null;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        got += value.length;
        if (streamErr) throw streamErr;
        if (!out.write(Buffer.from(value))) {
          await new Promise((resolve, reject) => {
            drainWaiter = { resolve, reject };
            out.once('drain', () => { drainWaiter = null; resolve(); });
          });
        }
        if (onProgress) onProgress({ got, total });
      }
    } catch (e) {
      loopErr = new Error('Завантаження перервалося: отримано ' + Math.round(got / 1048576) + (total ? ' МБ з ' + Math.round(total / 1048576) : '') + ' МБ (' + String(e && e.message || e) + '). Спробуй ще раз або перевір з’єднання.');
    }
    if (loopErr) {
      cleanup();
      throw loopErr;
    }
    try {
      await new Promise((resolve, reject) => { out.once('error', reject); out.end(() => resolve()); });
    } catch (e) {
      cleanup();
      throw new Error('Завантаження перервалося: отримано ' + Math.round(got / 1048576) + (total ? ' МБ з ' + Math.round(total / 1048576) : '') + ' МБ (' + String(e && e.message || e) + '). Спробуй ще раз або перевір з’єднання.');
    }
    wrote = got;
    if (total && wrote < total) {
      cleanup();
      throw new Error('Завантаження неповне: отримано ' + Math.round(wrote / 1048576) + ' МБ з ' + Math.round(total / 1048576) + ' МБ. Спробуй ще раз або перевір з’єднання.');
    }
    return dest;
  } catch (e) {
    // Будь-яка помилка (мережа, HTTP, неповне завантаження, скасування) не має
    // лишати недописаний файл у TEMP.
    if (!(e && /^Завантаження /.test(String(e.message || '')))) cleanup();
    throw e;
  } finally {
    if (t) clearTimeout(t);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

// Стійке рекурсивне копіювання замість fs.cpSync: cpSync стабільно падає з
// ENOTDIR на дереві resources деяких встановлень (Windows), тож копіюємо самі
// (readdir+copyFile) із повтором на зайнятих файлах (EBUSY/антивірус).
function sleepMs(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function copyFileRetryAsync(src, dst, mode, attempts = 5) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      fs.copyFileSync(src, dst);
      if (mode != null) { try { fs.chmodSync(dst, mode & 0o7777); } catch (_) {} }
      return;
    } catch (e) { lastErr = e; if (i < attempts - 1) await sleepMs(400); }
  }
  throw lastErr;
}
async function copyTreeRobustAsync(src, dst) {
  let top;
  try { top = fs.lstatSync(src); } catch (_) { return; }
  if (top.isFile()) { await copyFileRetryAsync(src, dst, top.mode); return; }
  if (!top.isDirectory()) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    let st;
    try { st = fs.lstatSync(s); } catch (_) { continue; }
    if (st.isDirectory()) await copyTreeRobustAsync(s, d);
    else if (st.isFile()) await copyFileRetryAsync(s, d, st.mode);
  }
}

// Розпакування zip. Прискорення:
//  - кеш створених директорій (тисячі дрібних файлів не роблять mkdirSync кожен),
//  - запис через fs.writeSync у вже відкритий fd (без createWriteStream/pipe на кожен файл),
//  - на великих файлах дані читаються потоками, тому пам'ять не росте.
function extractZip(zipPath, destDir, onProgress) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zf) => {
      if (err) return reject(err);
      let count = 0;
      const total = Number(zf.entryCount) || 0;
      const madeDirs = new Set([destDir]);
      const ensureDir = (dir) => {
        if (madeDirs.has(dir)) return;
        fs.mkdirSync(dir, { recursive: true });
        madeDirs.add(dir);
      };
      const finishEntry = () => {
        count++;
        if (onProgress) onProgress(count, total);
        zf.readEntry();
      };
      zf.on('error', reject);
      zf.on('entry', (entry) => {
        const name = String(entry.fileName || '').replace(/\\/g, '/');
        if (name.endsWith('/')) { zf.readEntry(); return; }
        if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..')) { zf.readEntry(); return; }
        const outPath = path.join(destDir, name);
        ensureDir(path.dirname(outPath));
        zf.openReadStream(entry, (e2, stream) => {
          if (e2) return reject(e2);
          let fd;
          try { fd = fs.openSync(outPath, 'w'); }
          catch (e) { return reject(new Error('Не вдалося записати файл ' + name + ': ' + ((e && e.code) || (e && e.message) || e))); }
          let closed = false;
          const closeFd = () => { if (!closed) { closed = true; try { fs.closeSync(fd); } catch (_) {} } };
          stream.on('data', (chunk) => {
            try { fs.writeSync(fd, chunk); }
            catch (e) { closeFd(); reject(new Error('Не вдалося записати файл ' + name + ': ' + ((e && e.code) || (e && e.message) || e))); }
          });
          stream.on('error', (e) => { closeFd(); reject(e); });
          stream.on('end', () => { closeFd(); finishEntry(); });
        });
      });
      zf.on('end', () => resolve(count));
      zf.readEntry();
    });
  });
}

function safeDeleted(deletedFiles) {
  return (deletedFiles || []).filter((r) => patchCore.isSafeRel(r) && !String(r).includes('"'));
}

// Текст apply-раннера (node/ELECTRON_RUN_AS_NODE). Один код для Windows і Linux:
// лише нативні fs-функції Node, без shell. Порядок: бекап → видалення deletedFiles →
// повна заміна дерева (старе, чого немає в новому, видаляється) → перевірка файлів →
// запуск нового exe → якщо він не живе 8 с — відкат на бекап (бекап не видаляється,
// поки відкат не підтверджено).
function applyRunnerSource() {
  return [
    "'use strict';",
    "const fs = require('node:fs');",
    "const path = require('node:path');",
    "const crypto = require('node:crypto');",
    "const { spawn } = require('node:child_process');",
    "const cfgFile = process.argv[2];",
    "const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));",
    "const LOG = cfg.log;",
    "function log(m) { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + m + '\\n'); } catch (_) {} }",
    "function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }",
    "function alive(pid) { try { process.kill(pid, 0); return true; } catch (_) { return false; } }",
    "async function waitPid(pid) { let n = 0; while (alive(pid)) { if (++n > 300) { log('pid still alive after 30s, continuing'); break; } await sleep(200); } }",
    "function rm(p) { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (_) {} }",
    "function sleepSync(ms) { const until = Date.now() + ms; while (Date.now() < until) { } }",
    "function copyFileRetry(src, dst, mode) { let lastErr = null; for (let i = 0; i < 5; i++) { try { fs.copyFileSync(src, dst); if (mode != null) { try { fs.chmodSync(dst, mode & 0o7777); } catch (_) {} } return; } catch (e) { lastErr = e; if (i < 4) sleepSync(400); } } throw lastErr; }",
    "function copyTreeRobust(src, dst) {",
    "  let st; try { st = fs.lstatSync(src); } catch (_) { return; }",
    "  if (st.isFile()) { copyFileRetry(src, dst, st.mode); return; }",
    "  if (!st.isDirectory()) return;",
    "  fs.mkdirSync(dst, { recursive: true });",
    "  for (const name of fs.readdirSync(src)) {",
    "    const s = path.join(src, name), d = path.join(dst, name);",
    "    let st2; try { st2 = fs.lstatSync(s); } catch (_) { continue; }",
    "    if (st2.isDirectory()) copyTreeRobust(s, d);",
    "    else if (st2.isFile()) copyFileRetry(s, d, st2.mode);",
    "  }",
    "}",
    "function sameFile(a, b) { try { const sa = fs.statSync(a), sb = fs.statSync(b); if (!sa.isFile() || !sb.isFile() || sa.size !== sb.size) return false; const ha = crypto.createHash('sha256'); const hb = crypto.createHash('sha256'); const fa = fs.openSync(a, 'r'), fb = fs.openSync(b, 'r'); try { const buf = Buffer.alloc(1024 * 1024); for (;;) { const na = fs.readSync(fa, buf, 0, buf.length, null); if (na > 0) ha.update(buf.subarray(0, na)); const nb = fs.readSync(fb, buf, 0, buf.length, null); if (nb > 0) hb.update(buf.subarray(0, nb)); if (na === 0 && nb === 0) break; } } finally { try { fs.closeSync(fa); } catch (_) {} try { fs.closeSync(fb); } catch (_) {} } return ha.digest('hex') === hb.digest('hex'); } catch (_) { return false; } }",
    "function spawnApp(exe) { if (cfg.fakeLaunch) { log('fake launch ' + exe); return { pid: process.pid, exitCode: null }; } const c = spawn(exe, [], { cwd: cfg.appDir, detached: true, stdio: 'ignore' }); c.on('error', (e) => log('start error: ' + (e && e.message || e))); c.unref(); return c; }",
    "function startApp() { try { return spawnApp(cfg.exePath); } catch (e) { log('start failed: ' + e.message); return null; } }",
    "function startAppDelayed() { setTimeout(() => { try { spawnApp(cfg.exePath); } catch (e) { log('start failed: ' + e.message); } }, 500); }",
    "function unlock() { try { fs.unlinkSync(path.join(path.dirname(LOG), 'apply.lock')); } catch (_) {} }",
    "function writeGuard(state) { try { fs.writeFileSync(cfg.guardFile, JSON.stringify({ state: state, fromVersion: cfg.fromVersion, toVersion: cfg.toVersion, at: Date.now() })); } catch (_) {} }",
    "function replaceTree(src, dst) {",
    "  const names = fs.readdirSync(src);",
    "  const want = new Set(names);",
    "  for (const name of fs.readdirSync(dst)) { if (!want.has(name)) rm(path.join(dst, name)); }",
    "  for (const name of names) { copyTreeRobust(path.join(src, name), path.join(dst, name)); }",
    "}",
    "async function rollback(reason) {",
    "  log('rollback: ' + reason);",
    "  try { replaceTree(cfg.backupDir, cfg.appDir); log('rollback ok'); } catch (e) { log('rollback failed: ' + (e && e.message || e)); return false; }",
    "  return true;",
    "}",
    "(async () => {",
    "  log('wait for pid ' + cfg.pid);",
    "  await waitPid(cfg.pid);",
    "  log('pid gone, wait 2s');",
    "  await sleep(2000);",
    "  if (cfg.backupDir) rm(cfg.backupDir);",
    "  try { copyTreeRobust(cfg.appDir, cfg.backupDir); } catch (e) { log('backup failed, abort apply: ' + (e && e.message || e) + ' | src=' + cfg.appDir + ' | dst=' + cfg.backupDir); rm(cfg.backupDir); startAppDelayed(); unlock(); process.exit(0); }",
    "  log('backup ok, applying');",
    "  try {",
    "    for (const rel of cfg.deletedFiles || []) rm(path.join(cfg.appDir, rel));",
    "    replaceTree(cfg.newDir, cfg.appDir);",
    "  } catch (e) { log('copy failed: ' + (e && e.message || e)); await rollback('copy failed'); startAppDelayed(); unlock(); process.exit(0); }",
    "  const checkFiles = [path.join('resources', 'app.asar'), path.basename(cfg.exePath)];",
    "  let ok = true;",
    "  for (const rel of checkFiles) { if (!sameFile(path.join(cfg.newDir, rel), path.join(cfg.appDir, rel))) { log(rel + ' not replaced'); ok = false; } }",
    "  if (!ok) { await rollback('files not replaced'); startAppDelayed(); unlock(); process.exit(0); }",
    "  log('apply done, starting new version');",
    "  let child = null;",
    "  try { child = spawnApp(cfg.exePath); } catch (e) { log('start failed: ' + e.message); }",
    "  const settle = Number(cfg.settleMs != null ? cfg.settleMs : 8000);",
    "  await sleep(settle);",
    "  let newAlive = false;",
    "  try { if (child && child.pid) newAlive = alive(child.pid); } catch (_) {}",
    "  if (child && child.exitCode != null && child.exitCode !== 0) newAlive = false;",
    "  if (!newAlive) { log('new version did not stay alive'); const rb = await rollback('new version did not stay alive'); writeGuard(rb ? 'failed' : 'rollback-failed'); startAppDelayed(); unlock(); process.exit(0); }",
    "  writeGuard('done');",
    "  rm(cfg.newDir); rm(cfg.backupDir);",
    "  try { fs.unlinkSync(cfg.script); } catch (_) {}",
    "  unlock();",
    "  process.exit(0);",
    "})();",
    ''
  ].join('\n');
}

function writeApplyRunner(tmpDir) {
  const script = path.join(tmpDir, 'apply-update.js');
  fs.writeFileSync(script, applyRunnerSource(), 'utf8');
  return script;
}

function launchApply({ tmpDir, newDir, appDir, exePath, deletedFiles = [], platform = process.platform, pid = process.pid, spawnFn = spawn, guardFile = null, fromVersion = '', toVersion = '', runtimeExe = null, runAsNode = true }) {
  // Скрипт і конфіг — у UTF-8, шляхи передаються файлом (не аргументами shell): кирилиця,
  // пробіли, % і лапки в назві теки не ламають нічого. runtimeExe — окрема копія
  // Electron/Node (з TEMP), щоб не тримати відкритим exe в appDir під час заміни.
  const script = writeApplyRunner(tmpDir);
  const cfgFile = path.join(tmpDir, 'apply-update.json');
  const cfg = {
    pid,
    newDir,
    appDir,
    exePath,
    backupDir: path.join(tmpDir, 'update-backup'),
    deletedFiles: safeDeleted(deletedFiles),
    log: path.join(tmpDir, 'update-apply.log'),
    script,
    guardFile: guardFile || '',
    fromVersion: String(fromVersion || ''),
    toVersion: String(toVersion || ''),
    settleMs: Number(process.env.LOGIKA_APPLY_SETTLE_MS || 8000),
  };
  fs.writeFileSync(cfgFile, JSON.stringify(cfg), 'utf8');
  try { fs.writeFileSync(path.join(tmpDir, 'apply.lock'), JSON.stringify({ pid: cfg.pid, at: Date.now(), toVersion: cfg.toVersion })); } catch (_) {}
  try { fs.appendFileSync(path.join(tmpDir, 'update-apply.log'), new Date().toISOString() + ' launchApply runtime=' + (runtimeExe || process.execPath) + ' script=' + script + ' cfg=' + cfgFile + ' runAsNode=' + runAsNode + '\n'); } catch (_) {}
  const opts = { detached: true, stdio: 'ignore', env: Object.assign({}, process.env) };
  if (runAsNode) opts.env.ELECTRON_RUN_AS_NODE = '1';
  if (platform === 'win32') opts.windowsHide = true;
  return spawnFn(runtimeExe || process.execPath, [script, cfgFile], opts).unref();
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const s = fs.createReadStream(file);
    s.on('data', d => h.update(d));
    s.on('end', () => resolve(h.digest('hex')));
    s.on('error', reject);
  });
}

// Обов'язкові файли Electron у розпакованому застосунку: exe сам по собі
// не запуститься без v8_context_snapshot.bin (FATAL: Error loading V8 startup
// snapshot file), тому неповний архів не можна застосовувати поверх робочої збірки.
function requiredRuntimeFiles(platform) {
  const exe = platform === 'win32' ? 'Logika Offline.exe' : 'logika-offline';
  return [exe, 'v8_context_snapshot.bin', 'snapshot_blob.bin', 'vk_swiftshader_icd.json', path.join('resources', 'app.asar')];
}
function verifyExtracted(dir, platform = process.platform) {
  const missing = requiredRuntimeFiles(platform).filter((rel) => {
    try { return !fs.statSync(path.join(dir, rel)).isFile() || fs.statSync(path.join(dir, rel)).size <= 0; } catch (_) { return true; }
  });
  if (missing.length) throw new Error('Архів неповний: немає файлів ' + missing.join(', ') + ' — оновлення скасовано, стара версія лишилася');
  return true;
}

function zipTotalSize(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zf) => {
      if (err) return reject(err);
      let total = 0;
      zf.on('entry', (e) => { total += Number(e.uncompressedSize) || 0; zf.readEntry(); });
      zf.on('end', () => resolve(total));
      zf.on('error', reject);
      zf.readEntry();
    });
  });
}

async function verifyDownloaded(zipPath, asset) {
  if (asset && asset.size) {
    const actualSize = fs.statSync(zipPath).size;
    if (actualSize !== Number(asset.size)) throw new Error('Завантаження неповне: файл ' + Math.round(actualSize / 1048576) + ' МБ замість ' + Math.round(Number(asset.size) / 1048576) + ' МБ. Спробуй ще раз.');
  }
  if (asset && asset.digest && /^sha256:/i.test(String(asset.digest))) {
    const expected = String(asset.digest).slice(7).toLowerCase();
    const actual = await sha256File(zipPath);
    if (actual !== expected) throw new Error('Контрольна сума оновлення не збігається');
  }
}

function dirSizeSync(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of entries) {
      const p = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(p);
      else { try { total += fs.lstatSync(p).size; } catch (_) {} }
    }
  }
  return total;
}

async function downloadUpdate(asset, tmpRoot, onProgress, signal = null, opts = {}) {
  const platform = opts.platform || process.platform;
  fs.mkdirSync(tmpRoot, { recursive: true });
  const zipPath = path.join(tmpRoot, 'update.zip');
  let lastPct = 0;
  const report = (percent, extra) => {
    const pct = Math.max(lastPct, Math.min(100, Math.round(percent)));
    lastPct = pct;
    if (onProgress) onProgress({ percent: pct, ...extra });
  };
  await downloadFile(asset.url, zipPath, (p) => report(p.total ? p.got * 60 / p.total : 0, { got: p.got, total: p.total, stage: 'download' }), 120000, signal);
  await verifyDownloaded(zipPath, asset);
  if (signal && signal.aborted) throw new Error('Завантаження оновлення скасовано');
  const totalUncompressed = await zipTotalSize(zipPath);
  try {
    const sfs = fs.statfsSync(tmpRoot);
    const free = sfs.bavail * sfs.bsize;
    const needed = totalUncompressed + 50 * 1024 * 1024;
    if (free < needed) throw new Error('Не вистачає місця на диску для оновлення: вільно ' + Math.round(free / 1048576) + ' МБ, потрібно приблизно ' + Math.round(needed / 1048576) + ' МБ. Звільни місце і спробуй ще раз.');
  } catch (e) { if (/місця на диску/.test(String(e && e.message))) throw e; }
  const newDir = path.join(tmpRoot, 'new');
  report(65, { files: 0, stage: 'extract' });
  await extractZip(zipPath, newDir, (n, total) => {
    const pct = 65 + 30 * (total ? Math.min(1, n / total) : 0);
    report(pct, { files: n, stage: 'extract' });
  });
  verifyExtracted(newDir, platform);
  report(97, { stage: 'done' });
  return { zipPath, newDir };
}

async function downloadPatchUpdate(asset, opts, tmpRoot, onProgress, signal = null) {
  const { fromVersion, toVersion, platform = process.platform, arch = process.arch, appDir } = opts || {};
  if (!appDir) throw new Error('downloadPatchUpdate: немає appDir');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const zipPath = path.join(tmpRoot, 'patch.zip');
  let lastPct = 0;
  const report = (percent, extra) => {
    const pct = Math.max(lastPct, Math.min(100, Math.round(percent)));
    lastPct = pct;
    if (onProgress) onProgress({ percent: pct, ...extra });
  };
  await downloadFile(asset.url, zipPath, (p) => report(p.total ? p.got * 55 / p.total : 0, { got: p.got, total: p.total, stage: 'download' }), 120000, signal);
  await verifyDownloaded(zipPath, asset);
  if (signal && signal.aborted) throw new Error('Завантаження оновлення скасовано');
  try {
    const sfs = fs.statfsSync(tmpRoot);
    const free = sfs.bavail * sfs.bsize;
    const needed = dirSizeSync(appDir) + 100 * 1024 * 1024;
    if (free < needed) throw new Error('Не вистачає місця на диску для оновлення: вільно ' + Math.round(free / 1048576) + ' МБ, потрібно приблизно ' + Math.round(needed / 1048576) + ' МБ. Звільни місце і спробуй ще раз.');
  } catch (e) { if (/місця на диску/.test(String(e && e.message))) throw e; }
  const patchDir = path.join(tmpRoot, 'patch');
  const mergedDir = path.join(tmpRoot, 'merged');
  try {
    report(60, { files: 0, stage: 'extract' });
    await extractZip(zipPath, patchDir, (n, total) => {
      report(60 + (total ? Math.min(1, n / total) * 25 : 0), { files: n, stage: 'extract' });
    });
    const meta = patchCore.validatePatchMeta(
      JSON.parse(fs.readFileSync(path.join(patchDir, patchCore.PATCH_META_NAME), 'utf8')),
      { fromVersion, toVersion, platform: platformShort(platform) }
    );
    await patchCore.verifyPatchFiles(patchDir, meta);
    if (signal && signal.aborted) throw new Error('Завантаження оновлення скасовано');
    report(80, { stage: 'copy', files: 0 });
    await copyTreeRobustAsync(appDir, mergedDir);
    report(88, { stage: 'apply', files: 0 });
    patchCore.applyPatchOverlay(patchDir, mergedDir, meta, (n, total) => {
      report(88 + (total ? (n / total) * 7 : 0), { files: n, stage: 'apply' });
    });
    verifyExtracted(mergedDir, platform);
    report(97, {});
    return { zipPath, newDir: mergedDir, deleted: meta.deleted || [], isPatch: true, patchMeta: { fromVersion: meta.fromVersion, toVersion: meta.toVersion } };
  } catch (e) {
    // Прибираємо недоготовлені merged/patch, щоб повний архів або повтор почалися з чистого tmpRoot.
    try { fs.rmSync(mergedDir, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(patchDir, { recursive: true, force: true }); } catch (_) {}
    try { fs.rmSync(zipPath, { force: true }); } catch (_) {}
    throw e;
  }
}

module.exports = { parseVersion, isNewer, assetName, patchAssetName, checkForUpdate, downloadFile, extractZip, downloadUpdate, downloadPatchUpdate, launchApply, applyRunnerSource, verifyExtracted, requiredRuntimeFiles, zipTotalSize, dirSizeSync, DEFAULT_REPO, MAX_PATCH_CHAIN };
// (applyRunnerSource експортовано для тестів; apply.lock — у tmpDir поруч з apply-update.json)
