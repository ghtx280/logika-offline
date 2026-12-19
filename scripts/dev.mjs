// Dev: піднімає Vite dev server (HMR) + Electron, який вантажить його URL.
import { spawn } from 'node:child_process';
const vite = spawn('npx', ['vite', '--port', '5173', '--strictPort'], { stdio: 'inherit', shell: process.platform === 'win32' });
let electron = null;
function startElectron() {
  const cdpPort = process.env.LOGIKA_DEV_CDP_PORT || '9496';
  electron = spawn('npx', ['electron', '.', `--remote-debugging-port=${cdpPort}`], { stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, VITE_DEV_SERVER_URL: 'http://localhost:5173' } });
  electron.on('exit', () => { try { vite.kill(); } catch (_) {} process.exit(0); });
}
setTimeout(startElectron, 1500);
process.on('SIGINT', () => { try { electron?.kill(); } catch (_) {} try { vite.kill(); } catch (_) {} process.exit(0); });
