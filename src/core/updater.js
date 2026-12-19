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

function shQuote(s) { return "'" + String(s).split("'").join("'\\''") + "'"; }
function safeDeleted(deletedFiles) { return (deletedFiles || []).filter((r) => patchCore.isSafeRel(r) && !String(r).includes('"')); }

// apply-скрипти: «невідмовний» режим — робимо резервну копію поточної збірки,
// застосовуємо оновлення, а якщо копіювання впало — повертаємо backup і
// запускаємо стару робочу версію. Лог — update-apply.log у tmpDir.
function writeLinuxScript(tmpDir, deletedFiles = []) {
  const script = path.join(tmpDir, 'apply-update.sh');
  const logPath = path.join(tmpDir, 'update-apply.log');
  const lines = [
    '#!/bin/sh',
    '# args: PID NEW DST EXE',
    'PID="$1"; NEW="$2"; DST="$3"; EXE="$4"',
    'BACKUP="$DST/../.update-backup-' + path.basename(tmpDir) + '"',
    'LOG=' + JSON.stringify(logPath),
    'log() { echo "$(date -Iseconds 2>/dev/null || date) $*" >> "$LOG" 2>/dev/null; }',
    'log "wait for pid $PID"',
    'while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done',
    'rm -rf "$BACKUP"; mkdir -p "$BACKUP" 2>/dev/null',
  ];
  for (const rel of safeDeleted(deletedFiles)) lines.push('rm -rf -- "$DST"/' + shQuote(rel));
  lines.push(
    'if ! cp -a "$DST"/. "$BACKUP"/; then log "backup failed, abort apply"; rm -rf "$BACKUP"; exec "$EXE" >/dev/null 2>&1 & exit 0; fi',
    'log "backup ok, applying"',
  );
  lines.push(
    'if ! cp -a "$NEW"/. "$DST"/; then',
    '  log "copy failed, restoring backup"',
    '  cp -a "$BACKUP"/. "$DST"/ 2>/dev/null',
    '  rm -rf "$BACKUP" "$NEW" "$0"',
    '  chmod +x "$EXE" 2>/dev/null',
    '  exec "$EXE" >/dev/null 2>&1 &',
    '  exit 0',
    'fi',
    'rm -rf "$NEW" "$BACKUP" "$0"',
    'chmod +x "$EXE" 2>/dev/null',
    'log "apply done, starting new version"',
    'if command -v setsid >/dev/null 2>&1; then setsid "$EXE" >/dev/null 2>&1 & else "$EXE" >/dev/null 2>&1 & fi',
    'exit 0', ''
  );
  fs.writeFileSync(script, lines.join('\n'), { mode: 0o755 });
  return script;
}

function writeWinScript(tmpDir, deletedFiles = []) {
  const script = path.join(tmpDir, 'apply-update.cmd');
  const logPath = path.join(tmpDir, 'update-apply.log').replace(/%/g, '%%');
  // «Невідмовний» apply: backup → apply; при будь-якій помилці copy — restore backup і
  // запуск старої версії. Якщо новий exe не запустився (start повернув помилку) — теж
  // restore. Все пишемо в update-apply.log, який main на наступному старті забирає в app.log.
  const body = [
    '@echo off',
    'setlocal',
    'set "PID=%~1"',
    'set "NEW=%~2"',
    'set "DST=%~3"',
    'set "EXE=%~4"',
    'for %%F in ("%EXE%") do set "EXENAME=%%~nxF"',
    'set "BACKUP=%DST%\\.update-backup-' + path.basename(tmpDir) + '"',
    'set "LOG=' + logPath + '"',
    'call :log "wait for pid %PID%"',
    ':wait',
    'tasklist /FI "PID eq %PID%" 2>nul | findstr /C:" %PID% " >nul && (timeout /t 1 /nobreak >nul & goto wait)',
    'call :log "pid gone, wait 2s"',
    'ping -n 3 127.0.0.1 >nul',
    'if exist "%BACKUP%" rmdir /S /Q "%BACKUP%" >nul 2>&1',
    'mkdir "%BACKUP%" >nul 2>&1',
    'call :log "backup start"',
    'robocopy "%DST%" "%BACKUP%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul 2>&1',
    'if errorlevel 8 (call :log "backup failed" & rmdir /S /Q "%BACKUP%" >nul 2>&1 & start "" "%EXE%" & exit /b 0)',
    'if not exist "%BACKUP%\\%EXENAME%" (call :log "backup incomplete" & rmdir /S /Q "%BACKUP%" >nul 2>&1 & start "" "%EXE%" & exit /b 0)',
    'call :log "backup ok, applying"',
    'robocopy "%NEW%" "%DST%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul 2>&1',
    'if errorlevel 8 goto restore',
    'fc /b "%NEW%\\resources\\app.asar" "%DST%\\resources\\app.asar" >nul 2>&1',
    'if errorlevel 1 (call :log "app.asar not replaced" & goto restore_after)',
    'fc /b "%NEW%\\%EXENAME%" "%DST%\\%EXENAME%" >nul 2>&1',
    'if errorlevel 1 (call :log "exe not replaced" & goto restore_after)',
    'call :log "apply done, starting new version"',
    'start "" "%EXE%"',
    'if errorlevel 1 goto restore_after',
    'ping -n 5 127.0.0.1 >nul',
    'tasklist /FI "IMAGENAME eq %EXENAME%" 2>nul | findstr /I "%EXENAME%" >nul || (call :log "new version did not stay alive" & goto restore_after)',
    'rmdir /S /Q "%NEW%" >nul 2>&1',
    'rmdir /S /Q "%BACKUP%" >nul 2>&1',
    'del "%~f0" >nul 2>&1',
    'exit /b 0',
    ':restore',
    'call :log "copy failed, restoring backup"',
    'robocopy "%BACKUP%" "%DST%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul 2>&1',
    'rmdir /S /Q "%BACKUP%" >nul 2>&1',
    'rmdir /S /Q "%NEW%" >nul 2>&1',
    'del "%~f0" >nul 2>&1',
    'start "" "%EXE%"',
    'exit /b 0',
    ':restore_after',
    'call :log "restoring backup"',
    'if exist "%BACKUP%" robocopy "%BACKUP%" "%DST%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul 2>&1',
    'rmdir /S /Q "%BACKUP%" >nul 2>&1',
    'start "" "%EXE%"',
    'del "%~f0" >nul 2>&1',
    'exit /b 0',
    ':log',
    'echo %~1>>"%LOG%"',
    'exit /b 0',
    '',
  ];
  const deleteLines = safeDeleted(deletedFiles).flatMap((rel) => {
    const winRel = rel.split('/').join('\\');
    return [
      'rmdir /S /Q "%DST%\\' + winRel + '" >nul 2>&1',
      'del /F /Q "%DST%\\' + winRel + '" >nul 2>&1',
    ];
  });
  const backupIdx = body.indexOf('robocopy "%DST%" "%BACKUP%" /E /R:2 /W:1 /NFL /NDL /NJH /NJS /NP >nul 2>&1');
  const fullBody = deleteLines.length && backupIdx >= 0
    ? body.slice(0, backupIdx).concat(deleteLines, body.slice(backupIdx))
    : body;
  fs.writeFileSync(script, fullBody.join('\r\n'), 'utf8');
  return script;
}

// Після виходу програми замінює файли в теці застосунку і перезапускає його.
// Запуск apply-скрипта на Windows — БЕЗ видимого вікна консолі.
// Раніше spawn('cmd.exe', ['/c', script], { windowsHide: true }) на Windows показував
// чорне вікно cmd (у ньому було видно findstr /C:" <pid> " — рядок очікування PID
// в apply-update.cmd). Тепер пишемо VBS-обгортку і запускаємо її через wscript:
// вона стартує cmd з WindowStyle 0 (приховане вікно) — консоль не з'являється.
function writeWinHiddenLauncher(tmpDir, script) {
  // Запуск apply-update.cmd з ПРИХОВАНИМ вікном: wscript.exe (без консолі) -> VBS ->
  // WScript.Shell.Run("cmd.exe /c ...", 0, False). windowStyle=0 ховає вікно cmd,
  // тому чорне вікно з findstr/PID більше не з'являється.
  const vbs = path.join(tmpDir, 'apply-update.vbs');
  const body = [
    'Set sh = CreateObject("WScript.Shell")',
    'Set a = WScript.Arguments',
    'q = Chr(34)',
    's = q & q & a(0) & q & " " & a(1) & " " & q & a(2) & q & " " & q & a(3) & q & " " & q & a(4) & q & q',
    'sh.Run "cmd.exe /c " & s, 0, False',
    '',
  ].join('\r\n');
  fs.writeFileSync(vbs, body, 'utf8');
  return vbs;
}

function launchApply({ tmpDir, newDir, appDir, exePath, deletedFiles = [], platform = process.platform, pid = process.pid, spawnFn = spawn }) {
  if (platform === 'win32') {
    const script = writeWinScript(tmpDir, deletedFiles);
    const vbs = writeWinHiddenLauncher(tmpDir, script);
    // wscript.exe запускає VBS без консолі; сама VBS стартує cmd з прихованим вікном.
    return spawnFn('wscript.exe', ['//nologo', vbs, script, String(pid), newDir, appDir, exePath], { detached: true, stdio: 'ignore' }).unref();
  }
  const script = writeLinuxScript(tmpDir, deletedFiles);
  return spawnFn('/bin/sh', [script, String(pid), newDir, appDir, exePath], { detached: true, stdio: 'ignore' }).unref();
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
    fs.cpSync(appDir, mergedDir, { recursive: true, dereference: false });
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

module.exports = { parseVersion, isNewer, assetName, patchAssetName, checkForUpdate, downloadFile, extractZip, downloadUpdate, downloadPatchUpdate, launchApply, verifyExtracted, requiredRuntimeFiles, zipTotalSize, dirSizeSync, DEFAULT_REPO, MAX_PATCH_CHAIN };
