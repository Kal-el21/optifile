import { PDFBool, PDFDict, PDFNumber, PDFDocument, PDFName, PDFString, StandardFonts } from '@cantoo/pdf-lib'
import { unzlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { decodeImage, encodeImage } from '../../../src/engine/image/codec'
import { loadPdfjs } from '../../../src/engine/pdf/pdfjs'
import { arrangePages, imagesToPdf, mergePdfs, pdfPageCount, pdfToImages, splitPages } from '../../../src/engine/pdf/tools'
import { sniff } from '../../../src/engine/sniff'
import { listImages } from '../../../src/engine/pdf/images'
import { jpegWithOrientation, makeEncryptedPdf, makePhoto, makeTextPages, makeTextPdf, makePdfWithExifJpeg } from '../../fixtures'

async function textOf(bytes: Uint8Array, page: number): Promise<string> {
  const pdf = await loadPdfjs(bytes)
  try {
    const c = await (await pdf.getPage(page + 1)).getTextContent()
    return c.items.map((i: any) => i.str).join(' ')
  } finally {
    await pdf.loadingTask.destroy()
  }
}
const load = (b: Uint8Array) => PDFDocument.load(b, { updateMetadata: false })

describe('mergePdfs', () => {
  it('1 + 2 halaman → 3 halaman, urutan teks sesuai, tanpa Author/Producer', async () => {
    const a = await PDFDocument.load(await makeTextPdf(), { updateMetadata: false })
    a.setAuthor('Budi')
    a.setProducer('Alat X')
    const out = await mergePdfs([await a.save(), await makeTextPages(2, 'Dua')])
    const d = await load(out)
    expect(d.getPageCount()).toBe(3)
    expect(d.getAuthor()).toBeUndefined()
    expect(d.getProducer()).toBeUndefined()
    expect(await textOf(out, 0)).toContain('Curriculum')
    expect(await textOf(out, 1)).toContain('Dua halaman 1')
    expect(await textOf(out, 2)).toContain('Dua halaman 2')
  })
  it('input berpassword → EngineError encrypted', async () => {
    await expect(mergePdfs([await makeEncryptedPdf()])).rejects.toMatchObject({ code: 'encrypted' })
  })
  it('input rusak → EngineError corrupt', async () => {
    await expect(mergePdfs([new Uint8Array([1, 2, 3])])).rejects.toMatchObject({ code: 'corrupt' })
  })
})

describe('arrangePages', () => {
  it('urutan + rotasi ditambah ke rotasi lama; halaman tak terdaftar dibuang', async () => {
    const src = await PDFDocument.load(await makeTextPages(3, 'T'), { updateMetadata: false })
    src.getPage(2).setRotation({ type: 'degrees' as any, angle: 90 })
    const out = await arrangePages(await src.save(), { order: [2, 0], rotate: { 2: 90 } })
    const d = await load(out)
    expect(d.getPageCount()).toBe(2)
    expect(d.getPage(0).getRotation().angle).toBe(180)
    expect(d.getPage(1).getRotation().angle).toBe(0)
    expect(await textOf(out, 0)).toContain('T halaman 3')
    expect(await textOf(out, 1)).toContain('T halaman 1')
  })
  it('indeks di luar rentang → unsupported', async () => {
    await expect(arrangePages(await makeTextPages(1, 'T'), { order: [5] })).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('splitPages', () => {
  it('3 halaman → 3 file satu halaman', async () => {
    const parts = await splitPages(await makeTextPages(3, 'S'))
    expect(parts.length).toBe(3)
    for (let i = 0; i < 3; i++) {
      expect((await load(parts[i])).getPageCount()).toBe(1)
      expect(await textOf(parts[i], 0)).toContain(`S halaman ${i + 1}`)
    }
  })
})

describe('imagesToPdf', () => {
  const landscape = async () => encodeImage(makePhoto(400, 300), 'jpeg', 80)
  const portrait = async () => encodeImage(makePhoto(300, 400), 'jpeg', 80)
  it('A4: orientasi otomatis per gambar', async () => {
    const d = await load(await imagesToPdf([await landscape(), await portrait()], { paper: 'A4' }))
    expect(d.getPage(0).getWidth()).toBeCloseTo(841.89, 1)
    expect(d.getPage(1).getWidth()).toBeCloseTo(595.28, 1)
  })
  it('F4 portrait tingginya 935,43', async () => {
    const d = await load(await imagesToPdf([await portrait()], { paper: 'F4' }))
    expect(Math.abs(d.getPage(0).getHeight() - 935.43)).toBeLessThan(0.5)
  })
  it('JPEG EXIF orientation 6 → halaman portrait', async () => {
    const d = await load(await imagesToPdf([jpegWithOrientation(makePhoto(400, 300), 6)], { paper: 'A4' }))
    expect(d.getPage(0).getHeight()).toBeGreaterThan(d.getPage(0).getWidth())
  })
  it('tanpa Producer/Creator', async () => {
    const d = await load(await imagesToPdf([await portrait()], { paper: 'fit' }))
    expect(d.getProducer()).toBeUndefined()
    expect(d.getCreator()).toBeUndefined()
  })
})

describe('pdfToImages', () => {
  it('png 72 dpi → lebar ≈ lebar halaman; pages memilih halaman', async () => {
    const pdf = await makeTextPages(2, 'P')
    const all = await pdfToImages(pdf, { format: 'png', dpi: 72 })
    expect(all.length).toBe(2)
    expect(sniff(all[0])).toBe('png')
    expect((await decodeImage(all[0])).width).toBe(600)
    const one = await pdfToImages(pdf, { format: 'jpeg', pages: [1] })
    expect(one.length).toBe(1)
    expect(sniff(one[0])).toBe('jpeg')
  })
})

// ---- Putaran perbaikan 1 ----
const SECRET = 'RAHASIA NIK 1234'
const hex = (s: string) => Array.from(s, (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
// Stream di-deflate dan teks ditulis hex: semua stream di-inflate dulu, lalu cari bentuk polos maupun hex.
const leaks = (b: Uint8Array) => {
  const raw = Buffer.from(b).toString('latin1')
  let all = raw
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index! + m[0].length
    const end = raw.indexOf('endstream', start)
    try { all += Buffer.from(unzlibSync(b.subarray(start, end))).toString('latin1') } catch { /* bukan flate */ }
  }
  const t = all.toLowerCase()
  return t.includes(SECRET.toLowerCase()) || t.includes(hex(SECRET))
}
const pageDicts = async (b: Uint8Array) => {
  const d = await load(b)
  let n = 0
  for (const [, o] of d.context.enumerateIndirectObjects()) if ((o as any).get?.(PDFName.of('Type')) === PDFName.of('Page')) n++
  return n
}

async function linkPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map(() => doc.addPage([600, 800]))
  pages[0].drawText('Halaman satu', { x: 50, y: 700, size: 20, font })
  pages[2].drawText(SECRET, { x: 50, y: 700, size: 20, font })
  const link = doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100],
    Dest: [pages[2].ref, PDFName.of('Fit')],
  }))
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([link]))
  return doc.save({ useObjectStreams: false })
}

// Anotasi di halaman 1 merujuk anotasi halaman 3 (berisi komentar rahasia) lewat kunci rujukan anotasi.
async function annotRefPdf(key: 'IRT' | 'Popup' | 'Parent' | 'Rujukan'): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map(() => doc.addPage([600, 800]))
  pages[0].drawText('Halaman satu', { x: 50, y: 700, size: 20, font })
  const ctx = doc.context
  const secretAnnot = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Contents: PDFString.of(SECRET) }))
  pages[2].node.set(PDFName.of('Annots'), ctx.obj([secretAnnot]))
  const kept = ctx.register(ctx.obj({ Type: 'Annot', Subtype: key === 'Popup' ? 'Text' : 'Popup', Rect: [0, 0, 10, 10], [key]: secretAnnot }))
  pages[0].node.set(PDFName.of('Annots'), ctx.obj([kept]))
  return doc.save({ useObjectStreams: false })
}

async function sharedFieldPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = [1, 2, 3].map(() => doc.addPage([600, 800]))
  pages[0].drawText('Halaman satu', { x: 50, y: 700, size: 20, font })
  pages[2].drawText(SECRET, { x: 50, y: 700, size: 20, font })
  const f = doc.getForm().createTextField('nama')
  f.setText('Isian Budi')
  f.addToPage(pages[0], { x: 50, y: 500, width: 200, height: 30 })
  f.addToPage(pages[2], { x: 50, y: 500, width: 200, height: 30 })
  return doc.save({ useObjectStreams: false })
}

describe('halaman yang dibuang tidak boleh tersisa di file', () => {
  it('tautan /Dest ke halaman yang dibuang: arrange dan split', async () => {
    const src = await linkPdf()
    expect(leaks(src)).toBe(true) // pastikan pencarian memang bisa menemukan penanda
    const a = await arrangePages(src, { order: [0] })
    expect(leaks(a)).toBe(false)
    expect(await pageDicts(a)).toBe(1)
    const parts = await splitPages(src)
    expect(leaks(parts[0])).toBe(false)
    expect(await pageDicts(parts[0])).toBe(1)
  })
  it('komentar anotasi halaman yang dibuang lewat /IRT, /Popup, /Parent', async () => {
    for (const key of ['IRT', 'Popup', 'Parent'] as const) {
      const src = await annotRefPdf(key)
      expect(leaks(src)).toBe(true)
      const a = await arrangePages(src, { order: [0] })
      expect([key, leaks(a)]).toEqual([key, false])
      expect([key, leaks((await splitPages(src))[0])]).toEqual([key, false])
    }
  })
  it('anotasi halaman yang dibuang lewat kunci tak dikenal: jaring pengaman menolak hasilnya', async () => {
    await expect(arrangePages(await annotRefPdf('Rujukan'), { order: [0] })).rejects.toMatchObject({ code: 'verify-failed' })
  })
  it('field formulir yang dipakai bersama halaman yang dibuang', async () => {
    const src = await sharedFieldPdf()
    expect(leaks(src)).toBe(true)
    const a = await arrangePages(src, { order: [0] })
    expect(leaks(a)).toBe(false)
    expect(await pageDicts(a)).toBe(1)
    expect(leaks((await splitPages(src))[0])).toBe(false)
  })
})

describe('isian formulir', () => {
  it('diratakan: nilai tetap terlihat setelah merge', async () => {
    const out = await mergePdfs([await sharedFieldPdf()])
    expect(await textOf(out, 0)).toContain('Isian Budi')
    expect((await load(out)).getForm().getFields().length).toBe(0)
  })
})

describe('masukan kosong dan batas', () => {
  it('merge/images kosong → unsupported', async () => {
    await expect(mergePdfs([])).rejects.toMatchObject({ code: 'unsupported' })
    await expect(imagesToPdf([], { paper: 'A4' })).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('arrange tanpa halaman / di luar rentang → unsupported', async () => {
    await expect(arrangePages(await makeTextPages(1, 'T'), { order: [] })).rejects.toMatchObject({ code: 'unsupported' })
    await expect(arrangePages(await makeTextPages(1, 'T'), { order: [5] })).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('margin tidak valid → unsupported', async () => {
    const img = await encodeImage(makePhoto(400, 300), 'jpeg', 80)
    await expect(imagesToPdf([img], { paper: 'A4', marginPt: -1 })).rejects.toMatchObject({ code: 'unsupported' })
    await expect(imagesToPdf([img], { paper: 'A4', marginPt: 500 })).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('imagesToPdf fit', () => {
  it('sisi panjang dibatasi 841,89 pt dengan rasio tetap', async () => {
    const d = await load(await imagesToPdf([await encodeImage(makePhoto(4000, 3000), 'jpeg', 60)], { paper: 'fit' }))
    expect(Math.abs(d.getPage(0).getWidth() - 841.89)).toBeLessThan(0.5)
    expect(Math.abs(d.getPage(0).getHeight() - 631.42)).toBeLessThan(0.5)
  })
  it('gambar kecil tidak diperbesar', async () => {
    const d = await load(await imagesToPdf([await encodeImage(makePhoto(200, 100), 'jpeg', 80)], { paper: 'fit' }))
    expect(d.getPage(0).getWidth()).toBeCloseTo(200, 1)
  })
})

describe('metadata tingkat halaman pada sumber', () => {
  it('/Metadata di halaman sumber tidak ikut ke hasil merge', async () => {
    const src = await PDFDocument.load(await makeTextPages(1, 'M'), { updateMetadata: false })
    const xmp = src.context.register(src.context.stream('XMPRAHASIA'))
    src.getPage(0).node.set(PDFName.of('Metadata'), xmp)
    const out = await mergePdfs([await src.save({ useObjectStreams: false })])
    expect(Buffer.from(out).toString('latin1')).not.toContain('XMPRAHASIA')
  })
})

describe('putaran perbaikan 2', () => {
  it('gambar halaman yang dibuang tidak tersisa saat /Resources dibagi', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const jpg1 = await doc.embedJpg(await encodeImage(makePhoto(40, 40), 'jpeg', 80))
    const jpg2 = await doc.embedJpg(await encodeImage(makePhoto(61, 61), 'jpeg', 80))
    const p1 = doc.addPage([600, 800])
    const p2 = doc.addPage([600, 800])
    p1.drawImage(jpg1, { x: 0, y: 0, width: 40, height: 40 })
    p2.drawImage(jpg2, { x: 0, y: 0, width: 61, height: 61 })
    // Satu dict Resources dipakai bersama dan memuat kedua gambar
    const xo = doc.context.obj({})
    for (const [k, v] of [...(p1.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict) as PDFDict).entries(), ...(p2.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict) as PDFDict).entries()]) (xo as PDFDict).set(k, v)
    const res = doc.context.obj({ XObject: xo })
    p1.node.set(PDFName.of('Resources'), res)
    p2.node.set(PDFName.of('Resources'), res)
    const src = await doc.save({ useObjectStreams: false })
    const widthOf61 = (b: Uint8Array) => /\/Width 61\b/.test(Buffer.from(b).toString('latin1'))
    expect(widthOf61(src)).toBe(true)
    expect(widthOf61(await arrangePages(src, { order: [0] }))).toBe(false)
    expect(widthOf61((await splitPages(src))[0])).toBe(false)
    expect(widthOf61((await splitPages(src))[1])).toBe(true)
  })

  it('NeedAppearances: nilai /V dipakai, bukan /AP usang', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const form = doc.getForm()
    const f = form.createTextField('nama')
    f.setText('Budi')
    f.addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 300, height: 30 })
    f.acroField.dict.set(PDFName.of('V'), PDFString.of('Budi Santoso Baru'))
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    const src = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
    const out = await mergePdfs([src])
    expect(await textOf(out, 0)).toContain('Budi Santoso Baru')
  })

  it('jaring pengaman sendiri: /A URI dengan /Next GoTo ke halaman dibuang → verify-failed', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const pages = [1, 2].map(() => doc.addPage([600, 800]))
    pages[1].drawText(SECRET, { x: 50, y: 700, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) })
    const link = doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100],
      A: { S: 'URI', URI: PDFString.of('http://x'), Next: { S: 'GoTo', D: [pages[1].ref, PDFName.of('Fit')] } },
    }))
    pages[0].node.set(PDFName.of('Annots'), doc.context.obj([link]))
    await expect(arrangePages(await doc.save({ useObjectStreams: false }), { order: [0] })).rejects.toMatchObject({ code: 'verify-failed' })
  })

  it('/B (beads) dan /AA anotasi ke halaman dibuang ikut diputus', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const pages = [1, 2].map(() => doc.addPage([600, 800]))
    pages[1].drawText(SECRET, { x: 50, y: 700, size: 20, font: await doc.embedFont(StandardFonts.Helvetica) })
    const link = doc.context.register(doc.context.obj({
      Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100],
      AA: { E: { S: 'GoTo', D: [pages[1].ref, PDFName.of('Fit')] } },
    }))
    pages[0].node.set(PDFName.of('Annots'), doc.context.obj([link]))
    pages[0].node.set(PDFName.of('B'), doc.context.obj([pages[1].ref]))
    const out = await arrangePages(await doc.save({ useObjectStreams: false }), { order: [0] })
    expect(leaks(out)).toBe(false)
  })
})

async function formFixture(shared: boolean) {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const im1 = await doc.embedJpg(await encodeImage(makePhoto(50, 50), 'jpeg', 80))
  const im2 = await doc.embedJpg(await encodeImage(makePhoto(61, 61), 'jpeg', 80))
  const xo = doc.context.obj({ Im1: im1.ref, Im2: im2.ref }) as PDFDict
  const res = doc.context.obj({ XObject: xo }) as PDFDict
  const dict: Record<string, any> = { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] }
  if (shared) dict.Resources = res
  const form = doc.context.register(doc.context.stream('/Im1 Do', dict))
  xo.set(PDFName.of('Fm1'), form)
  const mk = (content: string) => {
    const page = doc.addPage([600, 800])
    page.node.set(PDFName.of('Resources'), res)
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  }
  mk('q 100 0 0 100 0 0 cm /Fm1 Do Q')
  mk('q 61 0 0 61 0 0 cm /Im2 Do Q')
  return doc.save({ useObjectStreams: false })
}
const has = (b: Uint8Array, w: number) => new RegExp('/Width ' + w + '\\b').test(Buffer.from(b).toString('latin1'))

describe('putaran perbaikan 3', () => {
  it('Form tanpa /Resources memakai milik halaman: gambarnya tetap ada', async () => {
    const out = await arrangePages(await formFixture(false), { order: [0] })
    expect(has(out, 50)).toBe(true)
    expect(has(out, 61)).toBe(false)
    expect(listImages(await load(out)).map((e) => e.width)).toEqual([50])
    expect((await pdfToImages(out, { format: 'png', dpi: 72 })).length).toBe(1)
  })
  it('Form yang /Resources-nya dict bersama: gambar halaman lain hilang, miliknya tetap', async () => {
    const out = await arrangePages(await formFixture(true), { order: [0] })
    expect(has(out, 50)).toBe(true)
    expect(has(out, 61)).toBe(false)
    const parts = await splitPages(await formFixture(true))
    expect(has(parts[1], 61)).toBe(true)
    expect(has(parts[1], 50)).toBe(false)
  })

  async function fieldPdf(value: string) {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const form = doc.getForm()
    const f = form.createTextField('nama')
    f.addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 300, height: 30 })
    f.acroField.dict.set(PDFName.of('V'), PDFString.of(value))
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    return doc.save({ useObjectStreams: false, updateFieldAppearances: false })
  }
  it.each(['名前 Budi', 'محمد', 'Çağrı'])('nilai isian %s di luar WinAnsi → unsupported', async (v) => {
    // PDFString.of hanya aman untuk Latin-1; nilai Unicode ditulis sebagai UTF-16 lewat hex
    const doc = await PDFDocument.create({ updateMetadata: false })
    const form = doc.getForm()
    const f = form.createTextField('nama')
    f.addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 300, height: 30 })
    f.setText(v)
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    const src = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })
    await expect(mergePdfs([src])).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('nilai Latin-1 (Öztürk) tetap diterima', async () => {
    const out = await mergePdfs([await fieldPdf('Öztürk')])
    expect(await textOf(out, 0)).toContain('Öztürk')
  })
  async function noApField(value: string) {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const form = doc.getForm()
    const f = form.createTextField('nama')
    f.addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 300, height: 30 })
    f.setText(value)
    for (const w of f.acroField.getWidgets()) w.dict.delete(PDFName.of('AP'))
    return doc.save({ useObjectStreams: false, updateFieldAppearances: false })
  }
  it('field tanpa /AP dan tanpa NeedAppearances berisi 名前 Budi → unsupported', async () => {
    await expect(mergePdfs([await noApField('名前 Budi')])).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('field Latin tanpa /AP tetap jalan dan nilainya tampil', async () => {
    expect(await textOf(await mergePdfs([await noApField('Budi Santoso')]), 0)).toContain('Budi Santoso')
  })
  it('option list dengan opsi tak terpilih محمد → unsupported', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const form = doc.getForm()
    const f = form.createOptionList('daftar')
    f.addToPage(doc.addPage([600, 800]), { x: 50, y: 500, width: 300, height: 60 })
    f.setOptions(['Budi', 'محمد'])
    f.select('Budi')
    form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
    await expect(mergePdfs([await doc.save({ useObjectStreams: false, updateFieldAppearances: false })])).rejects.toMatchObject({ code: 'unsupported' })
  })
  it('arrange membuang halaman, Form halaman yang dipertahankan tak bisa dibaca → unsupported', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const im = await doc.embedJpg(await encodeImage(makePhoto(61, 61), 'jpeg', 80))
    const fm = doc.context.register(doc.context.stream('bukan flate', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Filter: 'FlateDecode' }))
    const res = doc.context.obj({ XObject: { Fm1: fm, Im2: im.ref } })
    for (const c of ['/Fm1 Do', 'q 61 0 0 61 0 0 cm /Im2 Do Q']) {
      const page = doc.addPage([600, 800])
      page.node.set(PDFName.of('Resources'), res)
      page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(c)))
    }
    const src = await doc.save({ useObjectStreams: false })
    await expect(arrangePages(src, { order: [0] })).rejects.toMatchObject({ code: 'unsupported' })
    // Tanpa halaman yang dibuang, halaman dibiarkan utuh seperti sebelumnya.
    expect((await load(await arrangePages(src, { order: [1, 0] }))).getPageCount()).toBe(2)
  })
  it('AcroForm rusak (Fields [123]) → unsupported', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    doc.addPage([600, 800])
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.obj({ Fields: [PDFNumber.of(123)] }))
    await expect(mergePdfs([await doc.save({ useObjectStreams: false })])).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('gambar lewat Pattern/ExtGState pada /Resources bersama', () => {
  // Dua halaman berbagi satu /Resources. Halaman 2 menggambar foto 61x61 lewat tiling pattern,
  // soft mask ExtGState, atau (aman) shading pattern tanpa gambar.
  async function sharedPdf(kind: 'pattern' | 'smask' | 'shading') {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const ctx = doc.context
    const im = await doc.embedJpg(await encodeImage(makePhoto(61, 61), 'jpeg', 80))
    const draw = 'q 61 0 0 61 0 0 cm /Im Do Q'
    const res =
      kind === 'pattern'
        ? ctx.obj({ Pattern: { P1: ctx.register(ctx.stream(draw, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 61, 61], XStep: 61, YStep: 61, Resources: { XObject: { Im: im.ref } } })) } })
        : kind === 'smask'
          ? ctx.obj({ ExtGState: { GS1: ctx.obj({ Type: 'ExtGState', SMask: { Type: 'Mask', S: 'Luminosity', G: ctx.register(ctx.stream(draw, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { XObject: { Im: im.ref } } })) } }) } })
          : ctx.obj({ Pattern: { P1: ctx.obj({ PatternType: 2, Shading: { ShadingType: 2, ColorSpace: 'DeviceRGB', Coords: [0, 0, 100, 0], Function: { FunctionType: 2, Domain: [0, 1], C0: [1, 0, 0], C1: [0, 0, 1], N: 1 } } }) } })
    const use = kind === 'smask' ? 'q /GS1 gs 0 0 100 100 re f Q' : 'q /Pattern cs /P1 scn 0 0 100 100 re f Q'
    for (const c of ['q 0 0 1 rg 0 0 50 50 re f Q', use]) {
      const page = doc.addPage([600, 800])
      page.node.set(PDFName.of('Resources'), res)
      page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(c)))
    }
    return doc.save({ useObjectStreams: false })
  }

  it.each(['pattern', 'smask'] as const)('%s: arrange/split yang membuang halaman → unsupported', async (kind) => {
    const src = await sharedPdf(kind)
    await expect(arrangePages(src, { order: [0] })).rejects.toMatchObject({ code: 'unsupported' })
    await expect(splitPages(src)).rejects.toMatchObject({ code: 'unsupported' })
  })

  it.each(['pattern', 'smask'] as const)('%s: merge dan arrange tanpa membuang halaman tetap jalan', async (kind) => {
    const src = await sharedPdf(kind)
    expect((await load(await arrangePages(src, { order: [1, 0] }))).getPageCount()).toBe(2)
    expect((await load(await mergePdfs([src, src]))).getPageCount()).toBe(4)
  })

  it('shading pattern (tanpa gambar) tidak menghalangi arrange yang membuang halaman', async () => {
    expect((await load(await arrangePages(await sharedPdf('shading'), { order: [0] }))).getPageCount()).toBe(1)
  })
})

describe('Form yang dipakai di beberapa konteks resource', () => {
  // /G: Form tanpa /Resources yang menggambar /Im1. /F: Form dengan /Resources sendiri (berisi /G dan /Im1)
  // yang menggambar /G. Halaman 1 menggambar keduanya; halaman 2 (dibuang) berbagi /Resources halaman 1.
  async function nestedPdf(content: string) {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const ctx = doc.context
    const im1 = await doc.embedJpg(await encodeImage(makePhoto(50, 50), 'jpeg', 80))
    const im2 = await doc.embedJpg(await encodeImage(makePhoto(61, 61), 'jpeg', 80))
    const g = ctx.register(ctx.stream('q 50 0 0 50 0 0 cm /Im1 Do Q', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100] }))
    const f = ctx.register(ctx.stream('/G Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: { XObject: { G: g, Im1: im1.ref } } }))
    const res = ctx.obj({ XObject: { G: g, F: f, Im1: im1.ref, Im2: im2.ref } })
    for (const c of [content, 'q 61 0 0 61 0 0 cm /Im2 Do Q']) {
      const page = doc.addPage([600, 800])
      page.node.set(PDFName.of('Resources'), res)
      page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(c)))
    }
    return doc.save({ useObjectStreams: false })
  }
  const xobjNames = (d: PDFDict | undefined) => d?.lookupMaybe(PDFName.of('XObject'), PDFDict)?.keys().map((k) => k.decodeText()).sort()

  it.each(['/F Do /G Do', '/G Do /F Do'])('%s: /Im1 tetap ada di halaman dan di /F', async (content) => {
    const out = await load(await arrangePages(await nestedPdf(content), { order: [0] }))
    const pageRes = out.getPage(0).node.Resources()!
    expect(xobjNames(pageRes)).toEqual(['F', 'G', 'Im1'])
    const f = pageRes.lookup(PDFName.of('XObject'), PDFDict).lookup(PDFName.of('F')) as any
    expect(xobjNames(f.dict.lookup(PDFName.of('Resources'), PDFDict))).toEqual(['G', 'Im1'])
  })

  it('Exif/GPS dibuang juga kalau /Filter berbentuk array [/DCTDecode]', async () => {
    const src = await makePdfWithExifJpeg(200, true)
    expect(Buffer.from(src).toString('latin1')).toContain('GPSLatitude')
    expect(Buffer.from(await mergePdfs([src])).toString('latin1')).not.toContain('GPSLatitude')
  })

  it('Exif/GPS di dalam gambar JPEG ikut dibuang dari hasil gabung, gambar tetap terbaca', async () => {
    const src = await makePdfWithExifJpeg(200)
    expect(Buffer.from(src).toString('latin1')).toContain('GPSLatitude')
    const out = await mergePdfs([src, src])
    expect(Buffer.from(out).toString('latin1')).not.toContain('GPSLatitude')
    const pdf = await loadPdfjs(out)
    try {
      expect(pdf.numPages).toBe(2)
    } finally {
      await pdf.loadingTask.destroy()
    }
  })
})

describe('pdfPageCount', () => {
  it('menghitung halaman, menolak PDF terkunci dan rusak', async () => {
    expect(await pdfPageCount(await makeTextPages(3, 'H'))).toBe(3)
    await expect(pdfPageCount(await makeEncryptedPdf())).rejects.toMatchObject({ code: 'encrypted' })
    await expect(pdfPageCount(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({ code: 'corrupt' })
  })
})
