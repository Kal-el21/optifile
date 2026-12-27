<script lang="ts">
  import { t } from '../i18n/index.svelte'
  import { errorDetail, errorKey } from '../i18n/codes'
  import type { FlowError } from '../flow.svelte'
  import type { EngineErrorCode } from '../../engine/types'

  let { errors, id }: { errors: FlowError[]; id?: string } = $props()
</script>

<!-- Satu baris per alasan: nama file yang kena, lalu pesannya. -->
<ul {id}>
  {#each errors as e}
    <li>
      <b>{e.files.join(', ')}</b>: {t(errorKey(e.code as EngineErrorCode, e.message))}
      {#if errorDetail(e.code, e.message)}
        <details>
          <summary>{t('error.detail')}</summary>
          <code>{errorDetail(e.code, e.message)}</code>
        </details>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
    max-width: 65ch;
  }
  b,
  code {
    overflow-wrap: anywhere;
  }
  details {
    margin-top: var(--spacing-xs);
    font-size: 14px;
    color: var(--muted);
  }
  /* Penanda segitiga bawaan dibiarkan supaya jelas bisa dibuka; padding membuat area sentuh sekitar 48px. */
  summary {
    cursor: pointer;
    padding-block: 14px;
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  code {
    display: block;
    user-select: all;
    -webkit-user-select: all;
  }
</style>
