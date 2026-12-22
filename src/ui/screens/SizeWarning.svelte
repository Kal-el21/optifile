<script lang="ts">
  import Button from '../components/Button.svelte'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { begin, flow } from '../flow.svelte'

  // File terbesar yang memicu peringatan
  const big = flow.files.reduce((a, b) => (b.bytes.length > a.bytes.length ? b : a))
</script>

<!-- Muncul sebelum proses dimulai. Pilihan aman (kembali) jadi tombol utama, seperti layar konfirmasi tanda tangan. -->
<main class="page">
  <p class="file"><b>{big.name}</b><span>{formatBytes(big.bytes.length, lang.current)}</span></p>
  <h1 class="step-title" tabindex="-1" aria-describedby="warn-text">{t('sizeWarn.title')}</h1>
  <p id="warn-text" class="text">{t('sizeWarn.text')}</p>
  <div class="bottom">
    <Button variant="ghost" onclick={() => begin(flow.target!, true)}>{t('confirm.go')}</Button>
    <Button variant="primary" onclick={() => (flow.screen = 'target')}>{t('confirm.cancel')}</Button>
  </div>
</main>

<style>
  .text {
    max-width: 65ch;
  }
</style>
