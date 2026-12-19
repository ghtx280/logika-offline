<script lang="ts">
  import type { Task } from '../../lib/types';
  import { itemText, itemValueId, pairGrade, shuffled } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import MediaBlock from '../MediaBlock.svelte';
  import MediaImg from '../MediaImg.svelte';
  import PairLabel from '../PairLabel.svelte';
  import { mediaViewFor } from '../../lib/mediaView';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const mediaView = mediaViewFor(task.mechanicType);
  const mech = task.mechanicType;
  const isMatch = mech === 'MATCH';
  const pairs: any[] = isMatch ? (task.contentExtra?.matchGroupList || []) : (task.contentExtra?.dndGroupList || []);
  const leftKey = isMatch ? 'firstPart' : 'droppableItem';
  const rightKey = isMatch ? 'secondPart' : 'draggableItem';
  const savedPairs = saved?.answers?.answerGroupList || saved?.answers?.dndGroupList || [];
  let assign = $state<Record<string, string>>({}); // rightId -> leftId
  let selectedRight = $state<string | null>(null);
  let overLeft = $state<string | null>(null);
  let dragRight = $state<string | null>(null);
  let draggingRight = $state<string | null>(null);
  const init: Record<string, string> = {};
  for (const p of savedPairs) {
    const lid = itemValueId(p[leftKey]); const rid = itemValueId(p[rightKey]);
    if (lid && rid && !(rid in init)) init[rid] = lid;
  }
  assign = init;
  const rightOrder = shuffled(pairs, 'pair-' + task.id);
  function rightForLeft(lid: string | null) { for (const [r, l] of Object.entries(assign)) if (l === lid) return r; return null; }
  function place(rid: string, lid: string) {
    const next = { ...assign };
    for (const [r, l] of Object.entries(next)) { if (r === rid || l === lid) delete next[r]; }
    next[rid] = lid;
    assign = next; selectedRight = null;
    dragRight = null; draggingRight = null; overLeft = null;
  }
  function clickSlot(lid: string) {
    if (selectedRight) place(selectedRight, lid);
    else { const prev = rightForLeft(lid); if (prev) { const n = { ...assign }; delete n[prev]; assign = n; } }
  }
  function built() {
    const out: any[] = [];
    for (const [rid, lid] of Object.entries(assign)) {
      const lp = pairs.find(x => itemValueId(x[leftKey]) === lid);
      const rp = pairs.find(x => itemValueId(x[rightKey]) === rid);
      if (lp && rp) out.push({ [leftKey]: lp[leftKey], [rightKey]: rp[rightKey] });
    }
    return out;
  }
  function collect() {
    const b = built();
    const answers = isMatch ? { answerGroupList: b } : { dndGroupList: b, draggableList: [] };
    return { answers, grade: pairGrade(pairs, b, leftKey, rightKey) };
  }
  function missing() {
    const need = pairs.length;
    const arr = built().length;
    return need && arr < need ? ['З’єднай усі пари — залишилось ' + (need - arr) + ' із ' + need + '.'] : [];
  }
  onMount(() => registerMech(collect, missing));
  onDestroy(unregisterMech);
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <MediaBlock {task} {courseId} />
  <div class="mb-3 text-[16px] font-bold leading-snug text-[#3d1a73]">Перетягуй або клікай на елементи, щоб з’єднати пари.</div>
  <div class="grid grid-cols-2 gap-5">
    <div>
      {#each rightOrder as p}
        {@const rid = itemValueId(p[rightKey])}
        {@const used = rid != null && rid in assign}
        {#if !used}
          <button type="button"
            draggable="true"
            ondragstart={(e) => {
              dragRight = rid;
              e.dataTransfer?.setData('text/plain', rid || '');
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              setTimeout(() => { if (dragRight === rid) draggingRight = rid; }, 0);
            }}
            ondragend={() => { dragRight = null; draggingRight = null; overLeft = null; }}
            style={draggingRight === rid ? 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;' : ''}
            class="mb-2.5 flex w-full cursor-grab items-center justify-start gap-2 rounded-[13px] border-[1.5px] px-[13px] py-2.5 text-left text-[#3d1a73] active:cursor-grabbing {selectedRight === rid ? 'border-[#6d28d9] bg-[#ede4ff] shadow-[0_0_0_2px_#d9c8ff]' : 'border-[#e3d9f2] bg-white hover:border-[#b794e8]'}"
            onclick={() => { selectedRight = selectedRight === rid ? null : rid; }}>
            <PairLabel item={p[rightKey]} {courseId} imgH={mediaView.pairImgH} />
          </button>
        {/if}
      {/each}
    </div>
    <div>
      {#each pairs as p}
        {@const lid = itemValueId(p[leftKey])}
        {@const rid = rightForLeft(lid)}
        {@const rp = rid ? pairs.find(x => itemValueId(x[rightKey]) === rid) : null}
        <button type="button" class="mb-2.5 flex w-full cursor-pointer flex-col gap-1.5 rounded-[13px] border-2 bg-white px-[13px] py-[11px] text-left text-[#3d1a73] {rid ? 'border-solid border-[#6d28d9] bg-[#f5f0ff]' : 'border-dashed border-[#cfc0ec]'} {overLeft === lid ? 'drag-over' : ''}"
          onclick={() => clickSlot(lid!)}
          ondragover={(e) => { e.preventDefault(); overLeft = lid; }}
          ondragleave={() => { if (overLeft === lid) overLeft = null; }}
          ondrop={(e) => { e.preventDefault(); overLeft = null; const r = e.dataTransfer?.getData('text/plain') || dragRight; if (r) place(r, lid!); }}>
          <span class="font-bold"><PairLabel item={p[leftKey]} {courseId} imgH={mediaView.pairImgH} /></span>
          <span class="text-sm {rid ? 'font-semibold text-[#3d1a73]' : 'text-[#7a6a94]'}">
            {#if rp}<PairLabel item={rp[rightKey]} {courseId} imgH={mediaView.pairImgH} />{:else}— перетягни сюди або клікни зліва —{/if}
          </span>
        </button>
      {/each}
    </div>
  </div>
</div>
