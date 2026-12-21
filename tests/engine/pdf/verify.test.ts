import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib'
import { describe, expect, it, vi } from 'vitest'
import * as codes from '../../../src/engine/codes'
import { loadPdfjs } from '../../../src/engine/pdf/pdfjs'
import { renderPage } from '../../../src/engine/pdf/render'
import { collectExpectations, verifyPdf } from '../../../src/engine/pdf/verify'
import { encodeImage } from '../../../src/engine/image/codec'
import { MAX_RENDER_PIXELS } from '../../../src/engine/config'
import { makePhoto, makePngPdf, makeQrImage, makeScanPdf, makeTextPdf } from '../../fixtures'

async function textPdf(lines: string[], pages = 1): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < pages; i++) {
    const page = doc.addPage([600, 800])
    lines.forEach((l, k) => page.drawText(l, { x: 50, y: 700 - k * 30, size: 14, font }))
  }
  return doc.save()
}

describe('verifyPdf', () => {
  it('PDF identik lolos', async () => {
    const pdf = await makeTextPdf()
    const exp = await collectExpectations(pdf, { textPages: [0] })
    expect(await verifyPdf(pdf, exp)).toEqual({ ok: true })
  })

  it('jumlah halaman berubah', async () => {
    const orig = await textPdf(['halo dunia'], 2)
    const exp = await collectExpectations(orig, { textPages: [0, 1] })
    expect(await verifyPdf(await textPdf(['halo dunia'], 1), exp)).toEqual({ ok: false, reason: 'page-count' })
  })

  it('teks berubah', async () => {
    const exp = await collectExpectations(await textPdf(['halo dunia']), { textPages: [0] })
    expect(await verifyPdf(await textPdf(['halo bumi']), exp)).toEqual({ ok: false, reason: 'text', page: 0 })
  })

  it('spasi ganda sama dengan spasi tunggal', async () => {
    const exp = await collectExpectations(await textPdf(['halo   dunia']), { textPages: [0] })
    expect(await verifyPdf(await textPdf(['halo dunia']), exp)).toEqual({ ok: true })
  })

  it('kode QR hilang', async () => {
    const orig = await makeScanPdf({ pages: 1, qr: 'ABC' })
    const exp = await collectExpectations(orig, { textPages: [] })
    expect(exp.codes.get(0)).toEqual(['ABC'])
    expect(await verifyPdf(orig, exp)).toEqual({ ok: true })
    const doc = await PDFDocument.create()
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(600, 800), 'jpeg', 80))
    doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
    expect(await verifyPdf(await doc.save(), exp)).toEqual({ ok: false, reason: 'codes', page: 0 })
  })

  it('byte sampah gagal dibuka', async () => {
    const exp = await collectExpectations(await textPdf(['a']), { textPages: [0] })
    expect(await verifyPdf(new Uint8Array([1, 2, 3, 4]), exp)).toEqual({ ok: false, reason: 'open' })
  })
})

describe('jalur khusus', () => {
  it('readCodes yang gagal bukan ok', async () => {
    const orig = await makeScanPdf({ pages: 1, qr: 'ABC' })
    const exp = await collectExpectations(orig, { textPages: [] })
    const spy = vi.spyOn(codes, 'readCodes').mockRejectedValue(new Error('zxing gagal'))
    try {
      expect(await verifyPdf(orig, exp)).toEqual({ ok: false, reason: 'codes', page: 0 })
    } finally {
      spy.mockRestore()
    }
  })

  it('halaman yang gagal terurai -> render', async () => {
    const orig = await textPdf(['a'], 2)
    const exp = await collectExpectations(orig, { textPages: [] })
    const probe = await loadPdfjs(orig)
    const proto = Object.getPrototypeOf(await probe.getPage(1))
    await probe.loadingTask.destroy()
    const spy = vi.spyOn(proto, 'getOperatorList').mockImplementation(async function (this: any) {
      if (this.pageNumber === 2) throw new Error('rusak')
      return { fnArray: [], argsArray: [], lastChunk: true } as any
    })
    try {
      expect(await verifyPdf(orig, exp)).toEqual({ ok: false, reason: 'render', page: 1 })
    } finally {
      spy.mockRestore()
    }
  })

  it('textPages di luar rentang dibuang', async () => {
    const exp = await collectExpectations(await textPdf(['a']), { textPages: [0, 5, -1, 0.5] })
    expect(exp.textPages).toEqual([0])
  })

  it('render lewat OffscreenCanvas (jalur Worker)', async () => {
    const { createCanvas } = await import('@napi-rs/canvas')
    let dibuat = 0
    class Fake {
      constructor(w: number, h: number) {
        dibuat++
        return createCanvas(w, h) as any
      }
    }
    vi.stubGlobal('OffscreenCanvas', Fake)
    try {
      const pdf = await loadPdfjs(await makeTextPdf())
      try {
        const img = await renderPage(pdf, 0, 72)
        expect(img.width).toBe(600)
        expect(img.data.some((v) => v !== 255)).toBe(true) // ada teks tergambar
        expect(dibuat).toBeGreaterThan(0) // canvas benar-benar dari OffscreenCanvas
      } finally {
        await pdf.loadingTask.destroy()
      }
      // Gambar ber-SMask (PNG transparan) tidak boleh melempar; pdf.js harus memakai filter factory tanpa DOM
      const pdf2 = await loadPdfjs(await makePngPdf({ alpha: true }))
      try {
        expect((pdf2 as any).filterFactory.constructor.name).toBe('NoopFilterFactory')
        expect((await renderPage(pdf2, 0, 72)).width).toBe(600)
      } finally {
        await pdf.loadingTask.destroy()
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('batas piksel render', () => {
  it('halaman A0 dirender di bawah MAX_RENDER_PIXELS; kode tetap terbaca dan verifikasi lolos', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([2384, 3370])
    const png = await doc.embedPng(await encodeImage(makeQrImage('A0-PETA-123', 400), 'png'))
    page.drawImage(png, { x: 400, y: 1000, width: 1500, height: 1500 })
    const pdf = await doc.save()
    const p = await loadPdfjs(pdf)
    try {
      const img = await renderPage(p, 0, 150)
      expect(img.width * img.height).toBeLessThanOrEqual(MAX_RENDER_PIXELS)
      // Rasio halaman tetap
      expect(img.width / img.height).toBeCloseTo(2384 / 3370, 2)
    } finally {
      await p.loadingTask.destroy()
    }
    const expect0 = await collectExpectations(pdf, { textPages: [] })
    expect(expect0.codes.get(0)).toEqual(['A0-PETA-123'])
    expect(await verifyPdf(pdf, expect0)).toEqual({ ok: true })
  }, 60_000)
})
