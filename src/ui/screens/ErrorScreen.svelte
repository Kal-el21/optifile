<script lang="ts">
  import Button from '../components/Button.svelte'
  import FileErrors from '../components/FileErrors.svelte'
  import { t } from '../i18n/index.svelte'
  import { flow, reset } from '../flow.svelte'
</script>

<main class="page">
  <h1 tabindex="-1" aria-describedby="error-reason">{t('error.title')}</h1>
  <FileErrors id="error-reason" errors={flow.errors} />
  <div class="bottom">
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
  .bottom {
    margin-top: auto;
  }
</style>
