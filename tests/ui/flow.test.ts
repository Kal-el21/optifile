import { expect, it } from 'vitest'
import { actionsFor, recommended, versionList, type Picked } from '../../src/ui/flow.svelte'
import type { Candidate, CandidateKind, FileKind } from '../../src/engine/types'

const files = (...kinds: FileKind[]): Picked[] => kinds.map((kind, i) => ({ name: `f${i}`, bytes: new Uint8Array(1), kind }))

it.each([
  ['1 PDF', files('pdf'), ['compress', 'arrange', 'pdf-to-images']],
  ['2 PDF', files('pdf', 'pdf'), ['compress', 'merge']],
  ['3 PDF', files('pdf', 'pdf', 'pdf'), ['compress', 'merge']],
  ['1 gambar', files('jpeg'), ['compress', 'convert', 'images-to-pdf']],
  ['1 HEIC', files('heic'), ['compress', 'convert', 'images-to-pdf']],
  ['2 gambar', files('png', 'webp'), ['compress', 'images-to-pdf', 'convert']],
  ['PDF dan gambar', files('pdf', 'jpeg'), ['compress']],
  ['gambar dan PDF', files('avif', 'pdf', 'pdf'), ['compress']],
])('%s', (_, picked, expected) => {
  expect(actionsFor(picked)).toEqual(expected)
})

const cand = (kind: CandidateKind, size: number, extra: Partial<Candidate> = {}): Candidate => ({
  kind, bytes: new Uint8Array(size), readable: true, forced: false, notes: [], ...extra,
})

it('versi diurutkan berwarna, abu-abu, hitam-putih, latar diputihkan, jadi gambar; versi paksa disembunyikan', () => {
  const cs = [cand('bw', 5), cand('gray', 6, { forced: true, readable: false }), cand('whitened', 7), cand('color', 9), cand('gray', 8)]
  expect(versionList(cs)).toEqual([3, 4, 0, 2])
})

it('kalau tidak ada yang terbaca, yang ditawarkan versi paksa', () => {
  const cs = [cand('gray', 6, { forced: true, readable: false }), cand('color', 7, { forced: true, readable: false })]
  expect(versionList(cs)).toEqual([1, 0])
  expect(recommended(cs)).toBe(-1)
})

it('disarankan: terkecil yang terbaca dengan kualitas >= 70', () => {
  const cs = [cand('color', 9, { notes: ['q:85'] }), cand('gray', 6, { notes: ['q:70'] }), cand('bw', 3, { notes: ['q:55', 'below-preferred-quality'] })]
  expect(recommended(cs)).toBe(1)
})

it('versi berkualitas rendah tidak pernah disarankan', () => {
  expect(recommended([cand('color', 9, { notes: ['q:60', 'below-preferred-quality'] })])).toBe(-1)
  expect(recommended([cand('color', 9, { notes: ['q:65'] })])).toBe(-1)
})
