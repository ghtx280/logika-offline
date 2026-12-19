<script lang="ts">
  import { app } from '../lib/state.svelte';
</script>
{#if app.resetModal}
  <div role="presentation" class="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4" onclick={(e) => { if (e.target === e.currentTarget) app.resetModal = false; }} onkeydown={(e) => { if (e.key === 'Escape') app.resetModal = false; }}>
    <div class="w-full max-w-[440px] rounded-[20px] bg-white p-6 shadow-[0_22px_55px_rgba(0,0,0,0.3)]">
      <h3 class="mb-3 mt-0 text-xl font-bold">Скинути код до шаблону?</h3>
      <p class="mb-5 leading-[1.5] text-[#4b3866]">Поточний код буде замінено шаблоном задачі. Цю дію не можна скасувати.</p>
      <div class="flex items-center gap-2.5">
        <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={() => { app.resetModal = false; }}>Скасувати</button>
        <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-3 py-2 text-sm text-[#3d1a73] hover:bg-violet-50" onclick={() => { app.resetModal = false; app.resetCodeRequest = (app.resetCodeRequest || 0) + 1; }}>Так, скинути</button>
      </div>
    </div>
  </div>
{/if}
