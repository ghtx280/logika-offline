'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const updater = require('../src/core/updater');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'update-test-')); }

test('downloadFile: скасування через AbortSignal обриває завантаження і не лишає недописаного файлу', async () => {
  const dir = tmpDir();
  let sent = 0;
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(50 * 1024 * 1024) });
    const chunk = Buffer.alloc(64 * 1024, 7);
    const timer = setInterval(() => {
      if (res.destroyed || sent > 40 * 1024 * 1024) { clearInterval(timer); try { res.end(); } catch (_) {} return; }
      sent += chunk.length;
      res.write(chunk);
    }, 5);
    res.on('close', () => clearInterval(timer));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const ctrl = new AbortController();
    const dest = path.join(dir, 'update.zip');
    const p = updater.downloadFile('http://127.0.0.1:' + port + '/big.zip', dest, (prog) => {
      if (prog.got > 0) ctrl.abort();
    }, 10000, ctrl.signal);
    await assert.rejects(p, /Завантаження перервалося/);
    assert.equal(fs.existsSync(dest), false, 'недокачаний файл має бути прибраний');
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('downloadFile: таймаут без прогресу спрацьовує навіть якщо сервер відкрив з’єднання і мовчить', async () => {
  const dir = tmpDir();
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-length': '1000' });
    res.write('x'); // одразу щось, далі тиша — таймаут має перезапуститися
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const dest = path.join(dir, 'stall.zip');
    const t0 = Date.now();
    await assert.rejects(updater.downloadFile('http://127.0.0.1:' + port + '/stall.zip', dest, null, 300), /Завантаження перервалося/);
    assert.ok(Date.now() - t0 < 5000);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('checkForUpdate: мережа недоступна — reject, а не зависання', async () => {
  await assert.rejects(updater.checkForUpdate({
    current: '2612191711', platform: 'win32', arch: 'x64',
    fetchJson: async () => { throw new Error('fetch failed'); },
  }), /fetch failed/);
});
