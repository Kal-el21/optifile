<script lang="ts">
  import { t } from '../i18n/index.svelte'
  import { errorKey } from '../i18n/codes'
  import type { FlowError } from '../flow.svelte'
  import type { EngineErrorCode } from '../../engine/types'

  let { errors, id }: { errors: FlowError[]; id?: string } = $props()
</script>

<!-- Satu baris per alasan: nama file yang kena, lalu pesannya. -->
<ul {id}>
  {#each errors as e}
    <li><b>{e.files.join(', ')}</b>: {t(errorKey(e.code as EngineErrorCode, e.message))}</li>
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
  b {
    overflow-wrap: anywhere;
  }
</style>
