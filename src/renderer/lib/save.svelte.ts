import { app } from './state.svelte';
import type { SavedTask } from './types';

let codeTimer: any = null;
let codeDirty = false;
let lastCodeSaveAt = 0;
const CODE_SAVE_INTERVAL_MS = 5000;
let savingNow = false;
let flashTimer: any = null;
let dataRef: (() => any) | null = null;

export function setDataRef(fn: (() => any) | null) { dataRef = fn; }
export function getDataRef() { return dataRef; }
export async function flushSave(statusOverride?: string, dataOverride?: any): Promise<boolean> {
  if (codeTimer) { clearTimeout(codeTimer); codeTimer = null; }
  codeDirty = false;
  lastCodeSaveAt = Date.now();
  if (!app.me || !app.currentCourseId || !app.currentTask || !dataRef) return true;
  if (savingNow) await new Promise(r => setTimeout(r, 80));
  const raw = dataOverride !== undefined ? dataOverride : (dataRef() || {});
  // Прибираємо Svelte-проксі: IPC структуроване клонування не приймає Proxy.
  const data = JSON.parse(JSON.stringify(raw && typeof raw === 'object' ? raw : {}));
  const taskId = app.currentTask.id;
  let status = statusOverride || data.status || 'in_progress';
  const prev = ((app.progress?.tasks) || []).find(t => t.taskId === taskId);
  const submitted = (st?: string) => st === 'done' || st === 'on_review';
  if (prev && submitted(prev.status) && !submitted(status)) status = prev.status;
  const task: any = { taskId, status };
  if (data.code !== undefined) task.code = data.code;
  if (data.answers !== undefined) task.answers = data.answers;
  savingNow = true;
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
  app.saveState = 'saving';
  app.saveError = '';
  try {
    await window.api.saveTask({ login: app.me.login, courseId: app.currentCourseId, task });
    if (!app.progress) app.progress = { format: 'logika-offline-progress', schema: 1, courseId: app.currentCourseId || undefined, student: { login: app.me.login }, tasks: [] };
    const tasks = app.progress.tasks || (app.progress.tasks = []);
    const i = tasks.findIndex(t => t.taskId === task.taskId);
    const entry: SavedTask = { ...task, updatedAt: new Date().toISOString() };
    if (i >= 0) tasks[i] = { ...tasks[i], ...entry }; else tasks.push(entry);
    flashSaved();
    return true;
  } catch (e: any) {
    app.saveState = 'error';
    app.saveError = String(e?.message || e);
    return false;
  } finally { savingNow = false; }
}
// Після успішного запису: дискета з'являється за 300 мс, стоїть 1 с, зникає за 300 мс (разом 1.6 с).
const FLOPPY_IN_MS = 300;
const FLOPPY_HOLD_MS = 1000;
const FLOPPY_OUT_MS = 300;
function flashSaved() {
  if (flashTimer) { clearTimeout(flashTimer); flashTimer = null; }
  app.saveState = 'flash';
  flashTimer = setTimeout(() => {
    app.saveState = 'fade';
    flashTimer = setTimeout(() => {
      flashTimer = null;
      if (app.saveState === 'fade') app.saveState = 'idle';
    }, FLOPPY_OUT_MS);
  }, FLOPPY_IN_MS + FLOPPY_HOLD_MS);
}
// PYTHON-код: зберігаємо не частіше ніж раз на 5 с (throttle).
// Перша зміна після паузи зберігається одразу, а зміни, що набігли за 5 с,
// зберігаються одним записом, коли 5 с від попереднього збереження минули.
export function scheduleCodeSave() {
  if (!app.me || !app.currentCourseId || !app.currentTask) return;
  codeDirty = true;
  if (codeTimer) return;
  const elapsed = Date.now() - lastCodeSaveAt;
  if (elapsed >= CODE_SAVE_INTERVAL_MS) {
    codeDirty = false;
    flushSave().catch(() => {});
    return;
  }
  codeTimer = setTimeout(() => {
    codeTimer = null;
    if (!codeDirty) return;
    codeDirty = false;
    flushSave().catch(() => {});
  }, CODE_SAVE_INTERVAL_MS - elapsed);
}
export function hasPendingCodeSave() { return !!codeTimer || codeDirty; }
export async function flushPendingCodeSave() {
  if (codeTimer || codeDirty) return flushSave();
  return true;
}
export function cancelCodeTimer() {
  if (codeTimer) { clearTimeout(codeTimer); codeTimer = null; }
  codeDirty = false;
}
