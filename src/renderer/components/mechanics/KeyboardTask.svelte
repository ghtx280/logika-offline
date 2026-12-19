<script lang="ts">
  import type { Task } from '../../lib/types';
  import { keyboardGrade } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import RichHtml from '../RichHtml.svelte';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const ce = task.contentExtra || {};
  const a = saved?.answers;
  const initialText = typeof a === 'string' ? a : (a && typeof a.text === 'string' ? a.text : '');
  const targetRaw = String(ce.taskText || '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/, '');
  const targetChars = Array.from(targetRaw);
  const lang = String(ce.language || 'ua').toLowerCase();
  const langHint = lang === 'en' ? 'Увімкни англійську розкладку' : 'Увімкни українську розкладку';
  const highlightSpaces = !!ce.isHighlightSpaces;
  let typed = $state(initialText);
  let area: HTMLTextAreaElement | undefined = $state();
  let started = $state(false);
  const typedChars = $derived(Array.from(String(typed || '').replace(/\r\n?/g, '\n')));

  function charState(i: number): 'ok' | 'wrong' | 'current' | 'todo' {
    if (i < typedChars.length) return typedChars[i] === targetChars[i] ? 'ok' : 'wrong';
    return i === typedChars.length ? 'current' : 'todo';
  }
  function start() {
    started = true;
    area?.focus();
  }
  function collect() {
    return { answers: { text: typed }, grade: keyboardGrade(task, typed) };
  }
  function missing() {
    if (!String(typed || '').trim()) return ['Спочатку надрукуй текст.'];
    return [];
  }
  onMount(() => registerMech(collect, missing));
  onDestroy(unregisterMech);
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
    <div class="font-bold text-[#3d1a73]">{task.title || 'Надрукуй текст із поля нижче'}</div>
    <span class="rounded-full bg-[#f3ecff] px-2.5 py-1 text-[12px] font-semibold text-[#6d28d9]"><i class="ti ti-keyboard mr-1"></i>{langHint}</span>
  </div>
  {#if (ce.hint || '').trim()}
    <div class="mb-3 rounded-[12px] border border-[#f1d58a] bg-[#fff8e1] px-3 py-2 text-[14px] leading-[1.5] text-[#6b4e00]">
      <RichHtml html={String(ce.hint)} {courseId} />
    </div>
  {/if}
  <div class="mb-3 rounded-[12px] border border-[#e3d9f2] bg-[#faf7ff] p-3">
    <div class="mb-1 text-[12px] font-semibold text-[#7a6a94]">Текст для друку</div>
    <div class="whitespace-pre-wrap break-words font-mono text-[20px] leading-[1.65] text-[#3d1a73]" aria-label={targetRaw}>
      {#each targetChars as ch, i}
        {@const st = charState(i)}
        <span class={st === 'ok' ? 'rounded-[3px] bg-[#dcfce7] text-[#166534]' : st === 'wrong' ? 'rounded-[3px] bg-[#fee2e2] text-[#b91c1c] underline decoration-wavy' : st === 'current' ? 'rounded-[3px] bg-[#ede4ff] text-[#5b21b6] underline decoration-[#6d28d9] decoration-2 underline-offset-4' : 'text-[#5b4a7a]'}>{highlightSpaces && ch === ' ' ? '·' : ch}</span>
      {/each}
    </div>
  </div>
  <div class="mb-2 flex flex-wrap items-center gap-2.5">
    <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-4 py-2 text-[14px] font-semibold text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={start}><i class="ti ti-player-play"></i>{started ? 'Продовжити' : 'Стартувати'}</button>
    <span class="text-[13px] text-[#7a6a94]">Набрано {typedChars.length} із {targetChars.length} символів</span>
  </div>
  <textarea bind:this={area} bind:value={typed} rows="4" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="Почни друкувати тут…" class="w-full rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 py-2.5 font-mono text-[17px] leading-[1.5] text-[#241536] outline-none focus:border-[#b794e8] focus:shadow-[0_0_0_3px_rgba(205,178,245,0.45)]"></textarea>
</div>
