<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
</script>

<div class="note">{@render children()}</div>

<style>
  .note {
    padding: 10px 12px;
    background: var(--surface);
    border-left: 4px solid var(--limit);
    border-radius: 0 10px 10px 0;
    font-size: 15px;
    line-height: 1.4;
  }
</style>
