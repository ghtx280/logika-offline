<script lang="ts">
  import type { Task, EssayAttachment } from '../../lib/types';
  import { registerMech, unregisterMech } from '../../lib/mech.svelte';
  import { onMount, onDestroy } from 'svelte';
  import MediaBlock from '../MediaBlock.svelte';
  import { stripHtml } from '../../lib/helpers';
  import RichHtml from '../RichHtml.svelte';
  import { app } from '../../lib/state.svelte';

  let { task, saved, courseId }: { task: Task; saved: any; courseId: number } = $props();
  const a = saved?.answers;
  const initialText = typeof a === 'string' ? a : (a && (a.text ?? a.content)) || '';
  const initialAttachment: EssayAttachment | null = (a && typeof a === 'object' && a.attachment) ? a.attachment : null;
  const ce = task.contentExtra || {};
  let text = $state(String(initialText || ''));
  let attachment = $state<EssayAttachment | null>(initialAttachment);
  let previewUrl = $state('');
  let savingFile = $state(false);
  let fileError = $state('');
  let fileInput: HTMLInputElement | undefined = $state();

  function isImage(att: any): boolean {
    return !!att && (String(att.mime || '').startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(String(att.name || att.rel || '')));
  }
  function formatSize(n: any): string {
    const v = Number(n) || 0;
    if (v < 1024) return v + ' Б';
    if (v < 1024 * 1024) return (v / 1024).toFixed(1).replace('.0', '') + ' КБ';
    return (v / 1024 / 1024).toFixed(1).replace('.0', '') + ' МБ';
  }
  async function loadPreview(att: any) {
    previewUrl = '';
    if (!att) return;
    if (typeof att.dataUrl === 'string' && att.dataUrl) {
      if (isImage(att)) previewUrl = att.dataUrl;
      return;
    }
    if (isImage(att) && att.rel && app.me?.login) {
      const u = await window.api.essayFileRead({ login: app.me.login, rel: att.rel }).catch(() => null);
      if (u) previewUrl = u;
    }
  }
  async function deleteRemote(att: any) {
    if (!att || !att.rel || !app.me?.login) return;
    try { await window.api.essayFileDelete({ login: app.me.login, rel: att.rel }); } catch (_) {}
  }
  async function onFileChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files && input.files[0];
    if (!file) return;
    fileError = '';
    savingFile = true;
    const prev = attachment;
    try {
      if (file.size > 50 * 1024 * 1024) throw new Error('Файл завеликий — максимум 50 МБ.');
      const login = app.me?.login || '';
      if (!login) throw new Error('Немає профілю для збереження файлу.');
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => reject(new Error('Не вдалося прочитати файл.'));
        r.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      const res = await window.api.essayFileSave({ login, courseId, taskId: task.id, name: file.name || 'file', base64 });
      if (!res || !res.ok || !res.attachment) throw new Error((res && res.error) || 'Не вдалося зберегти файл.');
      attachment = res.attachment;
      previewUrl = isImage(res.attachment) ? dataUrl : '';
      if (prev && prev.rel && prev.rel !== res.attachment.rel) await deleteRemote(prev);
    } catch (err: any) {
      fileError = String(err?.message || err || 'Не вдалося зберегти файл.');
      attachment = prev;
      if (prev) loadPreview(prev);
    } finally {
      savingFile = false;
      if (fileInput) fileInput.value = '';
    }
  }
  async function removeFile() {
    const prev = attachment;
    attachment = null;
    previewUrl = '';
    fileError = '';
    if (fileInput) fileInput.value = '';
    await deleteRemote(prev);
  }
  function collect() {
    const answers: any = { text };
    if (attachment) answers.attachment = attachment;
    return { answers };
  }
  function missing() {
    if (savingFile) return ['Файл ще зберігається — зачекай мить.'];
    if (fileError) return [fileError];
    if (!String(text || '').trim() && !attachment) return ['Додай текст відповіді або прикріпи файл/посилання.'];
    return [];
  }
  onMount(() => {
    if (initialAttachment) loadPreview(initialAttachment);
    registerMech(collect, missing);
  });
  onDestroy(unregisterMech);
</script>
<div class="rounded-2xl border border-[#e7ddf7] bg-white p-4 px-[18px] text-[15px] leading-[1.5] text-[#241536] shadow-[0_4px_16px_rgba(60,20,120,0.06)]">
  <MediaBlock {task} {courseId} />
  {#if (ce.question || '').trim()}
    <RichHtml html={String(ce.question)} {courseId} className="mb-3 text-[15px]" imgMaxH={300} />
  {/if}
  {#if task.descriptionHtml}<RichHtml html={task.descriptionHtml} {courseId} className="mb-2 text-[15px]" imgMaxH={300} />{:else if task.description}<div class="mb-2 whitespace-pre-wrap text-[15px]">{stripHtml(task.description)}</div>{/if}
  {#if (ce.hint || '').trim()}
    <div class="mb-3 rounded-[12px] border border-[#f1d58a] bg-[#fff8e1] px-3 py-2.5 text-[14px] leading-[1.5] text-[#6b4e00]">
      <div class="mb-1 flex items-center gap-1.5 font-bold"><i class="ti ti-bulb"></i>Підказка</div>
      <RichHtml html={String(ce.hint)} {courseId} />
    </div>
  {/if}
  <textarea bind:value={text} rows="6" placeholder="Твій текст…" class="w-full rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 py-2.5 font-[inherit] text-[#241536] outline-none focus:border-[#b794e8] focus:shadow-[0_0_0_3px_rgba(205,178,245,0.45)]"></textarea>
  <div class="mt-3 rounded-[12px] border border-dashed border-[#cfc0ec] bg-[#faf7ff] p-3">
    <div class="flex flex-wrap items-center gap-2">
      <input bind:this={fileInput} type="file" class="sr-only" id={'essay-file-' + task.id} onchange={onFileChange} />
      <label for={'essay-file-' + task.id} class="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border-[1.5px] border-[#c9bce8] bg-white px-3 py-2 text-[14px] font-semibold text-[#5b21b6] hover:bg-[#f3ecff]">
        <i class="ti ti-paperclip"></i>{savingFile ? 'Зберігаємо…' : 'Прикріпити файл'}
      </label>
      <span class="text-[13px] text-[#7a6a94]">Можна прикріпити скріншот, картинку, презентацію або інший файл (до 50 МБ).</span>
    </div>
    {#if fileError}<div class="mt-2 text-[13px] font-semibold text-[#b3261e]">{fileError}</div>{/if}
    {#if attachment}
      <div class="mt-3 flex flex-wrap items-start gap-3 rounded-[10px] border border-[#e3d9f2] bg-white p-2.5">
        {#if previewUrl}
          <button type="button" class="block max-w-[220px] cursor-zoom-in border-0 bg-transparent p-0" title="Збільшити картинку" aria-label="Збільшити картинку" onclick={() => { if (previewUrl) app.imageModal = previewUrl; }}>
            <img src={previewUrl} alt={attachment.name || 'Прикріплене зображення'} class="block max-h-[180px] w-auto max-w-full rounded-[8px] border border-[#e3d9f2] object-contain" />
          </button>
        {:else}
          <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-[9px] bg-[#f3ecff] text-[22px] text-[#6d28d9]"><i class="ti ti-file-description"></i></span>
        {/if}
        <div class="min-w-0 flex-1">
          <div class="truncate font-semibold text-[#3d1a73]" title={attachment.name || ''}>{attachment.name || 'Файл'}</div>
          {#if attachment.size != null}<div class="text-[12px] text-[#7a6a94]">{formatSize(attachment.size)}</div>{/if}
          <button type="button" class="mt-1.5 inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[#f3c3c0] bg-[#fff5f5] px-2.5 py-1 text-[13px] font-semibold text-[#b3261e] hover:bg-[#feeceb]" onclick={removeFile}><i class="ti ti-trash"></i>Прибрати файл</button>
        </div>
      </div>
    {/if}
  </div>
</div>
