<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { syncLoaderAction } from '../lib/flow';
</script>
{#if app.loader.open}
  <div class="fixed inset-0 z-[200] flex items-center justify-center bg-[rgba(30,10,60,0.72)] p-4">
    <div class="w-full max-w-[480px] rounded-[22px] bg-white p-7 shadow-[0_26px_70px_rgba(0,0,0,0.35)]">
      <div class="mb-4 flex items-center gap-3">
        <div class="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#ede4ff]"><span class="spinner"></span></div>
        <div>
          <h3 class="m-0 text-[19px] font-bold">{app.loader.title}</h3>
          <p class="m-0 text-[13px] text-[#7a6a94]">{app.loader.subtitle}</p>
        </div>
      </div>
      <div class="progress-track mb-1.5"><div class="progress-fill" style="width: {app.loader.percent}%"></div></div>
      <div class="mb-3 text-right text-[13px] font-extrabold text-[#5b21b6]">{Math.round(app.loader.percent)}%</div>
      <div class="max-h-[220px] overflow-y-auto">
        {#each app.loader.steps as st, i (i)}
          <div class="step-line {st.state}"><span class="step-ic">{#if st.state === 'done'}<i class="ti ti-check text-[13px]"></i>{:else if st.state === 'error'}<i class="ti ti-exclamation-mark text-[13px]"></i>{:else if st.state === 'active'}<span class="step-dot"></span>{/if}</span><span>{st.label}</span></div>
        {/each}
      </div>
      {#if app.loader.note}<p class="m-0 mt-2 text-[12px] leading-[1.45] text-[#7a6a94]">{app.loader.note}</p>{/if}
      {#if app.loader.syncMode && app.loader.actionsVisible}
        <div class="mt-4 flex items-center justify-end gap-2.5">
          <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] font-medium text-[#3d1a73] hover:bg-violet-50" onclick={() => syncLoaderAction('cancel')}>Скасувати</button>
          <button type="button" class="inline-flex cursor-pointer items-center justify-center rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={() => syncLoaderAction('offline')}>Продовжити офлайн</button>
        </div>
      {/if}
    </div>
  </div>
{/if}
