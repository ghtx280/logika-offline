<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { showCourses, logout } from '../lib/flow';
  let open = $state(false);
  let rootEl: HTMLDivElement | undefined = $state();
  $effect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (rootEl && !rootEl.contains(e.target as Node)) open = false; };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') open = false; };
    document.addEventListener('click', onDoc, true);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onDoc, true); window.removeEventListener('keydown', onKey); };
  });
</script>
<div class="relative" bind:this={rootEl}>
  <button type="button" class="inline-flex items-center justify-center gap-1.5 rounded-full border-[1.5px] border-[#e3d9f2] bg-white py-1.5 pl-[7px] pr-3 font-bold text-[#3d1a73] hover:bg-violet-50" aria-expanded={open} aria-haspopup="menu" onclick={(e) => { e.stopPropagation(); open = !open; }}>
    <span class="inline-flex h-[30px] w-[30px] items-center justify-center rounded-full bg-gradient-to-br from-[#7c3aed] to-[#5b21b6] text-sm font-extrabold text-white">{((app.me?.fullName || app.me?.login || '?').trim().charAt(0)).toUpperCase()}</span>
    <span>{app.me?.fullName || app.me?.login}</span><i class="ti ti-chevron-down"></i>
  </button>
  {#if open}
    <div class="absolute right-0 top-[calc(100%+8px)] z-[90] min-w-[210px] rounded-[14px] border border-[#e7ddf7] bg-white p-1.5 shadow-[0_16px_40px_rgba(50,10,110,0.18)]">
      <button type="button" class="flex w-full items-center justify-start gap-2 rounded-[9px] bg-transparent px-3 py-2.5 text-[#3d1a73] hover:bg-[#f5f0ff]" onclick={() => { open = false; app.settingsMsg = { text: '', kind: '' }; app.settingsOpen = true; }}><i class="ti ti-settings"></i>Налаштування</button>
      <button type="button" class="flex w-full items-center justify-start gap-2 rounded-[9px] bg-transparent px-3 py-2.5 text-[#3d1a73] hover:bg-[#f5f0ff]" onclick={() => { open = false; showCourses(); }}><i class="ti ti-books"></i>До списку курсів</button>
      <div class="mx-2 my-1 h-px bg-[#eee3fb]"></div>
      <button type="button" class="flex w-full items-center justify-start gap-2 rounded-[9px] bg-transparent px-3 py-2.5 text-[#b3261e] hover:bg-[#fdecea]" onclick={() => { open = false; logout(); }}><i class="ti ti-logout"></i>Вийти з профілю</button>
    </div>
  {/if}
</div>
