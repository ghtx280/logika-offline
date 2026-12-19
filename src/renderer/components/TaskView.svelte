<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { flushSave, setDataRef, scheduleCodeSave } from '../lib/save.svelte';
  import { savedFor, stripHtml } from '../lib/helpers';
  import { registerMech, unregisterMech, mech } from '../lib/mech.svelte';
  import ChoiceTask from './mechanics/ChoiceTask.svelte';
  import GapTask from './mechanics/GapTask.svelte';
  import PairTask from './mechanics/PairTask.svelte';
  import SequenceTask from './mechanics/SequenceTask.svelte';
  import EssayTask from './mechanics/EssayTask.svelte';
  import AchievementTask from './mechanics/AchievementTask.svelte';
  import KeyboardTask from './mechanics/KeyboardTask.svelte';
  import ChooseSelectedWordTask from './mechanics/ChooseSelectedWordTask.svelte';
  import FrameTask from './mechanics/FrameTask.svelte';
  import PythonTask from './mechanics/PythonTask.svelte';
  import RichHtml from './RichHtml.svelte';
  import { onMount, onDestroy } from 'svelte';

  const task = $derived(app.currentTask!);
  const saved = $derived(savedFor(app.progress, task.id));
  const mechType = $derived(task.mechanicType);
  const courseId = $derived(app.currentCourseId!);
  const login = $derived(app.me?.login || '');

  let splitEl: HTMLDivElement | undefined = $state();
  let panelEl: HTMLElement | undefined = $state();
  let panelResize: { startW: number; right: number; maxW: number } | null = null;
  const PANEL_MIN = 180;
  function panelResizeDown(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const r = splitEl?.getBoundingClientRect();
    if (!r) return;
    panelResize = { startW: app.taskPanelWidth, right: r.right, maxW: Math.max(260, r.width - 360) };
  }
  // Ширину рахуємо не від самої панелі, а від позиції курсора відносно правого краю:
  // тож навіть згорнуту панель можна «витягнути» курсором назад.
  function panelResizeMove(e: PointerEvent) {
    if (!panelResize) return;
    const raw = panelResize.right - e.clientX - 7;
    if (!app.taskPanelCollapsed) {
      if (raw < PANEL_MIN) { app.taskPanelCollapsed = true; app.taskPanelWidth = panelResize.startW; return; }
      app.taskPanelWidth = Math.min(panelResize.maxW, Math.max(PANEL_MIN, raw));
    } else if (raw >= PANEL_MIN) {
      app.taskPanelCollapsed = false;
      app.taskPanelWidth = Math.min(panelResize.maxW, raw);
    }
  }
  function panelResizeUp() { panelResize = null; }
  function toggleSub(id: string) {
    const cur = app.pythonState?.checked || [];
    app.pythonState = { code: app.pythonState?.code || '', checked: cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id] };
    scheduleCodeSave();
  }
  function resetCode() {
    app.resetModal = false;
    app.resetCodeRequest = (app.resetCodeRequest || 0) + 1;
  }
  // Дані для «Відповісти»: беремо з механіки, яку зареєстрував дочірній компонент.
  onMount(() => {
    setDataRef(() => (mech.collect ? mech.collect() : null));
    return () => setDataRef(null);
  });
  onDestroy(() => { unregisterMech(); });
</script>
<section class="flex min-h-0 flex-1 flex-col">
  {#if app.taskMsg}<p class="mx-1 mb-0 mt-1.5 text-[13px] leading-[1.45] text-[#7a6a94]">{app.taskMsg}</p>{/if}
  <div bind:this={splitEl} class="mt-2.5 flex min-h-0 flex-1 items-stretch" id="taskSplit">
    <div class="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {#if mechType === 'PYTHON'}
        <PythonTask {task} {saved} {courseId} {login} />
        <p class="m-0 hidden">{mechType}</p>
      {:else}
        <div id="mechBox" class="mb-3 min-h-0 flex-1 overflow-y-auto pb-2 pr-1">
          {#if mechType === 'CHOICE'}
            <ChoiceTask {task} {saved} {courseId} />
          {:else if mechType === 'GAP_TEXT'}
            <GapTask {task} {saved} {courseId} />
          {:else if mechType === 'MATCH' || mechType === 'DND'}
            <PairTask {task} {saved} {courseId} />
          {:else if mechType === 'SEQUENCE'}
            <SequenceTask {task} {saved} {courseId} />
          {:else if mechType === 'ESSAY'}
            <EssayTask {task} {saved} {courseId} />
          {:else if mechType === 'ACHIEVEMENT'}
            <AchievementTask {task} {courseId} />
          {:else if mechType === 'KEYBOARD'}
            <KeyboardTask {task} {saved} {courseId} />
          {:else if mechType === 'CHOOSE_SELECTED_WORD'}
            <ChooseSelectedWordTask {task} {saved} {courseId} />
          {:else if mechType === 'FRAME'}
            <FrameTask {task} {courseId} />
          {:else}
            <div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px]"><div class="whitespace-pre-wrap">{stripHtml(task.description || task.title || '')}</div></div>
          {/if}
        </div>
      {/if}
    </div>
    <div role="separator" aria-orientation="vertical" aria-label="Ширина панелі завдання" class="group flex w-3.5 shrink-0 cursor-col-resize touch-none select-none items-center justify-center" title="Тягни, щоб змінити ширину панелі завдання" onpointerdown={panelResizeDown} onpointermove={panelResizeMove} onpointerup={panelResizeUp} onpointercancel={panelResizeUp}>
      <span class="h-14 w-[5px] rounded-full bg-[#c9bce8] group-hover:bg-[#8b5cf6]"></span>
    </div>
    <aside bind:this={panelEl} id="taskPanel" class="sticky top-[74px] h-full min-w-0 shrink-0 overflow-x-hidden overflow-y-auto rounded-[14px] border border-[#34344a] bg-[#22222c] text-[#e8e6f5] shadow-[0_8px_24px_rgba(30,10,60,0.18)]" style="width: {app.taskPanelCollapsed ? 'auto' : app.taskPanelWidth + 'px'}; max-width: {app.taskPanelCollapsed ? 'none' : 'calc(100% - 300px)'}">
      <div class="flex items-center justify-between px-2 py-2 text-[13px] font-bold text-[#cfc6dd]" style="justify-content: {app.taskPanelCollapsed ? 'center' : ''}">
        {#if !app.taskPanelCollapsed}<span class="flex items-center gap-2"><i class="ti ti-list-check"></i>Завдання</span>{/if}
        <button type="button" class="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-[17px] text-[#e8e6f5] hover:bg-white/20" title={app.taskPanelCollapsed ? 'Показати панель' : 'Сховати панель'} aria-label={app.taskPanelCollapsed ? 'Показати панель' : 'Сховати панель'} onclick={() => { app.taskPanelCollapsed = !app.taskPanelCollapsed; }}><i class="ti ti-chevrons-{app.taskPanelCollapsed ? 'left' : 'right'}"></i></button>
      </div>
      {#if !app.taskPanelCollapsed}
        <div class="px-2.5 pb-2.5">
        <h2 class="mb-2 mt-3 text-xl leading-[1.3]">{task.name || task.title || ''}</h2>
        {#if (task.contentExtra?.hint || '').trim()}
          <div class="mb-2 rounded-[10px] border border-[#4b4563] bg-white/5 px-3 py-2 text-[13px] leading-[1.45] text-[#f5c542]"><RichHtml html={String(task.contentExtra.hint)} {courseId} /></div>
        {/if}
        <div class="text-sm leading-[1.55] text-[#ddd6ea]">
          {#if task.descriptionHtml}<RichHtml html={task.descriptionHtml} {courseId} className="task-html" imgMaxH={300} />{:else}<div class="whitespace-pre-wrap">{stripHtml(task.description || task.title || '')}</div>{/if}
        </div>
        {#if (task.subTaskList || []).length}
          <h3 class="mx-0 mb-2 mt-4 text-lg font-bold">Підзадачі</h3>
          <p class="mx-0 mb-2 mt-0 text-[13px] leading-[1.45] text-[#b9b3cc]">Клацай на підзадачу, коли зробив її — так легше не загубитися.</p>
          {#each task.subTaskList || [] as st (st.id)}
            {@const done = (app.pythonState?.checked || []).includes(st.id)}
            <div role="button" tabindex="0" class="subitem relative my-[9px] cursor-pointer rounded-[14px] border-2 py-3 pl-7 pr-3.5 transition hover:border-[#b794e8] {done ? 'done border-violet-700 bg-violet-600/30' : 'border-white/15 bg-white/5'}" onclick={() => toggleSub(st.id)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSub(st.id); } }}>
              <span class="absolute left-0 top-0 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 {done ? 'border-violet-700 bg-violet-700 text-white' : 'border-violet-300 bg-[#33303e] text-transparent'}"><i class="ti ti-check text-[12px]"></i></span>
              <div class="leading-snug {done ? 'line-through opacity-75' : ''}">
                {#if st.title}<div class="font-bold">{st.title}{#if st.isBonus}<span class="ml-1.5 rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">бонус</span>{/if}</div>{/if}
                {#if st.description}<RichHtml html={st.description} {courseId} className="subdesc text-[13px] opacity-90" imgMaxH={180} trimPre={true} />{/if}
              </div>
            </div>
          {/each}
        {/if}
        </div>
      {/if}
    </aside>
  </div>
</section>
