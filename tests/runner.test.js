'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { findPython, runCode } = require('../src/core/runner');

test('runner: input/print і таймаут вічного циклу', async () => {
  const py = findPython(path.join(__dirname, '..', 'resources'));
  const r = await runCode({ code: "n=input('Хто? ')\nprint('Привіт,', n)", stdin: 'Боб', pythonPath: py, timeoutMs: 10000 });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Привіт, Боб/);
  const loop = await runCode({ code: 'while True: pass', pythonPath: py, timeoutMs: 1200 });
  assert.equal(loop.timedOut, true);
});

test('session: інтерактивний input через write()', async () => {
  const { createSession } = require('../src/core/runner');
  const py = findPython(path.join(__dirname, '..', 'resources'));
  const s = createSession({ pythonPath: py });
  const chunks = [];
  s.onData(ev => chunks.push(ev));
  s.start("n=input('Хто? ')\nprint('Привіт,', n)");
  const deadline = Date.now() + 8000;
  let sent = false;
  while (Date.now() < deadline) {
    const text = chunks.filter(c => c.text).map(c => c.text).join('');
    if (!sent && text.includes('Хто?')) { s.write('Боб'); sent = true; }
    if (text.includes('Привіт, Боб') && chunks.some(c => c.type === 'exit')) break;
    await new Promise(r => setTimeout(r, 100));
  }
  const text = chunks.filter(c => c.text).map(c => c.text).join('');
  assert.match(text, /Привіт, Боб/);
  assert.equal(chunks.some(c => c.type === 'exit' && c.code === 0), true);
  s.stop();
});
