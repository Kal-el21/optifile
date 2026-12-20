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
    for (let i = 0; i < src.data.length; i++) if (i % 4 !== 3) expect(img.data[i]).toBe(src.data[i])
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
    const mask = doc.context.register(doc.context.stream(new Uint8Array(8), { Type: 'XObject', Subtype: 'Image', Width: 8, Height: 1, ImageMask: true, BitsPerComponent: 1 }))
    const oc = doc.context.register(doc.context.obj({ Type: 'OCG', Name: 'Lapisan' }))
    const d = dictOf(doc, e)
    d.set(key('Mask'), mask)
    d.set(key('OC'), oc)
    d.set(key('StructParent'), doc.context.obj(3))
    const small = await resize((await decodePdfImage(doc, e))!, 480, 360)
    expect(await replacePdfImage(doc, e, { mode: 'jpeg-color', image: small, quality: 70 })).toBeLessThan(e.byteLength)
    const d2 = dictOf(doc, e)
    expect(d2.get(key('Mask'))).toBe(mask)
    expect(d2.get(key('OC'))).toBe(oc)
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
})
