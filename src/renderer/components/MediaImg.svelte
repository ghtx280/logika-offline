<script lang="ts">
  import { app } from '../lib/state.svelte';
  import ZoomBadge from './ui/ZoomBadge.svelte';
  let { md, courseId, cls = '', style = '', zoom = 'none' }: { md: any; courseId: number; cls?: string; style?: string; zoom?: 'none' | 'click' | 'badge' } = $props();
  let src = $state('');
  $effect(() => {
    src = '';
    if (md?.localPath) window.api.assetDataUrl(courseId, md.localPath).then(u => { if (u) src = u; });
    else if (md?.url) src = md.url;
  });
  function openZoom(e: Event) {
    e.preventDefault(); e.stopPropagation();
    if (src) app.imageModal = src;
  }
</script>
{#if src}
  {#if zoom === 'click'}
    <button type="button" class="block max-w-full cursor-zoom-in border-0 bg-transparent p-0" title="Збільшити картинку" aria-label="Збільшити картинку" onclick={openZoom}>
      <img {src} alt="картинка" class={(cls || 'mt-1 block h-auto max-w-full rounded-[10px] border border-[#e3d9f2]') + ' cursor-zoom-in'} {style} onerror={() => { src = ''; }} />
    </button>
  {:else}
    <img {src} alt="картинка" class={cls || 'mt-1 block h-auto max-w-full rounded-[10px] border border-[#e3d9f2]'} {style} onerror={() => { src = ''; }} />
    {#if zoom === 'badge'}<ZoomBadge {src} />{/if}
  {/if}
{:else}
  <span class="inline-flex items-center gap-[7px] rounded-[10px] border border-dashed border-[#c4b5fd] bg-[#f3efff] px-3 py-2 font-semibold text-[#6d28d9]"><i class="ti ti-photo"></i> картинка</span>
{/if}
