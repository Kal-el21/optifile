<script lang="ts">
  import { t } from '../i18n/index.svelte'

  let { onfiles, disabled = false }: { onfiles: (files: File[]) => void; disabled?: boolean } = $props()
  let input: HTMLInputElement
  let dragging = $state(false)

  // Jenis yang dibaca mesin. HEIC dan AVIF disebut ekstensinya karena sebagian browser tidak memasukkannya ke image/*.
  const ACCEPT = 'application/pdf,.pdf,image/*,.heic,.heif,.avif'

  function changed() {
    const files = [...(input.files ?? [])]
    input.value = '' // supaya file yang sama bisa dipilih lagi
    if (files.length) onfiles(files)
  }

  // File dilepas di mana saja di halaman, tidak harus tepat di kotak ini.
  function dropped(e: DragEvent) {
    e.preventDefault()
    dragging = false
    // Beranda yang disembunyikan di balik halaman privasi tidak menerima file.
    if (disabled || input.closest('[inert]')) return
    const files = [...(e.dataTransfer?.files ?? [])]
    if (files.length) onfiles(files)
  }
</script>

<svelte:window
  ondrop={dropped}
  ondragover={() => (dragging = !disabled)}
  ondragleave={(e) => {
    if (!e.relatedTarget) dragging = false // keluar dari jendela
  }}
/>

<button type="button" class={['drop', { dragging }]} {disabled} onclick={() => input.click()}>
  <b>{t('home.pick')}</b>
  <span>{t('home.drag')}</span>
</button>
<input type="file" multiple accept={ACCEPT} hidden bind:this={input} onchange={changed} />

<style>
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--spacing-xs);
    width: 100%;
    margin-top: auto;
    padding: 30px 18px;
    background: transparent;
    color: var(--ink);
    border: 2px dashed var(--ink);
    border-radius: var(--rounded-dropzone);
    font: 400 16px/1.4 var(--font);
    cursor: pointer;
  }
  /* Ditekan atau ada file yang sedang diseret: latar permukaan dan garis utuh */
  .drop:active:not(:disabled),
  .dragging {
    background: var(--surface);
    border-style: solid;
  }
  .drop:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  b {
    font-size: 21px;
  }
  span {
    color: var(--muted);
  }
</style>
