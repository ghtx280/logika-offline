<script lang="ts">
  import { tick } from 'svelte';
  import { app } from '../lib/state.svelte';
  import { doLogin, showCourses, enterCourse } from '../lib/flow';
  import type { Profile } from '../lib/types';
  let login = $state('');
  let password = $state('');
  let promptProfile = $state<Profile | null>(null);
  let promptPassword = $state('');
  let promptError = $state('');
  let promptBusy = $state(false);
  let promptInput: HTMLInputElement | undefined = $state();

  async function submit(e: SubmitEvent) { e.preventDefault(); app.loginInput = login; app.passwordInput = password; await doLogin(false); password = ''; app.passwordInput = ''; }
  async function create() { app.loginInput = login; app.passwordInput = password; await doLogin(true); password = ''; app.passwordInput = ''; }

  async function enterProfile(p: Profile, requirePassword: boolean) {
    app.authMsg = '';
    try {
      if (requirePassword) {
        promptProfile = p;
        promptPassword = '';
        promptError = '';
        await tick();
        promptInput?.focus();
        return;
      }
      app.me = await window.api.autoLogin(p.login);
      await enterCourse(app.pendingCourse, true);
    } catch (e: any) {
      app.authMsg = String(e?.message || e);
    }
  }

  async function quick(p: Profile) {
    // На проді після вибору акаунта завжди питаємо пароль; у dev — одразу входимо для тестів.
    const info = await window.api.getAppInfo().catch(() => null);
    await enterProfile(p, !!info?.packaged);
  }

  async function submitProfilePassword(e: SubmitEvent) {
    e.preventDefault();
    if (!promptProfile || promptBusy) return;
    if (!promptPassword) { promptError = 'Введи пароль.'; return; }
    promptBusy = true;
    promptError = '';
    try {
      const p = promptProfile;
      const prof = await window.api.login({ login: p.login, password: promptPassword });
      app.me = prof;
      promptProfile = null;
      promptPassword = '';
      await enterCourse(app.pendingCourse, true);
    } catch (err: any) {
      promptError = String(err?.message || err);
    } finally {
      promptBusy = false;
    }
  }
  function closePrompt() {
    if (promptBusy) return;
    promptProfile = null;
    promptPassword = '';
    promptError = '';
  }
</script>
<svelte:window onkeydown={(e) => { if (e.key === 'Escape' && promptProfile && !promptBusy) closePrompt(); }} />
<section class="mx-auto my-8 w-full max-w-[520px] rounded-[20px] bg-white p-7 shadow-[0_16px_44px_rgba(60,20,120,0.13)]">
  <button type="button" class="mb-4 inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] border-[1.5px] border-[#e3d9f2] bg-white px-3 py-1.5 text-sm font-semibold text-[#3d1a73] hover:bg-violet-50" onclick={() => { showCourses(); }}><i class="ti ti-arrow-left"></i>До курсів</button>
  <h2 class="mb-1 mt-0 text-xl font-bold">Вхід у профіль</h2>
  {#if app.pendingCourse}<p class="m-0 mb-2 text-[13px] font-semibold text-[#6d28d9]">Курс: {app.pendingCourse.courseName}</p>{/if}
  <p class="text-[13px] leading-[1.45] text-[#7a6a94]">Логін і пароль із платформи Logika. Пароль потрібен для автоматичної синхронізації після входу.</p>
  <div class="mt-3 flex flex-col gap-2">
    {#each app.profiles as p (p.login)}
      <button type="button" class="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] border-[1.5px] border-[#e3d9f2] bg-[#faf7ff] px-3.5 py-2.5 text-left hover:bg-[#f3ecff]" onclick={() => quick(p)}>
        <span class="flex items-center gap-2.5"><span class="inline-flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#7c3aed] to-[#5b21b6] text-sm font-extrabold text-white">{((p.fullName || p.login || '?').trim().charAt(0)).toUpperCase()}</span><span class="font-semibold text-[#3d1a73]">{p.login}{#if p.fullName} <span class="font-normal text-[#7a6a94]">({p.fullName})</span>{/if}</span></span>
        <span class="text-[12px] font-semibold text-[#6d28d9]">Увійти →</span>
      </button>
    {/each}
  </div>
  <form onsubmit={submit}>
    <label class="my-3 block text-sm font-semibold text-[#4b3866]">Логін <input bind:value={login} autocomplete="username" class="mt-1.5 w-full rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 py-2.5 font-[inherit] font-normal text-[#241536] outline-none focus:border-[#b794e8] focus:shadow-[0_0_0_3px_rgba(205,178,245,0.45)]" /></label>
    <label class="my-3 block text-sm font-semibold text-[#4b3866]">Пароль <input bind:value={password} type="password" autocomplete="current-password" class="mt-1.5 w-full rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 py-2.5 font-[inherit] font-normal text-[#241536] outline-none focus:border-[#b794e8] focus:shadow-[0_0_0_3px_rgba(205,178,245,0.45)]" /></label>
    <div class="flex items-center gap-2.5">
      <button type="submit" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105">Увійти</button>
      <button type="button" class="inline-flex cursor-pointer items-center justify-center gap-[7px] rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] text-[#3d1a73] hover:bg-violet-50" onclick={create}>Створити профіль</button>
    </div>
  </form>
  <p class="min-h-5 text-sm text-[#b3261e]">{app.authMsg}</p>
</section>

{#if promptProfile}
  <div role="presentation" class="fixed inset-0 z-[120] flex items-center justify-center bg-[rgba(30,10,60,0.48)] p-4" onclick={(e) => { if (e.target === e.currentTarget) closePrompt(); }} onkeydown={(e) => { if (e.key === 'Escape') closePrompt(); }}>
    <form class="w-full max-w-[420px] rounded-[20px] bg-white p-6 shadow-[0_22px_55px_rgba(0,0,0,0.3)]" onsubmit={submitProfilePassword}>
      <h3 class="mb-1 mt-0 text-xl font-bold">Підтверди пароль</h3>
      <p class="mb-4 mt-0 text-[14px] leading-[1.5] text-[#4b3866]">Профіль <b>{promptProfile.login}</b>{#if promptProfile.fullName} ({promptProfile.fullName}){/if}. Введи пароль, щоб увійти.</p>
      <input bind:this={promptInput} bind:value={promptPassword} type="password" placeholder="Пароль" autocomplete="current-password" disabled={promptBusy}
        class="w-full rounded-[10px] border-[1.5px] border-[#ddd2f2] bg-white px-3 py-2.5 font-[inherit] text-[#241536] outline-none focus:border-[#b794e8] focus:shadow-[0_0_0_3px_rgba(205,178,245,0.45)]" />
      {#if promptError}<p class="mb-0 mt-2 text-sm text-[#b3261e]">{promptError}</p>{/if}
      <div class="mt-5 flex items-center justify-end gap-2.5">
        <button type="button" disabled={promptBusy} class="inline-flex cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-[#e3d9f2] bg-white px-[15px] py-[9px] font-medium text-[#3d1a73] hover:bg-violet-50 disabled:cursor-default" onclick={closePrompt}>Скасувати</button>
        <button type="submit" disabled={promptBusy} class="inline-flex cursor-pointer items-center justify-center rounded-[10px] bg-gradient-to-br from-[#7c3aed] to-[#6d28d9] px-[15px] py-[9px] font-medium text-white shadow-[0_4px_14px_rgba(109,40,217,0.28)] hover:brightness-105 disabled:cursor-default">{promptBusy ? 'Входимо…' : 'Увійти'}</button>
      </div>
    </form>
  </div>
{/if}
