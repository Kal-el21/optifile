import { describe, expect, it } from 'vitest'
import type { RawImage } from '../../../src/engine/types'
import {
  colorStats, flattenAlpha, hasAlpha, isFewColors, looksLikePhonePhoto, resize,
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
