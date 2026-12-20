import { describe, expect, it } from 'vitest'
import { sniff } from '../../src/engine/sniff'

const b = (...v: (number | string)[]) =>
  Uint8Array.from(v.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])))

describe('sniff', () => {
  it('mengenali jenis dari byte awal', () => {
    expect(sniff(b(0xff, 0xd8, 0xff, 0xe0, 0))).toBe('jpeg')
    expect(sniff(b(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a))).toBe('png')
    expect(sniff(b('RIFF', 1, 2, 3, 4, 'WEBP', 'VP8 '))).toBe('webp')
    expect(sniff(b(0, 0, 0, 0x18, 'ftypheic', 0, 0))).toBe('heic')
    expect(sniff(b(0, 0, 0, 0x18, 'ftypmif1', 0, 0))).toBe('heic')
    expect(sniff(b(0, 0, 0, 0x1c, 'ftypavif', 0, 0))).toBe('avif')
    expect(sniff(b('%PDF-1.7'))).toBe('pdf')
  })

  it('merek kompatibel ikut dihitung', () => {
    const ftyp = (major: string, ...compat: string[]) =>
      b(0, 0, 0, 16 + compat.length * 4, 'ftyp', major, 0, 0, 0, 0, ...compat)
    expect(sniff(ftyp('mif1', 'avif'))).toBe('avif')
    expect(sniff(ftyp('mif1', 'miaf', 'heic'))).toBe('heic')
    expect(sniff(ftyp('isom', 'mp41'))).toBeNull()
  })

  it('teks acak dan input pendek menghasilkan null', () => {
    expect(sniff(b('hello world, bukan gambar'))).toBeNull()
    expect(sniff(new Uint8Array([1, 2, 3]))).toBeNull()
    expect(sniff(new Uint8Array(0))).toBeNull()
  })
})
