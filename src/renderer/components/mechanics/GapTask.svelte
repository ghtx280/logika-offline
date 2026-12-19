<script lang="ts">
  import type { Task } from '../../lib/types';
  import { gapGrade, gapValuesFromSaved, shuffled } from '../../lib/mechanics';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import { app } from '../../lib/state.svelte';
  import { sanitizeHtml } from '../../lib/sanitizeHtml';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const ce = task.contentExtra || {};
  const isDnd = ce.gapType === 'dnd';
  const savedVals = gapValuesFromSaved(saved && saved.answers);
  const correctById: Record<string, string> = {};
  const order: string[] = [];
  const safeHtml = sanitizeHtml(ce.html || '');
  const probe = document.createElement('div'); probe.innerHTML = safeHtml;
  probe.querySelectorAll('[data-gap]').forEach(g => {
    correctById[g.id] = (g.textContent || '').trim();
    order.push(g.id);
  });
  const answers = order.map(id => ({ text: correctById[id], correct: true }));
  const seen = new Set(answers.map(a => a.text));
  const wrong: { text: string; correct: boolean }[] = [];
  for (const w of (ce.wrongAnswerList || [])) { const t = String(w.text || ''); if (!seen.has(t)) { seen.add(t); wrong.push({ text: t, correct: false }); } }
  const chips = shuffled([...wrong, ...answers], 'gap-' + task.id).map((c, idx) => ({ ...c, key: (c.correct ? 'C' : 'W') + '|||' + c.text + '|||' + idx }));

  let values = $state<Record<string, string>>({ ...savedVals });
  function seedValueKeys() {
    const out: Record<string, string> = {}; const taken = new Set<string>();
    for (const id of order) {
      const t = values[id]; if (!t) continue;
      const c = chips.find(x => x.text === t && !taken.has(x.key));
      if (c) { out[id] = c.key; taken.add(c.key); }
    }
    return out;
  }
  let valueKeys = $state<Record<string, string>>(seedValueKeys());
  let selectedChip = $state<string | null>(null);
  let dragKey = $state<string | null>(null);
  let draggingKey = $state<string | null>(null);
  let overId = $state<string | null>(null);
  let holder: HTMLDivElement | undefined = $state();
  let built = false;
  let measureCanvas: HTMLCanvasElement | null = null;
  function measureTextWidth(text: string, el: HTMLElement): number {
    const cs = getComputedStyle(el);
    if (!measureCanvas) measureCanvas = document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    if (!ctx) return text.length * 9;
    ctx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    return ctx.measureText(text).width;
  }

  const usedKeys = $derived(new Set(Object.values(valueKeys).filter(Boolean)));

  function collect() { return { answers: { gapMap: { ...values } }, grade: gapGrade(correctById, values) }; }
  function missing() {
    const ids = Object.keys(correctById);
    const empty = ids.filter(k => !String(values[k] || '').trim()).length;
    if (!ids.length) return ['У цій задачі немає полів для відповіді.'];
    if (empty) return ['Заповни всі пропуски — порожніх ще ' + empty + ' із ' + ids.length + '.'];
    return [];
  }
  onMount(() => registerMech(collect, missing));
  onDestroy(unregisterMech);

  function placeChip(key: string, id: string) {
    const c = chips.find(x => x.key === key);
    if (!c) return;
    values[id] = c.text; valueKeys[id] = key; selectedChip = null;
    dragKey = null; draggingKey = null; overId = null;
  }
  function clickGap(id: string) {
    if (selectedChip) { placeChip(selectedChip, id); return; }
    if (values[id]) { values[id] = ''; delete valueKeys[id]; return; }
  }
  function syncDom() {
    if (!holder) return;
    holder.querySelectorAll(isDnd ? 'button.gapin' : 'input.gapin').forEach((el: any) => {
      const id = el.dataset.gapid;
      if (isDnd) {
        el.textContent = values[id] || '';
        el.classList.toggle('filled', !!values[id]);
        el.classList.toggle('drag-over', overId === id);
      } else if (document.activeElement !== el) el.value = values[id] || '';
    });
  }
  $effect(() => {
    values; valueKeys; overId; selectedChip;
    syncDom();
  });
  onMount(() => {
    if (!holder) return;
    holder.innerHTML = safeHtml;
    holder.querySelectorAll('[data-gap]').forEach((gapEl: any) => {
      const id = gapEl.id;
      if (isDnd) {
        const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'gapin'; btn.dataset.gapid = id;
        btn.onclick = () => clickGap(id);
        btn.addEventListener('dragover', (e) => { e.preventDefault(); overId = id; });
        btn.addEventListener('dragleave', () => { if (overId === id) overId = null; });
        btn.addEventListener('drop', (e) => { e.preventDefault(); overId = null; const k = e.dataTransfer?.getData('text/plain') || dragKey; if (k) placeChip(k, id); });
        gapEl.replaceWith(btn);
      } else {
        const inp = document.createElement('input'); inp.type = 'text'; inp.className = 'gapin'; inp.dataset.gapid = id;
        const ans = correctById[id] || '';
        inp.value = values[id] || '';
        inp.addEventListener('input', () => { values[id] = inp.value; });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
        inp.autocomplete = 'off'; inp.spellcheck = false;
        gapEl.replaceWith(inp);
        inp.style.width = Math.max(12, Math.ceil(measureTextWidth(ans, inp)) + 2) + 'px';
      }
    });
    holder.querySelectorAll('img').forEach((img) => {
      const el = img as HTMLImageElement;
      const rawSrc = el.getAttribute('src') || '';
      if (rawSrc.startsWith('assets/')) {
        window.api.assetDataUrl(courseId, rawSrc).then(u => { if (u && el.isConnected) el.src = u; }).catch(() => {});
      }
      el.classList.add('cursor-zoom-in');
      el.title = 'Збільшити картинку';
      el.style.maxHeight = '180px';
      el.style.maxWidth = '100%';
      el.style.width = 'auto';
      el.style.height = 'auto';
      el.style.objectFit = 'contain';
      el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const s = el.currentSrc || el.src; if (s) app.imageModal = s; };
    });
    holder.querySelectorAll('a[href]').forEach((a) => {
      const el = a as HTMLAnchorElement;
      const href = el.getAttribute('href') || '';
      if (/^https?:\/\//i.test(href)) {
        el.setAttribute('target', '_blank');
        el.setAttribute('rel', 'noopener noreferrer');
        el.onclick = (e) => { e.preventDefault(); e.stopPropagation(); window.api.openExternal(href); };
      }
    });
    built = true;
    syncDom();
  });
</script>
{#if isDnd}
  <div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
    <div class="mb-2 text-[13px] font-semibold text-[#7a6a94]">Перетягни варіант у пропуск у коді. Або натисни на варіант, а потім на пропуск. Повторний клік по пропуску прибирає відповідь.</div>
    <div class="mb-3 flex flex-wrap gap-2">
      {#each chips as c (c.key)}
        {#if !usedKeys.has(c.key)}
          <button type="button" class="gapbank-chip {selectedChip === c.key ? 'selected' : ''}"
            draggable="true"
            ondragstart={(e) => {
              dragKey = c.key;
              e.dataTransfer?.setData('text/plain', c.key);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
              setTimeout(() => { if (dragKey === c.key) draggingKey = c.key; }, 0);
            }}
            ondragend={() => { dragKey = null; draggingKey = null; overId = null; }}
            style={draggingKey === c.key ? 'position:fixed;left:-9999px;top:-9999px;pointer-events:none;' : ''}
            onclick={() => { selectedChip = selectedChip === c.key ? null : c.key; }}>{c.text}</button>
        {/if}
      {/each}
    </div>
    <div bind:this={holder}></div>
  </div>
{:else}
  <div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
    <div bind:this={holder}></div>
  </div>
{/if}
