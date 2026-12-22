<script lang="ts">
  import type { Snippet } from 'svelte'

  let { variant, onclick, disabled = false, children }: {
    variant: 'primary' | 'ghost'
    onclick: (e: MouseEvent) => void
    disabled?: boolean
    children: Snippet
  } = $props()
</script>

<button type="button" class="btn {variant}" {onclick} {disabled}>{@render children()}</button>

<style>
  .btn {
    display: block;
    width: 100%;
    min-height: 56px;
    padding: 15px;
    border: 2px solid var(--ink);
    border-radius: var(--rounded-card);
    font: 700 18px/1.2 var(--font);
    cursor: pointer;
  }
  .primary {
    background: var(--ink);
    color: var(--paper);
  }
  .ghost {
    background: transparent;
    color: var(--ink);
  }
  /* Ditekan: latar campur 15% hitam, tanpa animasi skala */
  .primary:active:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 85%, black);
  }
  .ghost:active:not(:disabled) {
    background: color-mix(in srgb, var(--paper) 85%, black);
  }
  .btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
