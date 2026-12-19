<script lang="ts">
  import type { Task } from '../../lib/types';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import MediaImg from '../MediaImg.svelte';
  import { stripHtml } from '../../lib/helpers';
  import { app } from '../../lib/state.svelte';
  import { mediaViewFor } from '../../lib/mediaView';
  import RichHtml from '../RichHtml.svelte';

  let { task, courseId }: { task: Task; courseId: number } = $props();
  const mediaView = mediaViewFor(task.mechanicType);
  const ce = task.contentExtra || {};
  const media = ce.media || {};
  const images: any[] = Array.isArray(media.image) ? media.image : [];
  const items: { name: string; localPath?: string; link?: string }[] = [];
  for (const m of task.materials || []) items.push({ name: m.name || 'Матеріал', localPath: m.localPath, link: m.link });
  for (const g of media.google || []) {
    if (g.localPath) items.push({ name: g.description || g.title || 'Довідник', localPath: g.localPath, link: g.link || g.url });
    else if (g.url || g.link) items.push({ name: g.description || g.title || 'Довідник', link: g.link || g.url });
  }
  const title = String(task.title || '').trim();
  const descPlain = String(task.description || '').trim();
  const showTitle = !!title && (!descPlain || stripHtml(descPlain) !== title);
  const bg = ce.backgroundImage || null;
  let bgUrl = $state('');
  let bgTried = false;

  async function resolveBackground() {
    if (!bg || bgTried) return;
    bgTried = true;
    if (bg.url) { bgUrl = String(bg.url); return; }
    if (bg.localPath) {
      const u = await window.api.assetDataUrl(courseId, bg.localPath).catch(() => null);
      if (u) bgUrl = u;
      return;
    }
    if (bg.id != null) {
      for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
        const u = await window.api.assetDataUrl(courseId, 'assets/media/' + bg.id + '.' + ext).catch(() => null);
        if (u) { bgUrl = u; break; }
      }
    }
  }
  function openLink(link?: string) {
    const u = String(link || '').trim();
    if (/^https?:\/\//i.test(u)) window.api.openExternal(u);
  }
  async function openMaterialItem(it: { localPath?: string; link?: string; name: string }) {
    if (it.localPath) {
      const ok = await window.api.openMaterial(courseId, it.localPath).catch(() => false);
      if (!ok) app.taskMsg = 'Не вдалося відкрити матеріал: ' + it.name;
    } else if (it.link) openLink(it.link);
  }
  async function openImageMaterial(path: string, name?: string) {
    if (!path) return;
    const ok = await window.api.openMaterial(courseId, path).catch(() => false);
    if (!ok) app.taskMsg = 'Не вдалося відкрити матеріал' + (name ? ': ' + name : '') + '.';
  }
  function positionClasses(): string {
    if (!ce.position) return '';
    const parts = String(ce.position).split('-');
    const v = parts[0], h = parts[1] || 'center';
    const items = v === 'top' ? 'items-start' : v === 'bottom' ? 'items-end' : 'items-center';
    const text = h === 'left' ? 'text-left' : h === 'right' ? 'text-right' : 'text-center';
    return items + ' ' + text;
  }
  const posCls = $derived(positionClasses());
  onMount(() => {
    registerMech(() => ({}), () => []);
    resolveBackground();
  });
  onDestroy(unregisterMech);
</script>
<div class="flex flex-col rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)] {posCls}">
  {#if bgUrl}
    <button type="button" class="mb-3 block max-w-full cursor-zoom-in overflow-hidden rounded-[12px] border border-[#e3d9f2] bg-white p-0" title="Збільшити картинку" aria-label="Збільшити картинку" onclick={() => { app.imageModal = bgUrl; }}>
      <img src={bgUrl} alt={title || 'Фонова картинка'} class="block h-auto w-full max-w-full object-contain" style="max-height: {mediaView.achievementImgMaxH}px" />
    </button>
  {/if}
  {#if showTitle}<div class="mb-2 text-[16px] font-bold leading-snug text-[#3d1a73]">{title}</div>{/if}
  {#if task.descriptionHtml}<RichHtml html={task.descriptionHtml} {courseId} className="mb-3" imgMaxH={300} />{:else if descPlain}<div class="mb-3 whitespace-pre-wrap">{stripHtml(descPlain)}</div>{/if}
  {#each images as m, idx (m.id || idx)}
    {@const md = m.mediaDto}
    {@const link = String(m.link || '').trim()}
    {@const local = String(m.localPath || '').trim()}
    {#if (md && (md.localPath || md.url)) || link || local}
      <div class="mb-3 flex flex-col {posCls === 'items-center text-center' ? 'items-center' : 'items-start'}">
        {#if md && (md.localPath || md.url)}
          {#if link}
            <button type="button" class="block max-w-full cursor-pointer border-0 bg-transparent p-0" title="Відкрити в браузері" aria-label="Відкрити в браузері" onclick={() => openLink(link)}>
              <MediaImg {md} {courseId} zoom="none" cls="mb-0 block h-auto w-auto max-w-full rounded-[12px] border border-[#e3d9f2] bg-white object-contain hover:border-[#8b5cf6]" style="max-height: {mediaView.achievementImgMaxH}px" />
            </button>
          {:else}
            <MediaImg {md} {courseId} zoom="click" cls="mb-0 block h-auto w-auto max-w-full rounded-[12px] border border-[#e3d9f2] bg-white object-contain" style="max-height: {mediaView.achievementImgMaxH}px" />
          {/if}
        {/if}
        {#if link || local}
          <div class="mt-2 flex flex-wrap gap-2">
            {#if link}
              <button type="button" class="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#c9bce8] bg-[#faf7ff] px-3 py-2 text-[14px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={() => openLink(link)}><i class="ti ti-external-link"></i>Відкрити в браузері</button>
            {/if}
            {#if local}
              <button type="button" class="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border-[1.5px] border-[#c9bce8] bg-white px-3 py-2 text-[14px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]" onclick={() => openImageMaterial(local, m.description || m.title)}><i class="ti ti-file-text"></i>Відкрити файл</button>
            {/if}
          </div>
        {/if}
      </div>
    {/if}
  {/each}
  {#each items as it}
    <button type="button" class="mb-2 flex w-full cursor-pointer items-center justify-start gap-2.5 rounded-[12px] border-[1.5px] border-[#e3d9f2] bg-[#faf7ff] px-4 py-3 text-left font-semibold text-[#3d1a73] hover:bg-[#f3ecff]" onclick={() => openMaterialItem(it)}>
      <i class="ti ti-file-text text-[20px] text-[#6d28d9]"></i><span>{it.name}</span>
      <span class="ml-auto text-[12px] font-normal text-[#7a6a94]">{it.localPath ? 'офлайн' : 'інтернет'}</span>
    </button>
  {/each}
  {#if !title && !descPlain && !task.descriptionHtml && !bgUrl && !images.length && !items.length}
    <p class="m-0 text-[#7a6a94]">Матеріал переглянуто.</p>
  {/if}
</div>
