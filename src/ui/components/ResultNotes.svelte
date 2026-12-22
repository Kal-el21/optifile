<script lang="ts">
  import type { Note as NoteCode } from '../../engine/types'
  import type { SkipReason } from '../../engine/pdf/images'
  import { noteKey } from '../i18n/codes'
  import { t } from '../i18n/index.svelte'
  import Note from './Note.svelte'

  // only: hanya kode ini yang ditampilkan (kalau tidak diisi, semua yang punya terjemahan kecuali "resized").
  let { notes, only, skipped = [] }: {
    notes: NoteCode[]
    only?: NoteCode[]
    skipped?: { reason: SkipReason; count: number }[]
  } = $props()

  // Gambar yang dibiarkan karena formatnya belum didukung; gambar kecil, logo, dan sejenisnya memang sengaja dibiarkan.
  const UNSUPPORTED: SkipReason[] = ['unsupported-colorspace', 'unsupported-filter', 'mask']
  const unsupported = $derived(skipped.filter((s) => UNSUPPORTED.includes(s.reason)).reduce((n, s) => n + s.count, 0))
  const texts = $derived([...new Set(notes)].flatMap((n) => {
    const k = (only ? only.includes(n) : n !== 'resized') ? noteKey(n) : null
    return k ? [t(k)] : []
  }))
</script>

{#each texts as text}<Note>{text}</Note>{/each}
{#if unsupported}<Note>{t('skipped.unsupported', { count: unsupported })}</Note>{/if}
