import decodeJpeg from '@jsquash/jpeg/decode.js'
import encodeJpeg from '@jsquash/jpeg/encode.js'
import decodePng from '@jsquash/png/decode.js'
import encodePng from '@jsquash/png/encode.js'
import decodeWebp from '@jsquash/webp/decode.js'
import encodeWebp from '@jsquash/webp/encode.js'
import decodeAvif from '@jsquash/avif/decode.js'
import encodeAvif from '@jsquash/avif/encode.js'
import { MAX_DECODE_PIXELS, MAX_SOURCE_PIXELS, REDUCED_DECODE_PIXELS } from '../config'
import { sniff } from '../sniff'
import { EngineError, type RawImage } from '../types'

type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

// Segmen JPEG sebelum SOS: marker, awal isi (sesudah panjang), dan akhir segmen. Berhenti di SOS/EOI
// atau di byte yang bukan marker; pos = posisi berhenti.
export function* jpegSegments(jpeg: Uint8Array): Generator<{ marker: number; pos: number; start: number; end: number }> {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return
  let p = 2
  while (p + 4 <= jpeg.length && jpeg[p] === 0xff) {
    // Byte isian 0xFF sebelum marker diperbolehkan standar JPEG
    while (jpeg[p + 1] === 0xff && p + 5 <= jpeg.length) p++
    const marker = jpeg[p + 1]
    if (marker === 0xda || marker === 0xd9) break
    const end = p + 2 + ((jpeg[p + 2] << 8) | jpeg[p + 3])
    yield { marker, pos: p, start: p + 4, end }
    p = end
  }
}

// Membaca tag Orientation (0x0112) dari segmen APP1 Exif. Tidak ada / tidak valid -> 1.
export function readExifOrientation(jpeg: Uint8Array): Orientation {
  for (const { marker, start, end } of jpegSegments(jpeg)) {
    // Header TIFF minimal: "Exif\0\0" (6) + 8 byte
    if (marker === 0xe1 && end <= jpeg.length && end - start >= 14 && String.fromCharCode(...jpeg.subarray(start, start + 4)) === 'Exif') {
      try {
        return readTiffOrientation(new DataView(jpeg.buffer, jpeg.byteOffset + start + 6, end - start - 6))
      } catch {
        return 1
      }
    }
  }
  return 1
}

// Hanya JPEG sekuensial Huffman (SOF0/SOF1) yang scan pertamanya memuat semua komponen bisa di-decode berskala
// tanpa menyimpan koefisien ukuran penuh. libjpeg memutuskan mode multi-scan dari SOS pertama; progresif,
// lossless, aritmetika, dan multi-scan semuanya menyangga seluruh gambar.
function isSingleScanBaseline(jpeg: Uint8Array): boolean {
  let nf = 0
  let q = 2
  for (const { marker, start, end } of jpegSegments(jpeg)) {
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (marker !== 0xc0 && marker !== 0xc1) return false
      nf = jpeg[start + 5]
    }
    q = end
  }
  while (jpeg[q] === 0xff && jpeg[q + 1] === 0xff) q++
  return nf > 0 && jpeg[q] === 0xff && jpeg[q + 1] === 0xda && jpeg[q + 4] === nf
}

// JPEG 4 komponen (CMYK/YCCK) tidak bisa diubah ke RGB oleh decoder; mozjpeg melempar objek tanpa pesan,
// jadi dikenali dari header SOF.
function isFourComponentJpeg(jpeg: Uint8Array): boolean {
  for (const { marker, start } of jpegSegments(jpeg)) {
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return jpeg[start + 5] === 4
  }
  return false
}

// Ukuran gambar dari header saja (SOF JPEG, IHDR PNG, VP8/VP8L/VP8X WebP). null = format lain atau header tidak terbaca.
export function readImageSize(b: Uint8Array): { width: number; height: number } | null {
  const u16 = (at: number) => (b[at] << 8) | b[at + 1]
  const le = (at: number, n: number) => b.subarray(at, at + n).reduceRight((v, x) => v * 256 + x, 0)
  switch (sniff(b)) {
    case 'jpeg':
      for (const { marker, start, end } of jpegSegments(b)) {
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return end <= b.length && end - start >= 5 ? { width: u16(start + 3), height: u16(start + 1) } : null
        }
      }
      return null
    case 'png':
      return b.length >= 24 && textAt(b, 12, 'IHDR') ? { width: u16(16) * 65536 + u16(18), height: u16(20) * 65536 + u16(22) } : null
    case 'webp':
      if (b.length < 30) return null
      if (textAt(b, 12, 'VP8 ')) return { width: le(26, 2) & 0x3fff, height: le(28, 2) & 0x3fff }
      if (textAt(b, 12, 'VP8L')) {
        const v = le(21, 4)
        return { width: (v & 0x3fff) + 1, height: ((v >>> 14) & 0x3fff) + 1 }
      }
      if (textAt(b, 12, 'VP8X')) return { width: le(24, 3) + 1, height: le(27, 3) + 1 }
      return null
    default:
      return null
  }
}

// Browser tertentu menggambar file terpotong sebagian tanpa galat. Tanpa EOI (JPEG) / IEND (PNG) / panjang RIFF (WebP),
// jalur browser dilewati dan jSquash yang memutuskan (biasanya 'corrupt').
export function looksComplete(b: Uint8Array, kind: string): boolean {
  if (kind === 'jpeg') {
    let sos = 2
    for (const { end } of jpegSegments(b)) sos = end
    for (let i = b.length - 2; i > sos; i--) if (b[i] === 0xff && b[i + 1] === 0xd9) return true
    return false
  }
  if (kind === 'png') {
    for (let i = b.length - 8; i >= 8; i--) if (textAt(b, i, 'IEND')) return true
    return false
  }
  // Ukuran RIFF (u32 LE di byte 4) + 8 = panjang file utuh
  if (kind === 'webp') return b.length >= 8 && (b[4] | (b[5] << 8) | (b[6] << 16)) + b[7] * 2 ** 24 + 8 <= b.length
  return true
}

function checkPixels(size: { width: number; height: number } | null) {
  if (size && size.width * size.height > MAX_DECODE_PIXELS) throw new EngineError('unsupported', 'too-large')
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) out.set(p, o), (o += p.length)
  return out
}

const textAt = (b: Uint8Array, at: number, s: string) => String.fromCharCode(...b.subarray(at, at + s.length)) === s

// Membuang metadata tanpa encode ulang (piksel tetap sama). null = tidak bisa dengan aman: format lain,
// struktur yang tidak dikenali, atau JPEG berorientasi selain 1 (membuang Exif akan memutar fotonya).
export function stripMetadata(bytes: Uint8Array): Uint8Array | null {
  const kind = sniff(bytes)
  if (kind === 'jpeg') return stripJpeg(bytes)
  if (kind === 'png') return stripPng(bytes)
  return null
}

// Disimpan: APP0 JFIF, APP2 ICC_PROFILE, APP14 Adobe, dan segmen non-APP. Dibuang: APPn lain (Exif, XMP, IPTC) dan COM.
// Data sesudah EOI (mis. gambar kedua ber-Exif) ikut dibuang.
function stripJpeg(b: Uint8Array): Uint8Array | null {
  return readExifOrientation(b) === 1 ? stripJpegSegments(b) : null
}

// Tanpa gerbang orientasi: untuk JPEG di dalam PDF, yang memang tidak memakai orientasi Exif.
export function stripJpegSegments(b: Uint8Array): Uint8Array | null {
  const parts: Uint8Array[] = [b.subarray(0, 2)]
  let sos = 2
  for (const { marker, pos, start, end } of jpegSegments(b)) {
    if (end > b.length) return null
    const app = marker >= 0xe0 && marker <= 0xef
    // Segmen non-APP hanya yang dikenal (SOFn/DHT/DAC, DQT, DRI); marker lain tidak dipercaya: tolak.
    const known = (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) || marker === 0xdb || marker === 0xdd
    if (!app && !known && marker !== 0xfe) return null
    const keep = app
      ? (marker === 0xe0 && textAt(b, start, 'JFIF\0')) || (marker === 0xe2 && textAt(b, start, 'ICC_PROFILE\0')) || (marker === 0xee && textAt(b, start, 'Adobe'))
      : known
    if (keep) parts.push(b.subarray(pos, end))
    sos = end
  }
  if (b[sos] !== 0xff || b[sos + 1] !== 0xda) return null
  // Di data gambar, 0xFF selalu diikuti 00 atau RSTn; marker lain hanya di antara scan (progresif).
  // Di antara scan hanya marker yang dikenal (SOS, DHT, DQT, DRI, DAC, RSTn, isian 0xFF); selain itu ditolak.
  let eoi = -1
  for (let i = sos + 2; i + 1 < b.length; i++) {
    if (b[i] !== 0xff) continue
    const m = b[i + 1]
    if (m === 0xd9) {
      eoi = i + 2
      break
    }
    const ok = m === 0x00 || m === 0xff || (m >= 0xd0 && m <= 0xd7) || m === 0xda || m === 0xc4 || m === 0xdb || m === 0xdd || m === 0xcc
    if (!ok) return null
  }
  if (eoi < 0) return null
  parts.push(b.subarray(sos, eoi))
  return concat(parts)
}

// Chunk kritis (huruf awal kapital) dan chunk tampilan yang memengaruhi warna/piksel disimpan; sisanya
// (tEXt, zTXt, iTXt, eXIf, tIME, chunk pribadi) dibuang. Berhenti di IEND.
const PNG_KEEP = new Set(['tRNS', 'iCCP', 'sRGB', 'gAMA', 'cHRM', 'pHYs', 'sBIT'])
function stripPng(b: Uint8Array): Uint8Array | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const parts: Uint8Array[] = [b.subarray(0, 8)]
  for (let p = 8; p + 12 <= b.length; ) {
    const end = p + 12 + dv.getUint32(p)
    if (end > b.length) return null
    const type = String.fromCharCode(...b.subarray(p + 4, p + 8))
    if ((type.charCodeAt(0) >= 65 && type.charCodeAt(0) <= 90) || PNG_KEEP.has(type)) parts.push(b.subarray(p, end))
    if (type === 'IEND') return concat(parts)
    p = end
  }
  return null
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
export const ab = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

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

// Decode lewat browser (di Worker): profil warna (mis. Display P3) dikonversi ke sRGB dan orientasi EXIF
// diterapkan browser. null = tidak tersedia (Node, WebKit tanpa OffscreenCanvas), browser tidak dipercaya
// (lihat browserTrusted), format ditolak browser (mis. AVIF di Safari lama), atau galat lain sesudah bitmap
// jadi (mis. memori canvas); jSquash lalu dipakai sebagai cadangan. Hanya 'too-large' yang diteruskan.
// size: buka langsung pada ukuran ini (sesudah orientasi EXIF); untuk JPEG baseline browser men-decode berskala.
async function decodeInBrowser(bytes: Uint8Array, kind: string, size?: { width: number; height: number }): Promise<RawImage | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null
  return (await browserTrusted()) ? drawInBrowser(bytes, kind, size) : null
}

async function drawInBrowser(bytes: Uint8Array, kind: string, size?: { width: number; height: number }): Promise<RawImage | null> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: `image/${kind}` }), {
      colorSpaceConversion: 'default', imageOrientation: 'from-image',
      ...(size && { resizeWidth: size.width, resizeHeight: size.height, resizeQuality: 'high' as const }),
    })
  } catch {
    return null
  }
  let canvas: OffscreenCanvas | null = null
  try {
    checkPixels(bmp)
    const { width, height } = bmp
    canvas = new OffscreenCanvas(width, height)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(bmp, 0, 0)
    bmp.close() // lepas secepatnya: puncak memori jadi canvas + hasil baca (~2x RGBA)
    return toRaw(ctx.getImageData(0, 0, width, height, { colorSpace: 'srgb' }))
  } catch (e) {
    if (e instanceof EngineError) throw e
    return null
  } finally {
    bmp.close()
    if (canvas) canvas.width = canvas.height = 0
  }
}

// Foto di atas MAX_DECODE_PIXELS yang dibuka mengecil: piksel hasil lebih sedikit dari ukuran di kepala file.
export function openedSmaller(bytes: Uint8Array, img: RawImage): boolean {
  const s = readImageSize(bytes)
  return !!s && img.width * img.height < s.width * s.height
}

export const sameRaw = (a: RawImage, b: RawImage) =>
  a.width === b.width && a.height === b.height && a.data.length === b.data.length && a.data.every((v, i) => v === b.data[i])

// Browser anti-fingerprinting (Tor, LibreWolf, Brave) diam-diam mengacak/memutihkan hasil getImageData.
// Sekali per Worker: gambar 4x4 berwarna jelas harus kembali persis sama; kalau tidak, jalur browser dimatikan.
let trusted: Promise<boolean> | null = null
function browserTrusted(): Promise<boolean> {
  return (trusted ??= (async () => {
    const probe: RawImage = { data: new Uint8ClampedArray(64), width: 4, height: 4 }
    for (let i = 0; i < 16; i++) probe.data.set([i * 16 + 3, 255 - i * 13, (i * 71) % 256, 255], i * 4)
    const got = await drawInBrowser(await encodeImage(probe, 'png'), 'png').catch(() => null)
    return !!got && sameRaw(got, probe)
  })())
}

export async function decodeImage(bytes: Uint8Array): Promise<RawImage> {
  const kind = sniff(bytes)
  if (kind === null || kind === 'pdf') throw new EngineError('unsupported')
  const size = readImageSize(bytes)
  if (size && size.width * size.height > MAX_SOURCE_PIXELS) throw new EngineError('unsupported', 'too-large')
  try {
    if (kind === 'jpeg' && isFourComponentJpeg(bytes)) throw new EngineError('unsupported', 'jpeg-cmyk')
    if (size && size.width * size.height > MAX_DECODE_PIXELS) {
      // Hanya JPEG baseline satu scan yang bisa dibuka berskala (DCT diperkecil saat decode). PNG, WebP, dan JPEG
      // lainnya tetap di-decode penuh di dalam browser walau diminta resize, jadi ditolak sebelum dibuka.
      const scalable = kind === 'jpeg' && isSingleScanBaseline(bytes) && looksComplete(bytes, kind)
      const img = scalable && (await decodeInBrowser(bytes, kind, reducedSize(size, readExifOrientation(bytes) >= 5)))
      if (!img) throw new EngineError('unsupported', 'too-large')
      return img
    }
    const img = (kind !== 'heic' && looksComplete(bytes, kind) && (await decodeInBrowser(bytes, kind))) || (await decodeWithLibs(bytes, kind))
    checkPixels(img) // HEIC dan AVIF: ukuran baru diketahui sesudah decode
    return img
  } catch (e) {
    if (e instanceof EngineError) throw e
    throw new EngineError('corrupt', e instanceof Error ? e.message : undefined)
  }
}

// Ukuran sesudah orientasi (swap untuk putaran 90 derajat), diperkecil sampai <= REDUCED_DECODE_PIXELS, rasio tetap.
function reducedSize({ width, height }: { width: number; height: number }, swap: boolean) {
  const s = Math.sqrt(REDUCED_DECODE_PIXELS / (width * height))
  const [w, h] = swap ? [height, width] : [width, height]
  return { width: Math.max(1, Math.floor(w * s)), height: Math.max(1, Math.floor(h * s)) }
}

async function decodeWithLibs(bytes: Uint8Array, kind: 'jpeg' | 'png' | 'webp' | 'avif' | 'heic'): Promise<RawImage> {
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
