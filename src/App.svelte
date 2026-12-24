<script lang="ts">
  import { tick } from 'svelte'
  import { t } from './ui/i18n/index.svelte'
  import { cancelCompress, flow } from './ui/flow.svelte'
  import Home from './ui/screens/Home.svelte'
  import ChooseAction from './ui/screens/ChooseAction.svelte'
  import ErrorScreen from './ui/screens/ErrorScreen.svelte'
  import Target from './ui/screens/Target.svelte'
  import Versions from './ui/screens/Versions.svelte'
  import Done from './ui/screens/Done.svelte'
  import Confirm from './ui/screens/Confirm.svelte'
  import Batch from './ui/screens/Batch.svelte'
  import SizeWarning from './ui/screens/SizeWarning.svelte'
  import ImagesToPdf from './ui/screens/ImagesToPdf.svelte'
  import PdfToImages from './ui/screens/PdfToImages.svelte'
  import Merge from './ui/screens/Merge.svelte'
  import Arrange from './ui/screens/Arrange.svelte'
  import Convert from './ui/screens/Convert.svelte'
  import Busy from './ui/components/Busy.svelte'
  import Gauge from './ui/components/Gauge.svelte'
  import UpdateNotice from './ui/components/UpdateNotice.svelte'
  import { formatBytes } from './ui/format'
  import { lang } from './ui/i18n/index.svelte'

  // Saat layar berganti (juga saat alat lain berpindah antara pengaturan dan hasil, atau mulai/selesai/batal
  // memproses), fokus pindah ke judul supaya pembaca layar membacakan layar baru dan fokus tidak jatuh ke body
  // ketika tombol yang tadi difokus hilang.
  let first = true
  $effect(() => {
    flow.screen
    flow.outputs.length
    flow.busy
    flow.signed.length
    if (first) return void (first = false)
    tick().then(() => document.querySelector<HTMLElement>('h1')?.focus())
  })

  // File yang dilepas di luar beranda jangan sampai membuka file itu di tab ini dan menghapus pekerjaan.
  const block = (e: DragEvent) => e.preventDefault()
</script>

<svelte:window ondragover={block} ondrop={block} />

<UpdateNotice />

{#if flow.screen === 'home'}
  <Home />
{:else if flow.screen === 'action'}
  <ChooseAction />
{:else if flow.screen === 'error'}
  <ErrorScreen />
{:else if flow.screen === 'target'}
  <Target />
{:else if flow.screen === 'busy'}
  <main class="page">
    <p class="file"><b>{flow.files[0].name}</b><span>{formatBytes(flow.files[0].bytes.length, lang.current)}</span></p>
    <Gauge bytes={flow.files[0].bytes.length} limitBytes={flow.target ?? undefined} />
    <Busy label={t('busy.compressing')} oncancel={cancelCompress} />
  </main>
{:else if flow.screen === 'versions'}
  <Versions />
{:else if flow.screen === 'done'}
  <Done />
{:else if flow.screen === 'confirm'}
  <Confirm />
{:else if flow.screen === 'batch'}
  <Batch />
{:else if flow.screen === 'warn'}
  <SizeWarning />
{:else if flow.screen === 'images-to-pdf'}
  <ImagesToPdf />
{:else if flow.screen === 'pdf-to-images'}
  <PdfToImages />
{:else if flow.screen === 'merge'}
  <Merge />
{:else if flow.screen === 'arrange'}
  <Arrange />
{:else if flow.screen === 'convert'}
  <Convert />
{/if}

