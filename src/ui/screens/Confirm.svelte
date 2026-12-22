<script lang="ts">
  import Button from '../components/Button.svelte'
  import { t } from '../i18n/index.svelte'
  import { confirmSigned, flow } from '../flow.svelte'
</script>

<!-- Tanda tangan elektronik / PDF/A: diproses hanya kalau pengguna memilih lanjut. Pilihan aman jadi tombol utama. -->
<main class="page">
  <p class="file"><b>{flow.files[0].name}</b></p>
  <h1 class="step-title" tabindex="-1" aria-describedby="confirm-text">{t('confirm.title')}</h1>
  <p id="confirm-text" class="text">{t('confirm.text')}</p>
  <div class="bottom">
    <Button variant="ghost" onclick={confirmSigned}>{t('confirm.go')}</Button>
    <Button variant="primary" onclick={() => (flow.screen = 'target')}>{t('confirm.cancel')}</Button>
  </div>
</main>

<style>
  .text {
    max-width: 65ch;
  }
</style>
