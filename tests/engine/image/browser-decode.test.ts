import { afterEach, expect, it, vi } from 'vitest'
import decodePng from '@jsquash/png/decode.js'
import { encodeImage } from '../../../src/engine/image/codec'
import { makePhoto } from '../../fixtures'

// "Browser" palsu di Node: createImageBitmap men-decode PNG dengan jSquash, OffscreenCanvas menyalin pikselnya.
// mode 'noise' meniru browser anti-fingerprinting (getImageData diacak); 'fail-read' meniru galat sesudah bitmap jadi.
function fakeBrowser(mode: 'ok' | 'noise' | 'fail-read') {
  const log = { bitmaps: [] as any[], canvases: [] as any[], reads: 0 }
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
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
