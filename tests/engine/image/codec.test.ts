import { describe, expect, it, vi } from 'vitest'
import { EngineError } from '../../../src/engine/types'
import { decodeImage, encodeImage, readExifOrientation } from '../../../src/engine/image/codec'
import { jpegWithOrientation, makePhoto, makeQrImage } from '../../fixtures'

const latin1 = (u: Uint8Array) => Buffer.from(u).toString('latin1')

describe('encodeImage / decodeImage', () => {
  it('JPEG: ukuran dipertahankan', async () => {
    const out = await encodeImage(makePhoto(400, 300), 'jpeg', 80)
    const img = await decodeImage(out)
    expect([img.width, img.height]).toEqual([400, 300])
    expect(img.data.length).toBe(400 * 300 * 4)
  })

  it('PNG: piksel persis sama', async () => {
    const src = makePhoto(64, 48)
    const back = await decodeImage(await encodeImage(src, 'png'))
    expect(Buffer.from(back.data).equals(Buffer.from(src.data))).toBe(true)
  })

  it('WebP dan AVIF bisa disimpan lalu dibaca', async () => {
    const src = makePhoto(64, 48)
    const webp = await decodeImage(await encodeImage(src, 'webp', 80))
    expect([webp.width, webp.height]).toEqual([64, 48])
    const avif = await decodeImage(await encodeImage(src, 'avif', 60))
    expect([avif.width, avif.height]).toEqual([64, 48])
  })

  it('hasil encode tidak memuat metadata Exif', async () => {
    for (const kind of ['jpeg', 'png', 'webp', 'avif'] as const) {
      const out = await encodeImage(makePhoto(64, 48), kind, 80)
      expect(latin1(out)).not.toContain('Exif')
    }
  })

  it('jenis tak dikenal -> unsupported, JPEG terpotong -> corrupt', async () => {
    await expect(decodeImage(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: 'unsupported' })
    await expect(decodeImage(new Uint8Array([1, 2, 3]))).rejects.toBeInstanceOf(EngineError)
    const jpeg = await encodeImage(makePhoto(64, 48), 'jpeg', 80)
    await expect(decodeImage(jpeg.subarray(0, 20))).rejects.toMatchObject({ code: 'corrupt' })
    const heic = Uint8Array.from([0, 0, 0, 0x18, ...Buffer.from('ftypheic'), 0, 0, 0, 0])
    // libheif menulis pesan ke console saat file rusak; dibungkam agar keluaran tes bersih
    const spies = (['log', 'warn', 'error'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))
    const origErr = process.stderr.write.bind(process.stderr)
    process.stderr.write = (() => true) as any
    try {
      await expect(decodeImage(heic)).rejects.toMatchObject({ code: 'corrupt' })
    } finally {
      process.stderr.write = origErr
      spies.forEach((x) => x.mockRestore())
    }
    await expect(decodeImage(heic)).rejects.toMatchObject({ code: 'corrupt' })
  })

  it('QR dari fixture tetap tajam setelah PNG round trip', async () => {
    const qr = makeQrImage('https://example.com', 200)
    const back = await decodeImage(await encodeImage(qr, 'png'))
    expect(Buffer.from(back.data).equals(Buffer.from(qr.data))).toBe(true)
  })
})

describe('EXIF orientation', () => {
  const base = makePhoto(40, 24)
  const gray = (img: { data: Uint8ClampedArray; width: number }, x: number, y: number) => img.data[(y * img.width + x) * 4]

  it('membaca nilai 1-8, little dan big endian; tanpa EXIF -> 1', () => {
    for (let o = 1; o <= 8; o++) {
      expect(readExifOrientation(jpegWithOrientation(base, o))).toBe(o)
      expect(readExifOrientation(jpegWithOrientation(base, o, true))).toBe(o)
    }
    expect(readExifOrientation(new Uint8Array([1, 2, 3]))).toBe(1)
    expect(readExifOrientation(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBe(1)
    expect(readExifOrientation(jpegWithOrientation(base, 9))).toBe(1)
  })

  it('APP1 Exif pendek/rusak -> 1 dan JPEG tetap bisa dibaca', async () => {
    const ok = jpegWithOrientation(base, 6)
    // Ganti panjang segmen APP1 (byte 4-5) menjadi 8: lebih pendek dari header TIFF minimal
    const bad = Uint8Array.from(ok)
    bad[4] = 0
    bad[5] = 8
    expect(readExifOrientation(bad)).toBe(1)
    // Segmen dipotong tepat setelah "Exif"
    const truncated = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 8, 0x45, 0x78, 0x69, 0x66, 0, 0])
    expect(readExifOrientation(truncated)).toBe(1)
    const img = await decodeImage(jpegWithOrientation(base, 1).slice())
    expect(img.width).toBe(40)
  })

  it('Review Focus 1: orientasi 6 menukar lebar dan tinggi', async () => {
    const img = await decodeImage(jpegWithOrientation(makePhoto(400, 300), 6))
    expect([img.width, img.height]).toEqual([300, 400])
  })

  it('semantik: sudut gambar berpindah ke tempat yang benar', async () => {
    // Gradien: kiri-atas gelap, kanan-bawah terang; fixture abu-abu, jadi tiap sudut dibuat bernilai beda.
    const w = 48, h = 32
    const g = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.data.set([(x / w) * 200, (y / h) * 40, 0, 255], (y * w + x) * 4)
    const px = (i: { data: Uint8ClampedArray; width: number }, x: number, y: number) => i.data[(y * i.width + x) * 4]
    const src = await decodeImage(jpegWithOrientation(g, 1))
    const TL = px(src, 0, 0), TR = px(src, w - 1, 0), BL = px(src, 0, h - 1), BR = px(src, w - 1, h - 1)
    expect(BL).toBeGreaterThan(TL + 10)
    expect(TR).toBeGreaterThan(BL + 20)
    expect(BR).toBeGreaterThan(TR + 10) // keempat sudut berbeda nyata
    const o6 = await decodeImage(jpegWithOrientation(g, 6)) // putar 90 CW
    const o8 = await decodeImage(jpegWithOrientation(g, 8)) // putar 90 CCW
    const o3 = await decodeImage(jpegWithOrientation(g, 3)) // putar 180
    expect(px(o6, 0, 0)).toBe(BL) // kiri-atas hasil = kiri-bawah asal
    expect(px(o8, 0, 0)).toBe(TR) // kiri-atas hasil = kanan-atas asal
    expect(px(o3, 0, 0)).toBe(BR) // kiri-atas hasil = kanan-bawah asal
  })

  it('semua orientasi memindahkan piksel ke tempat yang benar', async () => {
    const ref = await decodeImage(jpegWithOrientation(base, 1)) // 40x24
    const W = ref.width
    const H = ref.height
    // (x,y) tujuan -> (x,y) asal
    const map: Record<number, (x: number, y: number) => [number, number]> = {
      2: (x, y) => [W - 1 - x, y],
      3: (x, y) => [W - 1 - x, H - 1 - y],
      4: (x, y) => [x, H - 1 - y],
      5: (x, y) => [y, x],
      6: (x, y) => [y, H - 1 - x],
      7: (x, y) => [W - 1 - y, H - 1 - x],
      8: (x, y) => [W - 1 - y, x],
    }
    for (let o = 2; o <= 8; o++) {
      const img = await decodeImage(jpegWithOrientation(base, o))
      const swap = o >= 5
      expect([img.width, img.height]).toEqual(swap ? [H, W] : [W, H])
      for (const [x, y] of [[0, 0], [3, 1], [img.width - 1, 0], [0, img.height - 1], [img.width - 2, img.height - 3]]) {
        const [sx, sy] = map[o](x, y)
        expect(gray(img, x, y)).toBe(gray(ref, sx, sy))
      }
    }
  })
})
