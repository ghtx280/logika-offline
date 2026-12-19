<script lang="ts">
  import ZoomBadge from './ui/ZoomBadge.svelte';
  let { md, courseId, maxW = 204, maxH = 64 }: { md: any; courseId: number; maxW?: number; maxH?: number } = $props();
  let src = $state('');
  let failed = $state(false);
  $effect(() => {
    src = ''; failed = false;
    if (md?.localPath) window.api.assetDataUrl(courseId, md.localPath).then(u => { if (u) src = u; else failed = true; }).catch(() => { failed = true; });
    else if (md?.url) src = md.url;
    else failed = true;
  });
</script>
{#if src}
  <span class="relative inline-flex shrink-0 items-center justify-center rounded-[8px] border border-[#e3d9f2] bg-white">
    <img {src} alt="варіант" class="block w-auto object-contain" style="max-width: {maxW}px; max-height: {maxH}px" onerror={() => { failed = true; src = ''; }} />
    <ZoomBadge {src} />
  </span>
{:else if failed}
  <span class="inline-flex items-center gap-[7px] rounded-[8px] border border-dashed border-[#c4b5fd] bg-[#f3efff] px-3 py-2 text-[13px] font-semibold text-[#6d28d9]"><i class="ti ti-photo"></i> картинка</span>
{/if}
