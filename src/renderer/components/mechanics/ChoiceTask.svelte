<script lang="ts">
  import type { Task } from '../../lib/types';
  import { choiceGrade } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import MediaBlock from '../MediaBlock.svelte';
  import ChoiceThumb from '../ChoiceThumb.svelte';
  import { mediaViewFor } from '../../lib/mediaView';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const mediaView = mediaViewFor(task.mechanicType);
  const initSel: string[][] = (task.questionList || []).map((_: any, qi: number) => [...(((saved?.answers?.selectedAnswerId2dList) || [])[qi] || [])]);
  let sel = $state<string[][]>(initSel);

  function collect() { return { answers: { selectedAnswerId2dList: sel }, grade: choiceGrade(task, sel) }; }
  function missing() {
    const miss: string[] = [];
    const qs = task.questionList || [];
    qs.forEach((_: any, i: number) => { if (!sel[i] || !sel[i].length) miss.push('Дай відповідь на питання ' + (i + 1) + (qs.length > 1 ? ' — у ньому не обрано жодного варіанта.' : ' — не обрано жодного варіанта.')); });
    return miss;
  }
  onMount(() => registerMech(collect, missing));
  onDestroy(unregisterMech);

  function toggle(qi: number, id: string, multi: boolean) {
    if (multi) { const cur = sel[qi] || []; sel[qi] = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; }
    else sel[qi] = [id];
  }
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <MediaBlock {task} {courseId} />
  {#each task.questionList || [] as q, qi}
    {@const multi = (q.answerList || []).filter((a: any) => a.isCorrect).length !== 1}
    <p class="m-0 mb-2 whitespace-pre-wrap font-medium">{q.title || task.title || task.name}</p>
    {#each q.answerList || [] as a}
      <label class="m-[9px_0] flex cursor-pointer items-start gap-[11px] rounded-[13px] border-[1.5px] border-[#e3d9f2] bg-white px-[13px] py-[11px] font-medium hover:border-[#b794e8] has-[:checked]:border-[#6d28d9] has-[:checked]:bg-[#f5f0ff] whitespace-pre-wrap">
        <input type={multi ? 'checkbox' : 'radio'} name={'ch' + qi} value={a.id} checked={(sel[qi] || []).includes(a.id)} onchange={() => toggle(qi, a.id, multi)} class="mt-0.5 h-[19px] w-[19px] shrink-0 accent-[#6d28d9]" />
        {#if a.mediaDto && (a.mediaDto.localPath || a.mediaDto.url)}
          <ChoiceThumb md={a.mediaDto} {courseId} maxW={mediaView.choiceImgMaxW} maxH={mediaView.choiceImgMaxH} />
        {/if}
        {#if a.text}<span>{a.text}</span>{/if}
      </label>
    {/each}
  {/each}
</div>
