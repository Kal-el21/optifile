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
  import Privacy from './ui/screens/Privacy.svelte'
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
    privacy
    if (first) return void (first = false)
    tick().then(() => document.querySelector<HTMLElement>('h1')?.focus())
  })

  // Halaman privasi punya alamat sendiri (#privasi) supaya tautannya bisa dibuka langsung dan tombol kembali/maju
  // browser bekerja. Statusnya terpisah dari flow: halaman ini tampil di atas layar mana pun tanpa mengubah pekerjaan,
  // jadi setelah ditutup pengguna kembali tepat ke layar tadi.
  let privacy = $state(location.hash === '#privasi')
  function route() {
    privacy = location.hash === '#privasi'
    // hashchange berarti langkah riwayat sebelumnya juga aplikasi ini. Ditandai di riwayat (bertahan saat dimuat ulang),
    // supaya tombol kembali cukup mundur satu langkah.
    if (privacy) history.replaceState({ fromApp: true }, '')
  }

  function back() {
    if (history.state?.fromApp) return history.back()
    // Dibuka langsung: riwayat sebelumnya milik situs lain, jadi alamatnya dibersihkan tanpa menambah riwayat.
    history.replaceState(null, '', location.pathname + location.search)
    privacy = false
  }

  // File yang dilepas di luar beranda jangan sampai membuka file itu di tab ini dan menghapus pekerjaan.
  const block = (e: DragEvent) => e.preventDefault()
</script>

<svelte:window ondragover={block} ondrop={block} onhashchange={route} />

<UpdateNotice />

<!-- Halaman privasi tampil di atas layar yang sedang aktif. Layar itu tetap terpasang tapi disembunyikan (hidden: keluar
     dari pohon aksesibilitas dan urutan Tab), supaya suntingan yang belum disimpan (putaran, urutan, ukuran yang diketik)
     masih ada saat kembali. Privacy diletakkan lebih dulu supaya fokus ke h1 di atas menemukan judulnya. -->
{#if privacy}
  <Privacy onback={back} />
{/if}
<div hidden={privacy} inert={privacy}>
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
</div>
