<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import { t } from '../i18n/index.svelte'
  import { move, shouldSwap } from '../tools'

  // Daftar yang urutannya bisa diubah. Geser lewat pegangan dengan pointer events (sentuh dan mouse; HTML5
  // drag-and-drop tidak jalan di HP), atau dengan tombol depan/belakang untuk keyboard dan pembaca layar.
  // grid: kisi dua kolom (thumbnail halaman). extra: isi tambahan per item (mis. tombol putar dan hapus).
  // rotate: putaran thumbnail (derajat); off: item yang tidak ikut ke hasil (mis. halaman dihapus) ditampilkan redup.
  // name: sebutan item di tengah kalimat untuk pembaca layar (bawaan: label).
  let { items, onchange, grid = false, extra }: {
    items: { id: string; label: string; name?: string; thumb?: string; rotate?: number; off?: boolean }[]
    onchange: (ids: string[]) => void
    grid?: boolean
    extra?: Snippet<[string]>
  } = $props()

  let list: HTMLUListElement
  let dragging = $state<string | null>(null)
  // Posisi item saat mulai diseret; diumumkan hanya kalau posisinya berubah.
  let startAt = -1
  let said = $state('')

  const ids = () => items.map((it) => it.id)
  // Daftar tanpa gambar sama sekali (mis. PDF yang digabung) tidak diberi kotak thumbnail kosong.
  const boxes = $derived(grid || items.some((it) => it.thumb))
  const nameOf = (it: { label: string; name?: string }) => it.name ?? it.label
  const labelOf = (id: string) => {
    const it = items.find((x) => x.id === id)
    return it ? nameOf(it) : ''
  }

  function announce(id: string, order: string[]) {
    said = t('reorder.moved', { label: labelOf(id), n: order.indexOf(id) + 1, total: order.length })
  }

  async function step(i: number, d: -1 | 1) {
    const id = items[i].id
    const order = move(ids(), i, i + d)
    onchange(order)
    announce(id, order)
    // Baris yang dipindah ikut pindah di DOM dan fokusnya bisa hilang: dikembalikan ke tombol yang sama,
    // atau ke tombol sebaliknya kalau baris sudah mentok di ujung.
    await tick()
    const row = [...list.children].find((el) => (el as HTMLElement).dataset.id === id)
    const same = row?.querySelector<HTMLButtonElement>(d < 0 ? '.earlier' : '.later')
    const other = row?.querySelector<HTMLButtonElement>(d < 0 ? '.later' : '.earlier')
    ;(same && !same.disabled ? same : other)?.focus()
  }

  function down(e: PointerEvent, id: string) {
    if (e.button !== 0) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    dragging = id
    startAt = ids().indexOf(id)
  }

  // Item yang sedang diseret pindah ke posisi item di bawah jari setelah jari melewati titik tengahnya. Gerak dan
  // lepas didengar di window: saat {#each} memindahkan baris di DOM, pegangan kehilangan pointer capture, dan tanpa
  // ini seretan tersangkut.
  function over(e: PointerEvent) {
    if (!dragging) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-id]')
    if (!el || !list.contains(el)) return
    const order = ids()
    const from = order.indexOf(dragging)
    const to = order.indexOf(el.dataset.id!)
    if (from < 0 || to < 0 || from === to) return
    const r = el.getBoundingClientRect()
    // Di kisi, item di baris kisi yang sama ada di kiri/kanan: titik tengahnya dihitung mendatar.
    const self = list.querySelector<HTMLElement>(`[data-id="${CSS.escape(dragging)}"]`)?.getBoundingClientRect()
    const sideways = grid && self !== undefined && Math.abs(self.top - r.top) < 1
    const hit = sideways ? shouldSwap(from, to, e.clientX, { top: r.left, height: r.width }) : shouldSwap(from, to, e.clientY, r)
    if (hit) onchange(move(order, from, to))
  }

  function up() {
    if (!dragging) return
    if (ids().indexOf(dragging) !== startAt) announce(dragging, ids())
    dragging = null
  }
</script>

<!-- Pegangan hanya untuk pointer; keyboard dan pembaca layar memakai tombol panah. -->
{#snippet grip(id: string)}
  <span class="grip" aria-hidden="true" onpointerdown={(e) => down(e, id)}>⠿</span>
{/snippet}

<svelte:window onpointermove={over} onpointerup={up} onpointercancel={up} />

<p class="hint">{t('reorder.hint')}</p>
<ul class={["reorder", { grid }]} bind:this={list}>
  {#each items as it, i (it.id)}
    <li data-id={it.id} class={{ dragging: dragging === it.id, off: it.off }}>
      {#if boxes}<div class="thumb">{#if it.thumb}<img src={it.thumb} alt="" style:rotate="{it.rotate ?? 0}deg" />{/if}</div>{/if}
      <!-- Di kisi, pegangan pindah ke baris nama: pegangan dan dua tombol panah (3 × 48px) tidak muat satu baris di layar 360px. -->
      {#if grid}
        <div class="head"><b class="label">{it.label}</b>{@render grip(it.id)}</div>
      {:else}
        <b class="label">{it.label}</b>
      {/if}
      {@render extra?.(it.id)}
      <div class="tools">
        {#if !grid}{@render grip(it.id)}{/if}
        <button type="button" class="tool earlier" aria-label={t('reorder.earlier', { label: nameOf(it) })} disabled={i === 0} onclick={() => step(i, -1)}>{grid ? '←' : '↑'}</button>
        <button type="button" class="tool later" aria-label={t('reorder.later', { label: nameOf(it) })} disabled={i === items.length - 1} onclick={() => step(i, 1)}>{grid ? '→' : '↓'}</button>
      </div>
    </li>
  {/each}
</ul>
<p class="vh reorder-live" aria-live="polite">{said}</p>

<style>
  .reorder {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: var(--spacing-sm);
  }
  li {
    display: flex;
    align-items: center;
    gap: var(--spacing-md);
    padding: var(--spacing-sm) var(--spacing-md);
    background: var(--surface);
    border: 1.5px solid var(--line);
    border-radius: var(--rounded-card);
  }
  /* Item yang sedang diseret ditandai tepi tinta, bukan diangkat */
  li.dragging {
    border: 3px solid var(--ink);
    padding: calc(var(--spacing-sm) - 1.5px) calc(var(--spacing-md) - 1.5px);
  }
  .thumb {
    flex: none;
    width: 42px;
    height: 42px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--rounded-stamp);
    background: var(--track);
  }
  .thumb img {
    max-width: 100%;
    max-height: 100%;
  }
  /* Tidak hanya redup: halaman yang dihapus juga diberi tulisan "dihapus" oleh pemakai komponen */
  .off .thumb img {
    opacity: 0.3;
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .tools {
    flex: none;
    display: flex;
    gap: var(--spacing-xs);
  }
  .grip {
    width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-size: 22px;
    cursor: grab;
    /* Halaman tidak ikut bergulir saat pegangan diseret */
    touch-action: none;
    user-select: none;
  }
  .tool {
    width: 48px;
    height: 48px;
    background: transparent;
    color: var(--ink);
    border: 1.5px solid var(--muted);
    border-radius: var(--rounded-field);
    font: 700 20px/1 var(--font);
    cursor: pointer;
  }
  .tool:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  /* minmax(0, 1fr): isi kartu yang lebar tidak boleh melebarkan kolom sampai keluar layar */
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--spacing-xs);
  }
  .grid li {
    flex-direction: column;
    align-items: stretch;
    gap: var(--spacing-sm);
    padding: var(--spacing-sm);
  }
  .grid li.dragging {
    padding: calc(var(--spacing-sm) - 1.5px);
  }
  .grid .thumb {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
  }
  .grid .tools {
    justify-content: space-between;
  }
</style>
