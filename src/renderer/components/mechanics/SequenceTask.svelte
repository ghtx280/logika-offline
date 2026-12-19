<script lang="ts">
  import type { Task } from '../../lib/types';
  import { itemText, itemValueId, sequenceColumnsFromSaved, sequenceGrade } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import MediaBlock from '../MediaBlock.svelte';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const ce = task.contentExtra || {};
  const cols = ce.columns || [];
  const savedCols = sequenceColumnsFromSaved(saved && saved.answers);
  const hash = (s: string) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  type Col = { id: any; name: string; items: any[] };
  function initCols(): Col[] {
    return cols.map((c: any, ci: number) => {
      let items: any[];
      if (savedCols && savedCols[ci]) items = [...savedCols[ci].items];
      else items = [...(c.items || [])].sort((a, b) => hash(task.id + (itemValueId(a) || '')) - hash(task.id + (itemValueId(b) || '')));
      return { id: c.id, name: (savedCols && savedCols[ci] && savedCols[ci].name) || c.name || '', items };
    });
  }
  let columns = $state<Col[]>(initCols());
  const canMove = !!ce.enableDndBetweenColumns && cols.length > 1;
  let drag = $state<{ ci: number; ii: number } | null>(null);
  let dragging = $state<{ ci: number; ii: number } | null>(null);
  let over = $state<{ ci: number; ii: number; y: number | null } | null>(null);
  let overCol = $state<number | null>(null);

  function collect() {
    const answers = columns.map(c => ({ id: c.id, name: c.name, items: c.items }));
    return { answers, grade: sequenceGrade(task, answers) };
  }
  function missing() { return []; }
  onMount(() => registerMech(collect, missing));
  onDestroy(unregisterMech);

  function moveTo(from: { ci: number; ii: number }, ci: number, k: number) {
    const next = columns.map(c => ({ ...c, items: [...c.items] }));
    const [it] = next[from.ci].items.splice(from.ii, 1);
    if (it === undefined) return;
    const arr = next[ci].items;
    arr.splice(Math.max(0, Math.min(arr.length, k)), 0, it);
    columns = next;
  }
  function visibleItems(listEl: HTMLElement): HTMLElement[] {
    return [...listEl.querySelectorAll<HTMLElement>('[data-ci][data-ii]')].filter(el => {
      if (!drag) return true;
      return !(Number(el.dataset.ci) === drag.ci && Number(el.dataset.ii) === drag.ii);
    });
  }
  function computeOver(listEl: HTMLElement, clientY: number): { k: number; y: number | null } {
    const els = visibleItems(listEl);
    let k = els.length;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) { k = i; break; }
    }
    if (!els.length) return { k: 0, y: null };
    const listRect = listEl.getBoundingClientRect();
    const anchor = k === 0 ? els[0].getBoundingClientRect().top - 7 : els[Math.min(k, els.length) - 1].getBoundingClientRect().bottom;
    return { k, y: Math.round(anchor - listRect.top + 2) };
  }
  function onListDragOver(e: DragEvent, ci: number) {
    if (!drag) return;
    if (drag.ci !== ci && !canMove) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const listEl = e.currentTarget as HTMLElement;
    const { k, y } = computeOver(listEl, e.clientY);
    over = { ci, ii: k, y };
    overCol = columns[ci].items.length === 0 ? ci : null;
  }
  function onListDragLeave(e: DragEvent, ci: number) {
    const listEl = e.currentTarget as HTMLElement;
    const rel = e.relatedTarget as Node | null;
    if (rel && listEl.contains(rel)) return;
    if (over?.ci === ci) over = null;
    if (overCol === ci) overCol = null;
  }
  function onListDrop(e: DragEvent, ci: number) {
    if (!drag) return;
    if (drag.ci !== ci && !canMove) return;
    e.preventDefault();
    const { k } = computeOver(e.currentTarget as HTMLElement, e.clientY);
    const from = drag;
    drag = null; dragging = null; over = null; overCol = null;
    moveTo(from, ci, k);
  }
  function onItemDragStart(e: DragEvent, ci: number, ii: number) {
    drag = { ci, ii };
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', ci + ':' + ii);
    }
    setTimeout(() => { if (drag && drag.ci === ci && drag.ii === ii) dragging = { ci, ii }; }, 0);
  }
  function onItemDragEnd() {
    drag = null; dragging = null; over = null; overCol = null;
  }
</script>
<div class="flex min-h-full flex-col rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <MediaBlock {task} {courseId} />
  <div class="mb-3 text-[13px] font-semibold text-[#7a6a94]">
    {canMove ? 'Перетягни рядки в потрібному порядку. Їх можна перетягувати й між колонками.' : 'Перетягни рядки, щоб розставити їх у правильному порядку.'}
  </div>
  <div class="grid flex-1 items-stretch gap-4" style="grid-template-columns: {cols.length > 1 ? 'repeat(' + cols.length + ', minmax(0, 1fr))' : '1fr'}">
    {#each columns as col, ci}
      <div class="flex min-h-[120px] flex-col rounded-[14px] border-2 border-dashed p-1.5 transition {overCol === ci ? 'border-[#8b5cf6] bg-[#f5f0ff]' : 'border-transparent'}">
        {#if col.name}<h4 class="mx-0 mb-2 mt-0 text-[14px] font-bold text-[#5b2ea6]">{col.name}</h4>{/if}
        <div role="list" class="relative min-h-[24px] flex-1"
          ondragover={(e) => onListDragOver(e, ci)}
          ondragleave={(e) => onListDragLeave(e, ci)}
          ondrop={(e) => onListDrop(e, ci)}>
          {#each col.items as item, ii (itemValueId(item) || ii)}
            <div role="listitem" draggable="true" data-ci={ci} data-ii={ii}
              class="seq-item my-[7px] flex cursor-grab items-center rounded-[10px] bg-[#f1eaff] px-3 py-[9px] font-mono text-[13px] break-words active:cursor-grabbing"
              style={dragging && dragging.ci === ci && dragging.ii === ii ? 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;' : ''}
              ondragstart={(e) => onItemDragStart(e, ci, ii)}
              ondragend={onItemDragEnd}>
              {itemText(item)}
            </div>
          {/each}
          {#if over && over.ci === ci && over.y != null && col.items.length > 0}
            <div class="seq-drop-line" style="top: {over.y}px"></div>
          {/if}
          {#if !col.items.length}<div class="px-2 py-3 text-center text-[12px] text-[#9a8ab5]">Перетягни елементи сюди</div>{/if}
        </div>
      </div>
    {/each}
  </div>
</div>
