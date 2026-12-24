<script lang="ts">
  import { tick } from 'svelte'
  import Busy from '../components/Busy.svelte'
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import Note from '../components/Note.svelte'
  import Preview from '../components/Preview.svelte'
  import ResultNotes from '../components/ResultNotes.svelte'
  import Stamp from '../components/Stamp.svelte'
  import type { Candidate, CandidateKind } from '../../engine/types'
  import { downloadItem, downloadZip, nameOf } from '../download'
  import { formatBytes } from '../format'
  import { lang, t, type Key } from '../i18n/index.svelte'
  import { ORDER, applyKindToAll, cancelCompress, chooseFor, flow, needsChoice, reset, versionList, type BatchItem } from '../flow.svelte'

  const target = flow.target!
  const fmt = (n: number) => formatBytes(n, lang.current)

  const running = $derived(flow.batch.some((it) => it.status === 'waiting' || it.status === 'working'))
  const current = $derived(flow.batch.findIndex((it) => it.status === 'working'))
  // Jenis versi yang ada di salah satu file yang belum muat tanpa mengubah tampilan
  const kinds = $derived(ORDER.filter((k) => flow.batch.some((it) => needsChoice(it) && it.result!.candidates.some((c) => c.kind === k))))
  const done = $derived(flow.batch.filter((it) => it.status === 'done'))
  const ready = $derived(!running && done.length > 0 && done.every((it) => it.chosen !== undefined))
  const size = (it: BatchItem) => it.result!.candidates[it.chosen!].bytes.length
  // Tanda di pilihan versi, sama dengan peringatan di kartu versi layar satu file.
  const marks = (cs: Candidate[]) => [
    ...(cs.some((c) => c.notes.includes('below-preferred-quality')) ? [t('batch.mark.lowQuality')] : []),
    ...(cs.some((c) => c.kind === 'rasterized' || c.notes.includes('text-lost')) ? [t('batch.mark.textLost')] : []),
  ]
  // Chip berlaku untuk semua file: ditandai kalau versi jenis itu di salah satu file kena tanda.
  const kindMarks = (k: CandidateKind) =>
    marks(flow.batch.flatMap((it) => (needsChoice(it) ? it.result!.candidates.filter((c) => c.kind === k) : [])))
  let zipFailed = $state(false)
  // Indeks file yang sedang dilihat di pratinjau; -1 = tidak ada.
  let previewing = $state(-1)
  const shown = $derived(previewing >= 0 ? flow.batch[previewing] : null)
  // Safari tidak memfokus tombol yang diklik, jadi dialog tidak tahu ke mana fokus kembali: dikembalikan sendiri.
  let opener: HTMLElement | null = null

  // Antrean selesai atau dibatalkan: fokus ke judul hasil supaya dibacakan, dan tidak jatuh ke body
  // (tombol batal yang tadi difokus sudah hilang).
  let heading: HTMLElement
  let wasRunning = false
  $effect(() => {
    if (wasRunning && !running) tick().then(() => heading.focus())
    wasRunning = running
  })

  async function zip() {
    zipFailed = false
    try {
      await downloadZip()
    } catch {
      zipFailed = true
    }
  }
</script>

<main class="page">
  <div class="top">
    <p class="file"><b>{t('batch.count', { count: flow.batch.length })}</b></p>
    {#if !running}
      <button type="button" class="link" onclick={() => (flow.screen = 'target')}>{t('versions.changeTarget')}</button>
    {/if}
  </div>
  <h1 class="step-title" tabindex="-1" bind:this={heading}>
    {running ? t('batch.working', { count: flow.batch.length }) : t('batch.done', { ok: done.length, count: flow.batch.length, target: fmt(target) })}
  </h1>
  {#if running}
    <Busy label={t('batch.progress', { n: Math.max(current, 0) + 1, total: flow.batch.length })} oncancel={cancelCompress} />
  {/if}
  {#if kinds.length}
    <div class="pick">
      <h2>{t('batch.pick')}</h2>
      <p class="hint">{t('batch.pickHint')}</p>
      <Chips
        name="kind"
        legend={t('batch.pick')}
        value={flow.batchKind ?? ''}
        options={kinds.map((k) => {
          const m = kindMarks(k)
          return { value: k, label: m.length ? `${t(`kind.${k}`)} (${m.join(', ')})` : t(`kind.${k}`) }
        })}
        onchange={(v) => applyKindToAll(v as CandidateKind)}
      />
    </div>
  {/if}
  <ul class="list">
    {#each flow.batch as it, i (i)}
      <li class="item">
        <p class="file"><b>{it.name}</b>{#if it.chosen !== undefined}<Stamp bytes={size(it)} over={size(it) > target} />{/if}</p>
        {#if it.status === 'waiting'}
          <small>{t('batch.waiting')}</small>
        {:else if it.status === 'working'}
          <small>{t('batch.itemWorking')}</small>
        {:else if it.status === 'failed'}
          <p class="error">{t(it.error as Key)}</p>
        {:else if needsChoice(it)}
          <select
            class="field"
            aria-label={t('batch.version', { name: it.name })}
            value={it.chosen === undefined ? '' : String(it.chosen)}
            onchange={(e) => chooseFor(i, Number(e.currentTarget.value))}
          >
            {#if it.chosen === undefined}<option value="" disabled>{t('versions.pick')}</option>{/if}
            {#each versionList(it.result!.candidates).map((j) => [j, it.result!.candidates[j]] as const) as [j, c] (j)}
              <option value={String(j)}>{[t(`kind.${c.kind}`), fmt(c.bytes.length), ...marks([c])].join(' · ')}</option>
            {/each}
          </select>
          {#if it.fallback && flow.batchKind}
            <Note>{t('batch.fallback', { kind: t(`kind.${flow.batchKind}`).toLowerCase() })}</Note>
          {/if}
        {:else}
          <small>{t('kind.auto')}, {t('kind.auto.hint')}</small>
        {/if}
        {#if it.status === 'done' && it.chosen !== undefined}
          <ResultNotes notes={it.result!.candidates[it.chosen].notes} skipped={it.result!.skipped} />
        {/if}
        {#if it.status === 'done'}
          <div class="links">
            <button type="button" class="link" disabled={it.chosen === undefined} onclick={() => downloadItem(i)}>
              {t('action.download', { name: nameOf(flow.files[i]) })}
            </button>
            {#if it.chosen !== undefined}
              <button type="button" class="link" onclick={(e) => ((opener = e.currentTarget), (previewing = i))}>{t('action.closer')}</button>
            {/if}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  {#if zipFailed}<p class="error" role="alert">{t('error.internal')}</p>{/if}
  <div class="bottom">
    <Button variant="primary" disabled={!ready} onclick={zip}>{t('batch.zip')}</Button>
    {#if !running}<Button variant="ghost" onclick={reset}>{t('done.another')}</Button>{/if}
  </div>
</main>

{#if shown && shown.chosen !== undefined}
  <Preview
    bytes={shown.result!.candidates[shown.chosen].bytes}
    pageCount={shown.result!.info?.pageCount ?? null}
    name={nameOf(flow.files[previewing])}
    downloadLabel={t('action.download', { name: nameOf(flow.files[previewing]) })}
    ondownload={() => downloadItem(previewing)}
    onclose={() => ((previewing = -1), opener?.focus())}
  />
{/if}

<style>
  .pick {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
  }
  /* Ukuran body (16px) dari DESIGN.md, tebal */
  h2 {
    font-size: 16px;
    line-height: 1.5;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--spacing-lg);
  }
  .hint,
  small {
    color: var(--muted);
    font-size: 15px;
    max-width: 65ch;
  }
  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--spacing-md);
  }
  .item {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
    padding: 12px;
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--rounded-card);
  }
  .item .file {
    align-items: center;
  }
  /* Boleh menyempit dan dipatah supaya nama file panjang tidak keluar dari kartu */
  .item .link {
    flex: 0 1 auto;
    padding: 0;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .link:disabled {
    color: var(--muted);
    text-decoration: none;
    cursor: not-allowed;
  }
  .error {
    font-size: 15px;
    max-width: 65ch;
  }
</style>
