<script lang="ts">
  import { onMount } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { lessonProgress, unitProgress, unitIcon, lessonTasks } from '../lib/helpers';
  import { openUnit } from '../lib/flow';
  let listEl: HTMLDivElement | undefined = $state();
  let saveRaf: number | null = null;
  function scrollKey() { return 'logika-home-scroll:' + (app.me?.login || '') + ':' + (app.currentCourseId || ''); }
  function saveScrollNow() {
    if (!listEl) return;
    try { localStorage.setItem(scrollKey(), String(listEl.scrollTop)); } catch (_) {}
  }
  function saveScroll() {
    if (saveRaf != null) return;
    saveRaf = requestAnimationFrame(() => { saveRaf = null; saveScrollNow(); });
  }
  function centerLastActive() {
    if (!listEl) return;
    let target: any = null;
    for (const l of app.content?.lessons || []) {
      const lp = lessonProgress(app.progress, l);
      if (lp.pct >= 50) target = l;
    }
    if (!target) return;
    const card = listEl.querySelector<HTMLElement>('[data-lesson-id="' + String(target.id) + '"]');
    if (!card) return;
    const cRect = listEl.getBoundingClientRect();
    const r = card.getBoundingClientRect();
    const top = listEl.scrollTop + (r.top - cRect.top) - (listEl.clientHeight / 2) + (r.height / 2);
    listEl.scrollTop = Math.max(0, top);
  }
  onMount(() => {
    requestAnimationFrame(() => {
      if (!listEl) return;
      let raw: string | null = null;
      try { raw = localStorage.getItem(scrollKey()); } catch (_) {}
      const y = raw != null ? Number(raw) : NaN;
      if (raw != null && Number.isFinite(y) && y >= 0) listEl.scrollTop = y;
      else centerLastActive();
      if (listEl.scrollTop > 0) saveScrollNow();
    });
  });
  const modules = $derived.by(() => {
    const mods: any[] = [];
    for (const l of app.content?.lessons || []) {
      let m = mods.find(x => x.id === l.moduleId);
      if (!m) { m = { id: l.moduleId, name: l.moduleName || ('Модуль ' + l.moduleId), lessons: [] }; mods.push(m); }
      m.lessons.push(l);
    }
    return mods;
  });
  function ring(pct: number) {
    const c = 2 * Math.PI * 30;
    const arc = pct > 0 ? '<circle cx="39" cy="39" r="30" fill="none" stroke="#22c55e" stroke-width="7" stroke-linecap="round" stroke-dasharray="' + (c * pct / 100).toFixed(1) + ' ' + c.toFixed(1) + '"/>' : '';
    return '<svg class="-rotate-90" width="78" height="78" viewBox="0 0 78 78"><circle cx="39" cy="39" r="30" fill="none" stroke="#eee3fb" stroke-width="7"/>' + arc + '</svg>';
  }
  function scrollToMod(id: any) { document.getElementById('mod-' + id)?.scrollIntoView({ behavior: 'smooth' }); }
</script>
<section class="flex min-h-0 flex-1 flex-col">
  <div class="flex items-start justify-between gap-3">
    <div>
      <h1 class="mb-1.5 mt-1 text-[28px] font-bold">{app.courseMeta?.courseName || app.content?.courseName || 'Курс'}</h1>
      <p class="m-0 text-[13px] leading-[1.45] text-[#7a6a94]">{app.staleAllowed ? 'Ти залишився на неактуальній версії — синхронізуйся пізніше в налаштуваннях.' : ''}</p>
    </div>
  </div>
  <div class="flex min-h-0 flex-1 gap-[22px] max-[980px]:flex-col">
    <div bind:this={listEl} class="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto pr-1" onscroll={saveScroll}>
      {#each modules as m, mi (m.id)}
        {@const modName = m.name.replace(/^M?(\d+)/i, '')}
        <section id={'mod-' + m.id}>
          <h2 class="m-0 text-[13px] font-bold uppercase tracking-[0.06em] text-[#8b5cf6]">Модуль №{mi + 1}</h2>
          <h3 class="mx-0 mb-2.5 mt-[3px] text-[21px] font-bold">{m.name}</h3>
          {#each m.lessons as lesson (lesson.id)}
            {@const lp = lessonProgress(app.progress, lesson)}
            <div class="lesson-card mb-2.5 flex items-center gap-[18px] rounded-[18px] border border-[#efe8fa] bg-white p-[14px] px-[18px] shadow-[0_4px_18px_rgba(60,20,120,0.07)]" data-lesson-id={lesson.id}>
              <div class="min-w-0 flex-1">
                <div class="mb-2 text-base font-bold">{lesson.name}</div>
                <div class="flex flex-wrap gap-[22px]">
                  {#each lesson.units || [] as unit (unit.id)}
                    {@const up = unitProgress(app.progress, unit)}
                    {@const circleCls = up.complete ? 'bg-gradient-to-br from-[#4ade80] to-[#22c55e] text-white shadow-[0_4px_0_#16a34a]' : up.submitted ? 'bg-gradient-to-br from-[#fbbf24] to-[#f59e0b] text-white shadow-[0_4px_0_#d97706]' : up.done > 0 ? 'bg-gradient-to-br from-[#a78bfa] to-[#8b5cf6] text-white shadow-[0_4px_0_#7c3aed]' : 'bg-gradient-to-br from-[#c4b5fd] to-[#a78bfa] text-white shadow-[0_4px_0_#9a72d6]'}
                    <button type="button" class="unit group flex w-[104px] flex-col items-center bg-transparent p-0 text-inherit outline-none" onclick={() => openUnit(lesson, unit)}>
                      <div class="relative mx-auto flex h-[66px] w-[66px] shrink-0 items-center justify-center rounded-full text-[23px] transition-transform group-hover:-translate-y-0.5 {circleCls}">
                        <i class="ti {unitIcon(unit.name || '')}"></i>
                        {#if !up.complete && !up.submitted && up.total}<span class="absolute -bottom-0.5 -right-[5px] rounded-lg border border-[#e0d4f5] bg-white px-1.5 py-px text-[11px] font-extrabold text-[#5b2ea6]">{up.done}/{up.total}</span>{/if}
                      </div>
                      <div class="mt-2 text-center text-xs leading-[1.3] text-[#5c4a78]">{unit.name || ''}</div>
                    </button>
                  {/each}
                </div>
              </div>
              <div class="w-[78px] shrink-0 text-center">
                <div class="relative h-[78px] w-[78px]">
                  <div class="absolute inset-0">{@html ring(lp.pct)}</div>
                  <div class="absolute inset-0 flex items-center justify-center font-extrabold text-[#5b2ea6]">{lp.pct}%</div>
                </div>
                <span class="mt-0.5 block text-center text-[11px] leading-tight text-[#8a7aa8]">Прогрес уроку</span>
              </div>
            </div>
          {/each}
        </section>
      {/each}
    </div>
    <aside class="sticky top-[76px] max-h-full w-[214px] shrink-0 overflow-y-auto rounded-[18px] border border-[#efe8fa] bg-white p-4 shadow-[0_4px_18px_rgba(60,20,120,0.07)] max-[980px]:hidden">
      <h3 class="mx-0 mb-3 mt-0 text-[15px] font-bold">Модулі курсу</h3>
      {#each modules as m, mi (m.id)}
        <button type="button" class="flex w-full flex-col items-center gap-[5px] bg-transparent p-1.5 text-inherit" onclick={() => scrollToMod(m.id)}>
          <div class="flex h-12 w-12 items-center justify-center rounded-full bg-[#e9defc] text-[17px] font-extrabold text-[#5b2ea6]">{(m.name.match(/^M?(\d+)/i) || [])[1] || (mi + 1)}</div>
          <span class="text-center text-[11px] leading-[1.25] text-[#7a6a94]">{m.name}</span>
        </button>
      {/each}
    </aside>
  </div>
</section>
