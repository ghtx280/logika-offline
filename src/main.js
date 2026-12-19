'use strict';
const { app, BrowserWindow, ipcMain, dialog, safeStorage, Menu, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { sanitizeLogin, createProfileRecord, verifyPassword } = require('./core/profile');
const { validateProgress, mergeProgress, upsertTask, summarize, emptyProgress } = require('./core/progress');
const { findPython, runCode, createSession } = require('./core/runner');
const { importCourseZip } = require('./core/courses');
const { saveEssayFile, readEssayFile, deleteEssayFile } = require('./core/essayFiles');
const updater = require('./core/updater');
const courseIntegrity = require('./core/courseIntegrity');
const { BUILD_VERSION } = require('./version');

// Уся папка даних — поруч у AppData під іменем репозиторію: %APPDATA%/logika-offline (Win) або ~/.config/logika-offline (Linux).
// У ній: courses/, profiles/, TEMP/, logs/, session.json — все, що належить програмі.
// На деяких Linux-машинах GPU-процес Chromium падає й Electron завершується без вікна —
// вимикаємо апаратне прискорення (для навчальних задач швидкості достатньо).
// Linux (GNOME Wayland): у dev-режимі створюємо .desktop файл з іконкою, щоб
// док/таскбар показував нашу іконку (Electron на Wayland ігнорує BrowserWindow.icon).
if (process.platform === 'linux' && !app.isPackaged) {
  try {
    const fs0 = require('node:fs');
    const os0 = require('node:os');
    const path0 = require('node:path');
    const appDir = path0.resolve(__dirname, '..');
    const iconPath = path0.join(appDir, 'build', 'icon.png');
    const electronBin = path0.join(appDir, 'node_modules', '.bin', 'electron');
    const appsDir = path0.join(os0.homedir(), '.local', 'share', 'applications');
    fs0.mkdirSync(appsDir, { recursive: true });
    const desktop = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Logika Offline',
      'Comment=Офлайн-курси Logika',
      'Exec=' + JSON.stringify(electronBin) + ' ' + JSON.stringify(appDir),
      'Icon=' + iconPath,
      'Terminal=false',
      'Categories=Education;',
      'StartupWMClass=logika-offline',
      '',
    ].join('\n');
    const df = path0.join(appsDir, 'logika-offline.desktop');
    if (!fs0.existsSync(df) || fs0.readFileSync(df, 'utf8') !== desktop) {
      fs0.writeFileSync(df, desktop, { mode: 0o644 });
    }
    process.env.BAMF_DESKTOP_FILE_HINT = df;
  } catch (_) {}
}

try { app.setDesktopName('logika-offline.desktop'); } catch (_) {}
try { app.commandLine.appendSwitch('class', 'logika-offline'); } catch (_) {}

// Linux: завжди віддаємо дерево доступності AT-SPI (для MCP computer-use-linux / скринрідерів).
if (process.platform === 'linux') {
  try { app.commandLine.appendSwitch('force-renderer-accessibility'); } catch (_) {}
}

// Програмний рендер Chromium (віртуальні машини/драйвери, де GPU-процес падає).
// Лише disableHardwareAcceleration — без агресивних прапорців, які ламали відмальовку вікна.
if (process.env.LOGIKA_SOFTWARE_RENDER !== '0') app.disableHardwareAcceleration();

try {
  const dataDir = process.env.LOGIKA_UD_DIR || path.join(app.getPath('appData'), 'logika-offline');
  fs.mkdirSync(dataDir, { recursive: true });
  app.setPath('userData', dataDir);
} catch (_) {}

let win = null;
let activeSession = null;
let quitting = false;
let quitFlushPending = false;
let pendingUpdate = null;

const root = () => app.getPath('userData');
const coursesRoot = () => path.join(root(), 'courses');
// Тимчасові файли/бекапи/apply — окремою сусідньою текою поруч із папкою даних:
// %APPDATA%\logika-offline-TEMP (Linux: ~/.config/logika-offline-TEMP). Дані
// користувача (courses/profiles/logs) оновлення не чіпає, а бекап не може опинитися
// всередині того, що копіюється.
const tempRoot = () => root() + '-TEMP';
function ensureTempRoot() { const d = tempRoot(); fs.mkdirSync(d, { recursive: true }); return d; }
const profileDir = (login) => path.join(root(), 'profiles', sanitizeLogin(login));
const progressFile = (login, courseId) => path.join(profileDir(login), 'progress-' + String(Number(courseId) || 0) + '.json');
const syncStateFile = (login, courseId) => path.join(profileDir(login), 'sync-' + String(Number(courseId) || 0) + '.json');
const projectDir = (login) => path.join(profileDir(login || ''), 'project-files');

function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid + '-' + Date.now();
  fs.writeFileSync(tmp, data, 'utf8');
  fs.renameSync(tmp, file);
}
function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function logFile() { return path.join(root(), 'logs', 'app.log'); }
function logLine(cat, msg) {
  try {
    const lf = logFile();
    fs.mkdirSync(path.dirname(lf), { recursive: true });
    try {
      if (fs.existsSync(lf) && fs.statSync(lf).size > 2 * 1024 * 1024) {
        try { fs.renameSync(lf, lf + '.1'); } catch (_) {}
      }
    } catch (_) {}
    const line = new Date().toISOString() + ' [' + cat + '] ' + String(msg).slice(0, 900) + '\n';
    fs.appendFileSync(lf, line);
    console.log(line.trim());
  } catch (_) {}
}
// Запам'ятовуємо останній стан оновлення: якщо подія прийшла ДО did-finish-load,
// рендерер отримає актуальний знімок при завантаженні (не лише початковий 'boot').
let lastUpdateSent = null;
function send(channel, payload) {
  if (channel === 'update:state') lastUpdateSent = payload;
  try { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); } catch (_) {}
}

ipcMain.handle('log:write', (_e, { level, msg }) => { logLine('renderer-' + (level || 'info'), msg); return true; });
ipcMain.handle('logs:open', async () => { fs.mkdirSync(path.dirname(logFile()), { recursive: true }); if (!fs.existsSync(logFile())) fs.writeFileSync(logFile(), ''); await shell.openPath(path.dirname(logFile())); return true; });

const pythonPath = () => findPython([process.resourcesPath, path.join(__dirname, '..', 'resources')]);

// --- шифрування пароля для синхронізації (локально, лише на цьому комп'ютері) ---
function fallbackKey() {
  let material = '';
  try { material = fs.readFileSync('/etc/machine-id', 'utf8').trim(); } catch (_) {}
  if (!material) { try { material = os.hostname() + ':' + os.homedir(); } catch (_) { material = 'logika-offline'; } }
  return crypto.scryptSync(material, 'logika-offline-sync-v1', 32);
}
function encryptSecret(pw) {
  const s = String(pw);
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const enc = safeStorage.encryptString(s);
      if (safeStorage.decryptString(enc) === s) return 'sb:' + enc.toString('base64');
    }
  } catch (_) {}
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', fallbackKey(), iv);
    const ct = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
    return ['fb1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
  } catch (_) { return null; }
}
function decryptSecret(rec) {
  const c = rec && rec.passwordCipher;
  if (!c) return null;
  try {
    if (String(c).startsWith('fb1:')) {
      const parts = String(c).split(':');
      const decipher = crypto.createDecipheriv('aes-256-gcm', fallbackKey(), Buffer.from(parts[1], 'base64'));
      decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
    }
    if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(String(c).startsWith('sb:') ? String(c).slice(3) : String(c), 'base64'));
  } catch (_) {}
  return null;
}

// --- курси (ZIP-импорт) ---
const courseAssetMaps = new Map();
function clearCourseAssetCache(courseId) { if (courseId != null) { courseAssetMaps.delete(String(Number(courseId))); clearAssetDataUrlCache(); } }
function courseDir(courseId) {
  const cid = String(Number(courseId));
  if (!/^\d+$/.test(cid)) return null;
  return path.join(coursesRoot(), cid);
}
// Безпечний шлях усередині теки (не пропускає .., абсолютні та Windows-шляхи).
function resolveInside(baseDir, rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || /^[a-zA-Z]:/.test(norm)) return null;
  if (norm.split('/').some(p => p === '' || p === '..')) return null;
  const base = path.resolve(baseDir);
  const full = path.resolve(base, norm);
  const relToBase = path.relative(base, full);
  if (!relToBase || relToBase.startsWith('..') || path.isAbsolute(relToBase)) return null;
  return full;
}
function listCoursesSync() {
  const out = [];
  try {
    if (!fs.existsSync(coursesRoot())) return out;
    for (const name of fs.readdirSync(coursesRoot())) {
      if (name.startsWith('.')) continue;
      const dir = path.join(coursesRoot(), name);
      try {
        if (!fs.statSync(dir).isDirectory()) continue;
        const meta = readJson(path.join(dir, 'meta.json'));
        out.push(meta);
      } catch (_) {}
    }
  } catch (_) {}
  out.sort((a, b) => String(a.courseName).localeCompare(String(b.courseName), 'uk'));
  return out;
}
ipcMain.handle('courses:list', () => { const out = listCoursesSync(); try { startupState.courses = out; } catch (_) {} return out; });
ipcMain.handle('courses:get', (_e, { courseId }) => {
  const dir = courseDir(courseId);
  if (!dir) return null;
  try {
    const meta = readJson(path.join(dir, 'meta.json'));
    const course = readJson(path.join(dir, 'course.json'));
    return { meta, course };
  } catch (_) { return null; }
});
ipcMain.handle('courses:importDialog', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Курс Logika Offline (ZIP)', extensions: ['zip'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const zipPath = r.filePaths[0];
  const meta = await importCourseZip(zipPath, coursesRoot(), (p) => send('courses:importProgress', p), { tmpRoot: ensureTempRoot() });
  clearCourseAssetCache(meta.courseId);
  logLine('courses', 'imported ' + meta.courseId + ' ' + meta.courseName);
  return meta;
});
ipcMain.handle('courses:delete', async (_e, { courseId }) => {
  const dir = courseDir(courseId);
  if (!dir || !fs.existsSync(dir)) return { ok: true };
  try { fs.rmSync(dir, { recursive: true, force: true }); clearCourseAssetCache(courseId); return { ok: true }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('materials:open', async (_e, { courseId, rel }) => {
  try {
    const dir = courseDir(courseId);
    if (!dir) return false;
    const file = resolveInside(dir, rel);
    if (!file || !fs.existsSync(file)) return false;
    const err = await shell.openPath(file);
    return !err;
  } catch (_) { return false; }
});
ipcMain.handle('materials:openFolder', async (_e, { courseId }) => {
  try {
    const dir = courseDir(courseId);
    if (!dir) return false;
    const mat = path.join(dir, 'materials');
    if (!fs.existsSync(mat)) return false;
    const err = await shell.openPath(mat);
    return !err;
  } catch (_) { return false; }
});

// --- вкладення ESSAY (зберігаються в профілі, не в JSON прогресу) ---
ipcMain.handle('essayFile:save', (_e, { login, courseId, taskId, name, base64 }) => {
  const clean = sanitizeLogin(login);
  if (!clean) return { ok: false, error: 'Немає профілю для збереження файлу.' };
  return saveEssayFile({ baseDir: profileDir(clean), courseId, taskId, name, base64 });
});
ipcMain.handle('essayFile:read', (_e, { login, rel }) => {
  const clean = sanitizeLogin(login);
  if (!clean) return null;
  return readEssayFile({ baseDir: profileDir(clean), rel });
});
ipcMain.handle('essayFile:delete', (_e, { login, rel }) => {
  const clean = sanitizeLogin(login);
  if (!clean) return false;
  return deleteEssayFile({ baseDir: profileDir(clean), rel });
});
const assetDataUrlCache = new Map();
let assetDataUrlCacheSize = 0;
const ASSET_DATA_URL_CACHE_MAX = 30 * 1024 * 1024;
function clearAssetDataUrlCache() { assetDataUrlCache.clear(); assetDataUrlCacheSize = 0; }
ipcMain.handle('asset:dataUrl', (_e, { courseId, rel }) => {
  try {
    const dir = courseDir(courseId);
    if (!dir) return null;
    const r = String(rel || '').replace(/\\/g, '/');
    if (!r || !(r.startsWith('assets/') || r.startsWith('materials/'))) return null;
    const file = resolveInside(dir, r);
    if (!file || !fs.existsSync(file)) return null;
    const key = dir + ':' + r;
    if (assetDataUrlCache.has(key)) return assetDataUrlCache.get(key);
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', pdf: 'application/pdf' }[path.extname(r).slice(1).toLowerCase()] || 'application/octet-stream';
    const url = 'data:' + mime + ';base64,' + fs.readFileSync(file).toString('base64');
    if (url.length <= ASSET_DATA_URL_CACHE_MAX) {
      while (assetDataUrlCacheSize + url.length > ASSET_DATA_URL_CACHE_MAX && assetDataUrlCache.size) {
        const firstKey = assetDataUrlCache.keys().next().value;
        assetDataUrlCacheSize -= String(assetDataUrlCache.get(firstKey)).length;
        assetDataUrlCache.delete(firstKey);
      }
      assetDataUrlCache.set(key, url);
      assetDataUrlCacheSize += url.length;
    }
    return url;
  } catch (_) { return null; }
});

// --- профілі / сесія ---
function listProfilesSync() {
  const out = [];
  try {
    const base = path.join(root(), 'profiles');
    if (!fs.existsSync(base)) return out;
    for (const name of fs.readdirSync(base)) {
      const f = path.join(base, name, 'profile.json');
      if (!fs.existsSync(f)) continue;
      try {
        const rec = readJson(f);
        out.push({ login: rec.login, fullName: rec.fullName || '', studentId: rec.studentId || null });
      } catch (_) {}
    }
  } catch (_) {}
  return out.sort((a, b) => String(a.login).localeCompare(String(b.login)));
}
ipcMain.handle('profiles:list', () => { const out = listProfilesSync(); try { startupState.profiles = out; } catch (_) {} return out; });
function publicProfile(rec) {
  return { login: rec.login, studentId: rec.studentId || null, fullName: rec.fullName || '', groupId: rec.groupId || null };
}
ipcMain.handle('profile:create', (_e, { login, password }) => {
  const clean = sanitizeLogin(login);
  if (!clean) throw new Error('Порожній логін');
  const file = path.join(profileDir(clean), 'profile.json');
  if (fs.existsSync(file)) throw new Error('Профіль уже існує — увійдіть');
  const rec = createProfileRecord({ login: clean, password });
  rec.passwordCipher = encryptSecret(password);
  atomicWrite(file, JSON.stringify(rec, null, 2));
  logLine('profile', 'create ' + rec.login);
  return publicProfile(rec);
});
ipcMain.handle('profile:login', (_e, { login, password }) => {
  const clean = sanitizeLogin(login);
  const file = path.join(profileDir(clean), 'profile.json');
  if (!fs.existsSync(file)) throw new Error('Профілю немає на цьому комп’ютері — створіть');
  const rec = readJson(file);
  if (!verifyPassword(rec, password)) throw new Error('Невірний пароль');
  if (!rec.passwordCipher) { rec.passwordCipher = encryptSecret(password); atomicWrite(file, JSON.stringify(rec, null, 2)); }
  logLine('profile', 'login ' + rec.login);
  return publicProfile(rec);
});
ipcMain.handle('profile:autoLogin', (_e, login) => {
  const clean = sanitizeLogin(login);
  const file = path.join(profileDir(clean), 'profile.json');
  if (!fs.existsSync(file)) throw new Error('Профіль не знайдено');
  return publicProfile(readJson(file));
});
ipcMain.handle('session:get', () => {
  try { const s = readJson(path.join(root(), 'session.json')); return s && s.login ? s : null; } catch (_) { return null; }
});
ipcMain.handle('session:clear', () => { try { fs.rmSync(path.join(root(), 'session.json'), { force: true }); } catch (_) {} return true; });

// --- прогрес ---
function loadProgress(login, courseId) {
  const f = progressFile(login, courseId);
  return fs.existsSync(f) ? readJson(f) : null;
}
function profileName(login) {
  try { return readJson(path.join(profileDir(login), 'profile.json')); } catch (_) { return {}; }
}
ipcMain.handle('progress:get', (_e, { login, courseId }) => {
  try { return loadProgress(login, courseId); } catch (_) { return null; }
});
ipcMain.handle('progress:saveTask', (_e, { login, courseId, task }) => {
  const clean = sanitizeLogin(login);
  if (!clean) throw new Error('Немає профілю');
  if (!task || task.taskId == null) throw new Error('Немає задачі для збереження');
  const file = progressFile(clean, courseId);
  let doc = null;
  if (fs.existsSync(file)) {
    try { doc = readJson(file); } catch (e) {
      logLine('progress', 'corrupt ' + file + ': ' + String(e && e.message || e));
      throw new Error('Файл прогресу пошкоджений. Не перезаписую його, щоб не втратити дані — звернися до вчителя.');
    }
    try { validateProgress(doc, clean); } catch (e) {
      logLine('progress', 'invalid ' + file + ': ' + String(e && e.message || e));
      throw new Error('Файл прогресу некоректний. Не перезаписую його, щоб не втратити дані — звернися до вчителя.');
    }
  }
  if (!doc) {
    const rec = profileName(clean);
    doc = emptyProgress({ login: clean, courseId, student: { studentId: rec.studentId, fullName: rec.fullName, groupId: rec.groupId } });
  }
  if (doc.courseId == null) doc.courseId = Number(courseId) || null;
  const prev = (doc.tasks || []).find(t => t.taskId === task.taskId);
  const submitted = (st) => st === 'done' || st === 'on_review';
  const safeTask = prev && submitted(prev.status) && !submitted(task.status)
    ? { ...task, status: prev.status }
    : task;
  const next = upsertTask(doc, safeTask);
  atomicWrite(file, JSON.stringify(next, null, 2));
  return true;
});
ipcMain.handle('progress:importDialog', async (_e, { login, courseId }) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON прогресу', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const imported = readJson(r.filePaths[0]);
  validateProgress(imported, login);
  const importedCid = imported.courseId != null ? Number(imported.courseId) : null;
  if (importedCid != null && Number.isFinite(importedCid) && importedCid !== Number(courseId)) {
    throw new Error('Це файл прогресу іншого курсу — імпорт скасовано.');
  }
  const file = progressFile(login, courseId);
  const local = fs.existsSync(file) ? readJson(file) : null;
  const merged = mergeProgress(local, imported);
  if (!merged.courseId) merged.courseId = Number(courseId) || null;
  atomicWrite(file, JSON.stringify(merged, null, 2));
  return summarize(merged);
});
ipcMain.handle('progress:exportDialog', async (_e, { login, courseId }) => {
  const file = progressFile(login, courseId);
  if (!fs.existsSync(file)) throw new Error('Немає збереженого прогресу');
  const r = await dialog.showSaveDialog(win, { defaultPath: 'progress-' + sanitizeLogin(login) + '-course-' + (Number(courseId) || 0) + '.json', filters: [{ name: 'JSON прогресу', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.copyFileSync(file, r.filePath);
  return r.filePath;
});

// --- синхронізація з платформою (лише читання) ---
function classifySyncError(text) {
  const t = String(text || ''); const low = t.toLowerCase();
  if (/визначити studentid|ідентифікатор учня/.test(low)) return { kind: 'student_id', human: 'Вхід на платформу пройшов, але вона не дала ідентифікатор учня. Напиши вчителю і покажи технічні деталі нижче.' };
  if (/urlerror|name or service not known|nodename|temporary failure|name resolution|timed out|timeout|connection refused|network is unreachable|econnreset|getaddrinfo|networkerror|failed to fetch/.test(low)) return { kind: 'network', human: 'Немає інтернету. Працюємо офлайн — усе, що ти зробив, лишиться на цьому комп’ютері.' };
  if (/login\/student|login\/employee|login attempt|http 401|http 403|http 500|auth_error|internal_error|логін|парол/.test(low)) return { kind: 'auth', human: 'Не вдалося увійти на платформу. Перевір, чи комп’ютер має інтернет і чи правильні логін та пароль, і спробуй ще раз.' };
  if (/парсер не знайдено|parser not found|синхронізація недоступна/.test(low)) return { kind: 'internal', human: 'Синхронізація недоступна в цій збірці програми. Напиши вчителю і покажи технічні деталі нижче.' };
  return { kind: 'unknown', human: 'Синхронізація не вдалася. Технічні деталі нижче — їх можна показати вчителю.' };
}
function parserPath() {
  return [path.join(process.resourcesPath || '', 'sync', 'parser.py'), path.join(__dirname, '..', 'resources', 'sync', 'parser.py')].find(p => fs.existsSync(p));
}
function spawnSyncParser(args, envExtra, timeoutMs, onStep, onChild) {
  return new Promise((resolve) => {
    const parser = parserPath();
    if (!parser) return resolve({ ok: false, stdout: '', stderr: 'парсер не знайдено (sync/parser.py)' });
    const child = spawn(pythonPath(), [parser, ...args], { env: { ...process.env, ...envExtra }, stdio: ['ignore', 'pipe', 'pipe'] });
    if (onChild) { try { onChild(child); } catch (_) {} }
    let out = '', err = '';
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch (_) {} }, timeoutMs);
    const onChunk = (d, isErr) => {
      const s = d.toString();
      if (isErr) err = (err + s).slice(-8000); else out = (out + s).slice(-4000);
      for (const line of s.split('\n')) {
        const m = line.match(/^STEP:([a-z]+):(.*)$/);
        if (m && onStep) { try { onStep(m[1], m[2].trim()); } catch (_) {} }
      }
    };
    child.stdout.on('data', d => onChunk(d, false));
    child.stderr.on('data', d => onChunk(d, true));
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, stdout: out, stderr: String(e) }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, stdout: out, stderr: err }); });
  });
}
function writeSyncState(login, courseId, state) {
  try { atomicWrite(syncStateFile(login, courseId), JSON.stringify(state, null, 2)); } catch (_) {}
}
function readSyncState(login, courseId) {
  try { const f = syncStateFile(login, courseId); return fs.existsSync(f) ? readJson(f) : null; } catch (_) { return null; }
}
ipcMain.handle('sync:state', (_e, { login, courseId }) => readSyncState(login, courseId));

const SYNC_STEPS = [
  { id: 'login', label: 'Вхід на платформу' },
  { id: 'progress', label: 'Отримання прогресу' },
  { id: 'answers', label: 'Завантаження відповідей' },
  { id: 'save', label: 'Збереження на комп’ютері' },
];
let syncInFlight = null;
let activeSyncRun = null;
ipcMain.handle('sync:cancel', () => {
  const run = activeSyncRun;
  if (!run) return false;
  run.cancelled = true;
  try { if (run.child) run.child.kill('SIGKILL'); } catch (_) {}
  return true;
});
ipcMain.handle('sync:student', async (_e, { login, courseId }) => {
  const clean = sanitizeLogin(login);
  const rec = profileName(clean);
  if (!rec || !rec.login) return { ok: false, kind: 'profile', human: 'Профіль не знайдено', tech: '' };
  const pw = decryptSecret(rec);
  if (!pw) {
    return { ok: false, kind: 'auth', human: 'Немає збереженого способу входу для синхронізації. Вийди з профілю і увійди знову зі своїм паролем.', tech: 'passwordCipher відсутній' };
  }
  if (syncInFlight) { try { await syncInFlight; } catch (_) {} }
  const cid = Number(courseId) || 0;
  const started = Date.now();
  const steps = SYNC_STEPS.map(s => ({ ...s, state: 'pending' }));
  const emit = (percent) => send('sync:progress', { login: clean, courseId: cid, steps: steps.map(s => ({ ...s })), percent: Math.max(0, Math.min(100, Math.round(percent))) });
  const order = ['login', 'progress', 'answers', 'save'];
  let curIdx = 0;
  const advance = (id, label) => {
    if (label) { const st = steps.find(s => s.id === id); if (st) st.label = label; }
    const idx = order.indexOf(id);
    if (idx >= 0) {
      for (let i = 0; i < idx; i++) if (steps[i].state !== 'done') steps[i].state = 'done';
      if (steps[idx]) steps[idx].state = 'active';
      curIdx = idx;
      emit(((idx + 0.5) / order.length) * 100);
    }
  };
  const fail = (human, tech, kind) => {
    const st = steps[curIdx]; if (st && st.state === 'active') st.state = 'error';
    emit(((curIdx) / order.length) * 100);
    writeSyncState(clean, cid, { ok: false, error: human, tech: tech || '', kind: kind || 'unknown', at: new Date().toISOString() });
    logLine('sync', 'fail kind=' + (kind || 'unknown') + ' ' + String(tech || '').slice(0, 400));
    return { ok: false, kind: kind || 'unknown', human, tech: tech || '' };
  };
  emit(0); advance('login');
  const run = { child: null, cancelled: false };
  activeSyncRun = run;
  const work = (async () => {
    const outDir = path.join(ensureTempRoot(), 'sync-' + Date.now());
    fs.mkdirSync(outDir, { recursive: true });
    try {
      if (run.cancelled) return { ok: false, cancelled: true };
      const res = await spawnSyncParser(['sync', '--course', String(cid || 1508), '--out', outDir, '--no-content'], {
        LOGIKA_STUDENT_LOGIN: rec.login,
        LOGIKA_STUDENT_PASSWORD: pw,
        ...(rec.studentId ? { LOGIKA_STUDENT_ID: String(rec.studentId) } : {}),
      }, 3 * 60 * 1000, (sid, label) => advance(sid, label), (child) => { run.child = child; });
      if (run.cancelled) { logLine('sync', 'cancel course=' + cid); return { ok: false, cancelled: true }; }
      if (!res.ok) {
        const all = String(res.stderr || '') + '\n' + String(res.stdout || '');
        const rel = all.split('\n').filter(l => /login attempt|login csrf|login roles|RuntimeError|SYNC OK|WARN|progress via|login\/student|control/.test(l)).map(l => l.trim().replace(/^STEP:[a-z]+:/, '')).filter(Boolean);
        const tech = (rel.length ? rel.slice(-6).join(' | ') : String(res.stderr || res.stdout || '').trim().slice(-900)).slice(0, 900);
        const c = classifySyncError(tech + ' ' + all);
        return fail(c.human, tech, c.kind);
      }
      advance('progress');
      // зливаємо прогрес
      let merged = null, summary = null, progressMerged = false;
      const sdir = path.join(outDir, 'progress', 'students');
      if (fs.existsSync(sdir)) {
        const files = fs.readdirSync(sdir).filter(f => f.endsWith('.json'));
        const mine = files.find(f => sanitizeLogin(f.replace(/\.json$/, '')) === clean) || files[0];
        if (mine) {
          if (run.cancelled) return { ok: false, cancelled: true };
          advance('save');
          const imported = readJson(path.join(sdir, mine));
          validateProgress(imported, clean);
          const file = progressFile(clean, cid);
          let local = null;
          try { local = fs.existsSync(file) ? readJson(file) : null; } catch (_) { local = null; }
          merged = mergeProgress(local, imported);
          if (!merged.courseId) merged.courseId = cid || null;
          atomicWrite(file, JSON.stringify(merged, null, 2));
          progressMerged = true;
          summary = summarize(merged);
          // оновлюємо дані профілю
          try {
            if (merged.student && (merged.student.studentId || merged.student.fullName)) {
              const changed = (merged.student.studentId && merged.student.studentId !== rec.studentId) || (merged.student.fullName && merged.student.fullName !== rec.fullName);
              if (changed) {
                if (merged.student.studentId) rec.studentId = merged.student.studentId;
                if (merged.student.fullName) rec.fullName = merged.student.fullName;
                if (merged.student.groupId) rec.groupId = merged.student.groupId;
                atomicWrite(path.join(profileDir(clean), 'profile.json'), JSON.stringify(rec, null, 2));
              }
            }
          } catch (_) {}
        }
      }
      if (!progressMerged) {
        if (run.cancelled) return { ok: false, cancelled: true };
        return fail('Не вдалося отримати прогрес із платформи. Спробуй ще раз.', 'progress file missing in parser output', 'unknown');
      }
      for (const s of steps) s.state = 'done';
      emit(100);
      const state = { ok: true, at: new Date().toISOString(), summary: summary || null, durationMs: Date.now() - started };
      writeSyncState(clean, cid, state);
      logLine('sync', 'ok course=' + cid + ' ' + (summary ? 'done=' + summary.done + ' total=' + summary.total : 'no-progress'));
      return { ok: true, summary, state };
    } catch (e) {
      return fail('Синхронізація не вдалася.', String(e && e.message || e), 'unknown');
    } finally {
      try { fs.rmSync(outDir, { recursive: true, force: true }); } catch (_) {}
    }
  })();
  syncInFlight = work;
  try { return await work; } finally {
    syncInFlight = null;
    if (activeSyncRun === run) activeSyncRun = null;
  }
});

// --- запуск коду ---
function courseAssetMap(courseId) {
  const key = String(Number(courseId));
  if (courseAssetMaps.has(key)) return courseAssetMaps.get(key);
  const byName = new Map();
  try {
    const dir = courseDir(courseId);
    if (dir) for (const base of ['assets', 'materials']) {
      const p = path.join(dir, base);
      if (!fs.existsSync(p)) continue;
      for (const rel of fs.readdirSync(p, { recursive: true })) {
        const full = path.join(p, rel);
        try { if (fs.statSync(full).isFile()) byName.set(path.basename(rel).toLowerCase(), full); } catch (_) {}
      }
    }
  } catch (_) {}
  courseAssetMaps.set(key, byName);
  return byName;
}
function assetsForCode(code, courseId) {
  const assets = [];
  try {
    const byName = courseAssetMap(courseId);
    const refs = String(code).match(/["'][^"']+\.(png|jpe?g|gif|bmp|webp|ogg|wav|mp3)["']/gi) || [];
    for (const q of refs) { const name = path.basename(q.slice(1, -1)).toLowerCase(); if (byName.has(name)) assets.push({ from: byName.get(name) }); }
  } catch (_) {}
  return assets;
}
function assetsForProject(login) {
  const out = [];
  try {
    if (!sanitizeLogin(login)) return out;
    const d = projectDir(login);
    if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) { const f = path.join(d, n); if (fs.statSync(f).isFile()) out.push({ from: f, to: n }); }
  } catch (_) {}
  return out;
}
function addProjectFiles(login, paths) {
  const added = [];
  try {
    const d = projectDir(login); fs.mkdirSync(d, { recursive: true });
    for (const src of paths || []) { try { const name = path.basename(String(src || '')); if (!name) continue; fs.copyFileSync(String(src), path.join(d, name)); added.push(name); } catch (_) {} }
  } catch (_) {}
  return added;
}
ipcMain.handle('runner:start', (_e, { code, taskId, login, courseId }) => {
  if (activeSession) {
    try { activeSession.onData(() => {}); } catch (_) {}
    try { activeSession.stop(); } catch (_) {}
    activeSession = null;
  }
  const session = createSession({ pythonPath: pythonPath(), tmpDir: ensureTempRoot() });
  activeSession = session;
  session.onData((ev) => {
    if (activeSession !== session) return;
    send('runner:output', ev);
    if (ev.type === 'exit') activeSession = null;
  });
  session.start(String(code || ''), [...assetsForCode(code || '', courseId), ...assetsForProject(login)]);
  return { started: true };
});
ipcMain.handle('runner:stdin', (_e, { line }) => { if (activeSession) activeSession.write(line || ''); return true; });
ipcMain.handle('runner:stop', () => { if (activeSession) activeSession.stop(); return true; });
ipcMain.handle('runner:run', async (_e, { code, stdin, timeoutMs, taskId, login, courseId }) => runCode({
  code, stdin: stdin || '', pythonPath: pythonPath(),
  assets: [...assetsForCode(code || '', courseId), ...assetsForProject(login)],
  timeoutMs: Math.min(Math.max(Number(timeoutMs) || 5000, 1000), 15000),
  tmpDir: ensureTempRoot(),
}));
ipcMain.handle('shell:openExternal', (_e, url) => { try { if (/^https?:\/\//i.test(String(url || ''))) shell.openExternal(String(url)); } catch (_) {} return true; });
ipcMain.handle('project:list', (_e, { login }) => {
  try {
    if (!sanitizeLogin(login)) return [];
    const d = projectDir(login);
    if (!fs.existsSync(d)) return [];
    return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isFile()).map(x => ({ name: x.name, size: fs.statSync(path.join(d, x.name)).size })).sort((a, b) => a.name.localeCompare(b.name));
  } catch (_) { return []; }
});
ipcMain.handle('project:addDialog', async (_e, { login }) => {
  if (!sanitizeLogin(login)) return [];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: 'Картинки', extensions: ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'] }, { name: 'Усі файли', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths.length) return [];
  return addProjectFiles(login, r.filePaths);
});
ipcMain.handle('project:remove', (_e, { login, name }) => { try { if (!sanitizeLogin(login)) return false; const p = path.join(projectDir(login), path.basename(String(name || ''))); if (fs.existsSync(p)) fs.unlinkSync(p); return true; } catch (_) { return false; } });
ipcMain.handle('project:addData', (_e, { login, name, base64 }) => {
  try { if (!sanitizeLogin(login)) return []; const safe = path.basename(String(name || 'картинка.png')); if (!safe || !base64) return []; const d = projectDir(login); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, safe), Buffer.from(String(base64), 'base64')); return [safe]; } catch (_) { return []; }
});

// --- вікно / життєвий цикл ---
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 960, minHeight: 640, title: 'Logika Offline', backgroundColor: '#f6f2fd',
    show: false,
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.setMenuBarVisibility(false);
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  // Відкривати одразу розгорнутим на весь екран (не fullscreen — зі звичайною рамкою/таскбаром).
  // Вікно показуємо НЕ чекаючи ready-to-show: на Windows він може прийти дуже пізно
  // (або не прийти, поки вантажиться великий asar), і користувач бачив лише курсор
  // завантаження без вікна. Показуємо одразу (перший кадр — сплеш, App.svelte гейтить UI),
  // а ready-to-show лишаємо як додаткову спробу, якщо вікно ще не показане.
  let shown = false;
  const showNow = () => { if (shown || !win || win.isDestroyed()) return; shown = true; try { win.maximize(); win.show(); } catch (_) {} };
  showNow();
  win.once('ready-to-show', showNow);
  // Закриття хрестиком: спершу даємо renderer'у зберегти відкладений код, потім виходимо.
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    requestQuitFlush();
  });
  win.on('closed', () => { win = null; });
}

// --- автооновлення через GitHub Releases ---
// Стан за замовчуванням — 'boot': рендерер гейтить головний UI сплеш-екраном,
// поки не прийде перший update:state (або поки не спрацює загальний бюджет).
let updateState = { phase: 'boot', version: BUILD_VERSION };
let updateActive = null;
let updateGuardLoop = null; // { fromVersion, toVersion } — якщо попередня спроба не змінила версію
let quitReadyListener = null;
let quitTimer = null;
// Захист від «нескінченного оновлення»: якщо ми вже застосовували оновлення до цієї версії,
// а після перезапуску BUILD_VERSION не змінився — не зациклюємось, показуємо помилку.
const updateGuardFile = () => path.join(root(), 'update-guard.json');
function readUpdateGuard() { try { return readJson(updateGuardFile()); } catch (_) { return null; } }
function writeUpdateGuard(obj) { try { fs.writeFileSync(updateGuardFile(), JSON.stringify(obj)); } catch (_) {} }
function updateGuardState(g) { return g && g.state ? String(g.state) : (g && g.toVersion ? 'applying' : ''); }
function clearUpdateGuard() { try { fs.rmSync(updateGuardFile(), { force: true }); } catch (_) {} }
// «Застряглий» apply: guard у стані applying, але apply-процес уже не живий
// (staging/apply.lock відсутній або PID мертвий) — це не цикл, а збій запуску apply;
// дозволяємо повторну спробу, щоб не блокувати оновлення назавжди.
function updateApplyDead() {
  const lf = path.join(tempRoot(), 'staging', 'apply.lock');
  if (!fs.existsSync(lf)) return true;
  let pid = 0;
  try { pid = Number(JSON.parse(fs.readFileSync(lf, 'utf8')).pid || 0); } catch (_) {}
  if (!(pid > 0)) return true;
  try { process.kill(pid, 0); return false; } catch (_) { return true; }
}
// Бюджет стартового аналізу — обмежує лише ЕТАП ПЕРЕВІРКИ (до відповіді GitHub
// Releases: чи є оновлення). Якщо оновлення знайдено і пішло завантаження
// (дельта-патч типово ~1.5 МБ, повний архів ~190 МБ), бюджет більше не ріже
// процес: сплеш чекає завершення, його можна відкласти кнопкою, а downloadFile
// має власний таймаут без прогресу 120 с. Так повільний Wi-Fi не зриває
// оновлення на півдорозі, але «зависла» перевірка не тримає сплеш вічно.
const UPDATE_START_BUDGET_MS = 11000;
function emitUpdate(patch) {
  updateState = { ...updateState, ...patch };
  send('update:state', updateState);
}
// Коротка людинозрозуміла подія для рядка логу на сплеші (остання подія, як у лог-стрічці).
function updateLog(msg) {
  if (!msg) return;
  emitUpdate({ log: msg });
}
function cleanupUpdateDir(dir) { try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
function updateErrorText(e) { return String(e && e.message || e).slice(0, 300); }
async function checkUpdateOnStart() {
  if (!app.isPackaged || process.env.LOGIKA_NO_UPDATE) {
    logLine('update', 'перевірка вимкнено (' + (!app.isPackaged ? 'dev' : 'LOGIKA_NO_UPDATE') + ')');
    emitUpdate({ phase: 'idle' });
    return;
  }
  if (updateActive) return;
  const ctx = { aborted: false, postponed: false, budgetExpired: false, controller: new AbortController(), delayTimer: null, delayResolve: null, budgetTimer: null, tmpRoot: null };
  updateActive = ctx;
  const onBudgetExpired = () => {
    if (ctx.aborted) return;
    ctx.budgetExpired = true;
    ctx.aborted = true;
    logLine('update', 'стартовий бюджет ' + Math.round(UPDATE_START_BUDGET_MS / 1000) + ' с вичерпано — відкриваємо застосунок офлайн');
    try { ctx.controller.abort(); } catch (_) {}
    if (ctx.delayTimer) { clearTimeout(ctx.delayTimer); ctx.delayTimer = null; }
    if (ctx.delayResolve) { const r = ctx.delayResolve; ctx.delayResolve = null; r(); }
    if (pendingUpdate && pendingUpdate.tmpRoot === ctx.tmpRoot) { pendingUpdate = null; cleanupUpdateDir(ctx.tmpRoot); }
    if (updateActive === ctx) updateActive = null;
    ctx.budgetTimer = null;
    emitUpdate({ phase: 'idle' });
  };
  ctx.budgetTimer = setTimeout(onBudgetExpired, UPDATE_START_BUDGET_MS);
  try {
    emitUpdate({ phase: 'checking', log: 'Перевіряємо зв’язок із GitHub…' });
    logLine('update', 'старт перевірки: поточна ' + BUILD_VERSION + ', ' + process.platform + '-' + process.arch);
    let res = null;
    try {
      res = await updater.checkForUpdate({ current: BUILD_VERSION, platform: process.platform, arch: process.arch });
    } catch (ce) {
      if (ctx.aborted) return;
      // Мережа впала під час перевірки: пробуємо ще раз один раз, якщо залишився бюджет.
      logLine('update', 'перевірка не вдалася (' + updateErrorText(ce) + ') — повтор');
      await new Promise((r) => setTimeout(r, 600));
      if (ctx.aborted) return;
      res = await updater.checkForUpdate({ current: BUILD_VERSION, platform: process.platform, arch: process.arch });
    }
    if (ctx.aborted) return;
    if (!res.available) {
      logLine('update', 'оновлень немає (останній реліз ' + (res.latest || '—') + ')');
      emitUpdate({ phase: 'idle', latest: res.latest, log: 'Оновлень немає — запускаємо застосунок' });
      return;
    }
    if (updateGuardLoop && updateGuardLoop.manual !== true && String(updateGuardLoop.toVersion) === String(res.version)) {
      const msg = 'Попередня спроба оновитись до ' + res.latest + ' не змінила версію (' + BUILD_VERSION + '). Щоб не зациклитись, оновлення зупинено. Перезапусти програму вручну або перевір logs/app.log.';
      logLine('update', 'guard: ' + msg);
      emitUpdate({ phase: 'error', latest: res.latest, error: msg, log: 'Оновлення зупинено: версія не змінилась' });
      return;
    }
    logLine('update', 'available ' + res.latest + ' (current ' + BUILD_VERSION + ')' + (res.patch ? ' [дельта-патч]' : ' [повний архів]'));
    // Перевірку завершено — бюджет старту більше не потрібен: завантаження
    // оновлення не обриваємо по таймеру (лише кнопкою «Відкласти»).
    if (ctx.budgetTimer) { clearTimeout(ctx.budgetTimer); ctx.budgetTimer = null; }
    // Ланцюжок патчів (current → v1 → v2 → … → latest): застосовуємо патчі ПОСЛІДОВНО
    // поверх копії поточної версії (в tmp), накопичуючи зміни. Якщо якийсь крок не
    // вдався — fallback на повний архів.
    const patchChain = (res.patchChain && res.patchChain.length) ? res.patchChain : (res.patch ? [{ from: res.currentVersion, to: res.version, asset: res.patch }] : null);
    const chainMode = !!patchChain;
    emitUpdate({ phase: 'downloading', latest: res.latest, percent: 0, stage: 'download', log: 'Знайдено оновлення ' + res.latest + (chainMode ? (patchChain.length > 1 ? ' — завантажуємо змінені файли (' + patchChain.length + ' патчі)' : ' — завантажуємо змінені файли') : ' — завантажуємо повний архів') });
    // Стабільна тека для оновлення (одна на версію): apply-скрипт, що лишився живим
    // після попередньої спроби, ділить її з новою — без гонок між «старим» і «новим» apply.
    const tmpRoot = path.join(ensureTempRoot(), 'staging');
    ctx.tmpRoot = tmpRoot;
    cleanupUpdateDir(tmpRoot);
    const onProgress = (p) => {
      if (ctx.aborted) return;
      const stage = p.stage || 'download';
      const pct = Math.min(99, p.percent || 0);
      const log = stage === 'extract'
        ? (p.files ? 'Розпаковуємо файли оновлення: ' + p.files + '…' : 'Розпаковуємо оновлення…')
        : stage === 'copy'
          ? 'Копіюємо поточні файли застосунку для оновлення…'
          : stage === 'apply'
            ? (p.files ? 'Накладаємо змінені файли: ' + p.files + '…' : 'Накладаємо змінені файли…')
            : stage === 'done'
              ? 'Оновлення готове до встановлення…'
              : (p.total ? 'Завантаження оновлення… ' + Math.round(p.got * 100 / p.total) + '%' : 'Завантаження оновлення…');
      emitUpdate({ phase: 'downloading', latest: res.latest, stage, percent: pct, log });
    };
    const appDir = path.dirname(process.execPath);
    let result = null;
    if (patchChain) {
      try {
        if (patchChain.length <= 1) {
          const step = patchChain[0];
          result = await updater.downloadPatchUpdate(step.asset, { fromVersion: step.from, toVersion: step.to, platform: process.platform, arch: process.arch, appDir }, tmpRoot, onProgress, ctx.controller.signal);
          logLine('update', 'дельта-патч готовий: ' + step.from + ' -> ' + step.to);
        } else {
          // Кілька патчів підряд: кожен накладаємо на копію, отриману з попереднього
          // кроку (merged → base для наступного), щоб у tmp вийшла повна версія latest.
          let baseDir = appDir;
          let lastDeleted = [];
          for (let i = 0; i < patchChain.length; i++) {
            if (ctx.aborted) throw new Error('Завантаження оновлення скасовано');
            const step = patchChain[i];
            const stepRoot = path.join(tmpRoot, 'step-' + i);
            cleanupUpdateDir(stepRoot);
            updateLog('Дельта-патч ' + (i + 1) + '/' + patchChain.length + ': ' + step.from + ' -> ' + step.to + '…');
            const stepRes = await updater.downloadPatchUpdate(step.asset, { fromVersion: step.from, toVersion: step.to, platform: process.platform, arch: process.arch, appDir: baseDir }, stepRoot, onProgress, ctx.controller.signal);
            logLine('update', 'дельта-патч ' + (i + 1) + '/' + patchChain.length + ' готовий: ' + step.from + ' -> ' + step.to);
            // переносимо merged кроку як нову базу; прибираємо решту кроку
            if (i > 0 && baseDir !== appDir) cleanupUpdateDir(baseDir);
            baseDir = stepRes.newDir;
            lastDeleted = (stepRes.deleted || []).concat(lastDeleted);
            cleanupUpdateDir(stepRoot);
            cleanupUpdateDir(path.join(tmpRoot, 'patch'));
          }
          result = { newDir: baseDir, deleted: lastDeleted, isPatch: true, patchMeta: { fromVersion: res.currentVersion, toVersion: res.version } };
        }
        updateLog('Змінені файли завантажено і перевірено — готуємо встановлення…');
      } catch (pe) {
        if (ctx.aborted) throw pe;
        logLine('update', 'дельта-патч не вдався, повне завантаження: ' + updateErrorText(pe));
        cleanupUpdateDir(tmpRoot);
        result = null;
        updateLog('Дельта-патч не підійшов — завантажуємо повний архів…');
      }
    }
    if (!result) {
      // «Невідмовність»: повний архів теж може обірватися на поганому Wi-Fi —
      // одна повторна спроба з чистого tmpRoot, перш ніж показати помилку.
      for (let attempt = 1; ; attempt++) {
        try {
          updateLog('Завантаження повного архіву оновлення…');
          result = await updater.downloadUpdate(res.asset, tmpRoot, onProgress, ctx.controller.signal, { platform: process.platform });
          break;
        } catch (de) {
          if (ctx.aborted || attempt >= 2) throw de;
          logLine('update', 'повне завантаження не вдалося (' + updateErrorText(de) + ') — повтор ' + (attempt + 1) + '/2');
          cleanupUpdateDir(tmpRoot);
          await new Promise((r) => setTimeout(r, 800));
          if (ctx.aborted) { cleanupUpdateDir(tmpRoot); return; }
        }
      }
    }
    if (ctx.aborted) { cleanupUpdateDir(tmpRoot); return; }
    pendingUpdate = { tmpRoot, newDir: result.newDir, deletedFiles: result.deleted || [], appDir, exePath: process.execPath, toVersion: String(res.version) };
    emitUpdate({ phase: 'installing', latest: res.latest, percent: 100, log: 'Файли готові — встановлюємо оновлення і перезапускаємо…' });
    await new Promise((resolve) => {
      ctx.delayResolve = resolve;
      ctx.delayTimer = setTimeout(resolve, 600);
    });
    if (ctx.aborted) { pendingUpdate = null; cleanupUpdateDir(tmpRoot); return; }
    writeUpdateGuard({ state: 'applying', fromVersion: String(BUILD_VERSION), toVersion: String(res.version), at: Date.now() });
    logLine('update', 'оновлення готове, перезапуск для застосування ' + res.latest);
    logLine('update', 'виклик app.quit() для застосування оновлення');
    // Якщо Electron не зможе вийти штатно (вікно/процес застрягли) — через 4 с
    // запускаємо apply напряму і примусово завершуємо процес.
    setTimeout(() => {
      if (!pendingUpdate) return;
      logLine('update', 'fallback: прямий запуск apply через 4 с');
      try { startApply(); } catch (e) { logLine('update', 'apply failed: ' + String(e && e.message || e)); }
      pendingUpdate = null;
      setTimeout(() => { try { process.exit(0); } catch (_) {} }, 500);
    }, 4000);
    app.quit();
  } catch (e) {
    if (ctx.aborted) {
      logLine('update', ctx.postponed ? 'postponed by user' : 'скасовано (бюджет старту)');
    } else {
      // Офлайн-застосунок: відсутність мережі/таймаут на старті — не блокуюча помилка.
      // Пишемо в лог і даємо застосунку працювати; повторна перевірка — пізніше у фоні.
      const msg = updateErrorText(e);
      logLine('update', 'check/download failed: ' + msg);
      if (updateState.phase === 'checking') {
        emitUpdate({ phase: 'idle', error: msg, checkFailed: true, log: 'Немає зв’язку — працюємо офлайн' });
      } else {
        emitUpdate({ phase: 'error', error: msg, log: 'Не вдалося завантажити оновлення' });
      }
    }
    if (pendingUpdate && pendingUpdate.tmpRoot === ctx.tmpRoot) { pendingUpdate = null; cleanupUpdateDir(ctx.tmpRoot); }
  } finally {
    if (ctx.budgetTimer) { clearTimeout(ctx.budgetTimer); ctx.budgetTimer = null; }
    if (updateActive === ctx) updateActive = null;
    // Стартовий аналіз завершено (успіх/офлайн/таймаут/відкладання) — більше
    // не маємо права тримати сплеш; якщо main все ще в 'checking' (напр. гонка
    // з abort) — знімаємо його.
    if (updateState.phase === 'checking' || updateState.phase === 'boot') emitUpdate({ phase: 'idle' });
  }
}
ipcMain.handle('update:state', () => updateState);
ipcMain.handle('update:retry', () => {
  // Ручна кнопка «Повторити перевірку»: ніколи не блокує — скидає guard-зупинку
  // (manual), прибирає «завислий» updateActive і стартує перевірку заново.
  updateGuardLoop = { ...(updateGuardLoop || {}), manual: true };
  try { if (updateActive && updateActive.controller) updateActive.controller.abort(); } catch (_) {}
  updateActive = null;
  const keepPhase = updateState && updateState.phase;
  if (!keepPhase || keepPhase === 'error') emitUpdate({ phase: 'checking', log: 'Перевіряємо оновлення…' });
  setTimeout(() => { try { checkUpdateOnStart(); } catch (e) { logLine('update', 'retry failed: ' + String(e && e.message || e)); } }, 0);
  return true;
});
ipcMain.handle('update:postpone', () => {
  if (quitting) return false;
  const ctx = updateActive;
  if (ctx) {
    ctx.postponed = true;
    ctx.aborted = true;
    try { ctx.controller.abort(); } catch (_) {}
    if (ctx.delayTimer) { clearTimeout(ctx.delayTimer); ctx.delayTimer = null; }
    if (ctx.delayResolve) { const r = ctx.delayResolve; ctx.delayResolve = null; r(); }
  }
  if (pendingUpdate) {
    const dir = pendingUpdate.tmpRoot;
    pendingUpdate = null;
    cleanupUpdateDir(dir);
  }
  emitUpdate({ phase: 'idle' });
  return true;
});

function stopActiveSessionForQuit() {
  if (!activeSession) return;
  try { activeSession.onData(() => {}); } catch (_) {}
  try { activeSession.stop(); } catch (_) {}
  activeSession = null;
}
function finishQuit() {
  if (quitting) return;
  quitting = true;
  if (quitTimer) { clearTimeout(quitTimer); quitTimer = null; }
  if (quitReadyListener) { try { ipcMain.removeListener('app:quitReady', quitReadyListener); } catch (_) {} quitReadyListener = null; }
  // Якщо є оновлення для застосування — запускаємо apply напряму (не покладаємось на
  // will-quit: якщо Electron не дійде до виходу, apply все одно стартує), потім
  // примусово завершуємо процес.
  if (pendingUpdate) {
    try { logLine('update', 'finishQuit: direct apply ' + pendingUpdate.newDir); } catch (_) {}
    try { startApply(); } catch (e) { try { logLine('update', 'apply failed: ' + String(e && e.message || e)); } catch (_) {} }
    pendingUpdate = null;
    setTimeout(() => { try { process.exit(0); } catch (_) {} }, 300);
    return;
  }
  try { app.quit(); } catch (_) {}
  setTimeout(() => { try { app.exit(0); } catch (_) {} }, 1500);
}
function requestQuitFlush() {
  if (quitting) return;
  if (quitFlushPending) return;
  quitFlushPending = true;
  stopActiveSessionForQuit();
  send('app:before-quit');
  quitReadyListener = () => finishQuit();
  ipcMain.once('app:quitReady', quitReadyListener);
  quitTimer = setTimeout(finishQuit, 2500);
}
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  requestQuitFlush();
});
function startApply() {
  {
        logLine('update', 'applying ' + pendingUpdate.newDir);
      logLine('update', 'will-quit reached, pendingUpdate tmp=' + pendingUpdate.tmpRoot + ' new=' + pendingUpdate.newDir + ' platform=' + process.platform);
        const appDir = pendingUpdate.appDir;
        let runtimeExe = process.execPath;
        let runAsNode = true;
        // На Windows apply НЕ можна запускати з exe в папці програми: раннер = сам exe,
        // він там відкритий і заміна блокується (EBUSY). Тому на win32 копія runtime в
        // TEMP — за замовчуванням; на інших платформах — як раніше (process.execPath),
        // копія лише з LOGIKA_APPLY_RUNTIME=1. Копіюється ПОВНИЙ runtime (exe + DLL +
        // data-файли), бо окремии exe без DLL поруч не стартує (STATUS_DLL_NOT_FOUND).
        const wantRuntime = process.env.LOGIKA_APPLY_RUNTIME === '1' || process.platform === 'win32';
        if (wantRuntime) try {
          const rtDir = path.join(ensureTempRoot(), 'runtime');
          fs.mkdirSync(rtDir, { recursive: true });
          const srcDir = path.dirname(process.execPath);
          const exeName = path.basename(process.execPath);
          const rtExe = path.join(rtDir, exeName);
          let rtOk = true;
          for (const name of fs.readdirSync(srcDir)) {
            const sp = path.join(srcDir, name);
            let st; try { st = fs.statSync(sp); } catch (_) { continue; }
            if (!st.isFile()) continue;
            const dp = path.join(rtDir, name);
            try {
              if (!fs.existsSync(dp) || fs.statSync(dp).size !== st.size) fs.copyFileSync(sp, dp);
              if (name === exeName && process.platform !== 'win32') fs.chmodSync(dp, 0o755);
            } catch (copyErr) { if (name === exeName) rtOk = false; }
          }
          if (rtOk && fs.existsSync(rtExe)) runtimeExe = rtExe;
        } catch (rtErr) { logLine('update', 'runtime copy failed (fallback execPath): ' + String(rtErr && rtErr.message || rtErr).slice(0, 200)); }
        updater.launchApply({ tmpDir: pendingUpdate.tmpRoot, newDir: pendingUpdate.newDir, deletedFiles: pendingUpdate.deletedFiles || [], appDir, exePath: pendingUpdate.exePath, guardFile: updateGuardFile(), fromVersion: String(BUILD_VERSION), toVersion: String(pendingUpdate.toVersion || ''), runtimeExe, runAsNode });
  }
}
app.on('will-quit', () => {
  stopActiveSessionForQuit();
  if (pendingUpdate) {
    try { startApply(); } catch (e) { logLine('update', 'apply failed: ' + String(e && e.message || e)); }
    pendingUpdate = null;
  }
});
ipcMain.handle('app:quitReady', () => { try { ipcMain.emit('app:quitReady'); } catch (_) {} return true; });
ipcMain.handle('app:info', () => ({ version: BUILD_VERSION, packaged: app.isPackaged, platform: process.platform, userData: root() }));

// courses:list / profiles:list — завжди свіжі дані (після імпорту/видалення) + оновлюють startupState
// (щоб наступний старт/сплеш бачив актуальний список).
// --- стартова діагностика (паралельно з оновленням) ---
// Цілісність курсів, профілі та список курсів рахуються у фоні одразу після
// старту, поки сплеш ще на екрані. UI показує результат у сплеші і одразу
// отримує готові дані — без окремого очікування після зникнення сплешу.
let startupState = { ready: false, courses: [], profiles: [], coursesChecked: 0, coursesBroken: [], coursesHealed: 0, profilesChecked: 0, profilesBroken: [] };
let startupPromise = null;
function runStartupDiagnostics() {
  if (startupPromise) return startupPromise;
  startupPromise = new Promise((resolve) => {
    // даємо вікну показати перший кадр сплешу, далі рахуємо синхронно у фоні
    setImmediate(() => {
      try {
        const t0 = Date.now();
        let integrity = { checked: 0, ok: [], broken: [], moved: [] };
        try { integrity = courseIntegrity.checkCoursesIntegrity(coursesRoot()); } catch (e) { logLine('startup', 'course integrity failed: ' + String(e && e.message || e).slice(0, 200)); }
        for (const b of integrity.broken) logLine('startup', 'битий курс ' + b.courseId + ': ' + b.problem + (integrity.moved.some((m) => m.courseId === b.courseId) ? ' (перенесено в courses/.broken)' : ''));
        let profIntegrity = { checked: 0, ok: [], broken: [], moved: [] };
        try { profIntegrity = courseIntegrity.checkProfilesIntegrity(path.join(root(), 'profiles')); } catch (e) { logLine('startup', 'profile integrity failed: ' + String(e && e.message || e).slice(0, 200)); }
        for (const b of profIntegrity.broken) logLine('startup', 'битий профіль ' + b.login + ': ' + b.problem);
        const courses = listCoursesSync();
        const profiles = listProfilesSync();
        startupState = { ready: true, courses, profiles, coursesChecked: integrity.checked, coursesBroken: integrity.broken, coursesHealed: integrity.moved.length, profilesChecked: profIntegrity.checked, profilesBroken: profIntegrity.broken };
        logLine('startup', 'діагностика: курсів ' + courses.length + ' (перевірено ' + integrity.checked + ', битих ' + integrity.broken.length + '), профілів ' + profiles.length + ' (перевірено ' + profIntegrity.checked + ', битих ' + profIntegrity.broken.length + '), ' + (Date.now() - t0) + ' мс');
        send('startup:state', startupState);
      } catch (e) {
        logLine('startup', 'діагностика впала: ' + String(e && e.message || e).slice(0, 200));
        startupState = { ...startupState, ready: true };
        send('startup:state', startupState);
      }
      resolve(startupState);
    });
  });
  return startupPromise;
}
ipcMain.handle('startup:state', () => startupState);
ipcMain.handle('startup:courses', () => { try { startupState.courses = listCoursesSync(); } catch (_) {} return startupState.courses; });
ipcMain.handle('startup:profiles', () => { try { startupState.profiles = listProfilesSync(); } catch (_) {} return startupState.profiles; });
ipcMain.handle('startup:refreshCourses', () => { try { startupState.courses = listCoursesSync(); send('startup:state', startupState); } catch (_) {} return startupState.courses; });

// --- single instance ---
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    // Якщо попереднє оновлення впало (apply-скрипт записав update-apply.log з
    // помилкою) — прибираємо його слід і логуємо, щоб було видно в app.log.
    try {
      const tmpBase = tempRoot();
      const prevLogs = fs.existsSync(tmpBase) ? fs.readdirSync(tmpBase).map((n) => path.join(tmpBase, n, 'update-apply.log')).filter((f) => fs.existsSync(f)) : [];
      for (const prev of prevLogs) {
        const txt = fs.readFileSync(prev, 'utf8');
        logLine('update', 'попередній apply: ' + txt.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400));
      }
    } catch (_) {}
    // Перевірка «чи не зациклилось оновлення»: guard з минулої спроби.
    // state: applying (запис перед apply) / done (apply підтвердив запуск нової
    // версії) / failed (apply відкотився) / rollback-failed.
    try {
      const g = readUpdateGuard();
      logLine('update', 'guard diag: ' + JSON.stringify(g || null) + ' applyDead=' + updateApplyDead() + ' tmp=' + tempRoot());
      if (g && g.toVersion) {
        const gs = updateGuardState(g);
        if (String(g.toVersion) === String(BUILD_VERSION) || gs === 'done') {
          logLine('update', 'оновлення застосовано успішно: ' + g.fromVersion + ' -> ' + g.toVersion + ', guard очищено');
          clearUpdateGuard();
        } else if (gs === 'failed' || gs === 'rollback-failed') {
          logLine('update', 'попереднє оновлення ' + g.fromVersion + ' -> ' + g.toVersion + ' не вдалось (' + gs + ') — можна повторити вручну');
          updateGuardLoop = { fromVersion: String(g.fromVersion), toVersion: String(g.toVersion), manual: true };
        } else if (String(g.fromVersion) === String(BUILD_VERSION) && g.at && (Date.now() - Number(g.at) < 3600 * 1000)) {
          if (updateApplyDead()) {
            logLine('update', 'попередній apply не запустився (guard applying, apply.lock немає/мертвий) — дозволяємо повторну спробу');
            clearUpdateGuard();
          } else {
            logLine('update', 'УВАГА: попередня спроба оновитись ' + g.fromVersion + ' -> ' + g.toVersion + ' не змінила версію — повторювати не будемо, щоб не зациклитись');
            updateGuardLoop = { fromVersion: String(g.fromVersion), toVersion: String(g.toVersion) };
          }
        }
      }
    } catch (_) {}
    // Якщо попередній apply-процес ще живий (apply.lock з живим PID) — не чіпаємо
    // staging і чекаємо його завершення (він сам запустить нову версію).
    try {
      const lockFile = path.join(tempRoot(), 'staging', 'apply.lock');
      if (fs.existsSync(lockFile)) {
        let lockPid = 0;
        try { lockPid = Number(JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid || 0); } catch (_) {}
        let alive = false;
        if (lockPid > 0) { try { process.kill(lockPid, 0); alive = true; } catch (_) { alive = false; } }
        if (alive) {
          logLine('update', 'apply ще виконується (pid ' + lockPid + ') — чекаємо завершення');
          updateState = { ...updateState, phase: 'installing', log: 'Завершуємо встановлення оновлення…' };
        } else {
          try { fs.rmSync(lockFile, { force: true }); } catch (_) {}
        }
      }
    } catch (_) {}
    // прибираємо покинуті тимчасові теки попередніх сесій (root/TEMP), але не чіпаємо
    // поточну теку оновлення 'update', якщо в ній ще живий apply-скрипт (є apply-update.*).
    try {
      const tmpBase = tempRoot();
      if (fs.existsSync(tmpBase)) for (const n of fs.readdirSync(tmpBase)) {
        const d = path.join(tmpBase, n);
        if (n === 'staging' && fs.existsSync(path.join(d, 'apply.lock'))) continue;
        try { fs.rmSync(d, { recursive: true, force: true }); } catch (_) {}
      }
    } catch (_) {}
    createWindow();
    // Все стартове — паралельно: перевірка оновлення (мережа) і діагностика
    // курсів/профілів (диск) стартують одночасно, поки сплеш на екрані.
    runStartupDiagnostics();
    checkUpdateOnStart();
    // Рендерер отримує актуальний стан оновлення після кожного завантаження сторінки
    // (а також події update:state, які приходять до did-finish-load, потрапляють у
    // чергу і обробляються в рендерері після підписки — але для надійності дублюємо
    // актуальний знімок при did-finish-load).
    win.webContents.on('did-finish-load', () => {
      send('update:state', updateState);
      send('startup:state', startupState);
    });
    // Страховка: якщо сторінка не встигла завантажитись за 3 с (битий asar/повільний диск) —
    // показуємо вікно з повідомленням, щоб користувач не дивився на порожнечу.
    const loadGuard = setTimeout(() => {
      try {
        if (win && !win.isDestroyed() && !win.webContents.isLoading()) return;
        if (win && !win.isDestroyed()) { win.show(); }
        logLine('startup', 'сторінка не завантажилась за 3 с — вікно показано, чекаємо');
      } catch (_) {}
    }, 3000);
    win.webContents.once('did-finish-load', () => clearTimeout(loadGuard));
  });
  app.on('window-all-closed', () => { if (!quitting && !pendingUpdate) app.quit(); });
}
