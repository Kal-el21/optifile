import { describe, expect, it } from 'vitest'
import { readCodes, sameCodes } from '../../src/engine/codes'
import { makePhoto, makeQrImage } from '../fixtures'
import type { RawImage } from '../../src/engine/types'

const URL_TEST = 'https://contoh.id/v/123'

function rotate90(img: RawImage): RawImage {
  const { width: w, height: h, data } = img
  const out = new Uint8ClampedArray(data.length)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4
      const d = (x * h + (h - 1 - y)) * 4
      out.set(data.subarray(s, s + 4), d)
    }
  return { data: out, width: h, height: w }
}

describe('readCodes', () => {
  it('membaca QR', async () => {
    expect(await readCodes(makeQrImage(URL_TEST, 400))).toEqual([URL_TEST])
  })

  it('membaca QR yang ditempel di atas foto', async () => {
    const photo = makePhoto(1200, 800)
    const qr = makeQrImage(URL_TEST, 300)
    for (let y = 0; y < qr.height; y++)
      photo.data.set(qr.data.subarray(y * qr.width * 4, (y + 1) * qr.width * 4), ((y + 100) * photo.width + 200) * 4)
    expect(await readCodes(photo)).toEqual([URL_TEST])
  })

  it('membaca QR yang diputar 90 derajat', async () => {
    expect(await readCodes(rotate90(makeQrImage(URL_TEST, 400)))).toEqual([URL_TEST])
  })

  it('foto tanpa kode menghasilkan []', async () => {
    expect(await readCodes(makePhoto(1200, 800))).toEqual([])
  })
})

describe('sameCodes', () => {
  it('membandingkan sebagai himpunan', () => {
    expect(sameCodes(['b', 'a'], ['a', 'b', 'a'])).toBe(true)
    expect(sameCodes([], [])).toBe(true)
    expect(sameCodes(['a'], ['a', 'b'])).toBe(false)
    expect(sameCodes(['a', 'b'], ['a'])).toBe(false)
  })
})
