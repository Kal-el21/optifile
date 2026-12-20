import decodeJpeg from '@jsquash/jpeg/decode.js'
import encodeJpeg from '@jsquash/jpeg/encode.js'
import decodePng from '@jsquash/png/decode.js'
import encodePng from '@jsquash/png/encode.js'
import decodeWebp from '@jsquash/webp/decode.js'
import encodeWebp from '@jsquash/webp/encode.js'
import decodeAvif from '@jsquash/avif/decode.js'
import encodeAvif from '@jsquash/avif/encode.js'
import { sniff } from '../sniff'
import { EngineError, type RawImage } from '../types'

type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

// Membaca tag Orientation (0x0112) dari segmen APP1 Exif. Tidak ada / tidak valid -> 1.
export function readExifOrientation(jpeg: Uint8Array): Orientation {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return 1
  let p = 2
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff) {
    const marker = jpeg[p + 1]
    if (marker === 0xda || marker === 0xd9) break
    const len = (jpeg[p + 2] << 8) | jpeg[p + 3]
    const start = p + 4
    const end = p + 2 + len
    // Header TIFF minimal: "Exif\0\0" (6) + 8 byte
    if (marker === 0xe1 && end <= jpeg.length && end - start >= 14 && String.fromCharCode(...jpeg.subarray(start, start + 4)) === 'Exif') {
      try {
        return readTiffOrientation(new DataView(jpeg.buffer, jpeg.byteOffset + start + 6, end - start - 6))
      } catch {
        return 1
      }
    }
    p = end
  }
  return 1
}

function readTiffOrientation(dv: DataView): Orientation {
  if (dv.byteLength < 8) return 1
  const le = dv.getUint16(0) === 0x4949
  if (!le && dv.getUint16(0) !== 0x4d4d) return 1
  const ifd = dv.getUint32(4, le)
  if (ifd + 2 > dv.byteLength) return 1
  const count = dv.getUint16(ifd, le)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > dv.byteLength) return 1
    if (dv.getUint16(e, le) === 0x0112) {
      const v = dv.getUint16(e + 8, le)
      return v >= 1 && v <= 8 ? (v as Orientation) : 1
    }
  }
  return 1
}

// Memindahkan piksel sesuai orientasi EXIF; koordinat tujuan (x,y) diambil dari asal (sx,sy).
function applyOrientation(img: RawImage, o: Orientation): RawImage {
  if (o === 1) return img
  const { width: w, height: h, data } = img
  const swap = o >= 5
  const dw = swap ? h : w
  const dh = swap ? w : h
  const out = new Uint8ClampedArray(dw * dh * 4)
  const src = new Uint32Array(data.buffer, data.byteOffset, w * h)
  const dst = new Uint32Array(out.buffer)
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let sx: number, sy: number
      switch (o) {
        case 2: sx = w - 1 - x; sy = y; break
        case 3: sx = w - 1 - x; sy = h - 1 - y; break
        case 4: sx = x; sy = h - 1 - y; break
        case 5: sx = y; sy = x; break
        case 6: sx = y; sy = h - 1 - x; break
        case 7: sx = w - 1 - y; sy = h - 1 - x; break
        default: sx = w - 1 - y; sy = x
      }
      dst[y * dw + x] = src[sy * w + sx]
    }
  }
  return { data: out, width: dw, height: dh }
}

const toRaw = (i: { data: Uint8ClampedArray | Uint8Array; width: number; height: number }): RawImage => ({
  data: i.data instanceof Uint8ClampedArray ? i.data : new Uint8ClampedArray(i.data.buffer, i.data.byteOffset, i.data.length),
  width: i.width,
  height: i.height,
})

// Salinan ArrayBuffer murni, karena jSquash menerima ArrayBuffer (bukan view).
const ab = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

// HeifDecoder tidak punya free(); konteksnya baru dilepas saat decode() berikutnya pada
// instance yang sama. Karena itu satu instance dipakai bersama dan panggilan diantrekan.
let heifDecoder: any
let heifQueue: Promise<unknown> = Promise.resolve()

function decodeHeic(bytes: Uint8Array): Promise<RawImage> {
  const run = async (): Promise<RawImage> => {
    const libheif: any = (await import('libheif-js/wasm-bundle')).default
    heifDecoder ??= new libheif.HeifDecoder()
    const images: any[] = heifDecoder.decode(bytes) ?? []
    try {
      const image = images[0]
      if (!image) throw new Error('heic kosong')
      const width = image.get_width()
      const height = image.get_height()
      const target = { data: new Uint8ClampedArray(width * height * 4), width, height }
      const done = await new Promise<any>((resolve) => image.display(target, resolve))
      if (!done) throw new Error('heic gagal ditampilkan')
      return toRaw(target)
    } finally {
      for (const im of images) im.free?.()
    }
  }
  const result = heifQueue.then(run)
  heifQueue = result.catch(() => {})
  return result
}

export async function decodeImage(bytes: Uint8Array): Promise<RawImage> {
  const kind = sniff(bytes)
  if (kind === null || kind === 'pdf') throw new EngineError('unsupported')
  try {
    switch (kind) {
      case 'jpeg': {
        // Opsi preserveOrientation jSquash justru memutar sendiri; dibiarkan mati, orientasi diterapkan di sini.
        const img = toRaw(await decodeJpeg(ab(bytes)))
        return applyOrientation(img, readExifOrientation(bytes))
      }
      case 'png': return toRaw(await decodePng(ab(bytes)))
      case 'webp': return toRaw(await decodeWebp(ab(bytes)))
      case 'avif': {
        const img = await decodeAvif(ab(bytes))
        if (!img) throw new Error('avif gagal dibaca')
        return toRaw(img)
      }
      case 'heic': return await decodeHeic(bytes)
    }
  } catch (e) {
    if (e instanceof EngineError) throw e
    throw new EngineError('corrupt', e instanceof Error ? e.message : undefined)
  }
}

// Hasil tanpa metadata (jSquash tidak menulis Exif/ICC).
export async function encodeImage(
  img: RawImage,
  kind: 'jpeg' | 'png' | 'webp' | 'avif',
  quality = 80,
): Promise<Uint8Array> {
  const data = new ImageData(img.data as any, img.width, img.height)
  let out: ArrayBuffer
  switch (kind) {
    case 'jpeg': out = await encodeJpeg(data, { quality }); break
    case 'png': out = await encodePng(data); break
    case 'webp': out = await encodeWebp(data, { quality }); break
    case 'avif': out = await encodeAvif(data, { quality }); break
  }
  return new Uint8Array(out)
}
