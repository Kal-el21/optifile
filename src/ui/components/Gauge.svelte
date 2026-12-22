<script lang="ts">
  import { formatBytes } from '../format'
  import { lang, t } from '../i18n/index.svelte'

  // scaleBytes: ukuran pembanding (mis. file asli) supaya hasil yang muat tampak kecil di kiri garis batas
  let { bytes, limitBytes, fits, scaleBytes }: { bytes: number; limitBytes?: number; fits?: boolean; scaleBytes?: number } = $props()

  const ok = $derived(fits ?? (limitBytes !== undefined && bytes <= limitBytes))
  // Skala = maks(ukuran, pembanding, 2 × batas): file jauh di atas batas mengisi penuh dan garis batas bergeser
  // ke kiri; garis batas tidak pernah lewat tengah, supaya labelnya selalu muat di kanan.
  const scale = $derived(Math.max(bytes, scaleBytes ?? 0, limitBytes ? 2 * limitBytes : 0))
  const fill = $derived(scale > 0 ? (bytes / scale) * 100 : 0)
  const at = $derived(limitBytes ? Math.max(4, (limitBytes / scale) * 100) : 0)
  const size = $derived(formatBytes(bytes, lang.current))
  const target = $derived(limitBytes ? formatBytes(limitBytes, lang.current) : '')
  const label = $derived(limitBytes ? t(ok ? 'gauge.fits' : 'gauge.over', { size, target }) : size)
</script>

<div class="gauge" role="img" aria-label={label}>
  <div class="track"></div>
  <div class={['fill', { ok }]} style:width="{fill}%"></div>
  {#if limitBytes}
    <div class="limit" style:left="{at}%"></div>
    <div class="limit-label" style:left="calc({at}% + 8px)">{t('gauge.limit', { target })}</div>
  {/if}
</div>

<style>
  .gauge {
    position: relative;
    height: 62px;
  }
  .track,
  .fill {
    position: absolute;
    left: 0;
    top: 26px;
    height: 14px;
    border-radius: var(--rounded-gauge);
  }
  .track {
    right: 0;
    background: var(--track);
  }
  .fill {
    background: var(--ink);
  }
  .fill.ok {
    background: var(--ok);
  }
  /* Garis kuning 3px dengan tepi 1px di kedua sisi, menjorok 18px di atas jalur */
  .limit {
    position: absolute;
    top: 8px;
    bottom: 6px;
    width: 5px;
    margin-left: -2.5px;
    background: var(--limit);
    border-inline: 1px solid var(--limit-edge);
  }
  .limit-label {
    position: absolute;
    top: 0;
    font-size: 13px;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
</style>
