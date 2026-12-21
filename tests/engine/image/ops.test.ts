import { describe, expect, it } from 'vitest'
import resizeWasm from '@jsquash/resize'
import { createCanvas } from '@napi-rs/canvas'
import type { RawImage } from '../../../src/engine/types'
import {
  boxDownscale, colorStats, flattenAlpha, hasAlpha, isFewColors, looksLikePhonePhoto, resize,
  scaleToMaxDpi, toBlackWhite, toGray, whitenBackground,
} from '../../../src/engine/image/ops'
import { makePhoto, makeQrImage } from '../../fixtures'

function solid(w: number, h: number, v: number): RawImage {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = data[i + 2] = v, data[i + 3] = 255
  return { data, width: w, height: h }
}
const setPx = (img: RawImage, x: number, y: number, v: number) => {
  const i = (y * img.width + x) * 4
  img.data[i] = img.data[i + 1] = img.data[i + 2] = v
}

describe('resize / scaleToMaxDpi', () => {
  it('resize mengubah ukuran', async () => {
    const out = await resize(makePhoto(100, 80), 50, 40)
    expect([out.width, out.height, out.data.length]).toEqual([50, 40, 50 * 40 * 4])
  })

  it('scaleToMaxDpi: 144pt di 150 dpi -> lebar 300, rasio dijaga', async () => {
    const out = await scaleToMaxDpi(makePhoto(3000, 2000), 144, 150)
    expect([out.width, out.height]).toEqual([300, 200])
  })

  it('scaleToMaxDpi: tidak memperbesar', async () => {
    const src = makePhoto(200, 100)
    const out = await scaleToMaxDpi(src, 144, 300)
    expect([out.width, out.height]).toEqual([200, 100])
    expect(out.data).toBe(src.data)
  })
})

// PSNR kanal RGB (alpha diabaikan)
function psnr(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let se = 0, n = 0
  for (let i = 0; i < a.length; i++) if (i % 4 !== 3) (se += (a[i] - b[i]) ** 2), n++
  return 10 * Math.log10((255 * 255) / (se / n))
}

// Halaman surat hasil scan: teks serif gelap di kertas agak krem.
function textPage(w: number, h: number): RawImage {
  const g = createCanvas(w, h).getContext('2d')
  g.fillStyle = '#f4f2ee'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#1a1a1a'
  g.font = `${Math.round(w / 55)}px serif`
  for (let y = h / 12; y < h * 0.94; y += w / 36) g.fillText('Dengan hormat, bersama surat ini kami sampaikan nomor 12/2026.', w / 11, y)
  return { data: new Uint8ClampedArray(g.getImageData(0, 0, w, h).data.buffer), width: w, height: h }
}

describe('resize setara lanczos3 jSquash', () => {
  // Terukur 51-54 dB (lanczos3 saja) dan 44-53 dB (dengan rata-rata blok, pengecilan >= 4x).
  // Ambang 40 dB: jauh di atas batas beda yang mulai terlihat (~35 dB), tapi tetap menangkap salah gamma
  // (resize di ruang sRGB hanya ~28-33 dB pada teks) atau salah geser setengah piksel.
  // Ukuran ganjil (1201x1601) supaya blok terakhir rata-rata blok tidak penuh.
  const MIN_PSNR = 40
  const jsquash = async (img: RawImage, w: number, h: number) =>
    (await resizeWasm(new ImageData(img.data.slice() as any, img.width, img.height), { width: w, height: h, method: 'lanczos3' })).data
  // Piksel di 2 baris/kolom terluar saja: salah tepi hilang di rata-rata seluruh gambar.
  const border = (d: Uint8ClampedArray, w: number, h: number) => {
    const out: number[] = []
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x >= 2 && y >= 2 && x < w - 2 && y < h - 2) continue
      for (let c = 0; c < 4; c++) out.push(d[(y * w + x) * 4 + c])
    }
    return new Uint8ClampedArray(out)
  }
  for (const [name, img] of [['dokumen', textPage(1201, 1601)], ['foto', makePhoto(1201, 1601)]] as const) {
    for (const tw of [552, 280]) {
      it(`${name} 1201 -> ${tw}: seluruh gambar dan pinggirnya`, async () => {
        const th = Math.round((1601 * tw) / 1201)
        const ref = await jsquash(img, tw, th)
        const out = await resize(img, tw, th)
        expect([out.width, out.height]).toEqual([tw, th])
        expect(psnr(out.data, ref)).toBeGreaterThanOrEqual(MIN_PSNR)
        expect(psnr(border(out.data, tw, th), border(ref, tw, th))).toBeGreaterThanOrEqual(MIN_PSNR)
      })
    }
  }

  it('keluaran sangat kecil (4000x3000 -> 7x5): selisih per kanal paling banyak 4', async () => {
    const img = makePhoto(4000, 3000)
    const ref = await jsquash(img, 7, 5)
    const out = await resize(img, 7, 5)
    let max = 0
    for (let i = 0; i < ref.length; i++) max = Math.max(max, Math.abs(out.data[i] - ref[i]))
    expect(max).toBeLessThanOrEqual(4)
  })
})

describe('boxDownscale', () => {
  const linMid = Math.round(255 * (1.055 * 0.5 ** (1 / 2.4) - 0.055)) // rata-rata linear hitam + putih

  it('blok seragam mempertahankan nilainya (semua 256 tingkat)', () => {
    const src = solid(512, 2, 0)
    for (let x = 0; x < 512; x++) for (let y = 0; y < 2; y++) setPx(src, x, y, x >> 1)
    const out = boxDownscale(src, 2)
    expect([out.width, out.height]).toEqual([256, 1])
    for (let v = 0; v < 256; v++) expect(Array.from(out.data.slice(v * 4, v * 4 + 4))).toEqual([v, v, v, 255])
  })

  it('rata-rata per blok k x k dihitung di ruang linear', () => {
    // 4x2, k=2: blok kiri setengah hitam setengah putih, blok kanan putih semua
    const src = solid(4, 2, 255)
    setPx(src, 0, 0, 0)
    setPx(src, 1, 1, 0)
    const out = boxDownscale(src, 2)
    expect(Array.from(out.data)).toEqual([linMid, linMid, linMid, 255, 255, 255, 255, 255])
  })

  it('ukuran ganjil: blok tepi yang tidak penuh dirata-rata dari piksel yang ada saja', () => {
    // 5x3, k=2 -> 3x2. Kolom 4 dan baris 2 hanya berisi sebagian blok.
    const src = solid(5, 3, 50)
    for (let y = 0; y < 3; y++) setPx(src, 4, y, 0)
    setPx(src, 4, 2, 255)
    setPx(src, 2, 2, 0)
    setPx(src, 3, 2, 255)
    const out = boxDownscale(src, 2)
    expect([out.width, out.height]).toEqual([3, 2])
    const px = (x: number, y: number) => out.data[(y * 3 + x) * 4]
    expect([px(0, 0), px(1, 0), px(2, 0), px(0, 1)]).toEqual([50, 50, 0, 50])
    expect(px(1, 1)).toBe(linMid) // dua piksel: hitam + putih
    expect(px(2, 1)).toBe(255) // satu piksel saja
  })
})

describe('scaleToMaxDpi masukan tidak valid', () => {
  it('lebar 0 atau NaN: ukuran asli, tanpa error', async () => {
    const src = makePhoto(200, 100)
    for (const pt of [0, NaN]) {
      const out = await scaleToMaxDpi(src, pt, 150)
      expect([out.width, out.height]).toEqual([200, 100])
    }
  })
})

describe('warna', () => {
  it('toGray: R==G==B dan input tidak berubah', () => {
    const src = makePhoto(40, 30)
    const copy = src.data.slice()
    const g = toGray(src)
    for (let i = 0; i < g.data.length; i += 4) {
      expect(g.data[i]).toBe(g.data[i + 1])
      expect(g.data[i + 1]).toBe(g.data[i + 2])
    }
    expect(src.data).toEqual(copy)
  })

  it('toBlackWhite: hanya 0 dan 255', () => {
    const bw = toBlackWhite(makePhoto(40, 30))
    const vals = new Set<number>()
    for (let i = 0; i < bw.data.length; i += 4) {
      vals.add(bw.data[i])
      expect(bw.data[i]).toBe(bw.data[i + 1])
      expect(bw.data[i + 3]).toBe(255)
    }
    expect([...vals].every((v) => v === 0 || v === 255)).toBe(true)
    expect(vals.size).toBe(2)
  })

  it('flattenAlpha: transparan penuh jadi putih, alpha 255', () => {
    const data = new Uint8ClampedArray([255, 0, 0, 0, 255, 0, 0, 128, 255, 0, 0, 255])
    const src = { data, width: 3, height: 1 }
    expect(hasAlpha(src)).toBe(true)
    const out = flattenAlpha(src)
    expect(Array.from(out.data.slice(0, 4))).toEqual([255, 255, 255, 255])
    expect(out.data[7]).toBe(255)
    expect(out.data[5]).toBeGreaterThan(100) // merah setengah tembus -> merah muda
    expect(Array.from(out.data.slice(8, 12))).toEqual([255, 0, 0, 255])
    expect(hasAlpha(out)).toBe(false)
  })
})

describe('colorStats / isFewColors', () => {
  it('QR sedikit warna, foto tidak', () => {
    expect(isFewColors(makeQrImage('X', 400))).toBe(true)
    expect(isFewColors(makePhoto(400, 400))).toBe(false)
  })

  it('isGrayish untuk foto abu-abu', () => {
    expect(colorStats(toGray(makePhoto(100, 100))).isGrayish).toBe(true)
    expect(colorStats(makePhoto(100, 100)).isGrayish).toBe(false)
  })
})

describe('whitenBackground', () => {
  it('latar abu 200 jadi putih, teks tetap gelap', () => {
    const img = solid(128, 128, 200)
    const text: number[] = []
    for (let y = 10; y < 118; y += 16) for (let x = 8; x < 120; x++) { setPx(img, x, y, 0); text.push(y * 128 + x) }
    const out = whitenBackground(img)
    const isText = new Set(text)
    let bg = 0, nbg = 0
    for (let p = 0; p < 128 * 128; p++) {
      if (isText.has(p)) expect(out.data[p * 4]).toBeLessThanOrEqual(60)
      else if (!(p % 128 < 9 || p % 128 > 119)) { bg += out.data[p * 4]; nbg++ }
    }
    expect(bg / nbg).toBeGreaterThanOrEqual(245)
    expect(img.data[0]).toBe(200)
  })

  it('latar putih bersih tidak berubah', () => {
    const out = whitenBackground(solid(64, 64, 255))
    expect(out.data.every((v) => v === 255)).toBe(true)
  })
})

describe('looksLikePhonePhoto', () => {
  it('dokumen putih bersih -> false', () => {
    expect(looksLikePhonePhoto(makeQrImage('X', 200))).toBe(false)
  })

  it('latar abu tidak rata (bayangan) -> true', () => {
    const img = solid(200, 200, 0)
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) setPx(img, x, y, 120 + (x * 80) / 200 + (y * 30) / 200)
    expect(looksLikePhonePhoto(img)).toBe(true)
  })
})
