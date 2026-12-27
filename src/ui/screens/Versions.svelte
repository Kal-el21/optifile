<script lang="ts">
  import { onMount } from 'svelte'
  import Button from '../components/Button.svelte'
  import Gauge from '../components/Gauge.svelte'
  import Note from '../components/Note.svelte'
  import Preview from '../components/Preview.svelte'
  import VersionCard from '../components/VersionCard.svelte'
  import { call } from '../engine-client'
  import { THUMB_DPI } from '../config'
  import { downloadSelected, resultName } from '../download'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { flow, objectUrl, recommended, versionList } from '../flow.svelte'
  import ResultNotes from '../components/ResultNotes.svelte'

  // Layar ini hanya tampil setelah startCompress berhasil, jadi hasil dan target pasti ada.
  const r = flow.result!
  const target = flow.target!
  const file = flow.files[0]
  const list = versionList(r.candidates)
  const forcedOnly = list.length > 0 && r.candidates[list[0]].forced
  // Terkecil terbaca dari versi halaman jadi gambar: sebutkan bahwa teksnya tidak bisa dicari/disalin lagi.
  const smallestKey = r.smallestReadableTextLost ? 'warn.smallestReadableTextLost' : 'warn.smallestReadable'
  const rec = recommended(r.candidates)
  const sel = $derived(r.candidates[flow.selected])
  let thumbs = $state<Record<number, string>>({})
  let preview = $state(false)
  // Safari tidak memfokus tombol yang diklik, jadi dialog tidak tahu ke mana fokus kembali: dikembalikan sendiri.
  let opener: HTMLElement | null = null
  const openPreview = (e: MouseEvent) => ((opener = e.currentTarget as HTMLElement), (preview = true))
  const fmt = (n: number) => formatBytes(n, lang.current)

  // Pratinjau kecil dari dokumen yang sebenarnya, satu per satu supaya mesin tidak dibebani bersamaan.
  onMount(() => {
    let alive = true
    ;(async () => {
      for (const i of list) {
        const c = r.candidates[i]
        try {
          const jpg = file.kind === 'pdf' ? (await call<Uint8Array[]>('renderPages', c.bytes.slice(), [0], THUMB_DPI))[0] : c.bytes
          if (!alive) return
          thumbs[i] = objectUrl(new Blob([jpg as BlobPart], { type: 'image/jpeg' }))
        } catch {
          if (!alive) return // dibatalkan; kartu tetap tanpa pratinjau
        }
      }
    })()
    return () => (alive = false)
  })
</script>

<main class="page">
  <div class="top">
    <p class="file"><b>{file.name}</b><span>{fmt(r.original)}</span></p>
    <button type="button" class="link" onclick={() => (flow.screen = 'target')}>{t('versions.changeTarget')}</button>
  </div>
  <Gauge bytes={r.original} limitBytes={target} />
  {#if !list.length}
    <h1 class="step-title" tabindex="-1">{t('versions.none', { target: fmt(target) })}</h1>
    {#if r.smallestReadableBytes}<Note>{t(smallestKey, { size: fmt(r.smallestReadableBytes), target: fmt(target) })}</Note>{/if}
  {:else if forcedOnly}
    <h1 class="vh" tabindex="-1">{t('versions.legend')}</h1>
    {#if r.smallestReadableBytes}<Note>{t(smallestKey, { size: fmt(r.smallestReadableBytes), target: fmt(target) })}</Note>{/if}
  {:else}
    <h1 class="intro" tabindex="-1">{t('versions.intro', { target: fmt(target) })}</h1>
  {/if}
  <ResultNotes notes={list.flatMap((i) => r.candidates[i].notes)} only={['maybe-truncated', 'alpha-flattened', 'opened-smaller']} skipped={r.skipped} />
  {#if forcedOnly && r.smallestReadableBytes}
    <VersionCard kind={r.smallestReadableTextLost ? 'rasterized' : 'gray'} title={t('card.readableName')} bytes={r.smallestReadableBytes} limitBytes={target} notes={[]} forced={false} readable />
  {/if}
  {#if list.length}
    <fieldset class="list">
      <legend class="vh">{t('versions.legend')}</legend>
      {#each list.map((i) => [i, r.candidates[i]] as const) as [i, c] (i)}
        <VersionCard
          name="versi"
          kind={c.kind}
          bytes={c.bytes.length}
          limitBytes={target}
          thumb={thumbs[i]}
          notes={c.notes}
          forced={c.forced}
          readable={c.readable}
          recommended={i === rec}
          selected={flow.selected === i}
          onselect={() => (flow.selected = i)}
        />
      {/each}
    </fieldset>
  {/if}
  <div class="bottom">
    {#if !list.length}
      <Button variant="primary" onclick={() => (flow.screen = 'target')}>{t('versions.changeTarget')}</Button>
    {:else if forcedOnly}
      <!-- Versi paksa tidak diunduh langsung: unduhannya ada di dalam pratinjau. -->
      <Button variant="primary" disabled={!sel} onclick={openPreview}>{sel ? t('action.closer') : t('versions.pick')}</Button>
    {:else}
      <Button variant="ghost" disabled={!sel} onclick={openPreview}>{t('action.closer')}</Button>
      <Button variant="primary" disabled={!sel} onclick={downloadSelected}>
        {sel ? t('versions.download', { kind: t(`kind.${sel.kind}`).toLowerCase() }) : t('versions.pick')}
      </Button>
    {/if}
  </div>
</main>

{#if preview && sel}
  <Preview
    bytes={sel.bytes}
    pageCount={r.info?.pageCount ?? null}
    name={resultName()}
    downloadLabel={t('action.download', { name: resultName() })}
    ondownload={downloadSelected}
    onclose={() => ((preview = false), opener?.focus())}
  />
{/if}

<style>
  .intro {
    color: var(--muted);
    font-size: 16px;
    font-weight: 400;
    line-height: 1.5;
    max-width: 65ch;
  }
  .intro:focus {
    outline: none;
  }
  .list {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-md);
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
</style>
