<script lang="ts">
  import Button from '../components/Button.svelte'
  import FileErrors from '../components/FileErrors.svelte'
  import Note from '../components/Note.svelte'
  import { lang, t } from '../i18n/index.svelte'
  import { formatBytes } from '../format'
  import { actionsFor, choose, flow, reset } from '../flow.svelte'

  const actions = $derived(actionsFor(flow.files))
  const mixed = $derived(flow.files.some((f) => f.kind === 'pdf') && flow.files.some((f) => f.kind !== 'pdf'))
</script>

<main class="page">
  <div class="top">
    <ul>
      {#each flow.files as f}
        <li><b>{f.name}</b><span>{formatBytes(f.bytes.length, lang.current)}</span></li>
      {/each}
    </ul>
    <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
  </div>
  <h1 tabindex="-1">
    {flow.files.length > 1 ? t('choose.titleMany', { count: flow.files.length }) : t('choose.title')}
  </h1>
  {#if flow.errors.length}
    <Note>
      <p>{t('choose.skipped')}</p>
      <FileErrors errors={flow.errors} />
    </Note>
  {/if}
  {#if mixed}
    <Note>{t('choose.mixed')}</Note>
  {/if}
  <div class="actions">
    {#each actions as a, i}
      <Button variant={i === 0 ? 'primary' : 'ghost'} onclick={() => choose(a)}>{t(`tool.${a}`)}</Button>
    {/each}
  </div>
</main>

<style>
  .top {
    display: flex;
    gap: var(--spacing-md);
    align-items: flex-start;
  }
  ul {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    justify-content: space-between;
    gap: var(--spacing-sm);
    min-height: 48px;
    align-items: center;
  }
  li b {
    overflow-wrap: anywhere;
  }
  li span {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .link {
    flex: none;
    min-height: 48px;
    padding: 0 var(--spacing-xs);
    background: none;
    border: 0;
    color: var(--ink);
    font: 400 16px/1.2 var(--font);
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  p {
    margin-bottom: var(--spacing-xs);
  }
  h1 {
    font-size: 22px;
    line-height: 1.25;
  }
  h1:focus {
    outline: none;
  }
  .actions {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: var(--spacing-md);
  }
</style>
