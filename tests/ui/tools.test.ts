import { afterEach, expect, it, vi } from 'vitest'
import { arrangeOps, move, pageName, shouldSwap } from '../../src/ui/tools'
import { toolErrorKey } from '../../src/ui/i18n/codes'
import { addFileError, begin, cancelWarning, choose, flow, proceedWarning, reset, runTool, type Picked } from '../../src/ui/flow.svelte'
import { WARN_FILE_BYTES, WARN_PDF_PAGES } from '../../src/ui/config'

afterEach(() => {
  vi.unstubAllGlobals()
  reset()
})

it('move memindahkan satu item tanpa mengubah daftar asal', () => {
  const list = ['a', 'b', 'c', 'd']
  expect(move(list, 0, 1)).toEqual(['b', 'a', 'c', 'd'])
  expect(move(list, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
  expect(move(list, 1, 3)).toEqual(['a', 'c', 'd', 'b'])
  expect(list).toEqual(['a', 'b', 'c', 'd'])
})

it('move di luar batas tidak mengubah apa pun', () => {
  expect(move(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
  expect(move(['a', 'b'], 1, 2)).toEqual(['a', 'b'])
  expect(move(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
})

it('nama halaman memakai nomor halaman dan akhiran hasil', () => {
  expect(pageName('surat.pdf', 2, 'jpg')).toBe('surat-2-kecil.jpg')
  expect(pageName('tanpa-titik', 1, 'pdf')).toBe('tanpa-titik-1-kecil.pdf')
})

const page = (index: number, extra: Partial<{ rotate: 0 | 90 | 180 | 270; deleted: boolean; selected: boolean }> = {}) => ({
  index, rotate: 0 as const, deleted: false, selected: false, ...extra,
})

it('susunan halaman: yang dihapus dibuang, putaran hanya untuk halaman yang diputar', () => {
  const pages = [page(2), page(0, { rotate: 90 }), page(1, { deleted: true, rotate: 180 })]
  expect(arrangeOps(pages)).toEqual({ order: [2, 0], rotate: { 0: 90 } })
})

it('ambil halaman terpilih: hanya yang dipilih dan tidak dihapus, urutan ikut susunan', () => {
  const pages = [page(3, { selected: true }), page(0), page(1, { selected: true, deleted: true }), page(2, { selected: true, rotate: 270 })]
  expect(arrangeOps(pages, true)).toEqual({ order: [3, 2], rotate: { 2: 270 } })
})

it('penolakan mesin saat menulis ulang PDF memakai pesan umum alat; alasan yang dikenal tetap pesannya sendiri', () => {
  expect(toolErrorKey('unsupported', 'nilai isian di luar WinAnsi', true)).toBe('tool.rejected')
  expect(toolErrorKey('unsupported', undefined, true)).toBe('tool.rejected')
  expect(toolErrorKey('unsupported', 'too-large', true)).toBe('error.unsupported.too-large')
  expect(toolErrorKey('unsupported', undefined, false)).toBe('error.unsupported')
  expect(toolErrorKey('verify-failed', undefined, true)).toBe('error.verify-failed')
})

const big: Picked = { name: 'besar.pdf', bytes: new Uint8Array(WARN_FILE_BYTES + 1), kind: 'pdf', pageCount: 1 }
const long: Picked = { name: 'tebal.pdf', bytes: new Uint8Array(10), kind: 'pdf', pageCount: WARN_PDF_PAGES + 1 }
const small: Picked = { name: 'kecil.pdf', bytes: new Uint8Array(10), kind: 'pdf', pageCount: 2 }

it('alat lain memberi peringatan file besar sebelum layarnya dibuka; lanjut membuka alatnya', () => {
  vi.stubGlobal('navigator', {})
  flow.files = [big]
  choose('arrange')
  expect(flow.screen).toBe('warn')
  proceedWarning()
  expect(flow.screen).toBe('arrange')
  // Sudah memilih lanjut: tidak ditanya lagi
  choose('pdf-to-images')
  expect(flow.screen).toBe('pdf-to-images')
})

it('PDF dengan banyak halaman juga diberi peringatan; batal kembali ke pilihan alat', () => {
  vi.stubGlobal('navigator', {})
  flow.files = [long]
  choose('merge')
  expect(flow.screen).toBe('warn')
  cancelWarning()
  expect(flow.screen).toBe('action')
})

it('file kecil langsung membuka alatnya', () => {
  vi.stubGlobal('navigator', {})
  flow.files = [small]
  choose('arrange')
  expect(flow.screen).toBe('arrange')
})

it('galat per file dikelompokkan menurut pesannya dan ditulis ke flow.errors bersama hasil yang berhasil', async () => {
  await runTool(async (failed) => {
    addFileError(failed, { code: 'corrupt' }, 'a.jpg')
    addFileError(failed, { code: 'corrupt', message: 'xref' }, 'b.jpg')
    addFileError(failed, { code: 'unsupported', message: 'too-large' }, 'c.jpg')
    return [{ name: 'd-kecil.png', bytes: new Uint8Array(1) }]
  })
  expect(flow.outputs.map((o) => o.name)).toEqual(['d-kecil.png'])
  expect(flow.errors.map((e) => e.files)).toEqual([['a.jpg', 'b.jpg'], ['c.jpg']])
  expect(flow.busy).toBe(false)
})

it('pekerjaan yang digantikan reset tidak menulis hasil maupun galat', async () => {
  let finish!: () => void
  const job = runTool(async (failed) => {
    await new Promise<void>((r) => (finish = r))
    addFileError(failed, { code: 'corrupt' }, 'a.jpg')
    return [{ name: 'x', bytes: new Uint8Array(1) }]
  })
  reset()
  finish()
  await job
  expect(flow.outputs).toEqual([])
  expect(flow.errors).toEqual([])
})

it('geser: tukar hanya setelah pointer melewati titik tengah item tujuan searah gerakan', () => {
  const rect = { top: 100, height: 200 } // titik tengah 200
  // Ke bawah (item tujuan sesudah item yang diseret)
  expect(shouldSwap(0, 1, 150, rect)).toBe(false)
  expect(shouldSwap(0, 1, 250, rect)).toBe(true)
  // Ke atas (item tujuan sebelum item yang diseret)
  expect(shouldSwap(2, 1, 250, rect)).toBe(false)
  expect(shouldSwap(2, 1, 150, rect)).toBe(true)
  expect(shouldSwap(1, 1, 150, rect)).toBe(false)
})

it('baris pendek diseret ke baris tinggi: setelah ditukar, baris tinggi di bawah pointer tidak menukar balik', () => {
  // Baris pendek A (0..40) di atas baris tinggi B (48..248). Pointer di 160 melewati tengah B (148): tukar.
  expect(shouldSwap(0, 1, 160, { top: 48, height: 200 })).toBe(true)
  // Sekarang B di 0..200 dan A di 208..248; pointer di 160 masih di atas B, tengah B = 100. A sekarang indeks 1.
  expect(shouldSwap(1, 0, 160, { top: 0, height: 200 })).toBe(false)
})

// Sepuluh PDF 7 MB × 50 halaman di HP RAM 2 GB: tiap file di bawah batas, jumlahnya jauh di atas.
const seven = new Uint8Array(7 * 1024 * 1024)
const ten = Array.from({ length: 10 }, (_, i): Picked => ({ name: `${i}.pdf`, bytes: seven, kind: 'pdf', pageCount: 50 }))

it('gabung memproses semua file sekaligus: peringatan memakai jumlah ukuran dan halaman', () => {
  vi.stubGlobal('navigator', { deviceMemory: 2 })
  flow.files = ten
  choose('merge')
  expect(flow.screen).toBe('warn')
})

it('perkecil banyak file memproses satu per satu: file yang sama tidak diberi peringatan', () => {
  vi.stubGlobal('navigator', { deviceMemory: 2 })
  flow.files = ten
  begin(200 * 1024)
  expect(flow.screen).not.toBe('warn')
})
