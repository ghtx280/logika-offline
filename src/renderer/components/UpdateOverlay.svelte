<script lang="ts">
  import { app } from '../lib/state.svelte';

  // Сплеш-екран старту: 3 елементи по центру екрана (назва, прогрес-бар з % у кінці,
  // один рядок сірого логу останньої події). Кнопка «Відкласти» з'являється знизу
  // через 10 с завантаження. Головний UI під сплешем не рендериться.
  const phase = $derived(app.update.phase);
  const percent = $derived(phase === 'installing' ? 100 : Math.max(0, Math.min(100, Math.round(app.update.percent || 0))));
  const isDownload = $derived(phase === 'downloading');
  const isExtract = $derived(isDownload && app.update.stage === 'extract');
  const startup = $derived(app.startup);

  const title = $derived(phase === 'error' ? 'Не вдалося перевірити оновлення' : 'Logika Offline');

  // Один рядок сірого логу: остання подія від main (update.log), інакше — статус фази.
  const fallbackLog = $derived(
    phase === 'boot' ? (startup.ready ? 'Перевірка інтернету…' : 'Перевірка цілісності курсів і профілів…')
    : phase === 'checking' ? 'Перевірка оновлення…'
    : phase === 'downloading' ? (isExtract ? 'Розпаковуємо оновлення…' : 'Завантаження оновлення…')
    : phase === 'installing' ? 'Встановлення оновлення…'
    : phase === 'error' ? 'Програма працює офлайн, прогрес не постраждає.'
    : ''
  );
  // Для phase 'boot' пріоритет у fallbackLog (бо update.log може бути від попередньої фази).
  const logLine = $derived(phase === 'boot' ? fallbackLog : (app.update.log || fallbackLog));

  // Кнопка «Відкласти» — лише під час завантаження/встановлення і лише через 10 с.
  let canPostpone = $state(false);
  $effect(() => {
    const downloading = phase === 'downloading' || phase === 'installing';
    if (!downloading) { canPostpone = false; return; }
    const t = setTimeout(() => { canPostpone = true; }, 10000);
    return () => clearTimeout(t);
  });

  function postpone() { window.api.postponeUpdate().catch(() => {}); }
  function retry() { window.api.retryUpdate().catch(() => {}); }
</script>

{#if phase === 'boot' || phase === 'checking' || phase === 'downloading' || phase === 'installing' || phase === 'error'}
  <div class="splash-root" role="dialog" aria-modal="true" aria-busy={phase !== 'error'} aria-label="Запуск Logika Offline">
    <div class="splash-col">
      <h1 class="splash-title">{title}</h1>

      {#if phase === 'error'}
        <div class="splash-bar-row">
          <div class="splash-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
            <div class="splash-fill" style="width: 0%"></div>
          </div>
          <span class="splash-pct">0%</span>
        </div>
        <p class="splash-log" title={app.update.error || ''}>{logLine}</p>
        {#if app.update.error}<p class="splash-error">{app.update.error}</p>{/if}
        <div class="splash-actions">
          <button type="button" class="splash-btn primary" onclick={retry}>Повторити перевірку</button>
          <button type="button" class="splash-btn" onclick={postpone}>Продовжити без оновлення</button>
        </div>
      {:else}
        <div class="splash-bar-row">
          <div class="splash-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={isDownload || phase === 'installing' ? percent : undefined}>
            {#if isDownload || phase === 'installing'}
              <div class="splash-fill" style="width: {percent}%"></div>
            {:else}
              <div class="splash-fill indeterminate"></div>
            {/if}
          </div>
          <span class="splash-pct">{isDownload || phase === 'installing' ? percent + '%' : ''}</span>
        </div>
        <p class="splash-log" aria-live="polite" title={logLine}>{logLine}</p>
        {#if startup.ready && startup.coursesBroken.length > 0}
          <p class="splash-log-warn">Битий курс перенесено в courses/.broken — переімпортуй його ZIP</p>
        {/if}
        {#if canPostpone && (phase === 'downloading' || phase === 'installing')}
          <div class="splash-actions">
            <button type="button" class="splash-btn" onclick={postpone}>Відкласти оновлення</button>
          </div>
        {/if}
      {/if}
    </div>
  </div>
{/if}
