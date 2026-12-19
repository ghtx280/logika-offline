// Скачує python-build-standalone (CPython 3.12) під цільову ОС/архітектуру
// у resources/python/<platform>-<arch>/. Запуск: node scripts/fetch-python.mjs [--target=win32-x64]
// Платформи цілі: linux-x64, win32-x64.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const arg = process.argv.find(a => a.startsWith('--target='));
const target = arg ? arg.split('=')[1] : `${process.platform}-${process.arch}`;
const PATTERNS = {
  'linux-x64': /cpython-3\.12\.\d+\+\d+-x86_64-unknown-linux-gnu-install_only\.tar\.gz$/,
  'win32-x64': /cpython-3\.12\.\d+\+\d+-x86_64-pc-windows-msvc-install_only\.tar\.gz$/,
};
const pat = PATTERNS[target];
if (!pat) { console.error('Непідтримувана ціль:', target); process.exit(1); }

const relRes = await fetch('https://api.github.com/repos/astral-sh/python-build-standalone/releases/latest', { headers: { 'User-Agent': 'logika-offline-build' } });
if (!relRes.ok) { console.error('GitHub API HTTP', relRes.status); process.exit(1); }
const rel = await relRes.json();
const asset = (rel.assets || []).find(a => pat.test(a.name));
if (!asset) { console.error('Асет не знайдено в latest release'); process.exit(1); }
console.log('Завантажую', asset.name);
const pyRes = await fetch(asset.browser_download_url);
if (!pyRes.ok) { console.error('Python download HTTP', pyRes.status); process.exit(1); }
const buf = Buffer.from(await pyRes.arrayBuffer());
const dest = path.resolve('resources', 'python', target);
fs.mkdirSync(path.dirname(dest), { recursive: true });
const tarPath = path.resolve('resources', `python-${target}.tar.gz`);
fs.writeFileSync(tarPath, buf);
fs.rmSync(dest, { recursive: true, force: true }); fs.mkdirSync(dest, { recursive: true });
execFileSync('tar', ['-xzf', tarPath, '-C', dest]);
const nested = path.join(dest, 'python');
if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) {
  for (const e of fs.readdirSync(nested)) fs.renameSync(path.join(nested, e), path.join(dest, e));
  fs.rmdirSync(nested);
}
fs.rmSync(tarPath, { force: true });
const exe = target.startsWith('win32') ? path.join(dest, 'python.exe') : path.join(dest, 'bin', 'python3');
const hostTarget = `${process.platform}-${process.arch}`;
const MATCH = {
  'linux-x64': f => f.includes('manylinux') && f.includes('x86_64'),
  'win32-x64': f => f.includes('win_amd64'),
};
const pypiRes = await fetch('https://pypi.org/pypi/pygame/2.6.1/json');
if (!pypiRes.ok) { console.error('PyPI HTTP', pypiRes.status); process.exit(1); }
const pypi = await pypiRes.json();
const wheel = (pypi.urls || []).find(u => u.filename.includes('cp312-cp312') && MATCH[target](u.filename));
if (wheel) {
  console.log('Ставлю pygame:', wheel.filename);
  const whlPath = path.resolve('resources', 'pygame.whl');
  const whlRes = await fetch(wheel.url);
  if (!whlRes.ok) { console.error('Wheel download HTTP', whlRes.status); process.exit(1); }
  fs.writeFileSync(whlPath, Buffer.from(await whlRes.arrayBuffer()));
  if (target === hostTarget && fs.existsSync(exe)) {
    const sp = execFileSync(exe, ['-c', 'import sysconfig; print(sysconfig.get_paths()["purelib"])']).toString().trim();
    execFileSync(exe, ['-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', whlPath, sp]);
  } else {
    const sp = target.startsWith('win32') ? path.join(dest, 'Lib', 'site-packages') : path.join(dest, 'lib', 'python3.12', 'site-packages');
    fs.mkdirSync(sp, { recursive: true });
    execFileSync('python3', ['-c', 'import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', whlPath, sp]);
    console.log('pygame розпаковано крос-методом у', sp);
  }
  fs.rmSync(whlPath, { force: true });
} else console.warn('pygame wheel не знайдено для', target);
console.log('OK', exe, fs.existsSync(exe) ? 'існує' : 'НЕ ЗНАЙДЕНО');