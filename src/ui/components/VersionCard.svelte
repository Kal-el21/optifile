<script lang="ts">
  import type { CandidateKind } from '../../engine/types'
  import { t } from '../i18n/index.svelte'
  import { noteKey } from '../i18n/codes'
  import Stamp from './Stamp.svelte'

  let { kind, bytes, limitBytes, thumb, notes, forced, readable, selected, onselect }: {
    kind: CandidateKind
    bytes: number
    limitBytes: number
    thumb?: string
    notes: string[]
    forced: boolean
    readable: boolean
    selected: boolean
    onselect: () => void
  } = $props()

  const over = $derived(bytes > limitBytes)
  // Catatan "q:NN" dan kode yang tidak dikenal tidak ditampilkan
  const noteTexts = $derived(notes.flatMap((n) => {
    const k = noteKey(n)
    return k ? [t(k)] : []
  }))
  const hint = $derived(over ? t('card.over') : forced || !readable ? t('card.forced') : t(`kind.${kind}.hint`))
</script>

<label class="version">
  <input class="vh" type="radio" name="version" checked={selected} onchange={onselect} />
  {#if thumb}
    <img class="thumb" src={thumb} alt="" />
  {:else}
    <span class="thumb"></span>
  {/if}
  <span class="text">
    <b>{forced ? t('card.forcedName') : t(`kind.${kind}`)}</b>
    <small>{hint}</small>
    {#each noteTexts as n}<small>{n}</small>{/each}
  </span>
  <Stamp {bytes} {over} />
</label>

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
  small {
    display: block;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.4;
  }
</style>
