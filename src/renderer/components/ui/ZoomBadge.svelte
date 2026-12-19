<script lang="ts">
  import { app } from '../../lib/state.svelte';
  let { src }: { src: string } = $props();
</script>
{#if src}
  <span class="absolute -right-2 -top-2 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border border-violet-200 bg-white text-[13px] text-[#6d28d9] shadow"
    role="button" tabindex="0" title="Збільшити картинку" aria-label="Збільшити картинку"
    onmousedown={(e) => { e.stopPropagation(); }}
    onclick={(e) => { e.preventDefault(); e.stopPropagation(); app.imageModal = src; }}
    onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); app.imageModal = src; } }}>
    <i class="ti ti-zoom-in"></i>
  </span>
{/if}
