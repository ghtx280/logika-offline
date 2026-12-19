'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createProfileRecord, verifyPassword, sanitizeLogin } = require('../src/core/profile');
const { mergeProgress, validateProgress, upsertTask, summarize } = require('../src/core/progress');

test('пароль: правильний проходить, неправильний — ні, солі різні', () => {
  const a = createProfileRecord({ login: 'Kid_1', password: 'secret123' });
  const b = createProfileRecord({ login: 'kid_1', password: 'secret123' });
  assert.equal(a.login, 'kid_1');
  assert.equal(verifyPassword(a, 'secret123'), true);
  assert.equal(verifyPassword(a, 'wrong'), false);
  assert.notEqual(a.passwordSalt, b.passwordSalt);
  assert.equal(a.passwordHash.includes('secret123'), false);
});

test('merge: новіший імпорт перемагає, новіший локальний не затирається', () => {
  const local = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [
    { taskId: 1, status: 'in_progress', code: 'local-new', updatedAt: '2026-12-14T10:00:00Z' },
    { taskId: 2, status: 'in_progress', code: 'local-old', updatedAt: '2026-12-01T10:00:00Z' }] };
  const imported = { format: 'logika-offline-progress', student: { login: 'kid', studentId: 7 }, tasks: [
    { taskId: 1, status: 'done', code: 'import-stale', updatedAt: '2026-12-02T10:00:00Z' },
    { taskId: 2, status: 'done', code: 'import-new', updatedAt: '2026-12-13T10:00:00Z' },
    { taskId: 3, status: 'done', code: 'new-task', updatedAt: '2026-12-13T10:00:00Z' }] };
  const m = mergeProgress(local, imported);
  const by = Object.fromEntries(m.tasks.map(t => [t.taskId, t]));
  assert.equal(by[1].code, 'local-new');
  assert.equal(by[2].code, 'import-new');
  assert.equal(by[3].code, 'new-task');
  assert.equal(m.student.studentId, 7);
});

test('merge: submitted-імпорт без коду не губить локальний код', () => {
  const local = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [
    { taskId: 1, status: 'in_progress', code: 'my-code', updatedAt: '2026-12-14T10:00:00Z' }] };
  const imported = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [
    { taskId: 1, status: 'done', code: null, answers: { a: 1 }, updatedAt: '2026-12-14T12:00:00Z' }] };
  const m = mergeProgress(local, imported);
  assert.equal(m.tasks[0].status, 'done');
  assert.equal(m.tasks[0].code, 'my-code');
  assert.deepEqual(m.tasks[0].answers, { a: 1 });
});

test('чужий JSON відхиляється; upsertTask+summary', () => {
  const doc = { format: 'logika-offline-progress', student: { login: 'other' }, tasks: [] };
  assert.throws(() => validateProgress(doc, 'kid'), /Чужий прогрес/);
  const d2 = upsertTask({ format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [] },
    { taskId: 9, status: 'done', code: 'x' });
  assert.equal(summarize(d2).done, 1);
  assert.equal(sanitizeLogin('  Ab C '), 'ab-c');
});