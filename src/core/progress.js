'use strict';
const { sanitizeLogin } = require('./profile');

function validateProgress(doc, expectedLogin) {
  if (!doc || typeof doc !== 'object') throw new Error('Невалідний JSON прогресу');
  if (doc.format !== 'logika-offline-progress') throw new Error('Це не файл прогресу Logika Offline');
  const login = sanitizeLogin(doc.student && doc.student.login);
  if (!login) throw new Error('У файлі немає логіну учня');
  if (expectedLogin && sanitizeLogin(expectedLogin) !== login) throw new Error('Чужий прогрес: логін у файлі не збігається з профілем');
  if (!Array.isArray(doc.tasks)) throw new Error('У файлі немає списку задач');
  return doc;
}

function newer(a, b) { return String(b || '') > String(a || ''); }

// Новий прогрес курсу (profiles/<login>/progress-<courseId>.json)
function emptyProgress({ login, courseId, student }) {
  return {
    format: 'logika-offline-progress', schema: 1, courseId: Number(courseId) || null,
    student: { login: sanitizeLogin(login), studentId: (student && student.studentId) || null, fullName: (student && student.fullName) || '', groupId: (student && student.groupId) || null },
    tasks: [],
  };
}

// Злиття локального і синхронізованого прогресу.
// Правила:
//  - задача є в обох: виграє запис із пізнішим updatedAt;
//  - статус "done"/"on_review" на платформі не знижується до in_progress;
//  - якщо новіший запис не має answers/code, а старіший має — зберігаємо старі дані;
//  - нові задачі додаються, локальні задачі, яких немає в імпорті, лишаються.
function mergeProgress(local, imported) {
  validateProgress(imported);
  if (!local) return JSON.parse(JSON.stringify(imported));
  const byId = new Map();
  for (const t of local.tasks || []) byId.set(t.taskId, { ...t });
  for (const t of imported.tasks || []) {
    const cur = byId.get(t.taskId);
    if (!cur) { byId.set(t.taskId, { ...t }); continue; }
    // newer(a, b) -> true, якщо b новіший за a
    const tWins = newer(cur.updatedAt, t.updatedAt);
    const winner = tWins ? { ...t } : { ...cur };
    const loser = tWins ? cur : t;
    if ((winner.code == null || winner.code === '') && loser.code) winner.code = loser.code;
    if (winner.answers == null && loser.answers != null) winner.answers = loser.answers;
    // Статус done/on_review не знижуємо через in_progress/failed з іншого боку,
    // незалежно від того, який запис новіший.
    const submitted = (st) => st === 'done' || st === 'on_review';
    if (submitted(loser.status) && !submitted(winner.status)) winner.status = loser.status;
    byId.set(t.taskId, winner);
  }
  const merged = JSON.parse(JSON.stringify(local));
  merged.tasks = [...byId.values()];
  merged.student = { ...local.student, ...(imported.student || {}), login: local.student.login };
  merged.courseId = local.courseId != null ? local.courseId : imported.courseId;
  merged.exportedAt = imported.exportedAt || local.exportedAt;
  return merged;
}

function upsertTask(doc, task) {
  const out = JSON.parse(JSON.stringify(doc));
  out.tasks = out.tasks || [];
  const i = out.tasks.findIndex(t => t.taskId === task.taskId);
  const entry = { ...task, updatedAt: new Date().toISOString() };
  if (i >= 0) out.tasks[i] = { ...out.tasks[i], ...entry }; else out.tasks.push(entry);
  return out;
}

function summarize(doc) {
  const c = { done: 0, on_review: 0, failed: 0, in_progress: 0, total: 0 };
  for (const t of (doc && doc.tasks) || []) { c.total++; if (t.status in c) c[t.status]++; }
  return c;
}

module.exports = { validateProgress, mergeProgress, upsertTask, summarize, emptyProgress };
