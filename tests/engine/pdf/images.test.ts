import { describe, expect, it } from 'vitest'
import { PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from '@cantoo/pdf-lib'
import { imageDisplaySizes, listImages, prefilterImage } from '../../../src/engine/pdf/images'
import { encodeImage } from '../../../src/engine/image/codec'
import {
  makeContentPdf,
  makeFormImagePdf,
  makePhoto,
  makeQrImage,
  makeRawImagePdf,
  makeSharedImagePdf,
  makeTextPdf,
} from '../../fixtures'

const load = (b: Uint8Array) => PDFDocument.load(b)

describe('listImages', () => {
  it('foto di halaman teks: satu entry dengan ukuran tampil', async () => {
    const [e, ...rest] = listImages(await load(await makeTextPdf({ withPhoto: true })))
    expect(rest).toHaveLength(0)
    expect(e.filter).toBe('DCTDecode')
    expect(e.colorSpace).toBe('DeviceRGB')
    expect(e.bpc).toBe(8)
    expect(e.pages).toEqual([0])
    expect(e.maxDisplayPt!.width).toBeCloseTo(400, 0)
    expect(e.maxDisplayPt!.height).toBeCloseTo(300, 0)
    expect(prefilterImage(e)).toBeNull()
  })

  it('gambar yang sama di dua halaman: ambil ukuran tampil terbesar', async () => {
    const [e] = listImages(await load(await makeSharedImagePdf([400, 100])))
    expect(e.pages).toEqual([0, 1])
    expect(e.maxDisplayPt!.width).toBeCloseTo(400, 0)
    expect(e.maxDisplayPt!.height).toBeCloseTo(300, 0)
  })

  it('gambar di Form XObject dengan /Matrix: ukuran tampil ikut berskala', async () => {
    const doc = await load(await makeFormImagePdf([2, 0, 0, 2, 0, 0]))
    const [e] = listImages(doc)
    expect(e.pages).toEqual([0])
    expect(e.maxDisplayPt!.width).toBeCloseTo(200, 0)
    expect(e.maxDisplayPt!.height).toBeCloseTo(100, 0)
    expect([...imageDisplaySizes(doc).values()]).toHaveLength(1)
  })

  it('"Do" di dalam string literal bukan operator (escape dan kurung bersarang)', async () => {
    for (const str of ['(x \\) /Im0 Do y)', '(a (b) /Im0 Do c)']) {
      const [e] = listImages(await load(await makeContentPdf(`q 50 0 0 50 0 0 cm ${str} Tj Q`)))
      expect(e.maxDisplayPt).toBeNull()
    }
  })

  it('string di dalam dict inline tidak menghasilkan operator palsu', async () => {
    const doc = await load(
      await makeContentPdf('q 2 0 0 2 0 0 cm /Span <</ActualText (a>Q)>> BDC 100 0 0 100 0 0 cm /Im0 Do EMC Q'),
    )
    expect(listImages(doc)[0].maxDisplayPt!.width).toBeCloseTo(200, 0)
    const fake = await load(await makeContentPdf('/Span <</ActualText (a>/Im0 Do)>> BDC EMC'))
    expect(listImages(fake)[0].maxDisplayPt).toBeNull()
  })

  it('gambar diputar 90 derajat: lebar dan tinggi tetap benar', async () => {
    const [e] = listImages(await load(await makeContentPdf('q 0 300 -400 0 400 0 cm /Im0 Do Q')))
    expect(e.maxDisplayPt!.width).toBeCloseTo(300, 0)
    expect(e.maxDisplayPt!.height).toBeCloseTo(400, 0)
  })

  it('Form yang memanggil dirinya sendiri tidak membuat ukuran hilang', async () => {
    const doc = await load(await makeFormImagePdf([1, 0, 0, 1, 0, 0]))
    const img = listImages(doc)[0].ref
    const ref = doc.context.nextRef()
    doc.context.assign(
      ref,
      doc.context.flateStream('q 100 0 0 50 0 0 cm /Im0 Do Q /Fm0 Do', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 600, 800],
        Resources: { XObject: { Im0: img, Fm0: ref } },
      }),
    )
    doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).set(PDFName.of('Fm0'), ref)
    expect(listImages(doc)[0].maxDisplayPt!.width).toBeCloseTo(100, 0)
  })

  it('Form bersarang dalam (DAG) pada halaman rusak: cepat dan gambar tetap null', async () => {
    const doc = await load(await makeContentPdf('q 100 0 0 100 0 0 cm /Im0 Do Q'))
    const img = listImages(doc)[0].ref
    const ctx = doc.context
    const mk = (xobj: Record<string, PDFRef>, content: string) =>
      ctx.register(ctx.flateStream(content, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Resources: { XObject: xobj } }))
    let child = mk({ Im0: img }, '/Im0 Do')
    for (let i = 0; i < 30; i++) child = mk({ A: child, B: child }, '/A Do /B Do')
    const page = doc.addPage([600, 800])
    page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(new Uint8Array([1, 2, 3]), { Filter: 'FlateDecode' })))
    page.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { F0: child } }))
    const t = Date.now()
    const [e] = listImages(doc)
    expect(Date.now() - t).toBeLessThan(1000)
    expect(e.maxDisplayPt).toBeNull()
  })

  it('/Resources diwarisi dari node Pages induk', async () => {
    const doc = await load(await makeContentPdf('q 80 0 0 80 0 0 cm /Im0 Do Q'))
    const node = doc.getPage(0).node
    node.Parent()!.set(PDFName.of('Resources'), node.get(PDFName.of('Resources'))!)
    node.delete(PDFName.of('Resources'))
    expect(listImages(doc)[0].maxDisplayPt!.width).toBeCloseTo(80, 0)
  })
  it('content stream rusak tidak melempar; ukuran tampil tidak diketahui', async () => {
    const doc = await load(await makeFormImagePdf([1, 0, 0, 1, 0, 0]))
    const bad = doc.context.register(doc.context.stream(new Uint8Array([1, 2, 3, 4]), { Filter: 'FlateDecode' }))
    doc.getPage(0).node.set(PDFName.of('Contents'), bad)
    expect(() => listImages(doc)).not.toThrow()
    expect(listImages(doc)[0].maxDisplayPt).toBeNull()
  })
})

describe('ukuran tampil tidak diketahui', () => {
  it('satu halaman rusak membuat ukuran gambar itu null, bukan maksimum sebagian', async () => {
    const doc = await load(await makeSharedImagePdf([100, 400]))
    const bad = doc.context.register(doc.context.stream(new Uint8Array([1, 2, 3, 4]), { Filter: 'FlateDecode' }))
    doc.getPage(1).node.set(PDFName.of('Contents'), bad)
    expect(listImages(doc)[0].maxDisplayPt).toBeNull()
  })
})

describe('prefilterImage', () => {
  it('gambar SMask milik gambar lain: mask, walau tanpa /Decode', async () => {
    const photo = makePhoto(400, 400)
    for (let i = 3; i < photo.data.length; i += 4) photo.data[i] = 128
    const doc = await PDFDocument.create()
    const png = await doc.embedPng(await encodeImage(photo, 'png'))
    doc.addPage([600, 800]).drawImage(png, { x: 0, y: 0, width: 200, height: 200 })
    const re = await load(await doc.save())
    for (const [, o] of re.context.enumerateIndirectObjects()) {
      if (o instanceof PDFStream) o.dict.delete(PDFName.of('Decode'))
    }
    const entries = listImages(re)
    const smask = entries.find((e) => e.colorSpace === 'DeviceGray')!
    expect(smask.hasDecode).toBe(false)
    expect(prefilterImage(smask)).toBe('mask')
    expect(prefilterImage(entries.find((e) => e.colorSpace !== 'DeviceGray')!)).toBeNull()
  })

  it('QR kecil: small', async () => {
    const doc = await PDFDocument.create()
    const jpg = await doc.embedJpg(await encodeImage(makeQrImage('x', 200), 'jpeg', 90))
    doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 100, height: 100 })
    expect(prefilterImage(listImages(await load(await doc.save()))[0])).toBe('small')
  })

  it('1-bit: bilevel', async () => {
    const [e] = listImages(await load(await makeRawImagePdf('bilevel')))
    expect(e.bpc).toBe(1)
    expect(prefilterImage(e)).toBe('bilevel')
  })

  it('DeviceCMYK: unsupported-colorspace', async () => {
    const [e] = listImages(await load(await makeRawImagePdf('cmyk')))
    expect(e.filter).toBe('FlateDecode')
    expect(prefilterImage(e)).toBe('unsupported-colorspace')
  })
})
