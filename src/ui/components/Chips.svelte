<script lang="ts">
  let { options, value, onchange, name, legend }: {
    options: { value: string; label: string }[]
    value: string
    onchange: (v: string) => void
    name: string
    legend: string
  } = $props()
</script>

<fieldset class="chips">
  <legend class="vh">{legend}</legend>
  {#each options as o (o.value)}
    <label class="chip">
      <input class="vh" type="radio" {name} value={o.value} checked={o.value === value} onchange={() => onchange(o.value)} />{o.label}
    </label>
  {/each}
</fieldset>

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--spacing-sm);
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .chip {
    position: relative;
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 10px;
    border: 1.5px solid var(--muted);
    border-radius: var(--rounded-field);
    color: var(--ink);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .chip:has(:checked) {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper);
  }
</style>
