<script lang="ts">
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import Gauge from '../components/Gauge.svelte'
  import { TARGET_PRESETS_KB } from '../config'
  import { formatBytes, parseTarget } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { begin, flow, reset } from '../flow.svelte'

  const KB = 1024
  const file = $derived(flow.files[0])
  const many = flow.files.length > 1
  const total = flow.files.reduce((n, f) => n + f.bytes.length, 0)
  const presets = TARGET_PRESETS_KB.map((kb) => kb * KB)
  // Kembali dari layar lain: chip atau teks isian yang tadi dipakai dipulihkan apa adanya.
  const last = flow.target
  let chip = $state(last !== null && presets.includes(last) ? last : presets[0])
  let custom = $state(flow.targetText)
  let invalid = $state(false)
  let field: HTMLInputElement

  // Isian yang diisi menggantikan chip; isian yang dikosongkan kembali ke chip.
  const target = $derived(custom.trim() ? parseTarget(custom) : chip)

  function submit() {
    invalid = target === null
    // Fokus ke isian supaya pengguna langsung bisa memperbaikinya; pesannya dibacakan lewat role="alert".
    if (target === null) return field.focus()
    flow.targetText = custom.trim() ? custom : ''
    begin(target)
  }
</script>

<main class="page">
  <div class="top">
    {#if many}
      <p class="file"><b>{t('batch.count', { count: flow.files.length })}</b><span>{formatBytes(total, lang.current)}</span></p>
    {:else}
      <p class="file"><b>{file.name}</b><span>{formatBytes(file.bytes.length, lang.current)}</span></p>
    {/if}
    <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
  </div>
  <!-- Garis ukur hanya untuk satu file; untuk banyak file ukurannya berbeda-beda. -->
  {#if !many}<Gauge bytes={file.bytes.length} limitBytes={target ?? undefined} />{/if}
  <h1 class="step-title" tabindex="-1">{t('target.question')}</h1>
  <Chips
    name="target"
    legend={t('target.question')}
    value={custom.trim() ? '' : String(chip)}
    options={presets.map((b) => ({ value: String(b), label: formatBytes(b, lang.current) }))}
    onchange={(v) => {
      chip = Number(v)
      custom = ''
      invalid = false
    }}
  />
  <div>
    <!-- Label terlihat, bukan placeholder: placeholder hilang begitu pengguna mulai mengetik. -->
    <label class="label" for="target-custom">{t('target.custom')}</label>
    <input
      id="target-custom"
      class="field"
      autocomplete="off"
      aria-invalid={invalid}
      aria-describedby={invalid ? 'target-error target-hint' : 'target-hint'}
      bind:this={field}
      bind:value={custom}
      oninput={() => (invalid = false)}
      onkeydown={(e) => e.key === 'Enter' && submit()}
    />
    {#if invalid}<p id="target-error" class="error" role="alert">{t('target.invalid')}</p>{/if}
  </div>
  <p id="target-hint" class="hint">{t('target.hint')}</p>
  <div class="bottom">
    <Button variant="primary" onclick={submit}>{t('target.submit')}</Button>
  </div>
</main>

<style>
  .label {
    display: block;
    margin-bottom: var(--spacing-xs);
  }
  .error {
    margin-top: var(--spacing-xs);
    color: var(--over);
    font-size: 15px;
  }
  .hint {
    color: var(--muted);
    max-width: 65ch;
  }
</style>
