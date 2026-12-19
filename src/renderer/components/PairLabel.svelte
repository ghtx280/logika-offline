<script lang="ts">
  import { itemText } from '../lib/mechanics';
  import MediaImg from './MediaImg.svelte';
  let { item, courseId, imgH = 72 }: { item: any; courseId: number; imgH?: number } = $props();
  const v = $derived((item && item.value) || item || {});
  const txt = $derived(itemText(item));
</script>
{#if v.mediaDto}
  <span class="relative inline-block align-top rounded-[10px] border border-[#e3d9f2]"><MediaImg md={v.mediaDto} {courseId} zoom="badge" cls="block w-auto max-w-full rounded-[9px] object-contain" style="height: {imgH}px" /></span>
  {#if txt && !txt.startsWith('[картинка')}<span> {txt}</span>{/if}
{:else if item && item.type === 'image'}
  <span class="inline-flex items-center gap-[7px] rounded-[10px] border-[1.5px] border-dashed border-[#c4b5fd] bg-[#f3efff] px-3 py-2 font-semibold text-[#6d28d9]"><i class="ti ti-photo"></i> картинка</span>
{:else}
  {txt}
{/if}
