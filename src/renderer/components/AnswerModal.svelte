<script lang="ts">
  import { app } from '../lib/state.svelte';
  import { answerModalClose } from '../lib/flow';
  const m = $derived(app.answerModal);
</script>
{#if m}
  <div class="fixed inset-0 z-[100] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4">
    <div class="w-full max-w-[440px] rounded-[20px] bg-white p-6 text-center shadow-[0_22px_55px_rgba(0,0,0,0.3)]">
      <div class="mx-auto mb-4 flex h-[54px] w-[54px] items-center justify-center rounded-full text-white {m.kind === 'correct' ? 'bg-[#22c55e]' : m.kind === 'wrong' ? 'bg-[#e5484d]' : 'bg-[#6d28d9]'}">{#if m.kind === 'correct'}<i class="ti ti-check text-[28px]"></i>{:else if m.kind === 'wrong'}<i class="ti ti-exclamation-mark text-[28px]"></i>{:else}<i class="ti ti-info-circle text-[28px]"></i>{/if}</div>
      <h3 class="mb-3 mt-0 text-xl font-bold">{m.title}</h3>
      <p class="mb-5 whitespace-pre-wrap leading-[1.5] text-[#4b3866]">{m.text}</p>
      <div class="flex items-center justify-center gap-2.5"><button type="button" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105" onclick={answerModalClose}>{m.kind === 'correct' && m.canNext ? 'Далі ›' : 'Зрозуміло'}</button></div>
    </div>
  </div>
{/if}
