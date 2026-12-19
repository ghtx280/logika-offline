'use strict';
// Імпорт ZIP-курсу нового формату: у корені index.json (опис) + course.json + assets/**.
// Старі паки (course.json без ZIP/index.json нового формату) не підтримуються.
const fs = require('node:fs');
const path = require('node:path');
const yauzl = require('yauzl');

const MAX_INDEX = 64 * 1024 * 1024; // safety cap; раніше був 1 МБ — прибрано на прохання
const INDEX_NAME = 'index.json';

function safeRel(rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || /^[a-zA-Z]:/.test(norm)) return null;
  const parts = norm.split('/');
  if (parts.some(p => p === '..' || p === '')) return null;
  return parts.join('/');
}

function openZip(zipPath) {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (err, zf) => err ? reject(err) : resolve(zf));
  });
}

function readEntry(zf, entry, limit) {
  return new Promise((resolve, reject) => {
    zf.openReadStream(entry, (err, stream) => {
      if (err) return reject(err);
      const chunks = []; let size = 0;
      stream.on('data', c => { size += c.length; if (limit && size > limit) { stream.destroy(); reject(new Error('index.json завеликий')); } else chunks.push(c); });
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  });
}

function readIndexFromZip(zipPath) {
  return openZip(zipPath).then(zf => new Promise((resolve, reject) => {
    let found = false;
    const done = (v) => { try { zf.close(); } catch (_) {} resolve(v); };
    const fail = (e) => { try { zf.close(); } catch (_) {} reject(e); };
    zf.on('error', fail);
    zf.on('entry', (entry) => {
      const name = safeRel(entry.fileName);
      if (name === INDEX_NAME) {
        found = true;
        readEntry(zf, entry, MAX_INDEX).then(buf => {
          let doc;
          try { doc = JSON.parse(buf.toString('utf8')); } catch (_) { return fail(new Error('index.json пошкоджений')); }
          done(doc);
        }).catch(fail);
      } else zf.readEntry();
    });
    zf.on('end', () => { if (!found) fail(new Error('У ZIP немає index.json — це не курс Logika Offline')); });
    zf.readEntry();
  }));
}

function validateIndex(idx) {
  if (!idx || typeof idx !== 'object') throw new Error('Некоректний index.json');
  if (idx.format !== 'logika-offline-course') throw new Error('Це не курс Logika Offline (формат index.json)');
  if (!Number.isFinite(Number(idx.courseId))) throw new Error('У index.json немає courseId');
  if (!idx.courseName) throw new Error('У index.json немає назви курсу');
  return { courseId: String(Number(idx.courseId)), courseName: String(idx.courseName), version: idx.version || null, lessons: idx.lessons || 0, tasks: idx.tasks || 0 };
}

// Розпаковує ZIP у тимчасову папку, потім атомарно підміняє теку курсу.
async function importCourseZip(zipPath, coursesRoot, onProgress, opts = {}) {
  const tempBase = opts.tmpRoot || coursesRoot;
  const progress = (step, percent) => { try { if (onProgress) onProgress({ step, percent: Math.max(0, Math.min(100, Math.round(percent))) }); } catch (_) {} };
  progress('Перевірка архіву', 0);
  const idx = validateIndex(await readIndexFromZip(zipPath));
  const cid = idx.courseId;

  progress('Читання списку файлів', 4);
  const zf = await openZip(zipPath);
  const entries = await new Promise((resolve, reject) => {
    const list = [];
    zf.on('error', reject);
    zf.on('entry', (entry) => {
      const name = safeRel(entry.fileName);
      if (name && name !== INDEX_NAME) list.push({ entry, name });
      zf.readEntry();
    });
    zf.on('end', () => resolve(list));
    zf.readEntry();
  });
  if (!entries.some(e => e.name === 'course.json')) throw new Error('У ZIP немає course.json з уроками');

  fs.mkdirSync(coursesRoot, { recursive: true });
  fs.mkdirSync(tempBase, { recursive: true });
  const tmpDir = path.join(tempBase, 'import-' + cid + '-' + Date.now() + '-' + process.pid);
  fs.mkdirSync(tmpDir, { recursive: true });
  const totalBytes = entries.reduce((s, e) => s + (e.entry.uncompressedSize || 0), 0) || 1;
  const perEntry = entries.length ? 88 / entries.length : 88;
  let done = 0;

  try {
    for (const item of entries) {
      if (item.entry.fileName.endsWith('/')) { done++; continue; }
      const dest = path.join(tmpDir, item.name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      progress('Розпакування матеріалів: ' + path.basename(item.name), 5 + (done / entries.length) * 88);
      await new Promise((resolve, reject) => {
        zf.openReadStream(item.entry, (err, stream) => {
          if (err) return reject(err);
          const out = fs.createWriteStream(dest);
          out.on('error', reject);
          stream.on('error', reject);
          stream.on('end', () => out.end());
          out.on('finish', resolve);
          stream.pipe(out);
        });
      });
      done++;
      if (totalBytes > 20 * 1024 * 1024 && done % 10 === 0) progress('Розпакування матеріалів', 5 + (done / entries.length) * 88);
    }
  } catch (e) {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    throw e;
  } finally { try { zf.close(); } catch (_) {} }

  progress('Перевірка course.json', 94);
  let course;
  try { course = JSON.parse(fs.readFileSync(path.join(tmpDir, 'course.json'), 'utf8')); } catch (_) { fs.rmSync(tmpDir, { recursive: true, force: true }); throw new Error('course.json пошкоджений'); }
  if (course.format !== 'logika-offline-content') { fs.rmSync(tmpDir, { recursive: true, force: true }); throw new Error('course.json має непідтримуваний формат'); }
  if (String(course.courseId) !== cid) { fs.rmSync(tmpDir, { recursive: true, force: true }); throw new Error('courseId у course.json та index.json не збігаються'); }
  const meta = { ...idx, courseId: Number(cid), importedAt: new Date().toISOString(), zipName: path.basename(zipPath) };
  fs.writeFileSync(path.join(tmpDir, 'meta.json'), JSON.stringify(meta, null, 2));

  progress('Збереження курсу', 97);
  const finalDir = path.join(coursesRoot, cid);
  const oldDir = path.join(coursesRoot, '.old-' + cid + '-' + process.pid);
  let hadOld = false;
  if (fs.existsSync(finalDir)) { fs.rmSync(oldDir, { recursive: true, force: true }); fs.renameSync(finalDir, oldDir); hadOld = true; }
  try {
    fs.renameSync(tmpDir, finalDir);
  } catch (e) {
    if (hadOld && fs.existsSync(oldDir)) { try { fs.renameSync(oldDir, finalDir); } catch (_) {} }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    throw e;
  }
  if (hadOld) { try { fs.rmSync(oldDir, { recursive: true, force: true }); } catch (_) {} }
  progress('Готово', 100);
  return meta;
}

module.exports = { importCourseZip, validateIndex, safeRel, readIndexFromZip };
