<script lang="ts">
  import { call } from '../engine-client'
  import { downloadBytes } from '../download'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { continueWith, flow, reset } from '../flow.svelte'
  import Button from './Button.svelte'
  import FileErrors from './FileErrors.svelte'
  import Note from './Note.svelte'
  import Preview from './Preview.svelte'
  import ResultNotes from './ResultNotes.svelte'

  // Layar hasil alat lain: satu file diunduh langsung, lebih dari satu dalam ZIP bernama zipName.
  let { zipName }: { zipName: string } = $props()

  const MIME: Record<string, string> = {
    pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif',
  }
  const ext = (name: string) => name.slice(name.lastIndexOf('.') + 1).toLowerCase()

  const outs = flow.outputs
  const one = outs.length === 1 ? outs[0] : null
  const name = $derived(one ? one.name : zipName)
  const total = outs.reduce((n, o) => n + o.bytes.length, 0)
  const notes = [...new Set(outs.flatMap((o) => o.notes ?? []))]
  const summary = one ? (one.pages ? t('tool.summaryPdf', { count: one.pages }) : '') : t('tool.summaryZip', { count: outs.length })
  let failed = $state(false)
  let preview = $state(false)
  // Safari tidak memfokus tombol yang diklik, jadi dialog tidak tahu ke mana fokus kembali: dikembalikan sendiri.
  let opener: HTMLElement | null = null

  async function download() {
    failed = false
    if (one) return downloadBytes(one.bytes, one.name, MIME[ext(one.name)] ?? 'application/octet-stream')
    try {
      // Salinan: call memindahkan buffer, sedangkan hasil tetap dipakai kalau pengguna mengunduh lagi.
      const zip = await call<Uint8Array>('zip', outs.map((o) => ({ name: o.name, bytes: o.bytes.slice() })))
      downloadBytes(zip, zipName, 'application/zip')
    } catch {
      failed = true
    }
  }
</script>

<main class="page">
  <p class="file"><b>{name}</b><span>{formatBytes(total, lang.current)}</span></p>
  <h1 class="step-title" tabindex="-1">{t('tool.done')}</h1>
  {#if summary}<p class="summary">{summary}</p>{/if}
  {#if flow.errors.length}
    <Note>
      <p>{t('choose.skipped')}</p>
      <FileErrors errors={flow.errors} />
    </Note>
  {/if}
  <ResultNotes {notes} />
  {#if failed}<p role="alert">{t('error.internal')}</p>{/if}
  <!-- Tombol mati tanpa penjelasan membingungkan; status ini juga dibacakan pembaca layar -->
  <p class="status" aria-live="polite">{flow.busy ? t('home.reading') : ''}</p>
  <!-- Selama "Lanjut: perkecil ukuran" membaca hasil, semua tombol dimatikan supaya tidak ada aksi yang bertabrakan -->
  <div class="bottom">
    {#if one}
      <Button variant="ghost" disabled={flow.busy} onclick={(e) => ((opener = e.currentTarget as HTMLElement), (preview = true))}>{t('action.closer')}</Button>
    {/if}
    <Button variant="primary" disabled={flow.busy} onclick={download}>{t('action.download', { name })}</Button>
    <!-- Satu PDF (gambar jadi PDF, gabung, atur) bisa langsung diperkecil tanpa diunduh dan dipilih lagi -->
    {#if one && ext(one.name) === 'pdf'}
      <Button variant="ghost" disabled={flow.busy} onclick={() => continueWith('compress')}>{t('tool.continueCompress')}</Button>
    {/if}
    <Button variant="ghost" disabled={flow.busy} onclick={() => ((flow.outputs = []), (flow.errors = []))}>{t('tool.again')}</Button>
    <Button variant="ghost" disabled={flow.busy} onclick={reset}>{t('error.again')}</Button>
  </div>
</main>

{#if preview && one}
  <Preview
    bytes={one.bytes}
    pageCount={ext(one.name) === 'pdf' ? (one.pages ?? 1) : null}
    {name}
    type={MIME[ext(one.name)]}
    downloadLabel={t('action.download', { name })}
    ondownload={download}
    onclose={() => ((preview = false), opener?.focus())}
  />
{/if}

<style>
  .status {
    margin: 0;
    font-weight: 700;
  }
  .summary {
    color: var(--muted);
    max-width: 65ch;
  }
</style>
