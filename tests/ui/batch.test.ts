import { afterEach, expect, it, vi } from 'vitest'
import { applyKindToAll, flow, needsSizeWarning, type BatchItem, type Picked } from '../../src/ui/flow.svelte'
import { WARN_FILE_BYTES, WARN_FILE_BYTES_LOW_RAM, WARN_PDF_PAGES } from '../../src/ui/config'
import type { Candidate, CandidateKind } from '../../src/engine/types'

afterEach(() => vi.unstubAllGlobals())

const file = (size: number): Picked => ({ name: 'f.jpg', bytes: new Uint8Array(size), kind: 'jpeg' })

it('peringatan muncul untuk file di atas batas, tidak untuk yang di bawahnya', () => {
  vi.stubGlobal('navigator', {})
  expect(needsSizeWarning([file(10), file(WARN_FILE_BYTES + 1)])).toBe(true)
  expect(needsSizeWarning([file(WARN_FILE_BYTES)])).toBe(false)
})

it('HP dengan RAM <= 2 GB memakai batas yang lebih kecil', () => {
  vi.stubGlobal('navigator', { deviceMemory: 2 })
  expect(needsSizeWarning([file(WARN_FILE_BYTES_LOW_RAM + 1)])).toBe(true)
  vi.stubGlobal('navigator', { deviceMemory: 4 })
  expect(needsSizeWarning([file(WARN_FILE_BYTES_LOW_RAM + 1)])).toBe(false)
})

it('PDF dengan halaman terlalu banyak diberi peringatan', () => {
  vi.stubGlobal('navigator', {})
  expect(needsSizeWarning([file(10)], WARN_PDF_PAGES + 1)).toBe(true)
  expect(needsSizeWarning([file(10)], WARN_PDF_PAGES)).toBe(false)
})

const cand = (kind: CandidateKind, size: number, extra: Partial<Candidate> = {}): Candidate => ({
  kind, bytes: new Uint8Array(size), readable: true, forced: false, notes: [], ...extra,
})
const item = (...candidates: Candidate[]): BatchItem => ({
  name: 'f.jpg', status: 'done', result: { original: 1000, candidates, smallestReadableBytes: null },
  chosen: candidates[0]?.kind === 'auto' ? 0 : undefined,
})

it('versi yang dipilih diterapkan ke semua; file tanpa versi itu memakai versi terbaca terkecil dan ditandai', () => {
  flow.batch = [
    item(cand('auto', 50)),
    item(cand('color', 90), cand('gray', 70), cand('bw', 40)),
    item(cand('color', 90), cand('bw', 60), cand('whitened', 80)),
    item(cand('rasterized', 30)),
    { name: 'rusak.jpg', status: 'failed', error: 'error.corrupt' },
  ]
  applyKindToAll('gray')
  expect(flow.batchKind).toBe('gray')
  const [a, b, c, d, e] = flow.batch
  // Sudah muat tanpa mengubah tampilan: tetap versi otomatis
  expect([a.chosen, a.fallback]).toEqual([0, undefined])
  expect([b.chosen, b.fallback]).toEqual([1, false])
  // Tidak punya abu-abu: hitam-putih 60 KB (terkecil yang terbaca)
  expect([c.chosen, c.fallback]).toEqual([1, true])
  // Satu-satunya versi membuat teks jadi gambar: tidak dipilih diam-diam
  expect(d.chosen).toBeUndefined()
  expect(e.chosen).toBeUndefined()
})

it('versi paksa tidak pernah dipakai sebagai pengganti', () => {
  flow.batch = [item(cand('color', 90, { forced: true, readable: false }), cand('bw', 60))]
  applyKindToAll('gray')
  expect([flow.batch[0].chosen, flow.batch[0].fallback]).toEqual([1, true])
})

it('latar diputihkan tidak pernah dipakai sebagai pengganti', () => {
  flow.batch = [item(cand('color', 90), cand('whitened', 40))]
  applyKindToAll('gray')
  expect(flow.batch[0].chosen).toBe(0)
  flow.batch = [item(cand('whitened', 40))]
  applyKindToAll('gray')
  expect(flow.batch[0].chosen).toBeUndefined()
})

it('pilihan manual per file tidak hilang kalau versi baru tidak ada untuk file itu', () => {
  flow.batch = [item(cand('rasterized', 30))]
  flow.batch[0].chosen = 0
  applyKindToAll('gray')
  expect(flow.batch[0].chosen).toBe(0)
})
