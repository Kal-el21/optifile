import { describe, expect, it, vi } from 'vitest'
import decodeJpeg from '@jsquash/jpeg/decode.js'
import { EngineError } from '../../../src/engine/types'
import { decodeImage, encodeImage, looksComplete, sameRaw, readExifOrientation, readImageSize, stripMetadata } from '../../../src/engine/image/codec'
import { cmykJpeg, jpegWithOrientation, makePhoto, makeQrImage } from '../../fixtures'

// Decoder JPEG dibungkus mata-mata supaya tes bisa memastikan foto raksasa ditolak sebelum di-decode.
vi.mock('@jsquash/jpeg/decode.js', async (orig) => {
  const m: any = await orig()
  return { ...m, default: vi.fn(m.default) }
})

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

  it('JPEG CMYK -> unsupported (bukan corrupt)', async () => {
    await expect(decodeImage(cmykJpeg(32, 16))).rejects.toMatchObject({ code: 'unsupported' })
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

describe('stripMetadata (tanpa encode ulang)', () => {
  const seg = (marker: number, body: Uint8Array) => Uint8Array.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body])
  const enc = (s: string) => new TextEncoder().encode(s)
  const insertAfterSoi = (jpeg: Uint8Array, ...segs: Uint8Array[]) => Uint8Array.from([...jpeg.subarray(0, 2), ...segs.flatMap((s) => [...s]), ...jpeg.subarray(2)])

  it('JPEG: Exif/GPS, XMP, IPTC, komentar dibuang; ICC dan Adobe disimpan; piksel sama persis', async () => {
    const jpeg = await encodeImage(makePhoto(120, 80), 'jpeg', 80)
    const orig = insertAfterSoi(
      jpeg,
      seg(0xe1, enc('Exif\0\0MM\0*GPSLatitudeRef N 12.345')),
      seg(0xe1, enc('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Penulis</x:xmpmeta>')),
      seg(0xed, enc('Photoshop 3.0\0IPTC-Lokasi')),
      seg(0xfe, enc('komentar rahasia')),
      seg(0xe2, enc('ICC_PROFILE\0\x01\x01profil')),
      seg(0xee, Uint8Array.from([...enc('Adobe'), 0, 100, 0, 0, 0, 0, 1])),
    )
    const out = stripMetadata(orig)!
    expect(out).not.toBeNull()
    const s = latin1(out)
    for (const bad of ['Exif', 'GPS', 'xmpmeta', 'IPTC', 'rahasia']) expect(s).not.toContain(bad)
    expect(s).toContain('ICC_PROFILE')
    expect(s).toContain('Adobe')
    const a = await decodeImage(orig)
    const b = await decodeImage(out)
    expect(Buffer.from(b.data).equals(Buffer.from(a.data))).toBe(true)
  })

  it('JPEG dengan orientasi selain 1, data tambahan berisi metadata, atau struktur rusak: null', () => {
    expect(stripMetadata(jpegWithOrientation(makePhoto(40, 24), 6))).toBeNull()
    expect(stripMetadata(Uint8Array.from([0xff, 0xd8, 0x00, 0x00]))).toBeNull()
  })

  it('JPEG dengan segmen non-APP yang tidak dikenal (mis. DNL berisi data): null, bukan disalin', async () => {
    const jpeg = await encodeImage(makePhoto(40, 24), 'jpeg', 80)
    expect(stripMetadata(insertAfterSoi(jpeg, seg(0xdc, enc('GPS rahasia'))))).toBeNull()
    expect(stripMetadata(insertAfterSoi(jpeg, seg(0xc8, enc('GPS rahasia'))))).toBeNull()
  })

  it('JPEG dengan marker tak dikenal di wilayah scan (mis. JPGn berisi data): null', async () => {
    const jpeg = await encodeImage(makePhoto(40, 24), 'jpeg', 80)
    const end = jpeg.length - 2 // sebelum FF D9
    const bad = Uint8Array.from([...jpeg.subarray(0, end), ...seg(0xf0, enc('GPS rahasia')), 0xff, 0xd9])
    expect(stripMetadata(bad)).toBeNull()
  })

  it('JPEG: data setelah EOI (mis. gambar kedua ber-Exif) ikut dibuang', async () => {
    const jpeg = await encodeImage(makePhoto(40, 24), 'jpeg', 80)
    const tail = insertAfterSoi(jpeg, seg(0xe1, enc('Exif\0\0MM\0*GPS')))
    const out = stripMetadata(Uint8Array.from([...jpeg, ...tail]))!
    expect(latin1(out)).not.toContain('Exif')
    expect(out.length).toBe(jpeg.length)
  })

  it('PNG: tEXt/zTXt/iTXt/eXIf/tIME dibuang, piksel sama persis', async () => {
    const png = await encodeImage(makePhoto(30, 20), 'png')
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      return c >>> 0
    })
    const chunk = (type: string, data: Uint8Array) => {
      const td = Uint8Array.from([...enc(type), ...data])
      let c = 0xffffffff
      for (const v of td) c = crcTable[(c ^ v) & 255] ^ (c >>> 8)
      c = (c ^ 0xffffffff) >>> 0
      const len = data.length
      return Uint8Array.from([len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...td, c >>> 24, (c >> 16) & 255, (c >> 8) & 255, c & 255])
    }
    const extra = [chunk('tEXt', enc('Author\0Budi rahasia')), chunk('tIME', new Uint8Array(7)), chunk('eXIf', enc('MM\0*GPS'))]
    const ihdrEnd = 8 + 25
    const orig = Uint8Array.from([...png.subarray(0, ihdrEnd), ...extra.flatMap((c) => [...c]), ...png.subarray(ihdrEnd)])
    const out = stripMetadata(orig)!
    expect(out).not.toBeNull()
    for (const bad of ['tEXt', 'rahasia', 'tIME', 'eXIf', 'GPS']) expect(latin1(out)).not.toContain(bad)
    const a = await decodeImage(orig)
    const b = await decodeImage(out)
    expect(Buffer.from(b.data).equals(Buffer.from(a.data))).toBe(true)
  })

  it('format lain: null', async () => {
    expect(stripMetadata(await encodeImage(makePhoto(20, 20), 'webp', 80))).toBeNull()
  })
})

describe('batas ukuran foto', () => {
  // JPEG palsu: SOI + SOF0 (3 komponen) + EOI, cukup untuk header ukuran.
  const fakeJpeg = (w: number, h: number) =>
    Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9])

  it('readImageSize membaca ukuran tanpa decode', async () => {
    expect(readImageSize(await encodeImage(makePhoto(3000, 2000), 'jpeg', 80))).toEqual({ width: 3000, height: 2000 })
    expect(readImageSize(await encodeImage(makePhoto(37, 11), 'png'))).toEqual({ width: 37, height: 11 })
    expect(readImageSize(await encodeImage(makePhoto(37, 11), 'webp', 80))).toEqual({ width: 37, height: 11 })
    expect(readImageSize(fakeJpeg(10000, 6000))).toEqual({ width: 10000, height: 6000 })
    const rand = Uint8Array.from({ length: 256 }, (_, i) => (i * 73 + 41) & 255)
    expect(readImageSize(rand)).toBeNull()
    expect(readImageSize(Uint8Array.from([0xff, 0xd8, 0xff]))).toBeNull()
  })

  it('foto melebihi MAX_DECODE_PIXELS ditolak sebelum decode', async () => {
    vi.mocked(decodeJpeg).mockClear()
    const err = await decodeImage(fakeJpeg(10000, 6000)).catch((e) => e)
    expect(err).toBeInstanceOf(EngineError)
    expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
    expect(decodeJpeg).not.toHaveBeenCalled()
  })
})

describe('pemeriksaan header', () => {
  it('byte isian 0xFF sebelum marker dilewati', async () => {
    const jpeg = await encodeImage(makePhoto(37, 11), 'jpeg', 80)
    const filled = Uint8Array.from([0xff, 0xd8, 0xff, 0xff, 0xff, ...jpeg.subarray(2)])
    expect(readImageSize(filled)).toEqual({ width: 37, height: 11 })
  })

  // Catatan: mozjpeg (jSquash) men-decode JPEG terpotong di tengah scan sebagian tanpa galat (perilaku lama),
  // jadi untuk JPEG yang dites hanya pemeriksaan keutuhannya; PNG terpotong tetap 'corrupt'.
  it('JPEG tanpa EOI dan PNG tanpa IEND dianggap tidak utuh, PNG terpotong tetap corrupt', async () => {
    const jpeg = await encodeImage(makePhoto(64, 48), 'jpeg', 80)
    const png = await encodeImage(makePhoto(64, 48), 'png')
    expect(looksComplete(jpeg, 'jpeg')).toBe(true)
    expect(looksComplete(png, 'png')).toBe(true)
    const cutJpeg = jpeg.subarray(0, jpeg.length - 40)
    const cutPng = png.subarray(0, png.length - 12) // IEND dibuang
    expect(looksComplete(cutJpeg, 'jpeg')).toBe(false)
    expect(looksComplete(cutPng, 'png')).toBe(false)
    await expect(decodeImage(cutPng)).rejects.toMatchObject({ code: 'corrupt' })
  })
})

describe('WebP terpotong dan pembanding piksel', () => {
  // jSquash menolak WebP terpotong ('corrupt'), jadi catatan 'maybe-truncated' tidak sempat muncul untuk WebP dari jSquash.
  it('WebP dipotong 70% -> tidak utuh, decode corrupt', async () => {
    const webp = await encodeImage(makePhoto(200, 150), 'webp', 80)
    expect(looksComplete(webp, 'webp')).toBe(true)
    const cut = webp.subarray(0, Math.floor(webp.length * 0.7))
    expect(looksComplete(cut, 'webp')).toBe(false)
    await expect(decodeImage(cut)).rejects.toMatchObject({ code: 'corrupt' })
  })

  it('sameRaw: piksel sama persis -> true, satu nilai bergeser -> false', () => {
    const a = makePhoto(4, 4)
    expect(sameRaw(a, { ...a, data: a.data.slice() })).toBe(true)
    const noisy = a.data.slice()
    noisy[5] ^= 1
    expect(sameRaw(a, { ...a, data: noisy })).toBe(false)
    expect(sameRaw(a, { ...a, width: 2, height: 8 })).toBe(false)
  })
})
