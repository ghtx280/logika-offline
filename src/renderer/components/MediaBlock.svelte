<script lang="ts">
  import type { Task } from '../lib/types';
  import { mediaViewFor } from '../lib/mediaView';
  import { app } from '../lib/state.svelte';
  let { task, courseId }: { task: Task; courseId: number } = $props();
  const mediaView = $derived(mediaViewFor(task.mechanicType));
  let urls = $state<Record<string, string>>({});
  const items = $derived((task.contentExtra?.media?.image || []).filter((m: any) => m && m.mediaDto && (m.mediaDto.localPath || m.mediaDto.url)));
  $effect(() => {
    for (const m of items) {
      const md = m.mediaDto;
      if (md?.localPath && !urls[md.localPath]) {
        window.api.assetDataUrl(courseId, md.localPath).then(u => { if (u) urls[md.localPath!] = u; });
      }
    }
  });
  function openLink(link: string) {
    const u = String(link || '').trim();
    if (/^https?:\/\//i.test(u)) window.api.openExternal(u);
  }
  async function openLocal(path: string, name?: string) {
    if (!path) return;
    const ok = await window.api.openMaterial(courseId, path).catch(() => false);
    if (!ok) app.taskMsg = 'Не вдалося відкрити матеріал' + (name ? ': ' + name : '') + '.';
  }
</script>
{#if items.length}
  <div class="mb-3 flex flex-wrap gap-2">
    {#each items as m}
      {@const md = m.mediaDto}
      {@const src = md.localPath ? urls[md.localPath] : md.url}
      {@const link = String(m.link || '').trim()}
      {@const local = String(m.localPath || '').trim()}
      {#if src}
        <div class="max-w-full">
          {#if link}
            <button type="button" class="block max-w-full cursor-pointer rounded-[12px] border border-[#e3d9f2] bg-white p-0 text-left hover:border-[#b794e8]" title="Відкрити в браузері" aria-label="Відкрити в браузері" onclick={() => openLink(link)}>
              <img {src} alt={m.description || m.title || 'картинка'} class="block h-auto w-auto max-w-full rounded-[11px] object-contain" style="max-height: {mediaView.blockMaxH}px" onerror={(e) => { const btn = (e.currentTarget as HTMLImageElement).closest('button'); if (btn) btn.style.display = 'none'; }} />
            </button>
          {:else}
            <button type="button" class="block max-w-full cursor-zoom-in rounded-[12px] border border-[#e3d9f2] bg-white p-0" title="Збільшити картинку" aria-label="Збільшити картинку" onclick={() => { app.imageModal = src; }}>
              <img {src} alt={m.description || m.title || 'картинка'} class="block h-auto w-auto max-w-full rounded-[11px] object-contain" style="max-height: {mediaView.blockMaxH}px" onerror={(e) => { const btn = (e.currentTarget as HTMLImageElement).closest('button'); if (btn) btn.style.display = 'none'; }} />
            </button>
          {/if}
          {#if link || local}
            <div class="mt-1.5 flex flex-wrap gap-2">
              {#if link}
                <button type="button" class="inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border border-[#c9bce8] bg-[#faf7ff] px-2.5 py-1.5 text-[13px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={() => openLink(link)}><i class="ti ti-external-link"></i>Відкрити в браузері</button>
              {/if}
              {#if local}
                <button type="button" class="inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border border-[#c9bce8] bg-white px-2.5 py-1.5 text-[13px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={() => openLocal(local, m.description || m.title)}><i class="ti ti-file-text"></i>Відкрити файл</button>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    {/each}
  </div>
{/if}
