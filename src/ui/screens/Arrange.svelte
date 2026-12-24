<script lang="ts">
  import { onMount } from 'svelte'
  import Busy from '../components/Busy.svelte'
  import Button from '../components/Button.svelte'
  import Note from '../components/Note.svelte'
  import Reorder from '../components/Reorder.svelte'
  import ToolDone from '../components/ToolDone.svelte'
  import Confirm from './Confirm.svelte'
  import { outputName } from '../../engine/zip'
  import { call, cancel } from '../engine-client'
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { cancelToolSigned, confirmToolSigned, flow, reset, runTool, type Output } from '../flow.svelte'
  import { arrangeOps, pageName, type PageState } from '../tools'
  import { pageThumbs } from '../thumbs'

  const f = flow.files[0]
  const count = f.pageCount ?? 1
  let pages = $state<PageState[]>(Array.from({ length: count }, (_, index) => ({ index, rotate: 0, deleted: false, selected: false })))
  let thumbs = $state<string[]>([])
  onMount(() => pageThumbs(f.bytes, count, (i, u) => (thumbs[i] = u)))

  const byId = (id: string) => pages.find((p) => p.index === Number(id))!
  const items = $derived(pages.map((p) => ({
    id: String(p.index), label: t('preview.page', { n: p.index + 1 }), name: t('arrange.page', { n: p.index + 1 }), thumb: thumbs[p.index], rotate: p.rotate, off: p.deleted,
  })))
  const kept = $derived(pages.filter((p) => !p.deleted).length)
  const chosen = $derived(pages.filter((p) => !p.deleted && p.selected).length)

  // Satu PDF dari halaman yang tersisa (atau hanya yang dipilih).
  function save(onlySelected: boolean) {
    const ops = arrangeOps(pages, onlySelected)
    runTool(async () => [{ name: outputName(f.name, 'pdf'), pages: ops.order.length, bytes: await call<Uint8Array>('arrangePages', f.bytes.slice(), ops) }], true, [f])
  }

  // Pisah per halaman. Kalau susunan diubah (hapus, putar, urutan), susunan itu diterapkan dulu.
  // Nama file memakai posisi di susunan baru, jadi urutan di ZIP sama dengan urutan yang dipilih.
  function split() {
    const ops = arrangeOps(pages)
    const same = ops.order.length === count && ops.order.every((p, i) => p === i) && !Object.keys(ops.rotate!).length
    runTool(async () => {
      const src = same ? f.bytes.slice() : await call<Uint8Array>('arrangePages', f.bytes.slice(), ops)
      const parts = await call<Uint8Array[]>('splitPages', src)
      return parts.map((bytes, k): Output => ({ name: pageName(f.name, k + 1, 'pdf'), bytes, pages: 1 }))
    }, true, [f])
  }
</script>

<!-- id = nomor halaman asli (mulai 0) -->
{#snippet tools(id: string)}
  {#if byId(id).deleted}<small class="deleted">{t('arrange.deleted')}</small>{/if}
  <label class="check">
    <input type="checkbox" checked={byId(id).selected} disabled={byId(id).deleted} aria-label={t('arrange.selectLabel', { n: Number(id) + 1 })} onchange={(e) => (byId(id).selected = e.currentTarget.checked)} />
    {t('arrange.select')}
  </label>
  <div class="row">
    <button type="button" class="small" aria-label={t('arrange.rotateLabel', { n: Number(id) + 1 })} disabled={byId(id).deleted} onclick={() => (byId(id).rotate = ((byId(id).rotate + 90) % 360) as PageState['rotate'])}>
      {t('arrange.rotate')}
    </button>
    <button type="button" class="small" aria-label={t(byId(id).deleted ? 'arrange.restoreLabel' : 'arrange.deleteLabel', { n: Number(id) + 1 })} onclick={() => (byId(id).deleted = !byId(id).deleted)}>
      {t(byId(id).deleted ? 'arrange.restore' : 'arrange.delete')}
    </button>
  </div>
{/snippet}

{#if flow.signed.length}
  <Confirm names={flow.signed} text={t('confirm.toolText')} ongo={confirmToolSigned} oncancel={cancelToolSigned} />
{:else if flow.outputs.length}
  <ToolDone zipName={outputName(f.name, 'zip')} />
{:else}
  <main class="page">
    <div class="top">
      <p class="file"><b>{f.name}</b><span>{formatBytes(f.bytes.length, lang.current)}</span></p>
      <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
    </div>
    <h1 class="step-title" tabindex="-1">{t('arrange.title')}</h1>
    <Reorder {items} grid extra={tools} onchange={(ids) => (pages = ids.map(byId))} />
    <Note>{t('arrange.note')}</Note>
    {#if !kept}<p role="alert">{t('arrange.allDeleted')}</p>{/if}
    {#if flow.toolError}<p role="alert">{t(flow.toolError)}</p>{/if}
    <div class="bottom">
      {#if flow.busy}
        <Busy label={t('tool.busy')} oncancel={cancel} />
      {:else}
        <Button variant="ghost" disabled={!chosen} onclick={() => save(true)}>
          {chosen ? t('arrange.extract', { count: chosen }) : t('arrange.extractNone')}
        </Button>
        <Button variant="ghost" disabled={!kept} onclick={split}>{t('arrange.split')}</Button>
        <Button variant="primary" disabled={!kept} onclick={() => save(false)}>{t('arrange.save')}</Button>
      {/if}
    </div>
  </main>
{/if}

<style>
  .deleted {
    font-weight: 700;
    font-size: 14px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: var(--spacing-sm);
    min-height: 48px;
    cursor: pointer;
  }
  .check input {
    width: 22px;
    height: 22px;
    margin: 0;
  }
  /* "Kembalikan" tidak muat di samping "Putar" di layar 360px: turun ke baris sendiri */
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--spacing-xs);
  }
  .small {
    flex: 1 1 auto;
    min-height: 48px;
    padding: 0 var(--spacing-xs);
    background: transparent;
    color: var(--ink);
    border: 1.5px solid var(--muted);
    border-radius: var(--rounded-field);
    font: 700 15px/1.2 var(--font);
    cursor: pointer;
  }
  .small:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
