import type { FileKind } from './types'

const ascii = (b: Uint8Array, at: number, s: string) =>
  b.length >= at + s.length && [...s].every((c, i) => b[at + i] === c.charCodeAt(0))

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']
const AVIF_BRANDS = ['avif', 'avis']

// Merek utama (byte 8-11) dan merek kompatibel (byte 16 sampai ukuran kotak ftyp).
function ftypBrands(b: Uint8Array): string[] {
  const size = Math.min(((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0, b.length)
  const brand = (at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
  const brands = [brand(8)]
  for (let i = 16; i + 4 <= size; i += 4) brands.push(brand(i))
  return brands
}

// Jenis file dari byte awal, bukan dari nama atau ekstensi.
export function sniff(b: Uint8Array): FileKind | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b[0] === 0x89 && ascii(b, 1, 'PNG')) return 'png'
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'webp'
  if (ascii(b, 0, '%PDF-')) return 'pdf'
  if (ascii(b, 4, 'ftyp') && b.length >= 12) {
    const brands = ftypBrands(b)
    if (brands.some((x) => AVIF_BRANDS.includes(x))) return 'avif'
    if (brands.some((x) => HEIC_BRANDS.includes(x))) return 'heic'
  }
  return null
}
