<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { sanitizeHtml } from '../lib/sanitizeHtml';

  let { html = '', courseId, className = '', imgMaxH = 200, trimPre = false }: {
    html?: string; courseId: number; className?: string; imgMaxH?: number; trimPre?: boolean;
  } = $props();
  let el: HTMLDivElement | undefined = $state();
  const safeHtml = $derived(sanitizeHtml(html || ''));

  function trimPreContent(pre: Element) {
    const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const t = n as Text;
      if ((t.nodeValue || '').trim() !== '') nodes.push(t);
    }
    if (!nodes.length) { pre.textContent = (pre.textContent || '').trim(); return; }
    const first = nodes[0], last = nodes[nodes.length - 1];
    first.nodeValue = (first.nodeValue || '').replace(/^\s+/, '');
    last.nodeValue = (last.nodeValue || '').replace(/\s+$/, '');
  }

  $effect(() => {
    void safeHtml; void courseId; void trimPre; void imgMaxH;
    if (!el) return;
    for (const img of [...el.querySelectorAll('img')]) {
      const rawSrc = img.getAttribute('src') || '';
      if (rawSrc.startsWith('assets/')) {
        window.api.assetDataUrl(courseId, rawSrc).then(u => { if (u && img.isConnected) img.src = u; }).catch(() => {});
      }
      img.classList.add('cursor-zoom-in');
      img.title = 'Збільшити картинку';
      img.setAttribute('role', 'button');
      img.tabIndex = 0;
      img.style.maxHeight = imgMaxH + 'px';
      img.style.maxWidth = '100%';
      img.style.width = 'auto';
      img.style.height = 'auto';
      img.style.objectFit = 'contain';
      const open = (e: Event) => { e.preventDefault(); e.stopPropagation(); const s = img.currentSrc || img.src; if (s) app.imageModal = s; };
      img.onclick = open;
      img.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); };
    }
    if (trimPre) {
      for (const pre of el.querySelectorAll('pre')) trimPreContent(pre);
    }
    el.querySelectorAll('a[href]').forEach(a => {
      const href = a.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        (a as HTMLElement).onclick = (e) => { e.preventDefault(); e.stopPropagation(); window.api.openExternal(href); };
      }
    });
  });
</script>
<div bind:this={el} class={className}>{@html safeHtml}</div>
