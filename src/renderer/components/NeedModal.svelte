<script lang="ts">
  import { app } from '../lib/state.svelte';
</script>
{#if app.needModal}
  <div role="presentation" class="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4" onclick={(e) => { if (e.target === e.currentTarget) app.needModal = null; }} onkeydown={(e) => { if (e.key === 'Escape') app.needModal = null; }}>
    <div class="w-full max-w-[460px] rounded-[20px] bg-white p-6 shadow-[0_22px_55px_rgba(0,0,0,0.3)]">
      <div class="mb-3 flex items-center gap-3"><div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#ede4ff] text-[#6d28d9]"><i class="ti ti-exclamation-mark text-[22px]"></i></div><h3 class="m-0 text-xl font-bold">Ще не все готово</h3></div>
      <div class="mb-5 text-[15px] leading-[1.55] text-[#4b3866]">
        {#each app.needModal as m}<div class="mb-1.5 flex items-start gap-2.5"><span class="mt-[8.5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#6d28d9]"></span><span>{m}</span></div>{/each}
      </div>
      <div class="flex items-center justify-end"><button type="button" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={() => { app.needModal = null; }}>Зрозуміло</button></div>
    </div>
  </div>
{/if}
