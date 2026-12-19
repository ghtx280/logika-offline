'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findPython(resourcesDir) {
  if (process.env.LOGIKA_PYTHON && fs.existsSync(process.env.LOGIKA_PYTHON)) return process.env.LOGIKA_PYTHON;
  const candidates = [];
  const bases = Array.isArray(resourcesDir) ? resourcesDir : (resourcesDir ? [resourcesDir] : []);
  const exe = process.platform === 'win32' ? 'python.exe' : 'python3';
  const plat = process.platform + '-' + process.arch;
  for (const base of bases) for (const p of [path.join(base, 'python', exe),
                     path.join(base, 'python', plat, exe),
                     path.join(base, 'python', plat, 'bin', exe)]) candidates.push(p);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return process.platform === 'win32' ? 'python' : 'python3';
}

function killTree(child) {
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }).unref();
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch (_) { child.kill('SIGKILL'); } }
  } catch (_) {}
}

function cleanupDir(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
}

function makeRunDir(baseDir) {
  const base = baseDir || os.tmpdir();
  try { fs.mkdirSync(base, { recursive: true }); } catch (_) {}
  return fs.mkdtempSync(path.join(base, 'logika-run-'));
}

function spawnPython(pythonPath, scriptPath, cwd) {
  const opts = { cwd, stdio: ['pipe', 'pipe', 'pipe'] };
  if (process.platform !== 'win32') opts.detached = true; // своя група процесів, щоб killTree вбивав і дочірні
  return spawn(pythonPath, ['-u', scriptPath], opts);
}

function runCode({ code, stdin = '', pythonPath, timeoutMs = 15000, assets = [], tmpDir = null }) {
  return new Promise((resolve) => {
    const dir = makeRunDir(tmpDir);
    let child = null, finished = false, timedOut = false, out = '', err = '', timer = null;
    const finish = (res) => { if (finished) return; finished = true; if (timer) clearTimeout(timer); cleanupDir(dir); resolve({ ...res, dir: null }); };
    try {
      fs.writeFileSync(path.join(dir, 'main.py'), code, 'utf8');
      for (const a of assets) {
        try { if (a.from && fs.existsSync(a.from)) fs.copyFileSync(a.from, path.join(dir, path.basename(a.to || a.from))); } catch (_) {}
      }
      child = spawnPython(pythonPath, path.join(dir, 'main.py'), dir);
    } catch (e) { finish({ code: -1, stdout: '', stderr: String(e), timedOut: false }); return; }
    const cap = (s, cur) => (cur + s).slice(-200000);
    child.stdout.on('data', d => { out = cap(d.toString(), out); });
    child.stderr.on('data', d => { err = cap(d.toString(), err); });
    timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutMs);
    child.on('error', (e) => finish({ code: -1, stdout: out, stderr: String(e), timedOut }));
    child.on('close', (c) => finish({ code: timedOut ? -2 : c, stdout: out, stderr: err, timedOut }));
    try {
      if (stdin) child.stdin.write(stdin.endsWith('\n') ? stdin : stdin + '\n');
      child.stdin.end();
    } catch (_) {}
  });
}

function createSession({ pythonPath, timeoutMs = 0, tmpDir = null } = {}) {
  let current = null, onData = null;
  const emit = (ev) => { try { if (onData) onData(ev); } catch (_) {} };
  function clean(run) {
    if (run && run.dir) { cleanupDir(run.dir); run.dir = null; }
  }
  function finish(run, code) {
    if (!run || run.finished) return;
    run.finished = true;
    if (run.timer) { clearTimeout(run.timer); run.timer = null; }
    if (run.killGuard) { clearTimeout(run.killGuard); run.killGuard = null; }
    if (current === run) current = null;
    clean(run);
    emit({ type: 'exit', code: run.killed ? null : code });
  }
  function stop() {
    const run = current;
    if (!run) return;
    current = null;
    run.killed = true;
    if (run.timer) { clearTimeout(run.timer); run.timer = null; }
    if (run.child) { const c = run.child; try { killTree(c); } catch (_) {} }
    // close зазвичай прийде сам; якщо ні — не даємо renderer'у зависнути в running
    run.killGuard = setTimeout(() => finish(run, null), 500);
  }
  function start(code, assets = []) {
    if (current) {
      const old = current;
      current = null;
      old.killed = true;
      if (old.timer) { clearTimeout(old.timer); old.timer = null; }
      if (old.child) { try { killTree(old.child); } catch (_) {} }
      finish(old, null);
    }
    const run = { child: null, timer: null, dir: null, finished: false, killed: false, killGuard: null };
    current = run;
    run.dir = makeRunDir(tmpDir);
    try {
      fs.writeFileSync(path.join(run.dir, 'main.py'), String(code), 'utf8');
      for (const a of assets) {
        try { if (a.from && fs.existsSync(a.from)) fs.copyFileSync(a.from, path.join(run.dir, path.basename(a.to || a.from))); } catch (_) {}
      }
      run.child = spawnPython(pythonPath, path.join(run.dir, 'main.py'), run.dir);
    } catch (e) {
      emit({ type: 'stderr', text: String(e) + '\n' });
      finish(run, -1);
      return null;
    }
    run.child.stdout.on('data', d => emit({ type: 'stdout', text: d.toString() }));
    run.child.stderr.on('data', d => emit({ type: 'stderr', text: d.toString() }));
    run.child.on('error', e => {
      emit({ type: 'stderr', text: String(e) + '\n' });
      // Якщо spawn не вдався, close може не прийти — гарантовано завершуємо сесію.
      setTimeout(() => finish(run, -1), 100);
    });
    run.child.on('close', (code) => { finish(run, code); });
    if (timeoutMs > 0) run.timer = setTimeout(() => { emit({ type: 'stderr', text: '\n[зупинено за таймаутом]\n' }); stop(); }, timeoutMs);
    return run.dir;
  }
  function write(line) {
    const run = current;
    try { if (run && run.child && run.child.stdin.writable) run.child.stdin.write(String(line).endsWith('\n') ? String(line) : String(line) + '\n'); } catch (_) {}
  }
  return { start, write, stop, onData(cb) { onData = cb; }, get running() { return !!(current && current.child); } };
}

module.exports = { findPython, runCode, createSession, cleanupDir };
