<script lang="ts">
  import { t } from '../i18n/index.svelte'
  import Button from './Button.svelte'

  let { label, oncancel }: { label: string; oncancel: () => void } = $props()
</script>

<div class="busy">
  <p role="status">{label}</p>
  <div class="bar"><span></span></div>
  <Button variant="ghost" onclick={oncancel}>{t('busy.cancel')}</Button>
</div>

<style>
  .busy {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-lg);
  }
  .bar {
    height: 14px;
    border-radius: var(--rounded-gauge);
    background: var(--track);
    overflow: hidden;
  }
  /* Tanpa izin gerak, batang tidak ditampilkan; teks status sudah cukup */
  .bar span {
    display: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .bar span {
      display: block;
      width: 30%;
      height: 100%;
      border-radius: var(--rounded-gauge);
      background: var(--ink);
      animation: jalan 1.4s ease-in-out infinite alternate;
    }
  }
  @keyframes jalan {
    to {
      transform: translateX(233%);
    }
  }
</style>
