<script lang="ts">
  import type { Task } from '../../lib/types';
  import { chooseSelectedWordGrade, chooseSelectedWordGroups } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import { sanitizeHtml } from '../../lib/sanitizeHtml';
  import { app } from '../../lib/state.svelte';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const ce = task.contentExtra || {};
  const safeHtml = sanitizeHtml(ce.html || '');
  const groups = chooseSelectedWordGroups(ce.html || '');
  const groupById = new Map<string, number>();
  groups.forEach((g, gi) => g.ids.forEach(id => groupById.set(id, gi)));
  const a = saved?.answers;
  const initSelected: string[] = Array.isArray(a) ? a.map(String) : (a && Array.isArray(a.selectedIds) ? a.selectedIds.map(String) : []);
  let selected = $state<string[]>(initSelected);
  let holder: HTMLDivElement | undefined = $state();

  function toggle(id: string) {
    const gi = groupById.get(id);
    if (gi === undefined) return;
    if (selected.includes(id)) {
      selected = selected.filter(x => x !== id);
      return;
    }
    const inGroup = new Set(groups[gi].ids);
    selected = [...selected.filter(x => !inGroup.has(x)), id];
  }
  function syncDom() {
    if (!holder) return;
    holder.querySelectorAll<HTMLElement>('[data-variant], [data-right-variant]').forEach(el => {
      const id = el.id;
      if (!id) return;
      const on = selected.includes(id);
      el.classList.toggle('selected', on);
      el.setAttribute('role', 'button');
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
      el.tabIndex = 0;
      el.onclick = (e: Event) => { e.stopPropagation(); toggle(id); };
      el.onkeydown = (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(id); } };
    });
  }
  function collect() {
    return { answers: { selectedIds: [...selected] }, grade: chooseSelectedWordGrade(task, selected) };
  }
  function missing() {
    if (!groups.length) return ['У цій задачі немає варіантів для вибору.'];
    const miss = groups.filter(g => !g.ids.some(id => selected.includes(id))).length;
    if (miss) return ['Обери варіант у кожному реченні' + (miss > 1 ? ' — залишилось ' + miss + '.' : '.')];
    return [];
  }
  onMount(() => {
    if (holder) {
      holder.innerHTML = safeHtml;
      holder.querySelectorAll<HTMLImageElement>('img').forEach(img => {
        const rawSrc = img.getAttribute('src') || '';
        if (rawSrc.startsWith('assets/')) {
          window.api.assetDataUrl(courseId, rawSrc).then(u => { if (u && img.isConnected) img.src = u; }).catch(() => {});
        }
        img.classList.add('cursor-zoom-in');
        img.style.maxHeight = '180px';
        img.style.maxWidth = '100%';
        img.style.width = 'auto';
        img.style.height = 'auto';
        img.style.objectFit = 'contain';
        img.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const s = img.currentSrc || img.src; if (s) app.imageModal = s; };
      });
      syncDom();
    }
    registerMech(collect, missing);
  });
  onDestroy(unregisterMech);
  $effect(() => {
    selected;
    syncDom();
  });
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[16px] leading-[1.8] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <div class="mb-3 text-[13px] font-semibold text-[#7a6a94]">Натисни на правильне слово в кожному реченні. Повторний клік знімає вибір.</div>
  <div bind:this={holder} class="csw-html" role="group" aria-label="Варіанти відповіді"></div>
</div>
