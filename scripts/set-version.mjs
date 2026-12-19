// Проставляє timestamp-версію YYMMDDHHMM у src/version.js і package.json (build metadata).
import fs from 'node:fs';
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const v = String(now.getFullYear()).slice(2) + pad(now.getMonth() + 1) + pad(now.getDate()) + pad(now.getHours()) + pad(now.getMinutes());
const f = 'src/version.js';
const src = fs.readFileSync(f, 'utf8').replace(/BUILD_VERSION = '[^']*'/, "BUILD_VERSION = '" + v + "'");
fs.writeFileSync(f, src);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
// electron-builder вимагає валідний 3-компонентний semver: '0.' + v падає з Invalid version.
pkg.version = '0.0.' + v;
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
console.log('version', v);
