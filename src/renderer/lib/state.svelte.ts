import type {
  CourseContent, CourseMeta, Lesson, Profile, ProgressDoc, SavedTask, SyncStep, Task, Unit, UpdateState, View,
} from './types';

export type ViewName = View;

export interface LoaderState {
  open: boolean; title: string; subtitle: string; percent: number;
  steps: SyncStep[]; note: string; syncMode: boolean; actionsVisible: boolean;
}

export const app = $state({
  view: 'courses' as 'courses' | 'auth' | 'home' | 'task',
  courses: [] as CourseMeta[],
  courseMeta: null as CourseMeta | null,
  content: null as CourseContent | null,
  progress: null as ProgressDoc | null,
  profiles: [] as Profile[],
  me: null as Profile | null,
  currentCourseId: null as number | null,
  currentLesson: null as Lesson | null,
  currentUnit: null as Unit | null,
  currentTask: null as Task | null,
  staleAllowed: false,
  syncing: false,
  syncDot: { state: 'hidden' as 'ok' | 'syncing' | 'error' | 'hidden', label: '' },
  loader: { open: false, title: '', subtitle: '', percent: 0, steps: [], note: '', syncMode: false, actionsVisible: false } as LoaderState,
  syncError: null as { human?: string; tech?: string } | null,
  syncChoice: null as null | ((c: 'retry' | 'offline') => void),
  answerModal: null as null | { kind: 'correct' | 'wrong' | 'info'; title: string; text: string; canNext?: boolean },
  needModal: null as null | string[],
  resetModal: false,
  imageModal: '',
  settingsOpen: false,
  settingsMsg: { text: '', kind: '' as '' | 'ok' | 'err' },
  coursesMsg: '',
  authMsg: '',
  homeMsg: '',
  taskMsg: '',
  saveState: 'idle' as 'idle' | 'saving' | 'flash' | 'fade' | 'error',
  saveError: '',
  // 'boot' — до першої відповіді main-процесу про стан оновлення: головний UI не рендериться, показується сплеш.
  update: { phase: 'boot' } as UpdateState,
  // Стартова діагностика (курси/профілі/цілісність) — рахується в main паралельно
  // зі сплешем і оновленням; UI показує її статус на сплеші.
  startup: { ready: false, coursesChecked: 0, coursesBroken: [] as { courseId: string; problem: string }[], coursesHealed: 0, profilesChecked: 0, profilesBroken: [] as { login: string; problem: string }[] },
  projectFiles: [] as { name: string; size: number }[],
  running: false,
  pendingCourse: null as CourseMeta | null,
  loginInput: '',
  passwordInput: '',
  mechKey: 0,
  mechType: '' as string,
  pythonState: null as null | { code: string; checked: string[] },
  projectOpen: false,
  projectWidth: 220,
  taskPanelCollapsed: false,
  taskPanelWidth: 348,
  runCode: '',
  runChecked: [] as string[],
  resetCodeRequest: 0,
});

export function answeredNext() {
  const order: { lesson: Lesson; unit: Unit; task: Task }[] = [];
  if (!app.content) return null;
  for (const l of app.content.lessons || []) for (const u of l.units || []) for (const t of u.tasks || []) order.push({ lesson: l, unit: u, task: t });
  const i = order.findIndex(x => app.currentTask && x.task.id === app.currentTask.id);
  return i >= 0 ? order[i + 1] || null : null;
}
