import { app, answeredNext, type ViewName } from './state.svelte';
import { showLoader, hideLoader, createLoaderDriver, STEP_MIN_MS } from './loader';
import { flushSave, flushPendingCodeSave, cancelCodeTimer, getDataRef, setDataRef } from './save.svelte';
import { mech } from './mech.svelte';
import { flatOrder, savedFor } from './helpers';
import { pythonAutoGrade, runStdinForTask, expectedSpec } from './mechanics';
import type { CourseMeta, Lesson, Profile, Task, Unit } from './types';

export function setView(v: ViewName) {
  app.view = v;
  if (v === 'courses' || v === 'auth') { app.syncDot = { state: 'hidden', label: '' }; }
}

export async function loadCourses() {
  app.courses = await window.api.listCourses().catch(() => []);
}

export async function showCourses() {
  taskNavSeq++;
  await flushPendingCodeSave();
  window.api.stopRun();
  app.running = false;
  await loadCourses();
  app.me = null; app.progress = null; app.content = null; app.courseMeta = null; app.currentCourseId = null;
  app.currentTask = null; app.currentLesson = null; app.currentUnit = null;
  app.pendingCourse = null; app.staleAllowed = false; app.homeMsg = ''; app.taskMsg = ''; app.authMsg = '';
  app.syncDot = { state: 'hidden', label: '' };
  setView('courses');
}

export async function startCourse(c: CourseMeta) {
  app.coursesMsg = '';
  app.pendingCourse = c;
  app.me = null; app.progress = null; app.content = null; app.courseMeta = null; app.currentCourseId = null;
  app.profiles = await window.api.listProfiles().catch(() => []);
  app.authMsg = '';
  showAuth();
}

export function showAuth() {
  setView('auth');
}

export async function doLogin(create: boolean) {
  const login = (app.loginInput || '').trim();
  const password = app.passwordInput || '';
  if (!login || !password) { app.authMsg = 'Заповніть логін і пароль.'; return; }
  try {
    if (create) await window.api.createProfile({ login, password });
    app.me = await window.api.login({ login, password });
    app.passwordInput = ''; app.authMsg = '';
    await enterCourse(app.pendingCourse, true);
  } catch (e: any) { app.authMsg = String(e?.message || e); }
}

export async function enterCourse(c: CourseMeta | null, autoSync: boolean) {
  if (!c) return;
  app.currentCourseId = c.courseId;
  app.courseMeta = c;
  app.staleAllowed = false;
  const got = await window.api.getCourse(c.courseId).catch(() => null);
  if (!got) {
    app.coursesMsg = 'Курс пошкоджено або видалено — імпортуй ZIP ще раз.';
    app.content = null; app.progress = null; app.courseMeta = null; app.currentCourseId = null;
    app.currentTask = null; app.currentLesson = null; app.currentUnit = null;
    setView('courses'); return;
  }
  app.content = got.course; app.courseMeta = got.meta;
  const p = await window.api.getProgress(app.me!.login, c.courseId).catch(() => null);
  app.progress = p || { format: 'logika-offline-progress', schema: 1, courseId: c.courseId, student: { login: app.me!.login }, tasks: [] };
  app.homeMsg = '';
  if (autoSync) {
    const r = await runSyncBlocking();
    if (r === 'ok') { await refreshProgress(); setView('home'); }
    else if (r === 'cancel') {
      app.me = null; app.progress = null; app.content = null; app.courseMeta = null;
      app.currentCourseId = null; app.currentTask = null; app.currentLesson = null; app.currentUnit = null;
      app.syncDot = { state: 'hidden', label: '' };
      app.authMsg = '';
      showAuth();
    }
    return;
  }
  setView('home');
}

export async function refreshProgress() {
  if (!app.me || !app.currentCourseId) return;
  const p = await window.api.getProgress(app.me.login, app.currentCourseId).catch(() => null);
  if (p) app.progress = p;
}

let activeSyncAbort: ((mode: 'cancel' | 'offline') => void) | null = null;
export function syncLoaderAction(mode: 'cancel' | 'offline') {
  activeSyncAbort?.(mode);
}

async function runSyncOnce(): Promise<{ ok: true } | { ok: false; error?: any; aborted?: 'cancel' | 'offline' }> {
  const cid = app.currentCourseId!;
  const LABELS = ['Вхід на платформу', 'Отримання прогресу', 'Завантаження відповідей', 'Збереження на комп’ютері'];
  app.syncDot = { state: 'syncing', label: 'Синхронізація…' };
  app.syncing = true;
  showLoader('Синхронізація з платформою', 'Зачекай, будь ласка: оновлюємо твій прогрес із платформою. Під час синхронізації програмою користуватись не можна.', LABELS);
  app.loader.syncMode = true;
  const actionsTimer = setTimeout(() => {
    if (app.loader.open && app.loader.syncMode) app.loader.actionsVisible = true;
  }, 5000);
  const driver = createLoaderDriver(LABELS);
  const off = window.api.onSyncProgress((p) => { if (p && p.courseId === cid) driver.update(p.steps as any); });
  let aborted: 'cancel' | 'offline' | null = null;
  let abortResolve: ((m: 'cancel' | 'offline') => void) | null = null;
  const abortPromise = new Promise<'cancel' | 'offline'>((resolve) => { abortResolve = resolve; });
  activeSyncAbort = (mode) => {
    if (aborted) return;
    aborted = mode;
    abortResolve?.(mode);
    window.api.cancelSync().catch(() => {});
  };
  try {
    const syncP = window.api.syncStudent({ login: app.me!.login, courseId: cid })
      .catch((e: any) => ({ ok: false, human: 'Синхронізація не вдалася.', tech: String(e?.message || e), error: { human: 'Синхронізація не вдалася.', tech: String(e?.message || e) } } as any));
    const r: any = await Promise.race([syncP, abortPromise.then((mode) => ({ ok: false, cancelled: true, aborted: mode }))]);
    if (aborted || r?.cancelled) {
      driver.stop();
      hideLoader();
      app.syncDot = { state: 'hidden', label: '' };
      return { ok: false as const, aborted: aborted || 'cancel' };
    }
    if (r && r.ok) {
      if (r.state?.steps) driver.update(r.state.steps);
      await driver.finish();
      await refreshProgress();
      const prof = await window.api.autoLogin(app.me!.login).catch(() => null);
      if (prof) app.me = prof;
      hideLoader();
      app.syncDot = { state: 'ok', label: 'Синхронізовано' };
      return { ok: true as const };
    }
    const err = r?.error || r || { human: 'Синхронізація не вдалася.' };
    await driver.fail();
    hideLoader();
    app.syncDot = { state: 'error', label: 'Помилка синхронізації' };
    return { ok: false as const, error: err };
  } finally {
    clearTimeout(actionsTimer);
    app.syncing = false;
    activeSyncAbort = null;
    app.loader.actionsVisible = false;
    try { off(); } catch (_) {}
  }
}

export async function runSyncBlocking(): Promise<'ok' | 'offline' | 'cancel'> {
  for (;;) {
    const res = await runSyncOnce();
    if (res.ok) return 'ok';
    if (res.aborted === 'cancel') return 'cancel';
    if (res.aborted === 'offline') {
      app.staleAllowed = true;
      app.syncDot = { state: 'error', label: 'Не синхронізовано' };
      await refreshProgress();
      setView('home');
      return 'offline';
    }
    const err = (res as any).error || {};
    app.syncError = { human: err.human || 'Синхронізація не вдалася.', tech: err.tech || '' };
    const choice = await new Promise<'retry' | 'offline'>((resolve) => { app.syncChoice = resolve; });
    app.syncError = null;
    if (choice === 'retry') continue;
    app.staleAllowed = true;
    await refreshProgress();
    setView('home');
    return 'offline';
  }
}

let taskNavSeq = 0;

export async function openUnit(lesson: Lesson, unit: Unit) {
  const seq = ++taskNavSeq;
  await flushPendingCodeSave();
  if (seq !== taskNavSeq) return;
  const tasks = unit.tasks || [];
  const next = tasks.find(t => (savedFor(app.progress, t.id)?.status || '') !== 'done') || tasks[0];
  if (next) openTask(next, lesson, unit);
}

export function openTask(task: Task, lesson: Lesson, unit: Unit) {
  cancelCodeTimer();
  setDataRef(null);
  if (app.running) { window.api.stopRun(); app.running = false; }
  app.currentTask = task; app.currentLesson = lesson; app.currentUnit = unit;
  app.pythonState = null;
  app.mechType = task.mechanicType || '';
  app.taskMsg = '';
  app.mechKey = (app.mechKey || 0) + 1;
  setView('task');
}

export async function selectTask(task: Task, lesson: Lesson, unit: Unit) {
  const seq = ++taskNavSeq;
  await flushPendingCodeSave();
  if (seq !== taskNavSeq) return;
  openTask(task, lesson, unit);
}

export async function backToHome() {
  taskNavSeq++;
  await flushPendingCodeSave();
  window.api.stopRun(); app.running = false;
  await refreshProgress();
  setView('home');
}

export async function goNextTask() {
  const nxt = answeredNext();
  if (!nxt) { app.taskMsg = 'Це була остання задача курсу.'; return; }
  const seq = ++taskNavSeq;
  await flushPendingCodeSave();
  if (seq !== taskNavSeq) return;
  openTask(nxt.task, nxt.lesson, nxt.unit);
}

export async function logout() {
  await flushPendingCodeSave();
  window.api.stopRun(); app.running = false;
  await window.api.clearSession().catch(() => {});
  app.settingsOpen = false;
  app.me = null; app.progress = null; app.content = null; app.courseMeta = null; app.currentTask = null; app.currentCourseId = null;
  app.syncDot = { state: 'hidden', label: '' };
  app.saveState = 'idle';
  await showCourses();
}

export async function answerCurrent() {
  if (!app.currentTask) return;
  const task = app.currentTask;
  if ((task.mechanicType || app.mechType) === 'PYTHON') { await answerPython(task); return; }
  const data = getDataRef()?.();
  if (!data) return;
  const mechName = task.mechanicType;
  const hasNext = !!answeredNext();
  if (data.grade) {
    if (!data.grade.allCorrect) {
      await flushSave('in_progress', data);
      app.answerModal = { kind: 'wrong', title: 'Відповідь неправильна', text: 'Усе введене лишилося на місці — виправ помилки й натисни «Відповісти» ще раз.' };
      return;
    }
    await flushSave('done', data);
    app.answerModal = { kind: 'correct', title: 'Відповідь правильна', text: 'Так тримати!', canNext: hasNext };
    return;
  }
  if (mechName === 'ESSAY') {
    await flushSave('on_review', data);
    app.answerModal = { kind: 'info', title: 'Відповідь збережено', text: 'Текст збережено і позначено як «на перевірці». Учитель побачить його після синхронізації.' };
    return;
  }
  await flushSave('done', data);
  app.answerModal = { kind: 'correct', title: 'Готово', text: 'Матеріал переглянуто.', canNext: hasNext };
}

async function answerPython(task: Task) {
  const data = getDataRef()?.() || { code: '' };
  const hasNext = !!answeredNext();
  const spec = expectedSpec(task);
  const canAuto = !!(task.result && task.result.resultCheck === 'auto' && spec.applicable);
  if (canAuto) {
    app.taskMsg = 'Перевіряю код…';
    let run: any = null;
    try { run = await window.api.runCode({ code: data.code || '', stdin: runStdinForTask(task), timeoutMs: 5000, taskId: task.id, login: app.me?.login, courseId: app.currentCourseId! }); } catch (_) { run = null; }
    app.taskMsg = '';
    const g = pythonAutoGrade(task, run);
    const cut = (s: any, n: number) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '\n…' : s; };
    if (g.applicable && g.allCorrect) {
      await flushSave('done', data);
      app.answerModal = { kind: 'correct', title: 'Завдання пройдене правильно.', text: 'Ти на правильному шляху! Вивід програми збігається з очікуваним.', canNext: hasNext };
      return;
    }
    if (g.applicable && g.reason === 'mismatch') {
      await flushSave('in_progress', data);
      app.answerModal = { kind: 'wrong', title: 'Неправильний результат', text: 'Очікувалося:\n' + cut(g.expectedDisplay || g.expected, 300) + '\n\nВийшло:\n' + cut(g.got || '(порожньо)', 300) + '\n\nПорівняй вивід у консолі з очікуваним і спробуй ще раз.' };
      return;
    }
    if (g.applicable && g.reason === 'error') {
      await flushSave('in_progress', data);
      app.answerModal = { kind: 'wrong', title: 'Код не запускається', text: 'Помилка:\n' + cut(g.error, 300) + '\n\nВиправ помилку і натисни «Відповісти» ще раз.' };
      return;
    }
    if (g.applicable && g.reason === 'timeout') {
      await flushSave('in_progress', data);
      app.answerModal = { kind: 'wrong', title: 'Програма не завершується', text: 'Схоже на нескінченний цикл. Виправ код і спробуй ще раз.' };
      return;
    }
  }
  if (task.result?.resultCheck === 'auto' && spec.reason === 'image-expected') {
    await flushSave('on_review', data);
    app.answerModal = { kind: 'info', title: 'Код збережено', text: 'Очікуваний результат у цій задачі показано картинкою, тому автоматично порівняти вивід неможливо. Код збережено і позначено як «на перевірці» — учитель перевірить його пізніше.' };
    return;
  }
  if (task.result?.resultCheck === 'auto' && spec.reason === 'no-expected') {
    await flushSave('on_review', data);
    app.answerModal = { kind: 'info', title: 'Код збережено', text: 'У цій задачі немає текстового очікуваного результату для автоперевірки. Код збережено і позначено як «на перевірці» — учитель перевірить його пізніше.' };
    return;
  }
  await flushSave('on_review', data);
  app.answerModal = { kind: 'info', title: 'Код збережено', text: 'Позначено як «на перевірці». Учитель перевірить код на наступному уроці або після синхронізації.' };
}

export function missingMessages(): string[] {
  if (!app.currentTask) return [];
  if (!mech.collect) return ['Задача ще не готова до відповіді.'];
  try { return mech.missing ? mech.missing() : []; } catch (_) { return []; }
}

export async function importCourse() {
  app.coursesMsg = '';
  const LABELS = ['Перевірка архіву', 'Розпакування матеріалів', 'Збереження курсу'];
  const driver = createLoaderDriver(LABELS);
  const off = window.api.onImportProgress((p) => {
    const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
    app.loader.note = p.step || '';
    driver.update([{ state: pct < 5 ? 'active' : 'done' }, { state: pct < 5 ? 'pending' : pct < 94 ? 'active' : 'done' }, { state: pct >= 94 ? 'active' : 'pending' }]);
  });
  showLoader('Імпорт курсу', 'Розпаковуємо архів курсу та матеріали. Зачекай, будь ласка…', LABELS);
  try {
    const meta = await window.api.importCourse();
    if (!meta) { driver.stop(); hideLoader(); return; }
    app.loader.note = '';
    driver.update(LABELS.map(() => ({ state: 'done' })));
    await driver.finish();
    hideLoader();
    await loadCourses();
  } catch (err: any) {
    driver.stop(); hideLoader();
    app.coursesMsg = 'Не вдалося імпортувати курс: ' + String(err?.message || err);
  } finally { try { off(); } catch (_) {} }
}

export async function deleteCourse(c: CourseMeta) {
  const r = await window.api.deleteCourse(c.courseId);
  if (!r || !r.ok) app.coursesMsg = 'Не вдалося видалити: ' + ((r && r.error) || '');
  await loadCourses();
}

export async function handleAnswerClick() {
  if (!app.currentTask) return;
  const miss = missingMessages();
  if (miss.length) { app.needModal = miss; return; }
  await answerCurrent();
}
export function answerModalClose() {
  const m = app.answerModal;
  app.answerModal = null;
  if (m && m.kind === 'correct' && m.canNext) goNextTask();
}
