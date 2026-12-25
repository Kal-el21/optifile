import { afterEach, expect, it, vi } from 'vitest'
import decodePng from '@jsquash/png/decode.js'
import { encodeImage } from '../../../src/engine/image/codec'
import { makePhoto } from '../../fixtures'

// "Browser" palsu di Node: createImageBitmap men-decode PNG dengan jSquash, OffscreenCanvas menyalin pikselnya.
// mode 'noise' meniru browser anti-fingerprinting (getImageData diacak); 'fail-read' meniru galat sesudah bitmap jadi.
function fakeBrowser(mode: 'ok' | 'noise' | 'fail-read') {
  const log = { bitmaps: [] as any[], canvases: [] as any[], reads: 0, opts: [] as any[] }
  vi.stubGlobal('createImageBitmap', async (blob: Blob, opts: any) => {
    log.opts.push(opts)
    // JPEG palsu (hanya header): browser membuka langsung pada ukuran resize yang diminta, tidak pernah ukuran penuh
    if (blob.type === 'image/jpeg') {
      if (!opts?.resizeWidth || !opts?.resizeHeight) throw new Error('JPEG raksasa dibuka ukuran penuh')
      const bmp = { width: opts.resizeWidth, height: opts.resizeHeight, data: new Uint8ClampedArray(opts.resizeWidth * opts.resizeHeight * 4), closed: false, close() { this.closed = true } }
      log.bitmaps.push(bmp)
      return bmp
    }
    const img = await decodePng(await blob.arrayBuffer())
    const bmp = { width: img.width, height: img.height, data: img.data, closed: false, close() { this.closed = true } }
    log.bitmaps.push(bmp)
    return bmp
  })
  vi.stubGlobal('OffscreenCanvas', class {
    pixels: Uint8ClampedArray | null = null
    constructor(public width: number, public height: number) {
      log.canvases.push(this)
    }
    getContext() {
      return {
        drawImage: (bmp: any) => (this.pixels = Uint8ClampedArray.from(bmp.data)),
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          log.reads++
          // Bitmap sudah harus ditutup sebelum piksel dibaca (puncak memori lebih rendah)
          if (!log.bitmaps.at(-1).closed) throw new Error('bitmap belum ditutup')
          if (mode === 'fail-read' && w > 4) throw new Error('kehabisan memori')
          const data = this.pixels!.slice()
          if (mode === 'noise') data[0] ^= 1
          return { data, width: w, height: h }
        },
      }
    }
  })
  return log
}

afterEach(() => vi.unstubAllGlobals())

const load = async () => {
  vi.resetModules()
  return import('../../../src/engine/image/codec')
}

it('galat sesudah createImageBitmap -> jatuh ke jSquash, canvas dilepas', async () => {
  const src = makePhoto(40, 30)
  const png = await encodeImage(src, 'png')
  const log = fakeBrowser('fail-read')
  const { decodeImage } = await load()
  const img = await decodeImage(png)
  expect(Buffer.from(img.data).equals(Buffer.from(src.data))).toBe(true)
  expect(log.reads).toBeGreaterThanOrEqual(2) // probe + foto
  expect(log.bitmaps.every((b) => b.closed)).toBe(true)
  expect(log.canvases.every((c) => c.width === 0 && c.height === 0)).toBe(true)
})

it('browser yang mengacak piksel -> jalur browser dimatikan untuk Worker ini', async () => {
  const src = makePhoto(40, 30)
  const png = await encodeImage(src, 'png')
  const log = fakeBrowser('noise')
  const { decodeImage } = await load()
  for (let i = 0; i < 2; i++) {
    const img = await decodeImage(png)
    expect(Buffer.from(img.data).equals(Buffer.from(src.data))).toBe(true)
  }
  expect(log.reads).toBe(1) // hanya probe, sekali
})

it('browser normal -> jalur browser dipakai sesudah probe', async () => {
  const png = await encodeImage(makePhoto(40, 30), 'png')
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  await decodeImage(png)
  expect(log.reads).toBe(2) // probe + foto
})

// Header JPEG dengan data gambar 1 byte (cukup untuk lolos cek kelengkapan); exif = orientasi EXIF (big-endian) di segmen APP1.
function headerJpeg(w: number, h: number, exif?: number, sof = 0xc0, multiScan = false) {
  const app1 = exif
    ? [0xff, 0xe1, 0, 34, ...[...'Exif'].map((c) => c.charCodeAt(0)), 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, exif, 0, 0, 0, 0, 0, 0]
    : []
  return Uint8Array.from([0xff, 0xd8, ...app1, 0xff, sof, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, ...(multiScan ? [0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0] : [0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]), 0, 0xff, 0xd9])
}

it('foto 108 MP dibuka langsung mengecil lewat browser, tidak ditolak', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  const { REDUCED_DECODE_PIXELS } = await import('../../../src/engine/config')
  const img = await decodeImage(headerJpeg(12000, 9000))
  expect(img.width * img.height).toBeLessThanOrEqual(REDUCED_DECODE_PIXELS)
  expect(img.width * img.height).toBeGreaterThan(REDUCED_DECODE_PIXELS * 0.95)
  expect(img.width / img.height).toBeCloseTo(4 / 3, 2)
  expect(log.opts.at(-1)).toMatchObject({ resizeQuality: 'high', imageOrientation: 'from-image' })
})

it('foto besar berorientasi 90 derajat: ukuran resize mengikuti hasil putar', async () => {
  fakeBrowser('ok')
  const { decodeImage } = await load()
  const img = await decodeImage(headerJpeg(12000, 9000, 6))
  expect(img.height).toBeGreaterThan(img.width)
  expect(img.height / img.width).toBeCloseTo(4 / 3, 2)
})

it('foto 200 MP tetap ditolak walau browser bisa mengecilkan (Chromium tetap men-decode ukuran penuh)', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  const err = await decodeImage(headerJpeg(16320, 12240)).catch((e) => e)
  expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
  expect(log.opts.filter((o) => o?.resizeWidth)).toHaveLength(0)
})

// PNG dan WebP tidak punya decode berskala: browser tetap membuka ukuran penuh walau diminta resize.
// JPEG progresif menyimpan seluruh koefisien ukuran penuh. Keduanya harus ditolak sebelum dibuka.
it('PNG di atas 50 MP tetap ditolak tanpa dibuka browser', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  const be32 = (v: number) => [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255]
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, ...[...'IHDR'].map((c) => c.charCodeAt(0)), ...be32(10000), ...be32(6000), 8, 6, 0, 0, 0, 0, 0, 0, 0])
  const err = await decodeImage(png).catch((e) => e)
  expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
  expect(log.opts.filter((o) => o?.resizeWidth)).toHaveLength(0)
})

it('JPEG progresif di atas 50 MP tetap ditolak tanpa dibuka browser', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  const err = await decodeImage(headerJpeg(12000, 9000, undefined, 0xc2)).catch((e) => e)
  expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
  expect(log.opts.filter((o) => o?.resizeWidth)).toHaveLength(0)
})

it('JPEG baseline multi-scan (scan pertama tidak memuat semua komponen) di atas 50 MP tetap ditolak', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  const err = await decodeImage(headerJpeg(12000, 9000, undefined, 0xc0, true)).catch((e) => e)
  expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
  expect(log.opts.filter((o) => o?.resizeWidth)).toHaveLength(0)
})

it('JPEG lossless/aritmetika (SOF3, SOF9) di atas 50 MP tetap ditolak', async () => {
  const log = fakeBrowser('ok')
  const { decodeImage } = await load()
  for (const sof of [0xc3, 0xc9]) {
    const err = await decodeImage(headerJpeg(12000, 9000, undefined, sof)).catch((e) => e)
    expect(err).toMatchObject({ code: 'unsupported', message: 'too-large' })
  }
  expect(log.opts.filter((o) => o?.resizeWidth)).toHaveLength(0)
})

it('ubah format foto 108 MP memberi catatan opened-smaller, foto biasa tidak', async () => {
  fakeBrowser('ok')
  await load()
  const { convertImage } = await import('../../../src/engine/image/compress')
  const big = await convertImage(headerJpeg(12000, 9000), 'jpeg')
  expect(big.notes).toContain('opened-smaller')
  const small = await convertImage(await encodeImage(makePhoto(40, 30), 'png'), 'jpeg')
  expect(small.notes).not.toContain('opened-smaller')
}, 60_000)
