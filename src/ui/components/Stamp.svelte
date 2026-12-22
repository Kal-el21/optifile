<script lang="ts">
  import { formatBytes } from '../format'
  import { lang } from '../i18n/index.svelte'

  let { bytes, over, size = 'sm' }: { bytes: number; over: boolean; size?: 'sm' | 'lg' } = $props()
</script>

<span class={['stamp', size, { over }]}>{formatBytes(bytes, lang.current)}</span>

<style>
  .stamp {
    display: inline-block;
    flex: none;
    padding: 3px 8px;
    border: 2px solid currentColor;
    border-radius: var(--rounded-stamp);
    color: var(--ok);
    font: 700 15px/1.2 var(--font);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transform: rotate(-5deg);
  }
  .over {
    color: var(--over);
  }
  .lg {
    padding: 6px 14px;
    font-size: 22px;
  }
  /* "Dicap" sekali di layar hasil, hanya kalau pengguna tidak mematikan gerakan */
  @media (prefers-reduced-motion: no-preference) {
    .lg {
      animation: cap 150ms ease-out;
    }
  }
  @keyframes cap {
    from {
      transform: rotate(-5deg) scale(1.15);
    }
  }
</style>
