<script lang="ts">
  import Button from '../components/Button.svelte'
  import Gauge from '../components/Gauge.svelte'
  import Preview from '../components/Preview.svelte'
  import ResultNotes from '../components/ResultNotes.svelte'
  import Stamp from '../components/Stamp.svelte'
  import { downloadSelected, resultName } from '../download'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { flow, reset } from '../flow.svelte'

  // Hanya tampil dengan hasil dan pilihan yang ada (otomatis muat, atau versi yang baru diunduh).
  const r = flow.result!
  const c = r.candidates[flow.selected]
  const target = flow.target!
  const pdf = flow.files[0].kind === 'pdf'
  const name = resultName()
  let preview = $state(false)
  // Safari tidak memfokus tombol yang diklik, jadi dialog tidak tahu ke mana fokus kembali: dikembalikan sendiri.
  let opener: HTMLElement | null = null
  const openPreview = (e: MouseEvent) => ((opener = e.currentTarget as HTMLElement), (preview = true))
  const fmt = (n: number) => formatBytes(n, lang.current)
</script>

<main class="page">
  <p class="file"><b>{name}</b><span>{fmt(c.bytes.length)}</span></p>
  <Gauge bytes={c.bytes.length} limitBytes={target} scaleBytes={r.original} />
  <div class="result">
    <Stamp bytes={c.bytes.length} over={c.bytes.length > target} size="lg" />
    <h1 tabindex="-1">{t('done.title')}</h1>
    <p>{t(pdf ? 'done.summaryPdf' : 'done.summaryImage', { from: fmt(r.original), to: fmt(c.bytes.length) })}</p>
  </div>
  <ResultNotes notes={c.notes} skipped={r.skipped} />
  <div class="bottom">
    <Button variant="ghost" onclick={openPreview}>{t('action.closer')}</Button>
    <Button variant="primary" onclick={downloadSelected}>{t('action.download', { name })}</Button>
    <Button variant="ghost" onclick={reset}>{t('done.another')}</Button>
  </div>
</main>

{#if preview}
  <Preview
    bytes={c.bytes}
    pageCount={r.info?.pageCount ?? null}
    {name}
    downloadLabel={t('action.download', { name })}
    ondownload={downloadSelected}
    onclose={() => ((preview = false), opener?.focus())}
  />
{/if}

<style>
  .result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    margin-top: var(--spacing-top);
    text-align: center;
  }
  h1 {
    font-size: 40px;
    line-height: 1.1;
  }
  h1:focus {
    outline: none;
  }
  .result p {
    color: var(--muted);
    max-width: 65ch;
  }
</style>
