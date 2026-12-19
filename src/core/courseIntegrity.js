'use strict';
// Цілісність локальних курсів: швидка перевірка на старті (паралельно зі сплешем).
// Курс вважається цілим, якщо є meta.json і course.json (валідний JSON) і всі
// згадані в них локальні файли (assets/…, materials/…) існують на диску.
// Битий курс НЕ видаляємо: переносимо в courses/.broken/<id>-<ts> і повертаємо
// у список проблему, щоб UI міг показати «переімпортувати ZIP».
const fs = require('node:fs');
const path = require('node:path');

function safeRel(rel) {
  const norm = String(rel || '').replace(/\\/g, '/');
  if (!norm || norm.startsWith('/') || /^[a-zA-Z]:/.test(norm)) return null;
  const parts = norm.split('/');
  if (parts.some((p) => p === '..' || p === '')) return null;
  return parts.join('/');
}

// Збирає всі шляхи локальних файлів, на які посилається course.json (об'єкт довільної глибини).
function collectRefs(course) {
  const refs = new Set();
  const walk = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 12) return;
    if (Array.isArray(v)) { for (const it of v) walk(it, depth + 1); return; }
    for (const [k, val] of Object.entries(v)) {
      if (typeof val === 'string' && /^(assets|materials)\//.test(val.replace(/\\/g, '/'))) {
        const r = safeRel(val);
        if (r) refs.add(r);
      } else if (val && typeof val === 'object') walk(val, depth + 1);
    }
  };
  walk(course, 0);
  return refs;
}

// Швидка (синхронна, без читання вмісту) перевірка одного курсу.
// Повертає { ok, courseId, problem?, refs? }.
function checkCourseDir(courseId, coursesRoot) {
  const dir = path.join(coursesRoot, String(courseId));
  const fail = (problem) => ({ ok: false, courseId: String(courseId), problem });
  try {
    if (!fs.statSync(dir).isDirectory()) return fail('не тека курсу');
  } catch (_) { return fail('теку курсу не знайдено'); }
  let meta, course;
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); }
  catch (_) { return fail('meta.json пошкоджений або відсутній'); }
  try { course = JSON.parse(fs.readFileSync(path.join(dir, 'course.json'), 'utf8')); }
  catch (_) { return fail('course.json пошкоджений або відсутній'); }
  if (!course || course.format !== 'logika-offline-content') return fail('course.json має непідтримуваний формат');
  if (String(course.courseId) !== String(courseId)) return fail('courseId у course.json не збігається з текою');
  const refs = collectRefs(course);
  const missing = [];
  for (const rel of refs) {
    try { if (!fs.statSync(path.join(dir, ...rel.split('/'))).isFile()) missing.push(rel); }
    catch (_) { missing.push(rel); }
    if (missing.length >= 3) break; // достатньо для діагностики
  }
  if (missing.length) return fail('немає файлів: ' + missing.join(', '));
  return { ok: true, courseId: String(courseId), meta, refs: refs.size };
}

// Сканує теку курсів. Битий курс переносить у courses/.broken/<id>-<ts>
// (щоб він не показувався як робочий) і повертає список проблем.
function checkCoursesIntegrity(coursesRoot) {
  const report = { checked: 0, ok: [], broken: [], moved: [] };
  if (!fs.existsSync(coursesRoot)) return report;
  let names = [];
  try { names = fs.readdirSync(coursesRoot); } catch (_) { return report; }
  const brokenDir = path.join(coursesRoot, '.broken');
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const full = path.join(coursesRoot, name);
    try { if (!fs.statSync(full).isDirectory()) continue; } catch (_) { continue; }
    report.checked++;
    const res = checkCourseDir(name, coursesRoot);
    if (res.ok) { report.ok.push(res.courseId); continue; }
    report.broken.push({ courseId: res.courseId, problem: res.problem });
    try {
      fs.mkdirSync(brokenDir, { recursive: true });
      const dst = path.join(brokenDir, name + '-' + Date.now());
      fs.renameSync(full, dst);
      report.moved.push({ courseId: res.courseId, to: dst });
    } catch (_) { /* якщо не вдалося перенести — курс лишиться у списку, але в broken */ }
  }
  return report;
}

// Цілісність профілів: profile.json має читатися і містити login; битий профіль
// переносимо в profiles/.broken/<name>-<ts> (не видаляємо — дані можуть знадобитися).
function checkProfilesIntegrity(profilesRoot) {
  const report = { checked: 0, ok: [], broken: [], moved: [] };
  if (!fs.existsSync(profilesRoot)) return report;
  let names = [];
  try { names = fs.readdirSync(profilesRoot); } catch (_) { return report; }
  const brokenDir = path.join(profilesRoot, '.broken');
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const dir = path.join(profilesRoot, name);
    try { if (!fs.statSync(dir).isDirectory()) continue; } catch (_) { continue; }
    report.checked++;
    const f = path.join(dir, 'profile.json');
    let rec = null;
    try { rec = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { rec = null; }
    if (rec && rec.login) { report.ok.push(String(rec.login)); continue; }
    report.broken.push({ login: name, problem: rec ? 'у profile.json немає login' : 'profile.json пошкоджений або відсутній' });
    try {
      fs.mkdirSync(brokenDir, { recursive: true });
      fs.renameSync(dir, path.join(brokenDir, name + '-' + Date.now()));
      report.moved.push({ login: name });
    } catch (_) {}
  }
  return report;
}

module.exports = { checkCourseDir, checkCoursesIntegrity, checkProfilesIntegrity, collectRefs, safeRel };
