<script lang="ts">
  import Button from '../components/Button.svelte'
  import { t } from '../i18n/index.svelte'
  import { confirmSigned, flow } from '../flow.svelte'

  // Tanpa props: konfirmasi perkecil ukuran. Alat lain (gabung, atur halaman) memberi nama file, teks, dan aksinya sendiri.
  let { names, text, ongo = confirmSigned, oncancel = () => (flow.screen = 'target') }: {
    names?: string[]
    text?: string
    ongo?: () => void
    oncancel?: () => void
  } = $props()
</script>

<!-- Tanda tangan elektronik / PDF/A: diproses hanya kalau pengguna memilih lanjut. Pilihan aman jadi tombol utama. -->
<main class="page">
  <p class="file"><b>{(names ?? [flow.files[0].name]).join(', ')}</b></p>
  <h1 class="step-title" tabindex="-1" aria-describedby="confirm-text">{t('confirm.title')}</h1>
  <p id="confirm-text" class="text">{text ?? t('confirm.text')}</p>
  <div class="bottom">
    <Button variant="ghost" onclick={ongo}>{t('confirm.go')}</Button>
    <Button variant="primary" onclick={oncancel}>{t('confirm.cancel')}</Button>
  </div>
</main>

<style>
  .text {
    max-width: 65ch;
  }
</style>
