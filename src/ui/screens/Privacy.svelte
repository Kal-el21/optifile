<script lang="ts">
  import Button from '../components/Button.svelte'
  import { t } from '../i18n/index.svelte'

  let { onback }: { onback: () => void } = $props()

  const REPO = 'https://github.com/Kal-el21/optifile'
</script>

<main class="page">
  <h1 tabindex="-1">{t('privacy.title')}</h1>
  <p class="text">{t('privacy.intro')}</p>

  <section>
    <h2>{t('privacy.filesTitle')}</h2>
    <p class="text">{t('privacy.filesText')}</p>
  </section>

  <section>
    <h2>{t('privacy.storedTitle')}</h2>
    <p class="text">{t('privacy.storedText')}</p>
  </section>

  <section>
    <h2>{t('privacy.checkTitle')}</h2>
    <ol class="text">
      <li>{t('privacy.checkPhone')}</li>
      <li>{t('privacy.checkLaptop')}</li>
    </ol>
  </section>

  <section>
    <h2>{t('privacy.cleanTitle')}</h2>
    <p class="text">{t('privacy.cleanText')}</p>
  </section>

  <section>
    <h2>{t('privacy.codeTitle')}</h2>
    <p class="text">{t('privacy.codeText')}</p>
    <!-- Satu-satunya tautan keluar; hanya dibuka kalau diklik, tanpa prefetch. -->
    <a class="repo" href={REPO} target="_blank" rel="noopener noreferrer">github.com/Kal-el21/optifile <span class="new-tab">{t('privacy.newTab')}</span></a>
    <p class="text">{t('privacy.security')}</p>
  </section>

  <div class="bottom">
    <Button variant="primary" onclick={onback}>{t('privacy.back')}</Button>
  </div>
</main>

<style>
  h1 {
    font-size: 32px;
    line-height: 1.15;
    text-wrap: balance;
  }
  h1:focus {
    outline: none;
  }
  h2 {
    font-size: 22px;
    line-height: 1.25;
  }
  section {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
  }
  .text {
    max-width: 65ch;
  }
  ol {
    margin: 0;
    padding-left: var(--spacing-gutter);
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
  }
  /* Area sentuh tautan tetap 48px */
  .repo {
    display: flex;
    align-items: center;
    min-height: 48px;
    color: var(--ink);
    font-weight: 700;
    text-underline-offset: 3px;
    flex-wrap: wrap;
    gap: 0 var(--spacing-xs);
    overflow-wrap: anywhere;
  }
  .new-tab {
    font-weight: 400;
    color: var(--muted);
  }
</style>
