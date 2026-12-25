<script lang="ts">
  import type { CandidateKind, Note } from '../../engine/types'
  import { t } from '../i18n/index.svelte'
  import { noteKey } from '../i18n/codes'
  import Stamp from './Stamp.svelte'

  let { kind, bytes, limitBytes, thumb, notes, forced, readable, selected = false, recommended = false, title, name, onselect }: {
    kind: CandidateKind
    bytes: number
    limitBytes: number
    thumb?: string
    notes: Note[]
    forced: boolean
    readable: boolean
    selected?: boolean
    // Nama kartu kalau bukan nama versinya
    title?: string
    recommended?: boolean
    // Nama grup radio; satu nama per daftar versi.
    name?: string
    // Tanpa onselect: kartu keterangan saja (mis. ukuran terkecil yang masih terbaca), tidak bisa dipilih.
    onselect?: () => void
  } = $props()

  const over = $derived(bytes > limitBytes)
  const lowQuality = $derived(forced || !readable || notes.includes('below-preferred-quality'))
  // Tidak ditulis ulang di kartu: kualitas rendah dan teks jadi gambar sudah disebut keterangan utama, "diperkecil"
  // sudah tersirat di keterangan versi, sedangkan catatan foto terpotong/transparan tampil sekali untuk seluruh layar.
  const HIDDEN: Note[] = ['below-preferred-quality', 'text-lost', 'resized', 'maybe-truncated', 'alpha-flattened', 'opened-smaller']
  // Catatan "q:NN" tidak ditampilkan
  const noteTexts = $derived(notes.flatMap((n) => {
    const k = HIDDEN.includes(n) ? null : noteKey(n)
    return k ? [t(k)] : []
  }))
  const hint = $derived(over ? t('card.over') : lowQuality ? t('card.forced') : t(`kind.${kind}.hint`))
</script>

<svelte:element this={onselect ? 'label' : 'div'} class="version">
  {#if onselect}<input class="vh" type="radio" {name} checked={selected} onchange={onselect} />{/if}
  {#if thumb}
    <img class="thumb" src={thumb} alt="" />
  {:else}
    <span class="thumb"></span>
  {/if}
  <span class="text">
    <b>{title ?? (forced ? t('card.forcedName') : t(`kind.${kind}`))}{#if recommended}{' '}<span class="rec">({t('versions.recommended')})</span>{/if}</b>
    <small>{hint}</small>
    {#if kind === 'rasterized' && lowQuality}<small>{t('kind.rasterized.hint')}</small>{/if}
    {#each noteTexts as n}<small>{n}</small>{/each}
  </span>
  <Stamp {bytes} {over} />
</svelte:element>

<style>
  .version {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--spacing-md);
    padding: 12px;
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--rounded-card);
  }
  label.version {
    cursor: pointer;
  }
  /* Terpilih: tepi tinta 3px, isi dikurangi supaya ukuran kartu tidak bergeser */
  .version:has(:checked) {
    border: 3px solid var(--ink);
    padding: 10.5px;
  }
  .thumb {
    flex: none;
    width: 60px;
    height: 42px;
    border-radius: 5px;
    background: var(--track);
    object-fit: cover;
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  b {
    display: block;
    font-size: 17px;
    line-height: 1.3;
  }
  .rec {
    font-weight: 400;
    font-size: 14px;
  }
  small {
    display: block;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.4;
  }
</style>
