'use strict';
// Автооновлення через GitHub Releases (публічний репозиторій лише з кодом).
// Версії — timestamp YYMMDDHHMM (напр. 2612161856), порівнюються як числа.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const yauzl = require('yauzl');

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

async function fetchJson(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'logika-offline', Accept: 'application/vnd.github+json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}

async function checkForUpdate({ repo = DEFAULT_REPO, current, platform = process.platform, arch = process.arch, fetchJson: fj = fetchJson } = {}) {
  const rel = await fj('https://api.github.com/repos/' + repo + '/releases/latest', 10000);
  const tag = rel && (rel.tag_name || rel.name);
  if (!isNewer(tag, current)) return { available: false, current: String(current || ''), latest: String(tag || '') };
  const wanted = assetName(parseVersion(tag), platform, arch);
  const assets = (rel.assets || []).map(a => ({ name: a.name, url: a.browser_download_url, size: a.size, digest: a.digest || null }));
  const pick = assets.find(a => a.name === wanted) || assets.find(a => /\.zip$/i.test(a.name) && new RegExp('-' + (platform === 'win32' ? 'win' : 'linux') + '[.-]').test(a.name));
  if (!pick) throw new Error('У релізі ' + tag + ' немає архіву для ' + platform + '-' + arch);
  return { available: true, current: String(current || ''), latest: String(tag || ''), version: parseVersion(tag), asset: pick };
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
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'logika-offline' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const total = Number(res.headers.get('content-length') || 0);
    const out = fs.createWriteStream(dest);
    const reader = res.body.getReader();
    let got = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        got += value.length;
        if (!out.write(Buffer.from(value))) await new Promise(r => out.once('drain', r));
        if (onProgress) onProgress({ got, total });
      }
    } catch (e) {
      try { out.destroy(); } catch (_) {}
      throw new Error('Завантаження перервалося: отримано ' + Math.round(got / 1048576) + (total ? ' МБ з ' + Math.round(total / 1048576) : '') + ' МБ (' + String(e && e.message || e) + '). Спробуй ще раз або перевір з’єднання.');
    }
    await new Promise((resolve, reject) => { out.on('error', reject); out.end(() => resolve()); });
    if (total && got < total) throw new Error('Завантаження неповне: отримано ' + Math.round(got / 1048576) + ' МБ з ' + Math.round(total / 1048576) + ' МБ. Спробуй ще раз або перевір з’єднання.');
    return dest;
  } finally {
    if (t) clearTimeout(t);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

function extractZip(zipPath, destDir, onProgress) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zf) => {
      if (err) return reject(err);
      let count = 0;
      const total = Number(zf.entryCount) || 0;
      zf.on('error', reject);
      zf.on('entry', (entry) => {
        const name = String(entry.fileName || '').replace(/\\/g, '/');
        if (name.endsWith('/')) { zf.readEntry(); return; }
        if (name.startsWith('/') || /^[a-zA-Z]:/.test(name) || name.split('/').includes('..')) { zf.readEntry(); return; }
        const outPath = path.join(destDir, name);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        zf.openReadStream(entry, (e2, stream) => {
          if (e2) return reject(e2);
          const out = fs.createWriteStream(outPath);
          out.on('error', (e) => reject(new Error('Не вдалося записати файл ' + name + ': ' + ((e && e.code) || (e && e.message) || e))));
          stream.on('error', reject);
          stream.on('end', () => out.end());
          out.on('finish', () => { count++; if (onProgress) onProgress(count, total); zf.readEntry(); });
          stream.pipe(out);
        });
      });
      zf.on('end', () => resolve(count));
      zf.readEntry();
    });
  });
}

function writeLinuxScript(tmpDir) {
  const script = path.join(tmpDir, 'apply-update.sh');
  const body = ['#!/bin/sh',
    'PID="$1"; NEW="$2"; DST="$3"; EXE="$4"',
    'while kill -0 "$PID" 2>/dev/null; do sleep 0.2; done',
    'cp -a "$NEW"/. "$DST"/',
    'rm -rf "$NEW" "$0"',
    'chmod +x "$EXE" 2>/dev/null',
    'if command -v setsid >/dev/null 2>&1; then setsid "$EXE" >/dev/null 2>&1 & else "$EXE" >/dev/null 2>&1 & fi',
    'exit 0', ''].join('\n');
  fs.writeFileSync(script, body, { mode: 0o755 });
  return script;
}

function writeWinScript(tmpDir) {
  const script = path.join(tmpDir, 'apply-update.cmd');
  const body = [
    '@echo off',
    'set "PID=%~1"',
    'set "NEW=%~2"',
    'set "DST=%~3"',
    'set "EXE=%~4"',
    ':wait',
    'tasklist /FI "PID eq %PID%" 2>nul | findstr /C:" %PID% " >nul && (timeout /t 1 /nobreak >nul & goto wait)',
    'xcopy "%NEW%\*" "%DST%\" /E /I /Y /Q >nul',
    'rmdir /S /Q "%NEW%" >nul 2>&1',
    'del "%~f0" >nul 2>&1',
    'start "" "%EXE%"',
    'exit /b 0', ''].join('\r\n');
  fs.writeFileSync(script, body, 'utf8');
  return script;
}

// Після виходу програми замінює файли в теці застосунку і перезапускає його.
function launchApply({ tmpDir, newDir, appDir, exePath, platform = process.platform, pid = process.pid, spawnFn = spawn }) {
  if (platform === 'win32') {
    const script = writeWinScript(tmpDir);
    return spawnFn('cmd.exe', ['/c', script, String(pid), newDir, appDir, exePath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  const script = writeLinuxScript(tmpDir);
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

async function downloadUpdate(asset, tmpRoot, onProgress, signal = null) {
  fs.mkdirSync(tmpRoot, { recursive: true });
  const zipPath = path.join(tmpRoot, 'update.zip');
  let lastPct = 0;
  const report = (percent, extra) => {
    const pct = Math.max(lastPct, Math.min(100, Math.round(percent)));
    lastPct = pct;
    if (onProgress) onProgress({ percent: pct, ...extra });
  };
  await downloadFile(asset.url, zipPath, (p) => report(p.total ? p.got * 60 / p.total : 0, { got: p.got, total: p.total }), 120000, signal);
  if (asset && asset.size) {
    const actualSize = fs.statSync(zipPath).size;
    if (actualSize !== Number(asset.size)) throw new Error('Завантаження неповне: файл ' + Math.round(actualSize / 1048576) + ' МБ замість ' + Math.round(Number(asset.size) / 1048576) + ' МБ. Спробуй ще раз.');
  }
  if (asset && asset.digest && /^sha256:/i.test(String(asset.digest))) {
    const expected = String(asset.digest).slice(7).toLowerCase();
    const actual = await sha256File(zipPath);
    if (actual !== expected) throw new Error('Контрольна сума оновлення не збігається');
  }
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
  verifyExtracted(newDir, process.platform);
  report(95, {});
  return { zipPath, newDir };
}

module.exports = { parseVersion, isNewer, assetName, checkForUpdate, downloadFile, extractZip, downloadUpdate, launchApply, verifyExtracted, requiredRuntimeFiles, zipTotalSize, DEFAULT_REPO };
