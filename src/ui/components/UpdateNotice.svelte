<script lang="ts">
  import { t } from '../i18n/index.svelte'
  import { flow } from '../flow.svelte'
  import { reloadApp, startUpdates, update } from '../update.svelte'

  // Catatan hanya tampil di beranda saat tidak ada yang diproses, jadi muat ulang tidak pernah menghapus
  // pekerjaan yang sedang berjalan atau hasil yang belum diunduh.
  startUpdates()
  const show = $derived(update.ready && flow.screen === 'home' && !flow.busy)
  // Versi baru sudah dipasang dari tab lain: muat ulang begitu aman (di beranda, tidak ada proses).
  $effect(() => {
    if (update.installed && flow.screen === 'home' && !flow.busy) location.reload()
  })
</script>

<!-- Wadah live region selalu ada (kosong), supaya isinya diumumkan pembaca layar saat muncul. -->
<div role="status">
  {#if show}
    <div class="update">
      <p>{t('update.ready')}</p>
      <button type="button" onclick={reloadApp}>{t('update.reload')}</button>
    </div>
  {/if}
</div>

<style>
  .update {
    max-width: 480px;
    margin: 12px auto 0;
    padding: 0 var(--spacing-gutter);
    display: flex;
    align-items: center;
    gap: var(--spacing-md);
  }
  p {
    flex: 1;
    margin: 0;
    font-size: 15px;
  }
  button {
    min-height: 48px;
    padding: 0 16px;
    background: transparent;
    color: var(--ink);
    border: 2px solid var(--ink);
    border-radius: var(--rounded-field);
    font: 700 16px/1.2 var(--font);
    cursor: pointer;
  }
  button:active {
    background: color-mix(in srgb, var(--paper) 85%, black);
  }
</style>
