import { describe, expect, it } from 'vitest'
import { PDFDocument } from '@cantoo/pdf-lib'
import { inspectPdf } from '../../../src/engine/pdf/inspect'
import { EngineError } from '../../../src/engine/types'
import { makeEncryptedPdf, makePdfA, makeScanPdf, makeSignedPdf, makeTextPdf } from '../../fixtures'

async function rejectCode(p: Promise<unknown>) {
  const e = await p.then(() => null, (err) => err)
  expect(e).toBeInstanceOf(EngineError)
  return (e as EngineError).code
}

describe('inspectPdf', () => {
  it('PDF teks: halaman teks, tidak bertanda tangan, bukan PDF/A', async () => {
    const info = await inspectPdf(await makeTextPdf())
    expect(info).toMatchObject({ pageCount: 1, pages: ['text'], hasText: [true], signed: false, pdfa: false })
  })

  it('PDF teks dengan foto besar tetap halaman teks', async () => {
    expect((await inspectPdf(await makeTextPdf({ withPhoto: true }))).pages).toEqual(['text'])
  })

  it('PDF scan: tiap halaman scan, tanpa teks', async () => {
    const info = await inspectPdf(await makeScanPdf({ pages: 2 }))
    expect(info.pages).toEqual(['scan', 'scan'])
    expect(info.hasText).toEqual([false, false])
  })

  it('scan dengan OCR tak terlihat tetap scan, tapi hasText true', async () => {
    const info = await inspectPdf(await makeScanPdf({ pages: 1, ocr: true }))
    expect(info.pages).toEqual(['scan'])
    expect(info.hasText).toEqual([true])
  })

  it('PDF campuran: teks lalu scan', async () => {
    const out = await PDFDocument.create()
    for (const bytes of [await makeTextPdf(), await makeScanPdf({ pages: 1 })]) {
      const src = await PDFDocument.load(bytes)
      const [p] = await out.copyPages(src, [0])
      out.addPage(p)
    }
    expect((await inspectPdf(await out.save())).pages).toEqual(['text', 'scan'])
  })

  it('PDF bertanda tangan terdeteksi lewat /ByteRange maupun field /Sig', async () => {
    expect((await inspectPdf(await makeSignedPdf())).signed).toBe(true)
    expect((await inspectPdf(await makeSignedPdf({ objectStreams: true }))).signed).toBe(true)
  })

  it('PDF/A terdeteksi', async () => {
    expect((await inspectPdf(await makePdfA())).pdfa).toBe(true)
  })

  it('PDF terenkripsi ditolak dengan kode encrypted', async () => {
    expect(await rejectCode(inspectPdf(await makeEncryptedPdf()))).toBe('encrypted')
  })

  it('byte tidak dirusak: input pemanggil tetap utuh', async () => {
    const bytes = await makeTextPdf()
    await inspectPdf(bytes)
    expect(bytes.byteLength).toBeGreaterThan(0)
  })

  it('PDF terpotong setengah dan bukan-PDF ditolak dengan kode corrupt', async () => {
    const bytes = await makeScanPdf({ pages: 2 })
    expect(await rejectCode(inspectPdf(bytes.slice(0, bytes.length >> 1)))).toBe('corrupt')
    expect(await rejectCode(inspectPdf(new TextEncoder().encode('bukan pdf')))).toBe('corrupt')
  })
})
