<script lang="ts">
  import Button from '../components/Button.svelte'
  import DropZone from '../components/DropZone.svelte'
  import { lang, setLang, t, type Lang } from '../i18n/index.svelte'
  import { setTheme, theme, type Theme } from '../prefs.svelte'
  import { flow, pickFiles } from '../flow.svelte'

  let camera: HTMLInputElement

  function photo() {
    const files = [...(camera.files ?? [])]
    camera.value = ''
    if (files.length) pickFiles(files)
  }
</script>

<main class="page">
  <header>
    <span class="brand">{t('app.name')}</span>
    <!-- Halaman privasi menyusul; tautan sudah diarahkan ke sana. -->
    <a href="#privasi"><span class="pill">{t('app.noUpload')}</span></a>
  </header>
  <h1 tabindex="-1">{t('home.title')}</h1>
  <p class="intro">{t('home.intro')}</p>
  <DropZone onfiles={pickFiles} disabled={flow.busy} />
  <input type="file" accept="image/*" capture="environment" hidden bind:this={camera} onchange={photo} />
  <Button variant="primary" onclick={() => camera.click()} disabled={flow.busy}>{t('home.camera')}</Button>
  <!-- Selalu ada di halaman supaya pembaca layar mengumumkan perubahan isinya -->
  <p class="status" aria-live="polite">{flow.busy ? t('home.reading') : ''}</p>
  <p class="also">{t('home.also')}</p>
  <footer>
    <label>
      {t('pref.lang')}
      <select class="field" value={lang.current} onchange={(e) => setLang(e.currentTarget.value as Lang)}>
        <option value="id" lang="id">Indonesia</option>
        <option value="en" lang="en">English</option>
      </select>
    </label>
    <label>
      {t('pref.theme')}
      <select class="field" value={theme.current} onchange={(e) => setTheme(e.currentTarget.value as Theme)}>
        <option value="light">{t('theme.light')}</option>
        <option value="dark">{t('theme.dark')}</option>
        <option value="system">{t('theme.system')}</option>
      </select>
    </label>
  </footer>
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
  /* Kapsulnya kecil, tapi area sentuh tautannya tetap 48px */
  a {
    display: flex;
    align-items: center;
    min-height: 48px;
    color: var(--ink);
    text-decoration: none;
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
  h1:focus {
    outline: none;
  }
  .intro,
  .also {
    color: var(--muted);
    max-width: 65ch;
  }
  .status {
    text-align: center;
    font-weight: 700;
  }
  .also {
    font-size: 14px;
    text-align: center;
  }
  footer {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--spacing-sm);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-xs);
    font-size: 14px;
    color: var(--muted);
  }
</style>
