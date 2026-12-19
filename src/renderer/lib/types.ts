export interface CourseMeta {
  format: string; schema?: number; courseId: number; courseName: string;
  version?: string | null; lessons?: number; tasks?: number; importedAt?: string; zipName?: string;
}
export interface Task {
  id: number; name?: string; title?: string; type?: string; mechanicType: string;
  description?: string; descriptionHtml?: string;
  result?: { resultType?: string; resultCheck?: string; resultScore?: string; codeTemplate?: string };
  subTaskList?: SubTask[];
  questionList?: Question[];
  contentExtra?: any;
  taskFiles?: { src: string; name: string }[];
  materials?: { name?: string; localPath?: string; link?: string }[];
}
export interface SubTask { id: string; title?: string; description?: string; isBonus?: boolean }
export interface Question { title?: string; answerList?: Answer[]; answerType?: string; mediaDto?: MediaDto }
export interface Answer { id: string; text?: string; isCorrect?: boolean; mediaDto?: MediaDto }
export interface MediaDto { id?: number; localPath?: string; url?: string }
export interface EssayAttachment { name: string; rel: string; size?: number; mime?: string }
export interface Unit { id: number | string; name?: string; tasks: Task[] }
export interface Lesson { id: number; name: string; moduleId: number; moduleName?: string; materials?: any[]; units: Unit[] }
export interface CourseContent { format: string; schema?: number; courseId: number; courseName: string; lessons: Lesson[] }
export interface Profile { login: string; fullName?: string | null; studentId?: number | null; groupId?: number | null }
export interface SavedTask { taskId: number; status?: string; code?: string | null; answers?: any; updatedAt?: string }
export interface ProgressDoc { format: string; schema?: number; courseId?: number; student?: any; tasks: SavedTask[] }
export interface ImportProgressEvent { step?: string; percent?: number }
export interface SyncStep { id?: string; label: string; state: 'pending' | 'active' | 'done' | 'error' }
export interface SyncProgressEvent { login?: string; courseId: number; steps?: SyncStep[]; percent?: number }
export interface SyncResult { ok: boolean; cancelled?: boolean; human?: string; tech?: string; kind?: string; error?: { human?: string; tech?: string; kind?: string }; summary?: any; state?: any }
export interface RunOutputEvent { type: 'stdout' | 'stderr' | 'exit'; text?: string; code?: number | null }
export interface RunResult { code: number; stdout: string; stderr: string; timedOut?: boolean }
export interface UpdateState { phase: string; version?: string; latest?: string; percent?: number; error?: string; stage?: string; log?: string }
export interface StartupState { ready: boolean; courses?: CourseMeta[]; profiles?: Profile[]; coursesChecked?: number; coursesBroken?: { courseId: string; problem: string }[]; coursesHealed?: number; profilesChecked?: number; profilesBroken?: { login: string; problem: string }[] }

export interface Api {
  listCourses(): Promise<CourseMeta[]>;
  importCourse(): Promise<CourseMeta | null>;
  deleteCourse(courseId: number | string): Promise<{ ok: boolean; error?: string }>;
  getCourse(courseId: number | string): Promise<{ meta: CourseMeta; course: CourseContent } | null>;
  assetDataUrl(courseId: number | string, rel: string): Promise<string | null>;
  openMaterial(courseId: number | string, rel: string): Promise<boolean>;
  essayFileSave(a: { login: string; courseId: number | string; taskId: number; name: string; base64: string }): Promise<{ ok: boolean; attachment?: EssayAttachment; error?: string }>;
  essayFileRead(a: { login: string; rel: string }): Promise<string | null>;
  essayFileDelete(a: { login: string; rel: string }): Promise<boolean>;
  onImportProgress(cb: (p: ImportProgressEvent) => void): () => void;

  listProfiles(): Promise<Profile[]>;
  createProfile(a: { login: string; password: string }): Promise<Profile>;
  login(a: { login: string; password: string }): Promise<Profile>;
  autoLogin(login: string): Promise<Profile>;
  getSession(): Promise<{ login: string; courseId?: number | null } | null>;
  clearSession(): Promise<boolean>;

  getProgress(login: string, courseId: number | string): Promise<ProgressDoc | null>;
  saveTask(a: { login: string; courseId: number | string; task: Partial<SavedTask> & { taskId: number } }): Promise<boolean>;
  importProgress(login: string, courseId: number | string): Promise<any>;
  exportProgress(login: string, courseId: number | string): Promise<string | null>;

  syncStudent(a: { login: string; courseId: number | string }): Promise<SyncResult>;
  cancelSync(): Promise<boolean>;
  getSyncState(login: string, courseId: number | string): Promise<any | null>;
  onSyncProgress(cb: (p: SyncProgressEvent) => void): () => void;

  startRun(a: { code: string; taskId?: number; login?: string; courseId: number | string }): Promise<{ started: boolean }>;
  writeStdin(line: string): Promise<boolean>;
  stopRun(): Promise<boolean>;
  runCode(a: { code: string; stdin?: string; timeoutMs?: number; taskId?: number; login?: string; courseId: number | string }): Promise<RunResult>;
  onRunOutput(cb: (ev: RunOutputEvent) => void): () => void;

  projectList(a: { login: string }): Promise<{ name: string; size: number }[]>;
  projectAddDialog(a: { login: string }): Promise<string[]>;
  projectRemove(a: { login: string; name: string }): Promise<boolean>;
  projectAddData(a: { login: string; name: string; base64: string }): Promise<string[]>;
  openExternal(url: string): Promise<boolean>;
  openLogs(): Promise<boolean>;
  logWrite(level: string, msg: string): Promise<boolean>;

  getStartupState(): Promise<StartupState>;
  onStartupState(cb: (s: StartupState) => void): () => void;
  refreshCourses(): Promise<CourseMeta[]>;

  getUpdateState(): Promise<UpdateState>;
  postponeUpdate(): Promise<boolean>;
  retryUpdate(): Promise<boolean>;
  onUpdateState(cb: (s: UpdateState) => void): () => void;
  onBeforeQuit(cb: () => void): () => void;
  quitReady(): Promise<boolean>;
  getAppInfo(): Promise<{ version: string; packaged: boolean; platform: string; userData: string }>;
}

declare global {
  interface Window { api: Api }
}
export {};
export type View = 'courses'|'auth'|'home'|'task';
