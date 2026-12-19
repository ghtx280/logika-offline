<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { importCourse, deleteCourse, startCourse } from '../lib/flow';
  import type { CourseMeta } from '../lib/types';
  let deleteTarget = $state<CourseMeta | null>(null);
</script>
<section class="flex min-h-0 flex-1 flex-col">
  <div class="mb-4 flex items-end justify-between gap-4">
    <div>
      <h1 class="mb-1 mt-0 text-[28px] font-bold">Офлайн-курси</h1>
      <p class="m-0 text-[13px] leading-[1.45] text-[#7a6a94]">Імпортуй ZIP-курс від учителя — і він працюватиме без інтернету.</p>
    </div>
    <button type="button" class="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-4 py-2.5 font-semibold text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={importCourse}><i class="ti ti-book-download"></i>Імпортувати курс (ZIP)</button>
  </div>
  <div class="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(320px,1fr))] content-start gap-4 overflow-y-auto pr-1">
    {#each app.courses as c (c.courseId)}
      <div class="group relative flex flex-col rounded-[18px] border border-[#efe8fa] bg-white p-5 shadow-[0_4px_18px_rgba(60,20,120,0.07)] transition hover:-translate-y-0.5 hover:shadow-[0_10px_26px_rgba(60,20,120,0.12)]">
        <div class="mb-2 flex items-start justify-between gap-2">
          <div class="flex h-11 w-11 items-center justify-center rounded-[12px] bg-gradient-to-br from-[#7c3aed] to-[#5b21b6] text-[22px] text-white"><i class="ti ti-book-2"></i></div>
        </div>
        <button type="button" class="absolute right-2.5 top-2.5 inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-transparent bg-transparent text-[14px] text-[#b8b0c9] opacity-0 transition hover:border-[#e3d9f2] hover:bg-[#faf7ff] hover:text-[#7a6a94] focus-visible:opacity-100 group-hover:opacity-100" title="Видалити курс з комп’ютера" onclick={() => { deleteTarget = c; }}><i class="ti ti-x"></i></button>
        <h2 class="m-0 mb-1 text-[19px] font-bold leading-[1.3] text-[#241536]">{c.courseName}</h2>
        <p class="m-0 mb-4 text-[13px] text-[#7a6a94]">{c.lessons || 0} уроків · {c.tasks || 0} завдань{#if c.version} · версія {c.version}{/if}</p>
        <button type="button" class="mt-auto inline-flex cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-4 py-2.5 font-semibold text-white shadow-[0_4px_14px_rgba(109,40,217,0.24)] hover:brightness-105" onclick={() => startCourse(c)}><i class="ti ti-player-play"></i>Відкрити курс</button>
      </div>
    {/each}
  </div>
  {#if !app.courses.length}
    <div class="flex flex-1 flex-col items-center justify-center gap-3 rounded-[20px] border-2 border-dashed border-[#d9c8ff] bg-white/60 p-10 text-center text-[#7a6a94]">
      <i class="ti ti-books text-[44px] text-[#a78bfa]"></i>
      <p class="m-0 text-[15px]">Курсів ще немає. Натисни «Імпортувати курс (ZIP)» і вибери файл курсу, який дав учитель.</p>
    </div>
  {/if}
  {#if app.coursesMsg}<p class="mt-3 min-h-5 text-sm text-[#b3261e]">{app.coursesMsg}</p>{/if}
</section>

{#if deleteTarget}
  <div role="presentation" class="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4" onclick={(e) => { if (e.target === e.currentTarget) deleteTarget = null; }}>
    <div role="dialog" aria-modal="true" class="w-full max-w-[440px] rounded-[20px] bg-white p-6 shadow-[0_22px_55px_rgba(0,0,0,0.3)]">
      <h3 class="mb-3 mt-0 text-xl font-bold">Видалити курс?</h3>
      <p class="mb-5 leading-[1.5] text-[#4b3866]">Видалити курс «{deleteTarget.courseName}» з цього комп’ютера? Прогрес учнів у ньому не видаляється.</p>
      <div class="flex items-center justify-end gap-2.5">
        <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] font-medium text-[#3d1a73] hover:bg-violet-50" onclick={() => { deleteTarget = null; }}>Скасувати</button>
        <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-[10px] bg-[#b3261e] px-[15px] py-[9px] font-medium text-white hover:brightness-110" onclick={() => { const c = deleteTarget; deleteTarget = null; if (c) deleteCourse(c); }}>Видалити</button>
      </div>
    </div>
  </div>
{/if}
