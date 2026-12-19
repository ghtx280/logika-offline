<script lang="ts">
  import type { Task } from '../../lib/types';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { scheduleCodeSave, setDataRef } from '../../lib/save.svelte';
  import { onMount, onDestroy, untrack } from 'svelte';
  import CodeEditor from '../CodeEditor.svelte';
  import { app } from '../../lib/state.svelte';
  import { stripHtml } from '../../lib/helpers';

  let { task, saved, courseId, login }: { task: Task; saved: any; courseId: number; login: string } = $props();
  let code = $state(saved?.code != null ? saved.code : ((task.result?.codeTemplate) || ''));
  // Єдине джерело істини для підзадач — app.pythonState (його читає й перемикає TaskView).
  const initialChecked: string[] = [...(((saved?.answers && saved.answers.checkedSubTaskIds) || []))];
  app.pythonState = { code, checked: initialChecked };
  let editor = $state<any>(null);
  let wrapOn = $state(false);
  let editorHasHScroll = $state(false);
  let running = $state(false);
  let output = $state('');
  let stdinVal = $state('');
  let pySplitEl: HTMLDivElement | undefined = $state();
  let projectEl: HTMLElement | undefined = $state();
  let projectResize: { startW: number; left: number; maxW: number } | null = null;
  const PROJECT_MIN = 120;
  function projectResizeDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = pySplitEl?.getBoundingClientRect();
    if (!r) return;
    projectResize = { startW: app.projectWidth, left: r.left, maxW: Math.max(180, Math.min(480, r.width - 260)) };
  }
  // Рахуємо від позиції курсора відносно лівого краю — згорнуту панель можна витягнути назад.
  function projectResizeMove(e: PointerEvent) {
    if (!projectResize) return;
    const raw = e.clientX - projectResize.left - 6;
    if (app.projectOpen) {
      if (raw < PROJECT_MIN) { app.projectOpen = false; app.projectWidth = projectResize.startW; return; }
      app.projectWidth = Math.min(projectResize.maxW, Math.max(PROJECT_MIN, raw));
    } else if (raw >= PROJECT_MIN) {
      app.projectOpen = true;
      app.projectWidth = Math.min(projectResize.maxW, raw);
    }
  }
  function projectResizeUp() { projectResize = null; }
  let projectFiles = $state<{ name: string; size: number }[]>([]);

  function collect() { return { code, answers: { checkedSubTaskIds: [...(app.pythonState?.checked || [])] } }; }
  function missing() {
    const miss: string[] = [];
    const subs = task.subTaskList || [];
    const required = subs.filter(s => !s.isBonus);
    const checked = app.pythonState?.checked || [];
    const notDone = required.filter(s => !checked.includes(s.id)).length;
    if (!String(code || '').trim()) miss.push('Спочатку напиши код у редакторі.');
    if (required.length && notDone) miss.push('Познач виконаними підзадачі праворуч — залишилось ' + notDone + ' із ' + required.length + '.');
    return miss;
  }
  onMount(() => { registerMech(collect, missing); setDataRef(collect); loadProjects(); });
  onDestroy(() => { unregisterMech(); setDataRef(null); });

  async function loadProjects() {
    projectFiles = await window.api.projectList({ login }).catch(() => []);
  }
  async function addProject() { await window.api.projectAddDialog({ login }).catch(() => []); loadProjects(); }
  async function removeProject(name: string) { await window.api.projectRemove({ login, name }).catch(() => false); loadProjects(); }
  // Фіксуємо поточне значення на монтуванні: скидання в іншій задачі не має скидати код цієї.
  let resetReq = untrack(() => app.resetCodeRequest);
  $effect(() => { if (app.resetCodeRequest !== resetReq) { resetReq = app.resetCodeRequest; code = (task.result?.codeTemplate) || ''; if (app.pythonState) app.pythonState.code = code; scheduleCodeSave(); } });
  async function copyCode() { try { await navigator.clipboard.writeText(code); } catch (_) {} }

  let offRun: (() => void) | null = null;
  onMount(() => {
    offRun = window.api.onRunOutput((ev) => {
      if (!ev) return;
      if (ev.type === 'exit') { if (ev.code != null && ev.code !== 0) output += '\n[програма завершилася з кодом ' + ev.code + ']\n'; running = false; }
      else output += ev.text || '';
      app.running = running;
    });
  });
  onDestroy(() => { offRun?.(); });
  async function runToggle() {
    if (running) { window.api.stopRun(); return; }
    output = '';
    running = true; app.running = true;
    await window.api.startRun({ code, taskId: task.id, login, courseId }).catch((e) => { output += '\n[помилка запуску: ' + (e?.message || e) + ']\n'; running = false; app.running = false; });
  }
  function sendStdin(e: SubmitEvent) {
    e.preventDefault();
    output += stdinVal + '\n';
    window.api.writeStdin(stdinVal);
    stdinVal = '';
  }
  let rzDrag: { y: number; h: number } | null = null;
  let pyBoxEl: HTMLDivElement | undefined = $state();
  function rzDown(e: PointerEvent) { (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); rzDrag = { y: e.clientY, h: pyBoxEl?.getBoundingClientRect().height || 300 }; }
  function rzMove(e: PointerEvent) { if (!rzDrag || !pyBoxEl) return; const maxH = Math.max(170, (pyBoxEl.parentElement?.clientHeight || 400) - 190); const nh = Math.max(150, Math.min(maxH, rzDrag.h + (e.clientY - rzDrag.y))); pyBoxEl.style.flexBasis = nh + 'px'; }
  function rzUp() { rzDrag = null; }
</script>
<div bind:this={pySplitEl} class="flex min-h-0 flex-1">
  <aside bind:this={projectEl} class="flex shrink-0 flex-col overflow-hidden rounded-[14px] border border-[#34344a] bg-[#22222c] shadow-[0_8px_24px_rgba(30,10,60,0.18)]" style="width: {app.projectOpen ? app.projectWidth + 'px' : '50px'}; max-width: {app.projectOpen ? 'calc(100% - 240px)' : 'none'}">
    <div class="flex items-center justify-between px-2 py-2" style="justify-content: {app.projectOpen ? 'space-between' : 'center'}">
      {#if app.projectOpen}<span class="flex items-center gap-2 text-[13px] font-bold text-[#cfc6dd]"><i class="ti ti-folder"></i>Файли проєкту</span>{/if}
      <button type="button" class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-[17px] text-[#e8e6f5] hover:bg-white/20" title={app.projectOpen ? 'Сховати панель' : 'Показати панель'} aria-label={app.projectOpen ? 'Сховати панель' : 'Показати панель'} onclick={() => { app.projectOpen = !app.projectOpen; if (app.projectOpen) loadProjects(); }}>
        <i class="ti ti-chevrons-{app.projectOpen ? 'left' : 'right'}"></i>
      </button>
    </div>
    {#if app.projectOpen}
      <div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5 pb-2.5">
        <button type="button" class="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[9px] bg-[#34344a] px-2.5 py-1.5 text-[12px] text-[#e8e6f5] hover:brightness-110" onclick={addProject}><i class="ti ti-plus"></i>Додати картинку</button>
        {#if !projectFiles.length}<span class="mt-2 block text-[12px] leading-[1.4] text-[#8f87a8]">Порожньо</span>{/if}
        <div class="mt-2 flex flex-col gap-1.5">
          {#each projectFiles as f (f.name)}
            <span class="inline-flex items-center gap-1.5 rounded-full border border-[#e3d9f2]/30 bg-white/10 py-0.5 pl-2.5 pr-1 text-[12px] text-[#e8e6f5]">
              <i class="ti ti-photo"></i><span class="min-w-0 flex-1 truncate">{f.name}</span>
              <button type="button" class="flex h-[18px] w-[18px] cursor-pointer items-center justify-center rounded-full bg-white/10 text-[11px] text-[#e8e6f5] hover:bg-[#b3261e]" title="Прибрати файл із проєкту" onclick={() => removeProject(f.name)}><i class="ti ti-x"></i></button>
            </span>
          {/each}
        </div>
      </div>
    {/if}
  </aside>
  <div role="separator" aria-orientation="vertical" aria-label="Ширина панелі файлів" class="group flex w-3 shrink-0 cursor-col-resize touch-none select-none items-center justify-center" title="Тягни, щоб змінити ширину панелі файлів" onpointerdown={projectResizeDown} onpointermove={projectResizeMove} onpointerup={projectResizeUp} onpointercancel={projectResizeUp}>
    <span class="h-14 w-[5px] rounded-full bg-[#c9bce8] group-hover:bg-[#8b5cf6]"></span>
  </div>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col">
    <div bind:this={pyBoxEl} class="flex min-h-0 shrink-0" style="flex-basis: 300px">
      <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-[#343444] bg-[#282833] shadow-[0_8px_24px_rgba(30,10,60,0.18)]">
        <div class="flex items-center justify-between bg-[#22222c] px-3 py-2 text-[13px] text-[#cfc6dd]">
          <span class="flex items-center gap-2"><i class="ti ti-brand-python"></i>main.py</span>
          <div class="flex flex-wrap justify-end gap-2">
            {#if editorHasHScroll || wrapOn}
              <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] px-[11px] py-1.5 text-[13px] {wrapOn ? 'bg-[#6d28d9] text-white hover:brightness-105' : 'bg-[#34344a] text-[#e8e6f5] hover:brightness-110'}" title={wrapOn ? 'Вимкнути перенесення рядків' : 'Увімкнути перенесення рядків'} aria-pressed={wrapOn} onclick={() => { wrapOn = !wrapOn; }}><i class="ti ti-text-wrap"></i>Перенесення</button>
            {/if}
            <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[9px] bg-[#34344a] px-[11px] py-1.5 text-[13px] text-[#e8e6f5] hover:brightness-110" title="Скинути код до шаблону задачі" onclick={() => { app.resetModal = true; }}><i class="ti ti-refresh"></i>Скинути</button>
            <button type="button" class="inline-flex min-w-[124px] cursor-pointer items-center justify-center gap-1.5 rounded-[9px] bg-[#34344a] px-[11px] py-1.5 text-[13px] text-[#e8e6f5] hover:brightness-110" onclick={copyCode}><i class="ti ti-copy"></i>Копіювати код</button>
          </div>
        </div>
        <div class="relative min-h-[150px] flex-1">
          <div class="h-full">
            <CodeEditor bind:this={editor} value={code} editable={!running} wrap={wrapOn} onhscroll={(v) => { editorHasHScroll = v; }} onchange={(v) => { code = v; if (app.pythonState) app.pythonState.code = v; scheduleCodeSave(); }} />
          </div>
          {#if running}
            <div class="absolute inset-0 z-10 flex flex-col items-center justify-center rounded-[10px] bg-[rgba(18,18,24,0.82)] p-5 text-center backdrop-blur-[1px]">
              <i class="ti ti-lock mb-2 text-[30px] text-[#f5c542]"></i>
              <div class="max-w-[360px] text-[15px] font-bold leading-[1.45] text-[#f5c542]">Поки працює програма, код не редагується — зупини кнопкою «Стоп»</div>
            </div>
          {/if}
        </div>
      </div>
    </div>
    <div role="separator" aria-orientation="horizontal" aria-label="Висота редактора" class="group flex h-4 shrink-0 basis-4 cursor-row-resize touch-none items-center justify-center" title="Тягни, щоб змінити висоту редактора" onpointerdown={rzDown} onpointermove={rzMove} onpointerup={rzUp} onpointercancel={rzUp}>
      <span class="h-[5px] w-14 rounded-full bg-[#c9bce8] group-hover:bg-[#8b5cf6]"></span>
    </div>
    <div class="flex min-h-[118px] flex-1 flex-col overflow-hidden rounded-[14px] border border-[#262633] bg-[#16161c]">
      <div class="flex items-center gap-2 bg-[#22222c] px-3 py-2 text-[13px] text-[#cfc6dd]">
        <span class="mr-auto flex items-center gap-[7px] font-bold"><i class="ti ti-terminal-2"></i>Термінал</span>
        <button type="button" class="inline-flex min-w-[104px] cursor-pointer items-center justify-center gap-1.5 rounded-[9px] {running ? 'bg-[#34344a] text-[#e8e6f5] hover:brightness-110' : 'bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105'} px-[11px] py-1.5 text-[13px]" onclick={runToggle}>
          <i class="ti {running ? 'ti-player-stop' : 'ti-player-play'} shrink-0 leading-none"></i>{running ? 'Стоп' : 'Запустити'}
        </button>
      </div>
      <div class="min-h-[72px] flex-1 overflow-auto whitespace-pre-wrap px-3.5 py-3 font-mono text-[13px] leading-[1.5] text-[#b9f29a]">{output}</div>
      <form class="flex items-center gap-2 border-t border-[#333344] px-3 py-1.5 text-[#b9f29a]" onsubmit={sendStdin}>
        <i class="ti ti-chevron-right shrink-0 text-[17px]"></i>
        <input bind:value={stdinVal} placeholder="Введи відповідь програмі й натисни Enter" autocomplete="off" class="min-w-0 flex-1 border-0 bg-transparent p-0 py-0.5 font-[inherit] text-white outline-none" />
      </form>
    </div>
  </div>
</div>
