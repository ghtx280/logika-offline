<script lang="ts">
  import { app } from '../lib/state.svelte';
</script>
{#if app.update.phase === 'downloading' || app.update.phase === 'installing'}
  <div class="fixed inset-0 z-[300] flex items-center justify-center bg-[rgba(30,10,60,0.82)] p-4">
    <div class="w-full max-w-[420px] rounded-[22px] bg-white p-7 text-center shadow-[0_26px_70px_rgba(0,0,0,0.35)]">
      <div class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#ede4ff]"><span class="spinner lg"></span></div>
      <h3 class="mb-2 mt-0 text-xl font-bold">Оновлення Logika Offline</h3>
      <p class="mb-4 text-[14px] leading-[1.5] text-[#4b3866]">{app.update.phase === 'downloading' ? 'Завантажуємо нову версію ' + (app.update.latest || '') + '… Програма перезапуститься автоматично.' : 'Встановлюємо оновлення ' + (app.update.latest || '') + ' і перезапускаємо програму…'}</p>
      <div class="progress-track mb-1.5"><div class="progress-fill" style="width: {app.update.phase === 'installing' ? 100 : (app.update.percent || 0)}%"></div></div>
      <div class="text-[13px] font-extrabold text-[#5b21b6]">{app.update.phase === 'installing' ? 100 : Math.round(app.update.percent || 0)}%</div>
      <button type="button" class="mt-4 inline-flex cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] font-medium text-[#3d1a73] hover:bg-violet-50" onclick={() => { window.api.postponeUpdate().catch(() => {}); }}>Відкласти оновлення</button>
    </div>
  </div>
{/if}
