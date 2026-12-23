<script lang="ts">
  import { onMount } from 'svelte'
  import Busy from '../components/Busy.svelte'
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import Reorder from '../components/Reorder.svelte'
  import ToolDone from '../components/ToolDone.svelte'
  import type { Paper } from '../../engine/pdf/tools'
  import { outputName } from '../../engine/zip'
  import { call, cancel } from '../engine-client'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { flow, reset, runTool } from '../flow.svelte'

  const files = flow.files
  const total = files.reduce((n, f) => n + f.bytes.length, 0)
  let order = $state(files.map((_, i) => i))
  let paper = $state<Paper>('A4')
  // Thumbnail langsung dari file asli (browser yang menampilkan). HEIC tidak bisa ditampilkan browser, jadi tanpa gambar.
  const thumbs = files.length > 1
    ? files.map((f) => (f.kind === 'heic' ? undefined : URL.createObjectURL(new Blob([f.bytes as BlobPart], { type: `image/${f.kind}` }))))
    : []
  onMount(() => () => thumbs.forEach((u) => u && URL.revokeObjectURL(u)))
  const items = $derived(order.map((i) => ({ id: String(i), label: files[i].name, thumb: thumbs[i] })))

  function submit() {
    const list = order.map((i) => files[i])
    const opts = { paper }
    runTool(async () => [{
      name: outputName(list[0].name, 'pdf'),
      pages: list.length,
      // Salinan: call memindahkan buffer, sedangkan file asli dipakai lagi kalau pengguna mengubah pengaturan.
      bytes: await call<Uint8Array>('imagesToPdf', list.map((f) => f.bytes.slice()), opts),
    }])
  }
</script>

{#if flow.outputs.length}
  <ToolDone zipName={outputName(files[order[0]].name, 'zip')} />
{:else}
  <main class="page">
    <div class="top">
      <p class="file"><b>{files.length > 1 ? t('batch.count', { count: files.length }) : files[0].name}</b><span>{formatBytes(total, lang.current)}</span></p>
      <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
    </div>
    <h1 class="step-title" tabindex="-1">{t('imagesToPdf.title')}</h1>
    {#if files.length > 1}
      <Reorder {items} onchange={(ids) => (order = ids.map(Number))} />
    {/if}
    <div>
      <!-- Judul terlihat; pembaca layar sudah mendengar legend grup chip -->
      <p class="group-title" aria-hidden="true">{t('paper.legend')}</p>
      <Chips
        name="paper"
        legend={t('paper.legend')}
        value={paper}
        options={(['A4', 'F4', 'fit'] as const).map((p) => ({ value: p, label: t(`paper.${p}`) }))}
        onchange={(v) => (paper = v as Paper)}
      />
    </div>
    <p class="hint">{t('imagesToPdf.hint')}</p>
    {#if flow.toolError}<p role="alert">{t(flow.toolError)}</p>{/if}
    <div class="bottom">
      {#if flow.busy}
        <Busy label={t('tool.busy')} oncancel={cancel} />
      {:else}
        <Button variant="primary" onclick={submit}>{t('imagesToPdf.submit')}</Button>
      {/if}
    </div>
  </main>
{/if}
