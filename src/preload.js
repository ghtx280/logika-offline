'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  // курси
  listCourses: () => ipcRenderer.invoke('courses:list'),
  importCourse: () => ipcRenderer.invoke('courses:importDialog'),
  deleteCourse: (courseId) => ipcRenderer.invoke('courses:delete', { courseId }),
  getCourse: (courseId) => ipcRenderer.invoke('courses:get', { courseId }),
  assetDataUrl: (courseId, rel) => ipcRenderer.invoke('asset:dataUrl', { courseId, rel }),
  openMaterial: (courseId, rel) => ipcRenderer.invoke('materials:open', { courseId, rel }),
  openMaterialsFolder: (courseId) => ipcRenderer.invoke('materials:openFolder', { courseId }),
  essayFileSave: (a) => ipcRenderer.invoke('essayFile:save', a),
  essayFileRead: (a) => ipcRenderer.invoke('essayFile:read', a),
  essayFileDelete: (a) => ipcRenderer.invoke('essayFile:delete', a),
  onImportProgress: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('courses:importProgress', l); return () => ipcRenderer.removeListener('courses:importProgress', l); },
  // профілі / сесія
  listProfiles: () => ipcRenderer.invoke('profiles:list'),
  createProfile: (a) => ipcRenderer.invoke('profile:create', a),
  login: (a) => ipcRenderer.invoke('profile:login', a),
  autoLogin: (login) => ipcRenderer.invoke('profile:autoLogin', login),
  getSession: () => ipcRenderer.invoke('session:get'),
  clearSession: () => ipcRenderer.invoke('session:clear'),
  // прогрес (окремо на курс)
  getProgress: (login, courseId) => ipcRenderer.invoke('progress:get', { login, courseId }),
  saveTask: (a) => ipcRenderer.invoke('progress:saveTask', a),
  importProgress: (login, courseId) => ipcRenderer.invoke('progress:importDialog', { login, courseId }),
  exportProgress: (login, courseId) => ipcRenderer.invoke('progress:exportDialog', { login, courseId }),
  // синхронізація
  syncStudent: (a) => ipcRenderer.invoke('sync:student', a),
  cancelSync: () => ipcRenderer.invoke('sync:cancel'),
  getSyncState: (login, courseId) => ipcRenderer.invoke('sync:state', { login, courseId }),
  onSyncProgress: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('sync:progress', l); return () => ipcRenderer.removeListener('sync:progress', l); },
  // виконання коду
  startRun: (a) => ipcRenderer.invoke('runner:start', a),
  writeStdin: (line) => ipcRenderer.invoke('runner:stdin', { line }),
  stopRun: () => ipcRenderer.invoke('runner:stop'),
  runCode: (a) => ipcRenderer.invoke('runner:run', a),
  onRunOutput: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('runner:output', l); return () => ipcRenderer.removeListener('runner:output', l); },
  // файли проєкту
  projectList: (a) => ipcRenderer.invoke('project:list', a),
  projectAddDialog: (a) => ipcRenderer.invoke('project:addDialog', a),
  projectRemove: (a) => ipcRenderer.invoke('project:remove', a),
  projectAddData: (a) => ipcRenderer.invoke('project:addData', a),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  openLogs: () => ipcRenderer.invoke('logs:open'),
  logWrite: (level, msg) => ipcRenderer.invoke('log:write', { level, msg }),
  // стартова діагностика (паралельно зі сплешем)
  getStartupState: () => ipcRenderer.invoke('startup:state'),
  onStartupState: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('startup:state', l); return () => ipcRenderer.removeListener('startup:state', l); },
  refreshCourses: () => ipcRenderer.invoke('startup:refreshCourses'),
  // оновлення / вихід
  getUpdateState: () => ipcRenderer.invoke('update:state'),
  postponeUpdate: () => ipcRenderer.invoke('update:postpone'),
  retryUpdate: () => ipcRenderer.invoke('update:retry'),
  onUpdateState: (cb) => { const l = (_e, p) => cb(p); ipcRenderer.on('update:state', l); return () => ipcRenderer.removeListener('update:state', l); },
  onBeforeQuit: (cb) => { const l = () => cb(); ipcRenderer.on('app:before-quit', l); return () => ipcRenderer.removeListener('app:before-quit', l); },
  quitReady: () => ipcRenderer.invoke('app:quitReady'),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
});
