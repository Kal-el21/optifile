<script lang="ts">
  import { t } from './ui/i18n/index.svelte'
</script>

<!-- Kerangka sementara; layar sebenarnya menyusul di tahap berikutnya. -->
<main class="page">
  <header>
    <span class="brand">{t('app.name')}</span>
    <span class="pill">{t('app.noUpload')}</span>
  </header>
  <h1>{t('home.title')}</h1>
  <p>{t('home.intro')}</p>
</main>

<style>
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .brand {
    font-size: 20px;
    font-weight: 700;
  }
  .pill {
    padding: 3px 11px;
    border: 1.5px solid var(--ink);
    border-radius: var(--rounded-pill);
    font-size: 13px;
  }
  h1 {
    margin-top: var(--spacing-lg);
    font-size: 32px;
    line-height: 1.15;
    text-wrap: balance;
  }
  p {
    color: var(--muted);
    max-width: 65ch;
  }
</style>
