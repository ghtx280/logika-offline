<script lang="ts">
  import type { Task } from '../../lib/types';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import { app } from '../../lib/state.svelte';

  let { task, courseId }: { task: Task; courseId: number } = $props();
  const ce = task.contentExtra || {};
  const src = String(ce.src || '').trim();
  const hasSrc = /^https?:\/\//i.test(src);
  const localPath = String(ce.localPath || '').trim();
  let localUrl = $state('');
  let localIsImage = $state(false);
  let localFailed = $state(false);

  function openExternal() {
    if (hasSrc) window.api.openExternal(src);
  }
  async function openLocal() {
    if (!localPath) return;
    const ok = await window.api.openMaterial(courseId, localPath).catch(() => false);
    if (!ok) app.taskMsg = 'Не вдалося відкрити локальний файл довідника.';
  }
  onMount(() => {
    registerMech(() => ({}), () => []);
    if (localPath) {
      window.api.assetDataUrl(courseId, localPath).then(u => {
        if (u) { localUrl = u; localIsImage = /^data:image\//i.test(u); }
        else localFailed = true;
      }).catch(() => { localFailed = true; });
    }
  });
  onDestroy(unregisterMech);
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
    <div>
      <div class="text-[17px] font-bold text-[#3d1a73]">{task.name || 'Довідник'}</div>
      {#if task.description}<div class="mt-1 whitespace-pre-wrap text-[14px] text-[#5b4a7a]">{task.description}</div>{/if}
    </div>
    {#if hasSrc}
      <button type="button" class="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#c9bce8] bg-[#faf7ff] px-3 py-2 text-[14px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={openExternal}><i class="ti ti-external-link"></i>Відкрити в браузері</button>
    {/if}
  </div>
  {#if localUrl}
    {#if localIsImage}
      <button type="button" class="mb-3 block max-w-full cursor-zoom-in rounded-[12px] border border-[#e3d9f2] bg-white p-0" title="Збільшити картинку" aria-label="Збільшити картинку" onclick={() => { app.imageModal = localUrl; }}>
        <img src={localUrl} alt={task.name || 'Довідник'} class="block h-auto w-auto max-w-full rounded-[11px] object-contain" style="max-height: 70vh" />
      </button>
    {:else}
      <iframe src={localUrl} title={task.name || 'Довідник'} class="mb-3 h-[70vh] min-h-[440px] w-full rounded-[12px] border border-[#e3d9f2] bg-white" allowfullscreen></iframe>
    {/if}
  {:else if hasSrc}
    <iframe src={src} title={task.name || 'Довідник'} class="h-[70vh] min-h-[440px] w-full rounded-[12px] border border-[#e3d9f2] bg-white" allowfullscreen allow="fullscreen; clipboard-read; clipboard-write" referrerpolicy="no-referrer-when-downgrade"></iframe>
    <div class="mt-2 text-[13px] text-[#7a6a94]">Довідник відкривається в інтернеті. Якщо вбудоване вікно порожнє, натисни «Відкрити в браузері».</div>
  {:else if localPath && !localFailed}
    <div class="rounded-[12px] border border-dashed border-[#cfc0ec] bg-[#faf7ff] p-4 text-[#7a6a94]">Завантажуємо локальний довідник…</div>
  {:else}
    <div class="rounded-[12px] border border-dashed border-[#cfc0ec] bg-[#faf7ff] p-4 text-[#7a6a94]">Довідник недоступний.</div>
  {/if}
  {#if localPath && localUrl}
    <button type="button" class="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#c9bce8] bg-white px-3 py-2 text-[14px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={openLocal}><i class="ti ti-file-text"></i>Відкрити локальний файл</button>
  {/if}
</div>
