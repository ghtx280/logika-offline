import type { CourseContent, Lesson, ProgressDoc, SavedTask, Task, Unit } from './types';

export function stripHtml(s?: string): string {
  const d = document.createElement('div'); d.innerHTML = s || '';
  d.querySelectorAll('br').forEach(el => el.replaceWith('\n'));
  d.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,tr').forEach(el => el.appendChild(document.createTextNode('\n')));
  return d.textContent.replace(/\n{3,}/g, '\n\n').trim();
}
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}
export function savedFor(progress: ProgressDoc | null, taskId: number): SavedTask | null {
  return ((progress && progress.tasks) || []).find(t => t.taskId === taskId) || null;
}
export function lessonTasks(lesson: Lesson): { unit: Unit; task: Task }[] {
  const out: { unit: Unit; task: Task }[] = [];
  for (const u of lesson.units || []) for (const t of u.tasks || []) out.push({ unit: u, task: t });
  return out;
}
export function lessonProgress(progress: ProgressDoc | null, lesson: Lesson) {
  const ts = lessonTasks(lesson); let done = 0, started = false;
  for (const { task } of ts) { const s = savedFor(progress, task.id); if (s) started = true; if (s && s.status === 'done') done++; }
  return { done, total: ts.length, pct: ts.length ? Math.round(done * 100 / ts.length) : 0, started };
}
export function unitProgress(progress: ProgressDoc | null, unit: Unit) {
  const ts = unit.tasks || []; let done = 0, submitted = 0;
  for (const t of ts) { const s = savedFor(progress, t.id); if (s && s.status === 'done') done++; if (s && (s.status === 'done' || s.status === 'on_review')) submitted++; }
  return { done, total: ts.length, complete: ts.length > 0 && done === ts.length, submitted: ts.length > 0 && submitted === ts.length };
}
export function flatOrder(content: CourseContent | null): { lesson: Lesson; unit: Unit; task: Task }[] {
  const out: { lesson: Lesson; unit: Unit; task: Task }[] = [];
  for (const l of (content && content.lessons) || []) for (const e of lessonTasks(l)) out.push({ lesson: l, unit: e.unit, task: e.task });
  return out;
}
export function unitIcon(name: string): string {
  const n = (name || '').toLowerCase();
  if (n.includes('довідник')) return 'ti-book';
  if (n.includes('домаш')) return 'ti-home';
  if (n.includes('повтор')) return 'ti-refresh';
  if (n.includes('презента')) return 'ti-presentation';
  if (n.includes('проєкт') || n.includes('проект')) return 'ti-rocket';
  if (n.includes('тест')) return 'ti-clipboard-check';
  return 'ti-code';
}
export function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }
export function debounce(fn: () => void, ms: number) {
  let t: any = null;
  return { call() { clearTimeout(t); t = setTimeout(fn, ms); }, cancel() { clearTimeout(t); t = null; } };
}
