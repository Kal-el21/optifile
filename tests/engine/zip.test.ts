import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { outputName, zipFiles } from '../../src/engine/zip'

const b = new Uint8Array([1])

describe('zipFiles', () => {
  it('nama ganda diberi akhiran (2), (3) sebelum ekstensi', () => {
    const names = Object.keys(unzipSync(zipFiles([{ name: 'a.pdf', bytes: b }, { name: 'a.pdf', bytes: b }, { name: 'a.pdf', bytes: b }])))
    expect(names.sort()).toEqual(['a (2).pdf', 'a (3).pdf', 'a.pdf'])
  })
  it('tidak pernah membuat entri path traversal', () => {
    const names = Object.keys(unzipSync(zipFiles([
      { name: '../../etc/passwd', bytes: b },
      { name: 'x\\..\\y.txt', bytes: b },
      { name: '/abs/z.pdf', bytes: b },
      { name: '..', bytes: b },
      { name: '', bytes: b },
    ])))
    for (const n of names) {
      expect(n).not.toMatch(/[\\/]/)
      expect(n).not.toBe('..')
      expect(n).not.toBe('')
    }
    expect(names).toContain('passwd')
    expect(names).toContain('y.txt')
    expect(names).toContain('z.pdf')
    expect(names.length).toBe(5)
  })
})

describe('outputName', () => {
  it('menambah akhiran sebelum ekstensi baru', () => {
    expect(outputName('KTP Budi.pdf', 'pdf')).toBe('KTP Budi-kecil.pdf')
  })
  it('tanpa ekstensi atau banyak titik: ambil semua sebelum titik terakhir', () => {
    expect(outputName('scan', 'jpg')).toBe('scan-kecil.jpg')
    expect(outputName('a.b.c.png', 'webp')).toBe('a.b.c-kecil.webp')
  })
  it('hasil yang diteruskan ke alat lain tidak diberi akhiran dua kali', () => {
    expect(outputName('KTP-depan-kecil.pdf', 'pdf')).toBe('KTP-depan-kecil.pdf')
    expect(outputName('foto-kecil.png', 'jpg')).toBe('foto-kecil.jpg')
    expect(outputName('kecil.pdf', 'pdf')).toBe('kecil-kecil.pdf')
  })
})

describe('zipFiles nama berbahaya di Windows/macOS', () => {
  it('karakter terlarang, titik di ujung, nama perangkat, beda huruf besar-kecil', () => {
    const names = Object.keys(unzipSync(zipFiles([
      { name: 'C:evil.pdf', bytes: b },
      { name: '...', bytes: b },
      { name: 'CON.txt', bytes: b },
      { name: 'A.pdf', bytes: b },
      { name: 'a.pdf', bytes: b },
      { name: 'toString', bytes: b },
    ])))
    expect(names).toContain('C_evil.pdf')
    expect(names).toContain('file')
    expect(names).toContain('_CON.txt')
    expect(names).toContain('A.pdf')
    expect(names).toContain('a (2).pdf')
    expect(names).toContain('toString')
  })
})
