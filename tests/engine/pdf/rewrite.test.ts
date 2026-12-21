import { describe, expect, it } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFStream } from '@cantoo/pdf-lib'
import { createCanvas } from '@napi-rs/canvas'
import { listImages } from '../../../src/engine/pdf/images'
import { decodePdfImage, replacePdfImage, savePdf, stripPdfMetadata } from '../../../src/engine/pdf/rewrite'
import { resize } from '../../../src/engine/image/ops'
import { loadPdfjs } from '../../../src/engine/pdf/pdfjs'
import { unzlibSync, zlibSync } from 'fflate'
import { makeExifJpegPdf, makePhoto, makePredictorPdf, makePngPdf, makeTextPdf } from '../../fixtures'

const load = (b: Uint8Array) => PDFDocument.load(b)
const dictOf = (doc: PDFDocument, e: { ref: any }) => (doc.context.lookup(e.ref) as PDFStream).dict
const key = (s: string) => PDFName.of(s)

async function textOf(bytes: Uint8Array) {
  const pdf = await loadPdfjs(bytes)
  const content = await (await pdf.getPage(1)).getTextContent()
  return content.items.map((i: any) => i.str).join('|')
}

describe('decodePdfImage', () => {
  it('JPEG: ukuran asli foto fixture (1200x900)', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const [e] = listImages(doc)
    const img = await decodePdfImage(doc, e)
    expect([img!.width, img!.height]).toEqual([1200, 900])
  })

  it('Flate tanpa predictor (PNG dari pdf-lib): piksel sama dengan sumber', async () => {
    const doc = await load(await makePngPdf())
    const [e] = listImages(doc)
    expect(e.filter).toBe('FlateDecode')
    const img = (await decodePdfImage(doc, e))!
    const src = makePhoto(320, 320)
    // Bandingkan sekaligus (bukan expect per piksel, yang lambat sekali)
    let beda = 0
    for (let i = 0; i < src.data.length; i++) if (i % 4 !== 3 && img.data[i] !== src.data[i]) beda++
    expect(beda).toBe(0)
  })

  for (const [kind, comps] of [['png', 1], ['png', 3], ['tiff', 1], ['tiff', 3]] as const) it(`predictor ${kind}, ${comps} komponen: piksel persis sama`, async () => {
    const doc = await load(await makePredictorPdf(kind, comps))
    const [e] = listImages(doc)
    // Pastikan fixture memang memakai predictor
    expect(dictOf(doc, e).has(key('DecodeParms'))).toBe(true)
    const img = (await decodePdfImage(doc, e))!
    const src = makePhoto(37, 11)
    for (let p = 0; p < 37 * 11; p++) {
      for (let c = 0; c < 3; c++) expect(img.data[p * 4 + c]).toBe(src.data[p * 4 + (comps === 3 ? c : 0)])
    }
  })

  it('JPEG ber-EXIF Orientation=3: piksel tidak diputar (kiri tetap hitam)', async () => {
    const doc = await load(await makeExifJpegPdf())
    const [e] = listImages(doc)
    const img = (await decodePdfImage(doc, e))!
    expect(img.data[0]).toBeLessThan(40) // piksel kiri-atas
    expect(img.data[(63) * 4]).toBeGreaterThan(215) // piksel kanan-atas
  })

  it('stream Flate yang kelebihan data: null, tidak terpotong diam-diam', async () => {
    const doc = await load(await makePngPdf())
    const [e] = listImages(doc)
    const s = doc.context.lookup(e.ref) as any
    s.contents = zlibSync(new Uint8Array(320 * 320 * 3 + 50))
    expect(await decodePdfImage(doc, e)).toBeNull()
  })

  it('yang tidak bisa dibaca setia: null, tidak melempar', async () => {
    const doc = await load(await makePngPdf())
    const [e] = listImages(doc)
    expect(await decodePdfImage(doc, { ...e, bpc: 16 })).toBeNull()
    expect(await decodePdfImage(doc, { ...e, colorSpace: 'Indexed' })).toBeNull()
    expect(await decodePdfImage(doc, { ...e, filter: 'LZWDecode' })).toBeNull()
    expect(await decodePdfImage(doc, { ...e, width: 999 })).toBeNull()
  })
})

describe('replacePdfImage', () => {
  it('jpeg-color: lebih kecil, ukuran baru terbaca, teks sama', async () => {
    const bytes = await makeTextPdf({ withPhoto: true })
    const doc = await load(bytes)
    const [e] = listImages(doc)
    const img = (await decodePdfImage(doc, e))!
    const small = await resize(img, 480, 360)
    const n = await replacePdfImage(doc, e, { mode: 'jpeg-color', image: small, quality: 80 })
    expect(n).toBeLessThan(e.byteLength)
    const out = await savePdf(doc)
    expect(out.length).toBeLessThan(bytes.length)
    const [e2] = listImages(await load(out))
    expect([e2.width, e2.height, e2.filter, e2.colorSpace]).toEqual([480, 360, 'DCTDecode', 'DeviceRGB'])
    expect(await textOf(out)).toBe(await textOf(bytes))
  })

  it('jpeg-gray: DeviceGray dan JPEG 1 komponen', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const [e] = listImages(doc)
    await replacePdfImage(doc, e, { mode: 'jpeg-gray', image: await resize((await decodePdfImage(doc, e))!, 480, 360), quality: 50 })
    const [e2] = listImages(await load(await savePdf(doc)))
    expect(e2.colorSpace).toBe('DeviceGray')
    // Jumlah komponen di header SOF harus 1, sesuai /DeviceGray
    const jpeg = (doc.context.lookup(e.ref) as any).getContents() as Uint8Array
    const sof = jpeg.findIndex((b, i) => b === 0xff && (jpeg[i + 1] === 0xc0 || jpeg[i + 1] === 0xc2))
    expect(jpeg[sof + 9]).toBe(1)
  })

  it('SMask dipertahankan pada PNG transparan, DecodeParms dihapus', async () => {
    const doc = await load(await makePngPdf({ alpha: true }))
    const [e] = listImages(doc).filter((i) => i.hasSMask)
    const before = dictOf(doc, e).get(key('SMask'))
    expect(before).toBeDefined()
    const img = (await decodePdfImage(doc, e))!
    const n = await replacePdfImage(doc, e, { mode: 'jpeg-color', image: img, quality: 60 })
    expect(n).toBeLessThan(e.byteLength)
    const d = dictOf(doc, e)
    expect(d.get(key('SMask'))).toBe(before)
    expect(d.has(key('DecodeParms'))).toBe(false)
  })

  it('SMask ber-Matte: jpeg-gray ukuran sama tidak menulis apa pun', async () => {
    const doc = await load(await makePngPdf({ alpha: true }))
    const [e] = listImages(doc).filter((i) => i.hasSMask)
    const sm = dictOf(doc, e).lookup(key('SMask')) as PDFStream
    sm.dict.set(key('Matte'), doc.context.obj([0, 0, 0]))
    const before = doc.context.lookup(e.ref)
    const img = (await decodePdfImage(doc, e))!
    expect(await replacePdfImage(doc, e, { mode: 'jpeg-gray', image: img, quality: 60 })).toBe(e.byteLength)
    expect(doc.context.lookup(e.ref)).toBe(before)
  })

  it('bilevel: 1 bpc, lebar 13 (padding baris), kutub benar, bisa dirender', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const [e] = listImages(doc)
    // Lebar 13: baris dipadatkan ke 2 byte. Piksel hitam di x%3==0, selain itu putih.
    const w = 13
    const h = 400
    const data = new Uint8ClampedArray(w * h * 4).fill(255)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 3) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3)
    const n = await replacePdfImage(doc, e, { mode: 'bilevel', image: { data, width: w, height: h } })
    expect(n).toBeGreaterThan(0)
    const d = dictOf(doc, e)
    expect((d.lookup(key('BitsPerComponent')) as any).asNumber()).toBe(1)
    const out = await savePdf(doc)
    const doc2 = await load(out)
    const [e2] = listImages(doc2)
    expect([e2.bpc, e2.colorSpace, e2.width, e2.height]).toEqual([1, 'DeviceGray', w, h])
    const bits = unzlibSync((doc2.context.lookup(e2.ref) as any).getContents())
    expect(bits.length).toBe(2 * h)
    // Hitam (bit 0) di x = 0,3,6,9,12. Byte 1: x0-7 = 01101101; byte 2: x8-12 = 10110 + 3 bit padding 0
    expect([bits[0], bits[1]]).toEqual([0b01101101, 0b10110000])
    const page = await (await loadPdfjs(out)).getPage(1)
    const vp = page.getViewport({ scale: 1 })
    const canvas = createCanvas(vp.width, vp.height)
    await page.render({ canvasContext: canvas.getContext('2d') as any, viewport: vp, canvas: canvas as any }).promise
  })

  it('/Mask stream, /OC, /StructParent ikut terjaga dengan ref yang sama', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const [e] = listImages(doc)
    const smask = doc.context.register(doc.context.stream(new Uint8Array(4), { Type: 'XObject', Subtype: 'Image', Width: 2, Height: 2, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }))
    const mask = doc.context.register(doc.context.stream(new Uint8Array(8), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 1, ImageMask: true, BitsPerComponent: 1 }))
    const oc = doc.context.register(doc.context.obj({ Type: 'OCG', Name: 'Lapisan' }))
    const d = dictOf(doc, e)
    d.set(key('SMask'), smask)
    d.set(key('Mask'), mask)
    d.set(key('OC'), oc)
    d.set(key('Metadata'), doc.context.register(doc.context.stream('<xmp/>', { Type: 'Metadata', Subtype: 'XML' })))
    d.set(key('StructParent'), doc.context.obj(3))
    const small = await resize((await decodePdfImage(doc, e))!, 480, 360)
    expect(await replacePdfImage(doc, e, { mode: 'jpeg-color', image: small, quality: 70 })).toBeLessThan(e.byteLength)
    const d2 = dictOf(doc, e)
    expect(d2.get(key('Mask'))).toBe(mask)
    expect(d2.get(key('OC'))).toBe(oc)
    expect(d2.has(key('Metadata'))).toBe(false)
    expect(d2.has(key('SMask'))).toBe(true)
    expect((d2.lookup(key('StructParent')) as any).asNumber()).toBe(3)
  })

  it('tidak lebih kecil: tidak menulis apa pun, mengembalikan ukuran lama', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const [e] = listImages(doc)
    const big = makePhoto(1600, 1200)
    const n = await replacePdfImage(doc, e, { mode: 'jpeg-color', image: big, quality: 100 })
    expect(n).toBe(e.byteLength)
    const [e2] = listImages(doc)
    expect([e2.width, e2.byteLength]).toEqual([e.width, e.byteLength])
  })
})

describe('sisa metadata di byte file', () => {
  const MARKER = 'GPS-RAHASIA-123'
  const has = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes).includes(MARKER)

  async function withMarkers() {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const xmp = () => doc.context.register(doc.context.stream(`<xmp>${MARKER}</xmp>`, { Type: 'Metadata', Subtype: 'XML' }))
    const page = doc.getPage(0).node
    page.set(key('Metadata'), xmp())
    page.set(key('PieceInfo'), doc.context.register(doc.context.obj({ Data: MARKER })))
    const [e] = listImages(doc)
    dictOf(doc, e).set(key('Metadata'), xmp())
    expect(has(await doc.save({ useObjectStreams: false }))).toBe(true) // fixture memang berisi penanda
    return { doc, e }
  }

  it('strip: penanda hilang dari byte hasil', async () => {
    const { doc } = await withMarkers()
    stripPdfMetadata(doc)
    expect(has(await doc.save({ useObjectStreams: false }))).toBe(false)
  })

  it('replacePdfImage: XMP gambar lama tidak tertinggal di byte hasil', async () => {
    const { doc, e } = await withMarkers()
    const small = await resize((await decodePdfImage(doc, e))!, 480, 360)
    await replacePdfImage(doc, e, { mode: 'jpeg-color', image: small, quality: 70 })
    const bytes = new TextDecoder('latin1').decode(await doc.save({ useObjectStreams: false }))
    // Halaman belum di-strip, jadi penanda halaman (XMP + PieceInfo) masih ada; XMP gambar harus sudah hilang.
    expect(bytes.split(MARKER).length - 1).toBe(2) // XMP halaman + PieceInfo halaman
  })
})

describe('stripPdfMetadata', () => {
  it('kosongkan info dan hapus /Metadata katalog', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    doc.setAuthor('Budi')
    doc.setTitle('Rahasia')
    doc.catalog.set(key('Metadata'), doc.context.register(doc.context.stream('<x/>')))
    stripPdfMetadata(doc)
    const re = await load(await savePdf(doc))
    expect(re.getAuthor()).toBeUndefined()
    expect(re.getTitle()).toBeUndefined()
    expect(re.catalog.has(key('Metadata'))).toBe(false)
  })

  it('tanggal, kunci kustom, Metadata halaman/gambar, dan PieceInfo ikut hilang', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const xmp = () => doc.context.register(doc.context.stream('<xmp/>', { Type: 'Metadata', Subtype: 'XML' }))
    const info = doc.context.lookup(doc.context.trailerInfo.Info) as PDFDict
    info.set(key('CreationDate'), doc.context.obj('D:20200101000000Z'))
    info.set(key('LokasiKustom'), doc.context.obj('Jakarta'))
    const page = doc.getPage(0).node
    page.set(key('Metadata'), xmp())
    page.set(key('PieceInfo'), doc.context.obj({ Aplikasi: {} }))
    const [e] = listImages(doc)
    dictOf(doc, e).set(key('Metadata'), xmp())
    stripPdfMetadata(doc)
    // updateMetadata:false: kalau tidak, pdf-lib menulis Producer/tanggal sendiri saat memuat
    const re = await PDFDocument.load(await savePdf(doc), { updateMetadata: false })
    const rinfo = re.context.lookup(re.context.trailerInfo.Info)
    expect(rinfo === undefined || (rinfo as PDFDict).keys().length === 0).toBe(true)
    expect(re.getPage(0).node.has(key('Metadata'))).toBe(false)
    expect(re.getPage(0).node.has(key('PieceInfo'))).toBe(false)
    const [e2] = listImages(re)
    expect(dictOf(re, e2).has(key('Metadata'))).toBe(false)
  })
})

describe('dropUnreachable (lewat savePdf)', () => {
  const has = (bytes: Uint8Array, m: string) => new TextDecoder('latin1').decode(bytes).includes(m)

  it('objek yatim di file asli tidak ikut tertulis', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    doc.context.register(doc.context.stream('SISA-REVISI-LAMA', { Type: 'XObject' }))
    expect(has(await doc.save({ useObjectStreams: false }), 'SISA-REVISI-LAMA')).toBe(true)
    expect(has(await savePdf(doc), 'SISA-REVISI-LAMA')).toBe(false)
  })

  it('isi /PieceInfo langsung (dict inline) hilang setelah strip', async () => {
    const doc = await load(await makeTextPdf({ withPhoto: true }))
    const data = doc.context.register(doc.context.stream('DATA-PRIVAT-APP', { Type: 'XObject' }))
    const page = doc.getPage(0).node
    page.set(key('PieceInfo'), doc.context.obj({ App: { Private: data } }))
    stripPdfMetadata(doc)
    expect(has(await savePdf(doc), 'DATA-PRIVAT-APP')).toBe(false)
  })

  it('objek yang masih dirujuk tetap ada', async () => {
    const bytes = await makeTextPdf({ withPhoto: true })
    const out = await savePdf(await load(bytes))
    const re = await load(out)
    expect(re.getPageCount()).toBe((await load(bytes)).getPageCount())
    expect(listImages(re)).toHaveLength(1)
  })
})
