'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { saveEssayFile, readEssayFile, deleteEssayFile, resolveInside } = require('../src/core/essayFiles');

test('ESSAY-вкладення: save/read/delete, metadata, безпечне імʼя', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logika-essay-'));
  try {
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]).toString('base64');
    const res = saveEssayFile({ baseDir: dir, courseId: 1542, taskId: 20609, name: '../Мій скріншот.png', base64: 'data:image/png;base64,' + png });
    assert.equal(res.ok, true);
    assert.equal(res.attachment.name, '.._Мій скріншот.png');
    assert.equal(res.attachment.mime, 'image/png');
    assert.equal(res.attachment.size, 11);
    assert.equal(res.attachment.rel.startsWith('essay-files/1542/20609/'), true);
    const full = resolveInside(dir, res.attachment.rel);
    assert.ok(full && fs.existsSync(full));
    const read = readEssayFile({ baseDir: dir, rel: res.attachment.rel });
    assert.equal(read, 'data:image/png;base64,' + png);
    assert.equal(readEssayFile({ baseDir: dir, rel: '../profile.json' }), null);
    assert.equal(readEssayFile({ baseDir: dir, rel: 'essay-files/1542/../../x.png' }), null);
    assert.equal(deleteEssayFile({ baseDir: dir, rel: res.attachment.rel }), true);
    assert.equal(fs.existsSync(full), false);
    assert.equal(deleteEssayFile({ baseDir: dir, rel: res.attachment.rel }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ESSAY-вкладення: порожній/некоректний файл відхиляється', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logika-essay-'));
  try {
    assert.equal(saveEssayFile({ baseDir: dir, courseId: 1542, taskId: 1, name: 'a.txt', base64: '' }).ok, false);
    assert.equal(saveEssayFile({ baseDir: dir, courseId: 'x', taskId: 1, name: 'a.txt', base64: 'YQ==' }).ok, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
