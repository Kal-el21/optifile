<script lang="ts">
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
  import { cancelToolSigned, confirmToolSigned, flow, reset, runTool } from '../flow.svelte'

  const files = flow.files
  const total = files.reduce((n, f) => n + f.bytes.length, 0)
  let order = $state(files.map((_, i) => i))
  const items = $derived(order.map((i) => ({ id: String(i), label: files[i].name })))

  function submit() {
    const list = order.map((i) => files[i])
    runTool(async () => [{
      name: outputName(list[0].name, 'pdf'),
      pages: list.reduce((n, f) => n + (f.pageCount ?? 0), 0),
      bytes: await call<Uint8Array>('mergePdfs', list.map((f) => f.bytes.slice())),
    }], true, list)
  }
</script>

{#if flow.signed.length}
  <Confirm names={flow.signed} text={t('confirm.toolText')} ongo={confirmToolSigned} oncancel={cancelToolSigned} />
{:else if flow.outputs.length}
  <ToolDone zipName={outputName(files[order[0]].name, 'zip')} />
{:else}
  <main class="page">
    <div class="top">
      <p class="file"><b>{t('batch.count', { count: files.length })}</b><span>{formatBytes(total, lang.current)}</span></p>
      <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
    </div>
    <h1 class="step-title" tabindex="-1">{t('merge.title')}</h1>
    <Reorder {items} onchange={(ids) => (order = ids.map(Number))} />
    <!-- Akibat yang tidak terlihat di pratinjau, jadi disebut sebelum proses -->
    <Note>{t('merge.note')}</Note>
    {#if flow.toolError}<p role="alert">{t(flow.toolError)}</p>{/if}
    <div class="bottom">
      {#if flow.busy}
        <Busy label={t('tool.busy')} oncancel={cancel} />
      {:else}
        <Button variant="primary" onclick={submit}>{t('tool.merge')}</Button>
      {/if}
    </div>
  </main>
{/if}
