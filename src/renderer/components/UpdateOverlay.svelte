<script lang="ts">
  import { app } from '../lib/state.svelte';

  // Повноекранний сплеш-екран старту: замінює головний UI (він не рендериться,
  // поки app.update.phase === 'boot'|'checking'|'downloading'|'installing').
  // Керування лише кнопками сплешу — клікати в інтерфейс під ним неможливо.
  const phase = $derived(app.update.phase);
  const percent = $derived(phase === 'installing' ? 100 : Math.max(0, Math.min(100, Math.round(app.update.percent || 0))));
  const isDownload = $derived(phase === 'downloading');
  const isExtract = $derived(isDownload && app.update.stage === 'extract');

  const startup = $derived(app.startup);
  const status = $derived(
    phase === 'boot' ? (startup.ready ? 'Перевірка інтернету…' : 'Підготовка даних…')
    : phase === 'checking' ? 'Перевірка оновлення…'
    : phase === 'downloading' ? (isExtract ? 'Підготовка оновлення… ' + percent + '%' : 'Завантаження оновлення… ' + percent + '%')
    : phase === 'installing' ? 'Встановлення оновлення… 100%'
    : phase === 'error' ? 'Не вдалося перевірити оновлення'
    : ''
  );
  const sub = $derived(
    phase === 'boot' ? (startup.ready
        ? 'Зачекай, будь ласка: перевіряємо зв’язок із сервером Logika.'
        : 'Перевіряємо цілісність курсів і готуємо профілі…')
    : phase === 'checking' ? 'Звертаємося до сервера Logika, чи є новіша версія програми.'
    : phase === 'downloading' ? (isExtract
        ? 'Завантажено. Розпаковуємо нову версію ' + (app.update.latest || '') + '…'
        : 'Завантажуємо нову версію ' + (app.update.latest || '') + '… Програма перезапуститься автоматично.')
    : phase === 'installing' ? 'Встановлюємо оновлення ' + (app.update.latest || '') + ' і перезапускаємо програму…'
    : phase === 'error' ? 'Поточна версія: ' + (app.update.version || '…') + '. Програма працює офлайн, прогрес не постраждає.'
    : ''
  );
  function postpone() { window.api.postponeUpdate().catch(() => {}); }
  function retry() { window.api.retryUpdate().catch(() => {}); }
</script>

{#if phase === 'boot' || phase === 'checking' || phase === 'downloading' || phase === 'installing' || phase === 'error'}
  <div class="splash-root" role="dialog" aria-modal="true" aria-busy={phase !== 'error'} aria-label="Запуск Logika Offline">
    <div class="splash-card">
      <div class="splash-logo-wrap">
        <div class="splash-glow"></div>
        <div class="splash-logo">L<small>offline</small></div>
      </div>
      <h1 class="splash-title">Logika <span>Offline</span></h1>

      {#if phase === 'error'}
        <p class="splash-sub" style="margin-bottom:10px">{sub}</p>
        {#if app.update.error}<p class="splash-error">{app.update.error}</p>{/if}
        <div class="splash-actions">
          <button type="button" class="splash-btn primary" onclick={retry}>Повторити перевірку</button>
          <button type="button" class="splash-btn" onclick={postpone}>Продовжити без оновлення</button>
        </div>
        <p class="splash-meta">Поточна версія: {app.update.version || '…'}</p>
      {:else}
        <div class="splash-status" aria-live="polite">
          <span class="spinner sm"></span>
          <span>{status}</span>
        </div>
        <div class="splash-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={isDownload || phase === 'installing' ? percent : undefined}>
          {#if isDownload || phase === 'installing'}
            <div class="splash-fill" style="width: {percent}%"></div>
          {:else}
            <div class="splash-fill indeterminate"></div>
          {/if}
        </div>
        <p class="splash-hint">{sub}</p>
        {#if phase === 'boot' && startup.ready && (startup.coursesChecked > 0 || startup.profilesChecked > 0)}
          <p class="splash-note" style="margin-top:6px">
            Курси: {startup.coursesChecked} перевірено{startup.coursesBroken.length ? ' (' + startup.coursesBroken.length + ' битих)' : ' · ок'} ·
            профілі: {startup.profilesChecked} перевірено{startup.profilesBroken.length ? ' (' + startup.profilesBroken.length + ' битих)' : ' · ок'}
          </p>
          {#if startup.coursesBroken.length}
            <p class="splash-error" style="margin-top:6px">Битий курс перенесено в courses/.broken — переімпортуй його ZIP. Деталі в logs/app.log.</p>
          {/if}
        {/if}
        {#if (phase === 'downloading' || phase === 'installing') && startup.ready}
          <p class="splash-note" style="margin-top:6px">Паралельно: курси {startup.coursesChecked} перевірено · профілі {startup.profilesChecked} перевірено</p>
        {/if}
        <div class="splash-steps" aria-hidden="true">
          <span class="splash-step-dot done"></span>
          <span class="splash-step-dot {phase === 'downloading' || phase === 'installing' ? 'done' : 'on'}"></span>
          <span class="splash-step-dot {phase === 'installing' ? 'on' : ''}"></span>
        </div>
        {#if isDownload || phase === 'installing'}
          <div class="splash-actions">
            <button type="button" class="splash-btn" onclick={postpone}>Відкласти оновлення</button>
          </div>
        {/if}
        <p class="splash-meta">Logika Offline, версія {app.update.version || '…'}</p>
      {/if}
    </div>
  </div>
{/if}
