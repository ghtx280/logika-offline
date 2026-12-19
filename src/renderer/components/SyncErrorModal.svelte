<script lang="ts">
  import { app } from '../lib/state.svelte';
</script>
{#if app.syncError}
  <div class="fixed inset-0 z-[210] flex items-center justify-center bg-[rgba(30,10,60,0.72)] p-4">
    <div class="w-full max-w-[520px] rounded-[22px] bg-white p-7 shadow-[0_26px_70px_rgba(0,0,0,0.35)]">
      <div class="mb-3 flex items-center gap-3"><div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#fdecea] text-[#b3261e]"><i class="ti ti-exclamation-mark text-[22px]"></i></div><h3 class="m-0 text-xl font-bold">Синхронізація не вдалася</h3></div>
      <p class="mb-3 text-[15px] leading-[1.5] text-[#4b3866]">{app.syncError.human}</p>
      <details class="mb-4"><summary class="cursor-pointer text-[12px] font-semibold text-[#7a6a94]">Технічні деталі</summary><div class="mt-1.5 max-h-[110px] overflow-auto break-words rounded-[10px] bg-[#f7f4fc] p-2.5 text-[11px] leading-[1.5] text-[#505069]">{app.syncError.tech}</div></details>
      <div class="flex flex-wrap items-center justify-end gap-2.5">
        <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] font-medium text-[#3d1a73] hover:bg-violet-50" onclick={() => { app.syncChoice?.('offline'); app.syncChoice = null; }}>Залишитись на неактуальній версії</button>
        <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={() => { app.syncChoice?.('retry'); app.syncChoice = null; }}><i class="ti ti-refresh"></i>Спробувати ще</button>
      </div>
    </div>
  </div>
{/if}
