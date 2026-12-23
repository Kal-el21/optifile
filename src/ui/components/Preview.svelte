<script lang="ts">
  import { onMount } from 'svelte'
  import { call } from '../engine-client'
  import { PREVIEW_DPI } from '../config'
  import { t } from '../i18n/index.svelte'
  import Button from './Button.svelte'

  // pageCount null = gambar (bertipe type), selain itu PDF yang halamannya dirender (JPEG) saat pratinjau dibuka.
  let { bytes, pageCount, name, downloadLabel, ondownload, onclose, type = 'image/jpeg' }: {
    bytes: Uint8Array
    pageCount: number | null
    name: string
    downloadLabel: string
    ondownload: () => void
    onclose: () => void
    type?: string
  } = $props()

  const MIN = 100
  const MAX = 400
  const STEP = 50
  let dialog: HTMLDialogElement
  let pages = $state<string[]>([])
  let zoom = $state(MIN)
  let failed = $state(false)

  onMount(() => {
    // URL milik pratinjau ini saja, dilepas saat dialog ditutup.
    const urls: string[] = []
    let alive = true
    const add = (b: Uint8Array, mime = 'image/jpeg') => {
      const u = URL.createObjectURL(new Blob([b as BlobPart], { type: mime }))
      urls.push(u)
      pages.push(u)
    }
    // Dialog bawaan: fokus terkunci di dalamnya, Esc menutupnya.
    dialog.showModal()
    if (pageCount === null) add(bytes, type)
    else {
      // Satu halaman per giliran: halaman pertama cepat tampil, memori tidak memuncak sebanyak jumlah halaman,
      // dan render berhenti begitu dialog ditutup. Byte disalin karena call memindahkan buffer.
      ;(async () => {
        for (let i = 0; i < pageCount && alive; i++) {
          const [jpg] = await call<Uint8Array[]>('renderPages', bytes.slice(), [i], PREVIEW_DPI)
          if (alive) add(jpg)
        }
      })().catch(() => alive && (failed = true))
    }
    return () => {
      alive = false
      for (const u of urls) URL.revokeObjectURL(u)
    }
  })

  function download() {
    dialog.close() // fokus kembali ke tombol pembuka sebelum layar berganti
    ondownload()
  }
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="preview-title">
  <div class="head">
    <h2 id="preview-title">{t('preview.title', { name })}</h2>
    <button type="button" class="link" onclick={() => dialog.close()}>{t('preview.close')}</button>
  </div>
  <div class="zoom">
    <button type="button" class="tool" aria-label={t('preview.zoomOut')} disabled={zoom <= MIN} onclick={() => (zoom -= STEP)}>−</button>
    <span aria-live="polite">{zoom}%</span>
    <button type="button" class="tool" aria-label={t('preview.zoomIn')} disabled={zoom >= MAX} onclick={() => (zoom += STEP)}>+</button>
  </div>
  <div class="scroll">
    {#each pages as src, i}
      <img {src} alt={t('preview.page', { n: i + 1 })} style:width="{zoom}%" />
    {/each}
    {#if failed || (pageCount !== null && pages.length < pageCount)}
      <p role="status">{failed ? t('error.internal') : t('preview.loading')}</p>
    {/if}
  </div>
  <Button variant="primary" onclick={download}>{downloadLabel}</Button>
</dialog>

<style>
  dialog {
    width: 100%;
    max-width: 480px;
    height: 100dvh;
    max-height: 100dvh;
    margin: 0 auto;
    padding: var(--spacing-lg) var(--spacing-gutter);
    border: 0;
    background: var(--paper);
    color: var(--ink);
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-md);
  }
  dialog::backdrop {
    background: color-mix(in srgb, var(--paper) 70%, transparent);
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--spacing-md);
  }
  h2 {
    font-size: 17px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .zoom {
    display: flex;
    align-items: center;
    gap: var(--spacing-md);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .tool {
    width: 48px;
    height: 48px;
    background: transparent;
    color: var(--ink);
    border: 1.5px solid var(--muted);
    border-radius: var(--rounded-field);
    font: 700 22px/1 var(--font);
    cursor: pointer;
  }
  .tool:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  /* Gulir dua arah saat diperbesar; cubit tetap bisa dipakai di HP */
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    touch-action: pinch-zoom pan-x pan-y;
    background: var(--track);
    border-radius: var(--rounded-card);
  }
  img {
    display: block;
    max-width: none;
    margin-bottom: var(--spacing-sm);
    background: var(--surface);
  }
  p {
    padding: var(--spacing-lg);
  }
</style>
