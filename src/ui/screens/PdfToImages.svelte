<script lang="ts">
  import { onDestroy } from 'svelte'
  import Busy from '../components/Busy.svelte'
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import ToolDone from '../components/ToolDone.svelte'
  import { outputName } from '../../engine/zip'
  import { call, cancel } from '../engine-client'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { flow, reset, runTool } from '../flow.svelte'
  import { pageName } from '../tools'
  import { pageThumbs } from '../thumbs'

  const f = flow.files[0]
  const count = f.pageCount ?? 1
  let mode = $state<'all' | 'pick'>('all')
  let format = $state<'jpeg' | 'png'>('jpeg')
  let picked = $state<number[]>([])
  let thumbs = $state<string[]>([])
  const n = $derived(mode === 'all' ? count : picked.length)

  // Thumbnail baru dirender saat pengguna memilih halaman sendiri.
  let stop: (() => void) | null = null
  $effect(() => {
    if (mode === 'pick' && !stop) stop = pageThumbs(f.bytes, count, (i, u) => (thumbs[i] = u))
  })
  onDestroy(() => stop?.())

  function submit() {
    const pages = mode === 'all' ? [...Array(count).keys()] : [...picked].sort((a, b) => a - b)
    const fmt = format
    const ext = fmt === 'jpeg' ? 'jpg' : 'png'
    runTool(async () => {
      const images = await call<Uint8Array[]>('pdfToImages', f.bytes.slice(), { pages, format: fmt })
      // PDF satu halaman: nama tanpa nomor halaman
      return images.map((bytes, k) => ({ name: count === 1 ? outputName(f.name, ext) : pageName(f.name, pages[k] + 1, ext), bytes }))
    })
  }
</script>

{#if flow.outputs.length}
  <ToolDone zipName={outputName(f.name, 'zip')} />
{:else}
  <main class="page">
    <div class="top">
      <p class="file"><b>{f.name}</b><span>{formatBytes(f.bytes.length, lang.current)}</span></p>
      <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
    </div>
    <h1 class="step-title" tabindex="-1">{t('pdfToImages.title')}</h1>
    {#if count > 1}
      <div>
        <!-- Judul terlihat; pembaca layar sudah mendengar legend grup chip -->
      <p class="group-title" aria-hidden="true">{t('pages.legend')}</p>
        <Chips
          name="pages"
          legend={t('pages.legend')}
          value={mode}
          options={[{ value: 'all', label: t('pages.all') }, { value: 'pick', label: t('pages.pick') }]}
          onchange={(v) => (mode = v as 'all' | 'pick')}
        />
      </div>
      {#if mode === 'pick'}
        <ul class="pages" aria-label={t('pages.pick')}>
          {#each { length: count }, i}
            <li>
              <label class="page-pick">
                <span class="thumb">{#if thumbs[i]}<img src={thumbs[i]} alt="" />{/if}</span>
                <span class="name"><input type="checkbox" value={i} bind:group={picked} />{t('preview.page', { n: i + 1 })}</span>
              </label>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
    <div>
      <!-- Judul terlihat; pembaca layar sudah mendengar legend grup chip -->
      <p class="group-title" aria-hidden="true">{t('format.legend')}</p>
      <Chips
        name="format"
        legend={t('format.legend')}
        value={format}
        options={(['jpeg', 'png'] as const).map((v) => ({ value: v, label: t(`format.${v}`) }))}
        onchange={(v) => (format = v as 'jpeg' | 'png')}
      />
    </div>
    {#if n > 1}<p class="hint">{t('pdfToImages.zipHint')}</p>{/if}
    {#if flow.toolError}<p role="alert">{t(flow.toolError)}</p>{/if}
    <div class="bottom">
      {#if flow.busy}
        <Busy label={t('tool.busy')} oncancel={cancel} />
      {:else}
        <Button variant="primary" disabled={n === 0} onclick={submit}>
          {n === 0 ? t('pdfToImages.none') : t('pdfToImages.submit', { count: n })}
        </Button>
      {/if}
    </div>
  </main>
{/if}

<style>
  .pages {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--spacing-sm);
  }
  .page-pick {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-xs);
    padding: var(--spacing-sm);
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--rounded-card);
    cursor: pointer;
  }
  /* Halaman terpilih: tepi tinta 3px, seperti kartu versi terpilih */
  .page-pick:has(:checked) {
    border: 3px solid var(--ink);
    padding: calc(var(--spacing-sm) - 1.5px);
  }
  .thumb {
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--rounded-stamp);
    background: var(--track);
  }
  .thumb img {
    max-width: 100%;
    max-height: 100%;
  }
  .name {
    display: flex;
    align-items: center;
    gap: var(--spacing-xs);
    min-height: 48px;
    font-size: 14px;
  }
  input {
    width: 22px;
    height: 22px;
    margin: 0;
    flex: none;
  }
</style>
