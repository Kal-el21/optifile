<script lang="ts" module>
  import { call } from '../engine-client'

  // PNG 1×1 untuk uji kemampuan AVIF: diubah sekali di Worker saat layar ini pertama dibuka.
  const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  let avifProbe: Promise<boolean> | null = null
  const probeAvif = () =>
    (avifProbe ??= call('convertImage', Uint8Array.from(atob(TINY_PNG), (c) => c.charCodeAt(0)), 'avif').then(
      () => true,
      (e) => {
        // Uji terhenti karena pengguna membatalkan pekerjaan: diulang saat layar dibuka lagi
        if ((e as { name?: string }).name === 'AbortError') avifProbe = null
        return false
      },
    ))
</script>

<script lang="ts">
  import { onMount } from 'svelte'
  import Busy from '../components/Busy.svelte'
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import Note from '../components/Note.svelte'
  import ToolDone from '../components/ToolDone.svelte'
  import type { Note as NoteCode } from '../../engine/types'
  import { outputName } from '../../engine/zip'
  import { cancel } from '../engine-client'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { addFileError, flow, reset, runTool, type Output } from '../flow.svelte'
  import FileErrors from '../components/FileErrors.svelte'

  type To = 'jpeg' | 'png' | 'webp' | 'avif'
  const EXT: Record<To, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', avif: 'avif' }
  const files = flow.files
  const total = files.reduce((n, f) => n + f.bytes.length, 0)
  let to = $state<To>('jpeg')
  let avif = $state(false)
  onMount(() => void probeAvif().then((ok) => (avif = ok)))
  const formats = $derived<To[]>(avif ? ['jpeg', 'png', 'webp', 'avif'] : ['jpeg', 'png', 'webp'])
  // JPG tidak punya transparansi. Ada tidaknya bagian transparan baru diketahui setelah gambar dibuka,
  // jadi catatan tampil untuk setiap format masukan yang bisa transparan (foto HEIC dari kamera tidak).
  const alpha = $derived(to === 'jpeg' && files.some((f) => f.kind !== 'jpeg' && f.kind !== 'heic'))

  // File diubah satu per satu supaya memori HP tidak dipakai beberapa file sekaligus. Satu file gagal tidak
  // menghentikan yang lain; batal menghentikan semuanya. Kalau tidak ada yang berhasil, galat terakhir dilempar.
  function submit() {
    const target = to
    runTool(async (failed) => {
      const out: Output[] = []
      let last: unknown
      for (const f of files) {
        try {
          const r = await call<{ bytes: Uint8Array; notes: NoteCode[] }>('convertImage', f.bytes.slice(), target)
          out.push({ name: outputName(f.name, EXT[target]), bytes: r.bytes, notes: r.notes })
        } catch (e) {
          if ((e as { name?: string }).name === 'AbortError') throw e
          addFileError(failed, e, f.name)
          last = e
        }
      }
      if (!out.length) throw last
      return out
    })
  }
</script>

{#if flow.outputs.length}
  <ToolDone zipName={files.length > 1 ? 'hasil-kecil.zip' : outputName(files[0].name, 'zip')} />
{:else}
  <main class="page">
    <div class="top">
      <p class="file"><b>{files.length > 1 ? t('batch.count', { count: files.length }) : files[0].name}</b><span>{formatBytes(total, lang.current)}</span></p>
      <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
    </div>
    <h1 class="step-title" tabindex="-1">{t('convert.title')}</h1>
    <Chips
      name="format"
      legend={t('format.legend')}
      value={to}
      options={formats.map((v) => ({ value: v, label: t(`format.${v}`) }))}
      onchange={(v) => (to = v as To)}
    />
    {#if alpha}<Note>{t('convert.alphaNote')}</Note>{/if}
    {#if files.length > 1}<p class="hint">{t('pdfToImages.zipHint')}</p>{/if}
    <!-- Banyak file yang semuanya gagal: setiap file disebut dengan alasannya -->
    {#if flow.errors.length && files.length > 1}
      <div role="alert"><FileErrors errors={flow.errors} /></div>
    {:else if flow.toolError}
      <p role="alert">{t(flow.toolError)}</p>
    {/if}
    <div class="bottom">
      {#if flow.busy}
        <Busy label={t('tool.busy')} oncancel={cancel} />
      {:else}
        <Button variant="primary" onclick={submit}>{t('convert.submit', { format: t(`format.${to}`) })}</Button>
      {/if}
    </div>
  </main>
{/if}
