import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream } from '@cantoo/pdf-lib'
import { SKIP_MIN_SIDE_PX } from '../config'
import { walkContent } from './content'

export type ImageEntry = {
  ref: PDFRef
  width: number
  height: number
  filter: string | null
  colorSpace: string
  bpc: number
  hasSMask: boolean
  isMask: boolean
  hasDecode: boolean
  hasColorKeyMask: boolean
  byteLength: number
  pages: number[]
  maxDisplayPt: { width: number; height: number } | null
}

export type SkipReason = 'bilevel' | 'small' | 'few-colors' | 'unsupported-colorspace' | 'unsupported-filter' | 'mask'

const name = (s: string) => PDFName.of(s)

// Satu penelusuran semua halaman: ukuran tampil terbesar dan daftar halaman per gambar.
function scan(doc: PDFDocument) {
  const sizes = new Map<string, { width: number; height: number }>()
  const pages = new Map<string, number[]>()
  const unknown = new Set<string>()
  doc.getPages().forEach((page, index) => {
    walkContent(doc, page, (ref, ctm) => {
      const key = ref.toString()
      const w = Math.hypot(ctm[0], ctm[1])
      const h = Math.hypot(ctm[2], ctm[3])
      const old = sizes.get(key)
      // Lebar dan tinggi diambil terbesar masing-masing: lebih aman untuk batas resolusi.
      sizes.set(key, { width: Math.max(old?.width ?? 0, w), height: Math.max(old?.height ?? 0, h) })
      const p = pages.get(key) ?? []
      if (!p.includes(index)) p.push(index)
      pages.set(key, p)
    }, (ref) => unknown.add(ref.toString()))
  })
  // Satu pemakaian yang tak bisa dibaca membuat ukuran tampil gambar itu tidak diketahui.
  for (const key of unknown) sizes.delete(key)
  return { sizes, pages }
}

export function imageDisplaySizes(doc: PDFDocument): Map<string, { width: number; height: number }> {
  return scan(doc).sizes
}

function num(d: PDFDict, key: string, fallback: number): number {
  const v = d.lookup(name(key))
  return v instanceof PDFNumber ? v.asNumber() : fallback
}

// Nama filter; beberapa filter digabung dengan koma (otomatis tidak didukung).
function filterOf(d: PDFDict): string | null {
  try {
    return filterName(d)
  } catch {
    return 'invalid'
  }
}

function filterName(d: PDFDict): string | null {
  const f = d.lookup(name('Filter'))
  if (f instanceof PDFName) return f.decodeText()
  if (f instanceof PDFArray && f.size() > 0) {
    return f
      .asArray()
      .map((o) => (d.context.lookup(o) as PDFName).decodeText())
      .join(',')
  }
  return null
}

// DeviceRGB, DeviceGray, "ICCBased:N", atau nama keluarga lain (Indexed, CMYK, ...).
function colorSpaceOf(d: PDFDict): string {
  try {
    return colorSpaceName(d)
  } catch {
    return ''
  }
}

function colorSpaceName(d: PDFDict): string {
  const cs = d.lookup(name('ColorSpace'))
  if (cs instanceof PDFName) return cs.decodeText()
  if (cs instanceof PDFArray && cs.size() > 0) {
    const family = (cs.lookup(0) as PDFName).decodeText()
    if (family === 'ICCBased') {
      const profile = cs.lookup(1)
      return `ICCBased:${profile instanceof PDFStream ? num(profile.dict, 'N', 0) : 0}`
    }
    return family
  }
  return ''
}

export function listImages(doc: PDFDocument): ImageEntry[] {
  const { sizes, pages } = scan(doc)
  const out: ImageEntry[] = []
  // Gambar yang dipakai sebagai SMask/Mask gambar lain bukan gambar biasa: jangan diubah.
  const maskRefs = new Set<string>()
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream) || obj.dict.get(name('Subtype')) !== name('Image')) continue
    for (const k of ['SMask', 'Mask']) {
      const r = obj.dict.get(name(k))
      if (r instanceof PDFRef) maskRefs.add(r.toString())
    }
  }
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFStream) || obj.dict.get(name('Subtype')) !== name('Image')) continue
    const d = obj.dict
    const key = ref.toString()
    const im = d.lookup(name('ImageMask'))
    const isMask = (im instanceof PDFBool && im.asBoolean()) || maskRefs.has(key)
    out.push({
      ref,
      width: num(d, 'Width', 0),
      height: num(d, 'Height', 0),
      filter: filterOf(d),
      colorSpace: colorSpaceOf(d),
      bpc: num(d, 'BitsPerComponent', im instanceof PDFBool && im.asBoolean() ? 1 : 8),
      // Mask berupa stream (mask eksplisit) diperlakukan seperti SMask.
      hasSMask: d.has(name('SMask')) || d.lookup(name('Mask')) instanceof PDFStream,
      isMask,
      hasDecode: d.has(name('Decode')),
      hasColorKeyMask: d.lookup(name('Mask')) instanceof PDFArray,
      byteLength: obj.getContentsSize(),
      pages: (pages.get(key) ?? []).sort((a, b) => a - b),
      maxDisplayPt: sizes.get(key) ?? null,
    })
  }
  return out
}

// Saringan tanpa decode. "few-colors" butuh piksel, jadi dijalankan setelah decode.
export function prefilterImage(e: ImageEntry): SkipReason | null {
  if (e.bpc === 1 || e.filter === 'CCITTFaxDecode' || e.filter === 'JBIG2Decode') return 'bilevel'
  if (e.isMask) return 'mask'
  if (Math.min(e.width, e.height) < SKIP_MIN_SIDE_PX) return 'small'
  const colorOk = ['DeviceRGB', 'DeviceGray', 'ICCBased:1', 'ICCBased:3'].includes(e.colorSpace)
  if (!colorOk || e.bpc !== 8 || e.hasDecode || e.hasColorKeyMask) return 'unsupported-colorspace'
  if (e.filter !== null && e.filter !== 'DCTDecode' && e.filter !== 'FlateDecode') return 'unsupported-filter'
  return null
}
