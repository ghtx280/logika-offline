<script lang="ts">
  let { state = 'idle' }: { state?: 'idle' | 'saving' | 'flash' | 'fade' | 'error' } = $props();
  const cls = $derived(
    'floppy' +
    (state === 'saving' ? ' floppy-saving' : '') +
    (state === 'error' ? ' floppy-error' : '') +
    (state === 'fade' ? ' floppy-fade' : ' floppy-in')
  );
  const tip = $derived(state === 'saving' ? 'Збереження…' : state === 'error' ? 'Помилка збереження' : 'Збережено');
</script>
{#if state !== 'idle'}
  <button type="button" class={cls} title={tip}><i class="ti ti-device-floppy"></i></button>
{/if}
