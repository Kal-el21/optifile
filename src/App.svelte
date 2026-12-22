<script lang="ts">
  import { tick } from 'svelte'
  import Button from './ui/components/Button.svelte'
  import { t } from './ui/i18n/index.svelte'
  import { flow, reset } from './ui/flow.svelte'
  import Home from './ui/screens/Home.svelte'
  import ChooseAction from './ui/screens/ChooseAction.svelte'
  import ErrorScreen from './ui/screens/ErrorScreen.svelte'

  // Saat layar berganti, fokus pindah ke judul supaya pembaca layar membacakan layar baru.
  let first = true
  $effect(() => {
    flow.screen
    if (first) return void (first = false)
    tick().then(() => document.querySelector<HTMLElement>('h1')?.focus())
  })

  // File yang dilepas di luar beranda jangan sampai membuka file itu di tab ini dan menghapus pekerjaan.
  const block = (e: DragEvent) => e.preventDefault()
</script>

<svelte:window ondragover={block} ondrop={block} />

{#if flow.screen === 'home'}
  <Home />
{:else if flow.screen === 'action'}
  <ChooseAction />
{:else if flow.screen === 'error'}
  <ErrorScreen />
{:else}
  <!-- Layar lain menyusul di tahap berikutnya. -->
  <main class="page">
    <h1 tabindex="-1">{t('soon.text')}</h1>
    <Button variant="ghost" onclick={reset}>{t('soon.back')}</Button>
  </main>
{/if}

<style>
  h1 {
    font-size: 22px;
    line-height: 1.25;
  }
  h1:focus {
    outline: none;
  }
</style>
