<script lang="ts">
  import Button from '../components/Button.svelte'
  import Chips from '../components/Chips.svelte'
  import Gauge from '../components/Gauge.svelte'
  import { TARGET_PRESETS_KB } from '../config'
  import { formatBytes, parseTarget } from '../format'
  import { lang, t } from '../i18n/index.svelte'
  import { flow, reset, startCompress } from '../flow.svelte'

  const KB = 1024
  const file = $derived(flow.files[0])
  const presets = TARGET_PRESETS_KB.map((kb) => kb * KB)
  // Kembali dari layar lain: target sebelumnya dipakai lagi (sebagai chip kalau cocok, kalau tidak di isian).
  const last = flow.target
  let chip = $state(last !== null && presets.includes(last) ? last : presets[0])
  let custom = $state(last !== null && !presets.includes(last) ? formatBytes(last, lang.current) : '')
  let invalid = $state(false)

  // Isian yang diisi menggantikan chip; isian yang dikosongkan kembali ke chip.
  const target = $derived(custom.trim() ? parseTarget(custom) : chip)

  function submit() {
    invalid = target === null
    if (target !== null) startCompress(target)
  }
</script>

<main class="page">
  <div class="top">
    <p class="file"><b>{file.name}</b><span>{formatBytes(file.bytes.length, lang.current)}</span></p>
    <button type="button" class="link" onclick={reset}>{t('choose.other')}</button>
  </div>
  <Gauge bytes={file.bytes.length} limitBytes={target ?? undefined} />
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
    <input
      class="field"
      autocomplete="off"
      aria-label={t('target.custom')}
      placeholder={t('target.custom')}
      aria-invalid={invalid}
      aria-describedby={invalid ? 'target-error' : undefined}
      bind:value={custom}
      oninput={() => (invalid = false)}
      onkeydown={(e) => e.key === 'Enter' && submit()}
    />
    {#if invalid}<p id="target-error" class="error">{t('target.invalid')}</p>{/if}
  </div>
  <p class="hint">{t('target.hint')}</p>
  <div class="bottom">
    <Button variant="primary" onclick={submit}>{t('target.submit')}</Button>
  </div>
</main>

<style>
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
