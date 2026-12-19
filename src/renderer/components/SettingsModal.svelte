<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { runSyncBlocking, refreshProgress, logout } from '../lib/flow';
  import { setView } from '../lib/flow';
  async function doSync() { app.settingsOpen = false; await runSyncBlocking(); }
  async function imp() {
    app.settingsMsg = { text: 'Імпортуємо прогрес…', kind: '' };
    try { const s = await window.api.importProgress(app.me!.login, app.currentCourseId!); if (s) { await refreshProgress(); app.settingsMsg = { text: 'Прогрес імпортовано ✓', kind: 'ok' }; } else app.settingsMsg = { text: 'Імпорт скасовано', kind: '' }; }
    catch (e: any) { app.settingsMsg = { text: 'Не вдалося імпортувати прогрес: ' + String(e?.message || e), kind: 'err' }; }
  }
  async function exp() {
    app.settingsMsg = { text: 'Готуємо файл прогресу…', kind: '' };
    try { const p = await window.api.exportProgress(app.me!.login, app.currentCourseId!); app.settingsMsg = { text: p ? 'Експортовано ✓' : 'Експорт скасовано', kind: p ? 'ok' : '' }; }
    catch (e: any) { app.settingsMsg = { text: 'Не вдалося експортувати прогрес: ' + String(e?.message || e), kind: 'err' }; }
  }
</script>
{#if app.settingsOpen}
  <div role="presentation" class="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4" onclick={(e) => { if (e.target === e.currentTarget) app.settingsOpen = false; }} onkeydown={(e) => { if (e.key === 'Escape') app.settingsOpen = false; }}>
    <div class="w-full max-w-[440px] rounded-[20px] bg-white p-6 shadow-[0_22px_55px_rgba(0,0,0,0.3)]">
      <div class="mb-4 flex items-center justify-between"><h3 class="m-0 text-xl font-bold">Налаштування</h3><button type="button" aria-label="Закрити" title="Закрити" class="inline-flex cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white p-2 text-[#3d1a73] hover:bg-violet-50" onclick={() => { app.settingsOpen = false; }}><i class="ti ti-x"></i></button></div>
      <div class="flex flex-col gap-2.5">
        <button type="button" class="flex w-full cursor-pointer items-center justify-start gap-2 rounded-xl border-[1.5px] border-[#eee3fb] bg-[#faf7ff] px-[15px] py-[13px] font-semibold text-[#3d1a73] hover:bg-[#f3ecff]" onclick={doSync}><i class="ti ti-refresh"></i><span>Синхронізувати з платформою</span></button>
        <button type="button" class="flex w-full cursor-pointer items-center justify-start gap-2 rounded-xl border-[1.5px] border-[#eee3fb] bg-[#faf7ff] px-[15px] py-[13px] font-semibold text-[#3d1a73] hover:bg-[#f3ecff]" onclick={imp}><i class="ti ti-download"></i><span>Імпорт прогресу (файл)</span></button>
        <button type="button" class="flex w-full cursor-pointer items-center justify-start gap-2 rounded-xl border-[1.5px] border-[#eee3fb] bg-[#faf7ff] px-[15px] py-[13px] font-semibold text-[#3d1a73] hover:bg-[#f3ecff]" onclick={exp}><i class="ti ti-upload"></i><span>Експорт прогресу</span></button>
        <button type="button" class="flex w-full cursor-pointer items-center justify-start gap-2 rounded-xl border-[1.5px] border-[#eee3fb] bg-[#faf7ff] px-[15px] py-[13px] font-semibold text-[#3d1a73] hover:bg-[#f3ecff]" onclick={() => window.api.openLogs()}><i class="ti ti-folder-open"></i><span>Відкрити логи</span></button>
      </div>
      {#if app.settingsMsg.text}<p class="m-0 mt-3 px-1 text-[13px] leading-[1.45]" style="color: {app.settingsMsg.kind === 'err' ? '#b3261e' : app.settingsMsg.kind === 'ok' ? '#35641f' : '#7a6a94'}">{app.settingsMsg.text}</p>{/if}
    </div>
  </div>
{/if}
