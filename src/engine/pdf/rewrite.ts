import { EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObject, PDFRawStream, PDFRef, PDFStream } from '@cantoo/pdf-lib'
import { unzlibSync, zlibSync } from 'fflate'
import decodeJpeg from '@jsquash/jpeg/decode.js'
import encodeJpeg from '@jsquash/jpeg/encode.js'
import { ab, encodeImage, stripJpegSegments } from '../image/codec'
import { luma } from '../image/ops'
import { EngineError, type RawImage } from '../types'
import type { ImageEntry } from './images'

export type Replacement = { mode: 'jpeg-color' | 'jpeg-gray' | 'bilevel'; image: RawImage; quality?: number }

const name = (s: string) => PDFName.of(s)

function rawStream(doc: PDFDocument, e: ImageEntry): PDFRawStream | null {
  const s = doc.context.lookup(e.ref)
  return s instanceof PDFRawStream ? s : null
}

function parmNumber(p: PDFDict, key: string, fallback: number): number {
  const v = p.lookup(name(key))
  return v instanceof PDFNumber ? v.asNumber() : fallback
}

// Membalik filter PNG per baris (tipe 0-4). Mengembalikan null kalau tipe tak dikenal.
function undoPng(data: Uint8Array, rowBytes: number, bpp: number, height: number): Uint8Array | null {
  const out = new Uint8Array(rowBytes * height)
  for (let y = 0; y < height; y++) {
    const type = data[y * (rowBytes + 1)]
    const src = y * (rowBytes + 1) + 1
    const dst = y * rowBytes
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= bpp ? out[dst + i - bpp] : 0
      const b = y > 0 ? out[dst - rowBytes + i] : 0
      const c = y > 0 && i >= bpp ? out[dst - rowBytes + i - bpp] : 0
      let add: number
      switch (type) {
        case 0: add = 0; break
        case 1: add = a; break
        case 2: add = b; break
        case 3: add = (a + b) >> 1; break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a)
          const pb = Math.abs(p - b)
          const pc = Math.abs(p - c)
          add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
          break
        }
        default: return null
      }
      out[dst + i] = (data[src + i] + add) & 255
    }
  }
  return out
}

function undoTiff(data: Uint8Array, rowBytes: number, comps: number, height: number) {
  for (let y = 0; y < height; y++) {
    for (let i = comps; i < rowBytes; i++) data[y * rowBytes + i] = (data[y * rowBytes + i] + data[y * rowBytes + i - comps]) & 255
  }
}

// Mengembalikan null (tidak pernah menebak) untuk apa pun yang tidak bisa dibaca dengan setia.
export async function decodePdfImage(doc: PDFDocument, e: ImageEntry): Promise<RawImage | null> {
  try {
    const stream = rawStream(doc, e)
    if (!stream || e.bpc !== 8 || e.hasDecode || e.hasColorKeyMask) return null
    const bytes = stream.getContents()
    const comps = e.colorSpace === 'DeviceRGB' || e.colorSpace === 'ICCBased:3' ? 3 : e.colorSpace === 'DeviceGray' || e.colorSpace === 'ICCBased:1' ? 1 : 0
    if (!comps) return null
    if (e.filter === 'DCTDecode') {
      // DecodeParms (mis. ColorTransform) mengubah arti warna JPEG: jangan menebak.
      if (stream.dict.has(name('DecodeParms'))) return null
      // Orientasi EXIF sengaja tidak diterapkan: penampil PDF menampilkan piksel apa adanya.
      const j = await decodeJpeg(ab(bytes))
      const img: RawImage = { data: j.data, width: j.width, height: j.height }
      return img.width === e.width && img.height === e.height ? img : null
    }
    if (e.filter !== null && e.filter !== 'FlateDecode') return null

    const rowBytes = e.width * comps
    const parms = stream.dict.lookup(name('DecodeParms'))
    const predictor = parms instanceof PDFDict ? parmNumber(parms, 'Predictor', 1) : 1
    // Ukuran hasil inflate sudah diketahui; ruang disediakan sekali supaya memori tidak berlipat.
    const expected = predictor >= 10 ? (rowBytes + 1) * e.height : rowBytes * e.height
    let raw = e.filter === 'FlateDecode' ? unzlibSync(bytes, { out: new Uint8Array(expected + 1) }) : bytes
    // Buffer lebih 1 byte: data yang kelebihan tidak terpotong diam-diam, tapi ketahuan di sini.
    if (e.filter === 'FlateDecode' && raw.length !== expected) return null
    if (parms !== undefined && !(parms instanceof PDFDict)) return null
    if (parms instanceof PDFDict && predictor > 1) {
      // Colors, Columns, dan BitsPerComponent harus cocok dengan gambarnya.
      if (parmNumber(parms, 'Colors', 1) !== comps || parmNumber(parms, 'Columns', 1) !== e.width || parmNumber(parms, 'BitsPerComponent', 8) !== 8) return null
    }
    if (predictor >= 10) {
      if (raw.length !== (rowBytes + 1) * e.height) return null
      const un = undoPng(raw, rowBytes, comps, e.height)
      if (!un) return null
      raw = un
    } else if (predictor === 2) {
      raw = raw.slice()
      if (raw.length !== rowBytes * e.height) return null
      undoTiff(raw, rowBytes, comps, e.height)
    } else if (predictor !== 1) {
      return null
    }
    if (raw.length !== rowBytes * e.height) return null

    const data = new Uint8ClampedArray(e.width * e.height * 4)
    for (let p = 0; p < e.width * e.height; p++) {
      if (comps === 3) data.set(raw.subarray(p * 3, p * 3 + 3), p * 4)
      else data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = raw[p]
      data[p * 4 + 3] = 255
    }
    return { data, width: e.width, height: e.height }
  } catch {
    return null
  }
}

// Hitam-putih 1 bit: per baris dipadatkan ke byte (MSB dulu); 0 = hitam.
function packBilevel(img: RawImage): Uint8Array {
  const rowBytes = (img.width + 7) >> 3
  const out = new Uint8Array(rowBytes * img.height)
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4
      if (luma(img.data, i) >= 128) out[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return out
}

export async function encodeGrayJpeg(img: RawImage, quality: number): Promise<Uint8Array> {
  const data = new ImageData(img.data as any, img.width, img.height)
  // color_space 1 = GRAYSCALE pada MozJPEG
  return new Uint8Array(await encodeJpeg(data, { quality, color_space: 1 } as any))
}

// Menulis stream baru ke ref yang sama; hanya kalau lebih kecil. Mengembalikan byte stream sekarang.
export async function replacePdfImage(doc: PDFDocument, e: ImageEntry, r: Replacement): Promise<number> {
  const old = rawStream(doc, e)
  if (!old || e.isMask || e.hasColorKeyMask) return e.byteLength
  const oldSize = old.getContentsSize()
  const { image } = r
  const quality = r.quality ?? 80

  // SMask ber-/Matte butuh ukuran dan jumlah komponen yang sama dengan gambar dasar; kalau berubah, lewati.
  const sm = old.dict.lookup(name('SMask'))
  if (sm instanceof PDFRawStream && sm.dict.has(name('Matte')) && (r.mode !== 'jpeg-color' || image.width !== e.width || image.height !== e.height)) return oldSize

  let bytes: Uint8Array
  const attrs: Record<string, any> = { Width: image.width, Height: image.height }
  if (r.mode === 'bilevel') {
    bytes = zlibSync(packBilevel(image), { level: 9 })
    Object.assign(attrs, { ColorSpace: 'DeviceGray', BitsPerComponent: 1, Filter: 'FlateDecode' })
  } else {
    bytes = r.mode === 'jpeg-gray' ? await encodeGrayJpeg(image, quality) : await encodeImage(image, 'jpeg', quality)
    Object.assign(attrs, { BitsPerComponent: 8, Filter: 'DCTDecode', ColorSpace: r.mode === 'jpeg-gray' ? 'DeviceGray' : 'DeviceRGB' })
  }
  if (bytes.length >= oldSize) return oldSize

  // Salin dict lama (XMP /Metadata gambar ikut dibuang: bisa berisi lokasi); hanya kunci yang tidak berlaku lagi yang dibuang (Mask, OC, StructParent, SMask, dst. ikut terjaga).
  const dict = old.dict.clone(doc.context)
  for (const k of ['Filter', 'DecodeParms', 'Decode', 'DL', 'Length', 'Width', 'Height', 'BitsPerComponent', 'ColorSpace', 'Metadata']) dict.delete(name(k))
  if (dict.lookup(name('Mask')) instanceof PDFArray) dict.delete(name('Mask'))
  const next = doc.context.stream(bytes, attrs)
  for (const [k, v] of dict.entries()) if (!next.dict.has(k)) next.dict.set(k, v)
  // Ruang warna asli (ICC) dipertahankan kalau jumlah komponennya sama dengan hasil.
  const cs = old.dict.get(name('ColorSpace'))
  const keepCs = r.mode === 'jpeg-color' ? e.colorSpace === 'DeviceRGB' || e.colorSpace === 'ICCBased:3' : r.mode === 'jpeg-gray' && e.colorSpace === 'ICCBased:1'
  if (cs && keepCs) next.dict.set(name('ColorSpace'), cs)
  const xmp = old.dict.get(name('Metadata'))
  doc.context.assign(e.ref, next)
  if (xmp instanceof PDFRef) doc.context.delete(xmp) // XMP lama tidak boleh tertinggal di file
  return bytes.length
}

// Mengosongkan seluruh Info (termasuk tanggal dan kunci kustom) dan membuang XMP /Metadata
// serta /PieceInfo dari semua dict dan stream dict di dokumen.
// /Filter /DCTDecode atau [/DCTDecode] (array satu elemen, juga sah), tanpa filter lain.
function isDctOnly(d: PDFDict): boolean {
  const f = d.lookup(name('Filter'))
  return f === name('DCTDecode') || (f instanceof PDFArray && f.size() === 1 && f.lookup(0) === name('DCTDecode'))
}

export function stripPdfMetadata(doc: PDFDocument): void {
  const info = doc.context.lookup(doc.context.trailerInfo.Info)
  if (info instanceof PDFDict) for (const k of info.keys()) info.delete(k)
  // Ref yang dilepas dikumpulkan dulu lalu dihapus dari konteks: pdf-lib menulis semua objek
  // tak terpakai juga, jadi tanpa ini isi XMP tetap ada di byte hasil.
  // Batasan: untuk /PieceInfo hanya objek yang dirujuk langsung yang dihapus, bukan isi di dalamnya.
  const orphans: PDFRef[] = []
  const strip = (d: PDFDict | null) => {
    if (!d) return
    for (const k of ['Metadata', 'PieceInfo']) {
      const v = d.get(name(k))
      if (v instanceof PDFRef) orphans.push(v)
      d.delete(name(k))
    }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    strip(obj instanceof PDFDict ? obj : obj instanceof PDFStream ? obj.dict : null)
    // Gambar JPEG yang tidak diganti bisa membawa Exif/GPS di dalam stream-nya: dibuang tanpa encode ulang.
    // Hanya stream DCT murni (tanpa filter lain); kalau struktur JPEG-nya tidak dikenal, dibiarkan.
    if (obj instanceof PDFRawStream && isDctOnly(obj.dict)) {
      const clean = stripJpegSegments(obj.contents)
      if (clean && clean.length < obj.contents.length) {
        obj.dict.set(name('Length'), PDFNumber.of(clean.length))
        doc.context.assign(ref, PDFRawStream.of(obj.dict, clean))
      }
    }
  }
  strip(doc.catalog)
  for (const ref of orphans) doc.context.delete(ref)
}

// pdf-lib menulis semua objek di konteks, termasuk yang sudah tidak dirujuk siapa pun (sisa revisi,
// isi /PieceInfo langsung). Di sini objek yang tak terjangkau dari trailer dibuang sebelum disimpan.
// Stream /ObjStm dan /XRef bawaan file asli juga ikut terbuang; aman karena isinya sudah diurai ke konteks.
export function dropUnreachable(doc: PDFDocument): void {
  const ctx = doc.context
  const seen = new Set<PDFRef>()
  const stack: PDFObject[] = [ctx.trailerInfo.Root, ctx.trailerInfo.Info, ctx.trailerInfo.Encrypt].filter((o): o is PDFObject => !!o)
  while (stack.length) {
    const o = stack.pop()!
    if (o instanceof PDFRef) {
      if (seen.has(o)) continue
      seen.add(o)
      const t = ctx.lookup(o)
      if (t) stack.push(t)
    } else if (o instanceof PDFDict) for (const v of o.values()) stack.push(v)
    else if (o instanceof PDFArray) for (const v of o.asArray()) stack.push(v)
    else if (o instanceof PDFStream) stack.push(o.dict)
  }
  for (const [ref] of ctx.enumerateIndirectObjects()) if (!seen.has(ref)) ctx.delete(ref)
}

// Membuka PDF dengan pdf-lib untuk diolah, error dipetakan ke kode mesin. pdf.js bisa membuka PDF
// berpassword pemilik saja, pdf-lib tidak, jadi pemetaan ini tetap perlu walau inspectPdf sudah lolos.
export async function loadDoc(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (e) {
    if (e instanceof EncryptedPDFError) throw new EngineError('encrypted')
    throw new EngineError('corrupt', e instanceof Error ? e.message : undefined)
  }
}

export function savePdf(doc: PDFDocument): Promise<Uint8Array> {
  dropUnreachable(doc)
  return doc.save({ useObjectStreams: true })
}
