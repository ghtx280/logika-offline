<script lang="ts">
  import { app } from '../lib/state.svelte';
</script>
{#if app.imageModal}
  <div role="dialog" aria-modal="true" tabindex="-1" class="fixed inset-0 z-[110] flex cursor-zoom-out items-center justify-center bg-[rgba(20,10,35,0.85)] p-4" onclick={(e) => { if (e.target === e.currentTarget) app.imageModal = ''; }} onkeydown={(e) => { if (e.key === 'Escape') app.imageModal = ''; }}>
    <img src={app.imageModal} alt="Збільшена картинка" class="max-h-[92vh] w-auto max-w-[94vw] rounded-xl bg-white object-contain p-2 shadow-2xl" />
    <button type="button" class="absolute right-4 top-4 inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-white text-[#3d1a73] shadow hover:bg-violet-50" title="Закрити" aria-label="Закрити" onclick={() => { app.imageModal = ''; }}><i class="ti ti-x"></i></button>
  </div>
{/if}
