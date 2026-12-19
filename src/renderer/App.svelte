<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from './lib/state.svelte';
  import * as flow from './lib/flow';
  import { handleAnswerClick } from './lib/flow';
  import { missingMessages } from './lib/flow';
    import { flushSave, flushPendingCodeSave, setDataRef } from './lib/save.svelte';
    import { flatOrder, unitProgress, lessonProgress, unitIcon, stripHtml } from './lib/helpers';
  import CoursesView from './components/CoursesView.svelte';
  import AuthView from './components/AuthView.svelte';
  import HomeView from './components/HomeView.svelte';
  import TaskView from './components/TaskView.svelte';
  import AnswerModal from './components/AnswerModal.svelte';
  import NeedModal from './components/NeedModal.svelte';
  import ResetModal from './components/ResetModal.svelte';
  import ImageModal from './components/ImageModal.svelte';
  import SettingsModal from './components/SettingsModal.svelte';
  import LoaderOverlay from './components/LoaderOverlay.svelte';
  import SyncErrorModal from './components/SyncErrorModal.svelte';
  import UpdateOverlay from './components/UpdateOverlay.svelte';
  import ProfileMenu from './components/ProfileMenu.svelte';
  import Floppy from './components/ui/Floppy.svelte';

  onMount(() => {
    // Все стартове — паралельно: оновлення (мережа), діагностика курсів/профілів
    // (main, диск) і завантаження списку курсів/профілів. Сплеш тримається до
    // першої відповіді update:state; дані курсів/профілів підтягуються під ним
    // і до моменту появи UI вже готові.
    flow.loadCourses();
    let disposed = false;
    const applyUpdate = (st: any) => {
      if (disposed) return;
      if (!st) { app.update = { phase: 'idle' }; return; }
      // Проміжні progress-події від main можуть не містити log — не затираємо
      // попередню лог-лінію, поки не прийде нова.
      app.update = { ...(app.update || {}), ...st, log: st.log || app.update?.log || '' };
    };
    const offUpdate = window.api.onUpdateState(applyUpdate);
    window.api.getUpdateState().then((st) => { if (st && st.phase) applyUpdate(st); }).catch(() => { if (!disposed) app.update = { phase: 'idle' }; });

    const applyStartup = (st: any) => {
      if (disposed || !st) return;
      app.startup = {
        ready: !!st.ready,
        coursesChecked: st.coursesChecked || 0,
        coursesBroken: Array.isArray(st.coursesBroken) ? st.coursesBroken : [],
        coursesHealed: st.coursesHealed || 0,
        profilesChecked: st.profilesChecked || 0,
        profilesBroken: Array.isArray(st.profilesBroken) ? st.profilesBroken : [],
      };
      // Дані, пораховані в main, одразу кладемо у стан UI — під сплешем, без очікування.
      if (Array.isArray(st.courses) && st.courses.length) app.courses = st.courses;
      if (Array.isArray(st.profiles) && st.profiles.length) app.profiles = st.profiles;
    };
    const offStartup = window.api.onStartupState?.(applyStartup);
    window.api.getStartupState?.().then((st) => { if (st && st.ready) applyStartup(st); }).catch(() => {});

    // Запобіжник: якщо main з якоїсь причини не надіслав стан (вікно перезавантажилось,
    // IPC загубився), сплеш не висить вічно — відкриваємо застосунок.
    const bootFallback = setTimeout(() => {
      if (!disposed && (app.update.phase === 'boot' || app.update.phase === 'checking')) {
        window.api.logWrite?.('warn', 'update:state не прийшов за 12 с — відкриваємо застосунок').catch(() => {});
        app.update = { ...app.update, phase: 'idle' };
      }
    }, 12000);
    const offQuit = window.api.onBeforeQuit(async () => {
      try { await flushPendingCodeSave(); } catch (_) {}
      try { await window.api.stopRun(); } catch (_) {}
      try { await window.api.quitReady(); } catch (_) {}
    });
    return () => { disposed = true; clearTimeout(bootFallback); offUpdate?.(); offStartup?.(); offQuit?.(); };
  });

  function isTypingTarget(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null;
    if (!el || typeof el.closest !== 'function') return false;
    if (el.isContentEditable) return true;
    if (el.closest('textarea, select, [contenteditable="true"], .cm-editor')) return true;
    const inp = el.closest('input') as HTMLInputElement | null;
    if (!inp) return false;
    const type = String(inp.type || 'text').toLowerCase();
    return !['radio', 'checkbox', 'button', 'submit', 'reset', 'file', 'range', 'color'].includes(type);
  }
  function onKey(e: KeyboardEvent) {
    // Під час сплешу/оновлення клавіатурні шорткати головного UI не діють.
    if (booting) return;
    if (e.key === 'Escape') {
      app.answerModal = null; app.needModal = null; app.resetModal = false; app.imageModal = ''; app.settingsOpen = false;
      return;
    }
    if (app.view !== 'task' || !app.currentTask || !app.currentLesson || !app.currentUnit) return;
    if (e.repeat) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (app.answerModal || app.needModal || app.resetModal || app.settingsOpen || app.imageModal || app.loader.open || app.syncError) return;
    if (isTypingTarget(e.target)) return;
    const tasks = app.currentUnit.tasks || [];
    if (!tasks.length) return;
    if (e.key === '-' || e.key === '_' || e.key === '=' || e.key === '+') {
      const i = tasks.findIndex(t => t.id === app.currentTask!.id);
      const next = (e.key === '=' || e.key === '+') ? i + 1 : i - 1;
      if (next >= 0 && next < tasks.length) {
        e.preventDefault();
        if (tasks[next].id !== app.currentTask.id) flow.selectTask(tasks[next], app.currentLesson!, app.currentUnit!);
      }
      return;
    }
    if (/^[0-9]$/.test(e.key)) {
      const idx = e.key === '0' ? 9 : Number(e.key) - 1;
      if (idx < tasks.length) {
        e.preventDefault();
        if (tasks[idx].id !== app.currentTask.id) flow.selectTask(tasks[idx], app.currentLesson!, app.currentUnit!);
      }
    }
  }
  // Головний UI гейтиться сплешем, поки триває стартовий аналіз (boot/checking/
  // downloading/installing). error показуємо поверх UI лише як модалку (помилка
  // завантаження під час роботи), але не як блокуючий старт.
  const booting = $derived(
    app.update.phase === 'boot' || app.update.phase === 'checking'
    || app.update.phase === 'downloading' || app.update.phase === 'installing'
  );
  const isTask = $derived(app.view === 'task');
  const showChrome = $derived(app.view === 'home' || app.view === 'task');
  const dotState = $derived(app.syncDot.state);
  const updateStatus = $derived(
    app.update.phase === 'checking' ? 'перевірка оновлень…'
    : app.update.phase === 'downloading' ? `завантаження оновлення ${Math.round(app.update.percent || 0)}%`
    : app.update.phase === 'installing' ? 'встановлення оновлення…'
    : app.update.phase === 'error' ? 'не вдалося перевірити оновлення'
    : ''
  );
</script>
<svelte:window onkeydown={onKey} />
{#if booting}
  <UpdateOverlay />
{:else}
<div class="flex h-screen flex-col overflow-hidden bg-[linear-gradient(180deg,#f6f2fd_0%,#efe9fa_100%)] font-sans text-[#241536] antialiased" inert={app.update.phase === 'error' ? true : undefined}>
  <header class="sticky top-0 z-[80] flex h-[54px] shrink-0 items-center justify-between border-b border-[#e7ddf7] bg-white/90 px-5 backdrop-blur">
    {#if !isTask}
      <div class="flex w-full items-center justify-between gap-3">
        <div class="flex items-center gap-2.5 text-[19px] font-extrabold text-[#3b1470]">
          <span class="flex h-[34px] w-[34px] items-center justify-center rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#5b21b6] text-[19px] font-extrabold text-white shadow-[0_4px_12px_rgba(109,40,217,0.35)]">L</span>
          <span>Logika <span class="font-semibold text-[#9b6dd6]">Offline</span></span>
          {#if showChrome}<span class="pulse-dot ml-1 {dotState === 'syncing' ? 'syncing' : dotState === 'error' ? 'error' : ''}"></span>{/if}
          {#if showChrome && app.syncDot.label && app.syncDot.state !== 'hidden'}<span class="text-[11px] font-semibold {app.syncDot.state === 'error' ? 'text-[#b3261e]' : 'text-[#7a6a94]'}">{app.syncDot.label}</span>{/if}
          {#if app.update.phase !== 'idle'}
            <span class="ml-2 inline-flex items-center gap-1.5 rounded-full bg-[#ede4ff] px-2.5 py-1 text-[11px] font-bold text-[#5b21b6]"><span class="spinner sm"></span>{app.update.phase === 'checking' ? 'Перевірка оновлень…' : app.update.phase === 'error' ? 'Помилка оновлення' : 'Оновлення ' + (app.update.latest || '')}</span>
          {/if}
        </div>
        <div class="relative flex items-center gap-2.5">
          {#if app.me && app.saveState !== 'idle'}
            <div class="absolute right-full top-1/2 mr-2.5 flex -translate-y-1/2 items-center gap-2 whitespace-nowrap">
              {#if app.saveState === 'error'}
                {#if app.saveError}<span class="text-[12px] font-semibold text-[#b3261e]">{app.saveError}</span>{/if}
              {/if}
              <Floppy state={app.saveState} />
            </div>
          {/if}
          {#if app.me && app.view !== 'auth'}
            <ProfileMenu />
          {/if}
        </div>
      </div>
    {:else}
      <div class="flex w-full items-center gap-3">
        <button type="button" class="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white text-[#3d1a73] hover:bg-violet-50" title="До курсу" onclick={flow.backToHome}><i class="ti ti-home"></i></button>
        <select class="h-10 w-[230px] shrink-0 rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 pr-9 font-[inherit] text-[#241536] outline-none focus:border-[#b794e8]" value={String(app.currentUnit?.id ?? '')}
          onchange={(e) => { const u = (app.currentLesson?.units || []).find(x => String(x.id) === e.currentTarget.value); if (u && (u.tasks || [])[0]) flow.selectTask(u.tasks[0], app.currentLesson!, u); else e.currentTarget.value = String(app.currentUnit?.id ?? ''); }}>
          {#each app.currentLesson?.units || [] as u}<option value={String(u.id)}>{u.name || ''}</option>{/each}
        </select>
        <div class="mx-auto flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2">
          {#each app.currentUnit?.tasks || [] as t, i (t.id)}
            {@const st = (app.progress?.tasks || []).find(x => x.taskId === t.id)}
            {@const isAch = t.mechanicType === 'ACHIEVEMENT'}
            {@const active = app.currentTask?.id === t.id}
            {@const cls = (st?.status === 'done' ? 'bg-[#22c55e]' : st?.status === 'on_review' ? 'bg-[#f59e0b]' : st?.status === 'failed' ? 'bg-[#b794e8]' : (active ? 'bg-[#6d28d9]' : 'bg-[#c4b5fd]')) + ' text-white' + (active ? ' shadow-[0_0_0_2px_#fff,0_0_0_4px_#6d28d9]' : '')}
            <button type="button" class="step flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full p-0 text-[13px] font-extrabold {cls}" title={t.name || ''}
              onclick={() => flow.selectTask(t, app.currentLesson!, app.currentUnit!)}>{isAch ? '★' : i + 1}</button>
          {/each}
        </div>
        <div class="relative flex shrink-0 items-center">
          {#if app.saveState !== 'idle'}
            <div class="absolute right-full top-1/2 mr-2.5 flex -translate-y-1/2 items-center gap-2 whitespace-nowrap">
              {#if app.saveState === 'error'}
                <span class="text-[12px] font-semibold text-[#b3261e]">{app.saveError}</span>
              {/if}
              <Floppy state={app.saveState} />
            </div>
          {/if}
          <button type="button" class="inline-flex h-10 shrink-0 cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-5 font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={handleAnswerClick}>Відповісти</button>
        </div>
      </div>
    {/if}
  </header>

  <div id="mainWrap" class="mx-auto flex min-h-0 w-full flex-1 flex-col px-6 pb-3.5 pt-4 {isTask ? 'mainWrap-wide' : 'max-w-[1300px]'}">
    {#if app.view === 'courses'}<CoursesView />{/if}
    {#if app.view === 'auth'}<AuthView />{/if}
    {#if app.view === 'home' && app.content}<HomeView />{/if}
    {#if app.view === 'task' && app.currentTask}{#key app.mechKey}<TaskView />{/key}{/if}
  </div>

  <footer class="flex shrink-0 items-center justify-center gap-2 px-4 pb-1.5 pt-0.5 text-[10px] leading-none text-[#9a8bb8]">
    <span>Logika Offline · збірка {app.update.version || '…'}</span>
    {#if updateStatus}<span class="{app.update.phase === 'error' ? 'font-semibold text-[#b3261e]' : ''}">• {updateStatus}</span>{/if}
  </footer>

  <AnswerModal />
  <NeedModal />
  <ResetModal />
  <ImageModal />
  <SettingsModal />
  <LoaderOverlay />
  <SyncErrorModal />
  {#if app.update.phase === 'error'}<UpdateOverlay />{/if}
</div>
{/if}

