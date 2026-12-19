import { app } from './state.svelte';
import type { SyncStep } from './types';

export const STEP_MIN_MS = 300;

export function showLoader(title: string, subtitle: string, labels: string[], note = '') {
  app.loader.open = true;
  app.loader.title = title;
  app.loader.subtitle = subtitle;
  app.loader.percent = 0;
  app.loader.note = note;
  app.loader.syncMode = false;
  app.loader.actionsVisible = false;
  app.loader.steps = labels.map(label => ({ label, state: 'pending' }) as SyncStep);
}
export function hideLoader() { app.loader.open = false; app.loader.syncMode = false; app.loader.actionsVisible = false; }

// Плавний драйвер кроків: кожен крок активний мінімум 300мс, прогресбар плавно підповзає.
export function createLoaderDriver(labels: string[]) {
  const N = labels.length;
  const target: string[] = labels.map(() => 'pending');
  const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
  let stopped = false, finished = false, finishRequested = false;
  let finishResolve: any = null;
  let curIdx = -1;
  let pct = 0;
  let animTimer: any = null;
  let animResolve: (() => void) | null = null;

  const stopAnim = () => {
    if (animTimer) { clearInterval(animTimer); animTimer = null; }
    if (animResolve) { const r = animResolve; animResolve = null; r(); }
  };
  const setPct = (v: number) => { pct = Math.max(0, Math.min(100, v)); app.loader.percent = Math.round(pct); };
  const animateTo = (to: number, ms: number): Promise<void> => {
    stopAnim();
    const from = pct;
    const toClamped = Math.max(from, Math.min(100, to));
    if (toClamped <= from) return Promise.resolve();
    const t0 = performance.now();
    return new Promise<void>(resolve => {
      animResolve = resolve;
      animTimer = setInterval(() => {
        const t = Math.min(1, (performance.now() - t0) / ms);
        const eased = 1 - Math.pow(1 - t, 2);
        setPct(from + (toClamped - from) * eased);
        if (t >= 1) {
          clearInterval(animTimer); animTimer = null; animResolve = null; setPct(toClamped); resolve();
        }
      }, 16);
    });
  };
  const draw = (active: number, doneCount: number, err: number) => {
    app.loader.steps = labels.map((label, i) => ({
      label, state: (i === err ? 'error' : i < doneCount ? 'done' : i === active ? 'active' : 'pending') as SyncStep['state'],
    }));
  };
  const midPct = (i: number) => Math.round(((i + 0.5) / N) * 100);
  const endPct = (i: number) => Math.round(((i + 1) / N) * 100);

  (async () => {
    while (!stopped && !finishRequested && target[0] === 'pending') await wait(10);
    draw(-1, 0, -1);
    for (let i = 0; i < N; i++) {
      if (stopped) break;
      if (target[i] === 'error') { draw(-1, i, i); break; }
      curIdx = i;
      const t0 = performance.now();
      draw(i, i, -1);
      animateTo(midPct(i), STEP_MIN_MS);
      while (!stopped) {
        const reached = finishRequested || target[i] === 'done' || target[i] === 'error'
          || (i + 1 < N && (target[i + 1] === 'active' || target[i + 1] === 'done'));
        const elapsed = performance.now() - t0;
        if (target[i] === 'error') break;
        if (reached && elapsed >= STEP_MIN_MS) break;
        await wait(15);
      }
      if (stopped) break;
      if (target[i] === 'error') { draw(-1, i, i); break; }
      draw(i + 1 < N ? i + 1 : -1, i + 1, -1);
      await animateTo(endPct(i), 120);
    }
    if (!stopped) { await wait(80); await animateTo(100, 140); }
    finished = true;
    if (finishResolve) finishResolve();
  })();

  return {
    update(steps: { state?: string }[] | undefined) {
      if (!Array.isArray(steps)) return;
      steps.forEach((st, i) => { if (i < N && st && (st as any).state) target[i] = (st as any).state; });
    },
    finish(): Promise<void> {
      finishRequested = true;
      return new Promise<void>(res => { if (finished) return res(); finishResolve = res; const check = () => (finished ? res() : setTimeout(check, 20)); check(); });
    },
    async fail() {
      const i = curIdx >= 0 ? curIdx : 0;
      stopped = true;
      stopAnim();
      draw(-1, i, i);
      await wait(400);
    },
    stop() { stopped = true; stopAnim(); },
  };
}
