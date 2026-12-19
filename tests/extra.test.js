'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeProgress, emptyProgress } = require('../src/core/progress');
const { parseVersion, isNewer, assetName } = require('../src/core/updater');
const { validateIndex } = require('../src/core/courses');
const path = require('node:path');

test('строгіша зміна: локальний done не знижується до in_progress старішим імпортом', () => {
  const local = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [{ taskId: 1, status: 'done', code: 'x', updatedAt: '2026-12-10T00:00:00Z' }] };
  const imported = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [{ taskId: 1, status: 'in_progress', updatedAt: '2026-12-11T00:00:00Z' }] };
  const m = mergeProgress(local, imported);
  assert.equal(m.tasks[0].status, 'done');
  assert.equal(m.tasks[0].code, 'x');
});

test('merge: порожній локальний прогрес + новий курс', () => {
  const e = emptyProgress({ login: 'Kid_1', courseId: 1508 });
  assert.equal(e.student.login, 'kid_1');
  assert.equal(e.courseId, 1508);
  assert.deepEqual(e.tasks, []);
});

test('версії timestamp YYMMDDHHMM порівнюються як числа', () => {
  assert.equal(parseVersion('2612161856'), 2612161856);
  assert.equal(parseVersion('0.2612161856'), 0);
  assert.equal(isNewer('2612161857', '2612161856'), true);
  assert.equal(isNewer('2612161856', '2612161856'), false);
  assert.equal(isNewer('0.1.0', '2612161856'), false);
  assert.equal(assetName('2612161857', 'win32', 'x64'), 'LogikaOffline-2612161857-win-x64.zip');
  assert.equal(assetName('2612161857', 'linux', 'x64'), 'LogikaOffline-2612161857-linux-x64.zip');
});

test('index.json нового ZIP-курсу', () => {
  const idx = validateIndex({ format: 'logika-offline-course', courseId: 1508, courseName: 'Python Start', version: '2026-12-16' });
  assert.equal(idx.courseId, '1508');
  assert.throws(() => validateIndex({ format: 'logika-offline-content', courseId: 1508 }), /не курс/);
});

test('runner: input/print і таймаут вічного циклу + прибирання tmp', async () => {
  const { findPython, runCode } = require('../src/core/runner');
  const fs = require('node:fs');
  const py = findPython(path.join(__dirname, '..', 'resources'));
  const r = await runCode({ code: "n=input('Хто? ')\nprint('Привіт,', n)", stdin: 'Боб', pythonPath: py, timeoutMs: 10000 });
  assert.equal(r.code, 0);
  assert.equal(r.dir, null);
  assert.match(r.stdout, /Привіт, Боб/);
  const loop = await runCode({ code: 'while True: pass', pythonPath: py, timeoutMs: 1200 });
  assert.equal(loop.timedOut, true);
  assert.equal(loop.dir, null);
});


test('merge: локальний новіший in_progress не знищує імпортний done', () => {
  const local = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [{ taskId: 1, status: 'in_progress', code: 'new', updatedAt: '2026-12-15T00:00:00Z' }] };
  const imported = { format: 'logika-offline-progress', student: { login: 'kid' }, tasks: [{ taskId: 1, status: 'done', code: 'old', updatedAt: '2026-12-10T00:00:00Z' }] };
  const m = mergeProgress(local, imported);
  assert.equal(m.tasks[0].status, 'done');
  assert.equal(m.tasks[0].code, 'new');
});
