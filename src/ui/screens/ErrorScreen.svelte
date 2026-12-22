<script lang="ts">
  import Button from '../components/Button.svelte'
  import FileErrors from '../components/FileErrors.svelte'
  import { t } from '../i18n/index.svelte'
  import { flow, reset } from '../flow.svelte'
</script>

<main class="page">
  <!-- Masih ada file terpilih = galat saat memperkecil, bukan saat membuka file. -->
  <h1 tabindex="-1" aria-describedby="error-reason">{t(flow.files.length ? 'error.failed' : 'error.title')}</h1>
  <FileErrors id="error-reason" errors={flow.errors} />
  <div class="bottom">
    {#if flow.files.length}
      <Button variant="ghost" onclick={() => (flow.screen = 'target')}>{t('error.retry')}</Button>
    {/if}
    <Button variant="primary" onclick={reset}>{t('error.again')}</Button>
  </div>
</main>

<style>
  h1 {
    font-size: 22px;
    line-height: 1.25;
  }
  h1:focus {
    outline: none;
  }
</style>
