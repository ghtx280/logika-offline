'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ESSAY_MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', pdf: 'application/pdf', txt: 'text/plain;charset=utf-8',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

function essayMime(file) {
  return ESSAY_MIME[path.extname(String(file || '')).slice(1).toLowerCase()] || 'application/octet-stream';
}

function safeEssayName(name) {
  let base = String(name || 'file').replace(/[\\/]+/g, '_').replace(/[<>:"|?*\x00-\x1f]/g, '_').trim();
  while (base.startsWith('.')) base = '_' + base.slice(1);
  if (!base) base = 'file';
  if (base.length > 180) {
    const ext = path.extname(base).slice(0, 24);
    base = base.slice(0, Math.max(1, 180 - ext.length)) + ext;
  }
  return base;
}

function essayRel(value) {
  const rel = String(value || '').replace(/\\/g, '/');
  return rel.startsWith('essay-files/') ? rel : null;
}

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

function saveEssayFile({ baseDir, courseId, taskId, name, base64 }) {
  try {
    const cnum = Number(courseId);
    const tnum = Number(taskId);
    if (!Number.isInteger(cnum) || cnum <= 0 || !Number.isInteger(tnum) || tnum <= 0) return { ok: false, error: 'Некоректні дані задачі.' };
    const cid = String(cnum);
    const tid = String(tnum);
    const raw = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
    if (!raw) return { ok: false, error: 'Порожній файл.' };
    const buf = Buffer.from(raw, 'base64');
    if (!buf.length) return { ok: false, error: 'Порожній файл.' };
    const safe = safeEssayName(name);
    const rel = 'essay-files/' + cid + '/' + tid + '/' + safe;
    const full = resolveInside(baseDir, rel);
    if (!full) return { ok: false, error: 'Некоректне ім’я файлу.' };
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tmp = full + '.tmp-' + process.pid + '-' + Date.now();
    try { fs.writeFileSync(tmp, buf); fs.renameSync(tmp, full); }
    catch (e) { try { fs.rmSync(tmp, { force: true }); } catch (_) {} throw e; }
    const displayName = String(name || safe).replace(/[\\/]+/g, '_').trim().slice(0, 200) || safe;
    return { ok: true, attachment: { name: displayName, rel, size: buf.length, mime: essayMime(safe) } };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

function readEssayFile({ baseDir, rel }) {
  try {
    const r = essayRel(rel);
    if (!r) return null;
    const full = resolveInside(baseDir, r);
    if (!full || !fs.existsSync(full)) return null;
    return 'data:' + essayMime(full) + ';base64,' + fs.readFileSync(full).toString('base64');
  } catch (_) { return null; }
}

function deleteEssayFile({ baseDir, rel }) {
  try {
    const r = essayRel(rel);
    if (!r) return false;
    const full = resolveInside(baseDir, r);
    if (!full || !fs.existsSync(full)) return false;
    fs.rmSync(full, { force: true });
    return true;
  } catch (_) { return false; }
}

module.exports = { ESSAY_MIME, essayMime, safeEssayName, essayRel, resolveInside, saveEssayFile, readEssayFile, deleteEssayFile };
