import type { PDFDocumentProxy } from 'pdfjs-dist'
import { readCodes, sameCodes } from '../codes'
import { loadPdfjs } from './pdfjs'
import { renderPage } from './render'

// texts: teks ternormalkan per halaman di textPages (dihitung sekali dari file asli)
export type VerifyExpect = {
  pageCount: number
  textPages: number[]
  codes: Map<number, string[]>
  texts: Map<number, string>
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'open' | 'page-count' | 'render' | 'text' | 'codes'; page?: number }

const CODE_DPI = 150

export async function pageText(pdf: PDFDocumentProxy, index: number): Promise<string> {
  const page = await pdf.getPage(index + 1)
  try {
    const content = await page.getTextContent()
    const joined = content.items.map((it) => ('str' in it ? it.str : '')).join(' ')
    return joined.replace(/\s+/g, ' ').trim()
  } finally {
    page.cleanup()
  }
}

// Halaman tanpa kode cukup dipastikan content stream-nya terbaca, tanpa rasterisasi
async function parsePage(pdf: PDFDocumentProxy, index: number): Promise<void> {
  const page = await pdf.getPage(index + 1)
  try {
    await page.getOperatorList()
  } finally {
    page.cleanup()
  }
}

// Catatan: kalau fungsi ini gagal, berarti file tidak diproses. Jangan pernah menggantinya dengan expect kosong.
export async function collectExpectations(original: Uint8Array, opts: { textPages: number[] }): Promise<VerifyExpect> {
  const pdf = await loadPdfjs(original)
  try {
    const texts = new Map<number, string>()
    const textPages = opts.textPages.filter((p) => Number.isInteger(p) && p >= 0 && p < pdf.numPages)
    for (const p of textPages) texts.set(p, await pageText(pdf, p))
    const codes = new Map<number, string[]>()
    for (let p = 0; p < pdf.numPages; p++) {
      const found = await readCodes(await renderPage(pdf, p, CODE_DPI))
      if (found.length) codes.set(p, found)
    }
    return { pageCount: pdf.numPages, textPages, codes, texts }
  } finally {
    await pdf.loadingTask.destroy()
  }
}

export async function verifyPdf(result: Uint8Array, expect: VerifyExpect): Promise<VerifyResult> {
  let pdf: PDFDocumentProxy
  try {
    pdf = await loadPdfjs(result)
  } catch {
    return { ok: false, reason: 'open' }
  }
  try {
    if (pdf.numPages !== expect.pageCount) return { ok: false, reason: 'page-count' }
    for (const p of expect.textPages) {
      let text: string
      try {
        text = await pageText(pdf, p)
      } catch {
        return { ok: false, reason: 'text', page: p }
      }
      if (text !== expect.texts.get(p)) return { ok: false, reason: 'text', page: p }
    }
    // Semua halaman harus bisa dibaca; render (piksel) hanya untuk halaman yang punya kode asli
    for (let p = 0; p < pdf.numPages; p++) {
      const want = expect.codes.get(p)
      let img
      try {
        if (want) img = await renderPage(pdf, p, CODE_DPI)
        else await parsePage(pdf, p)
      } catch {
        return { ok: false, reason: 'render', page: p }
      }
      if (!want || !img) continue
      // Gagal membaca kode (mis. modul tak termuat) tidak boleh dianggap lolos
      const got = await readCodes(img).catch(() => null)
      if (!got || !sameCodes(got, want)) return { ok: false, reason: 'codes', page: p }
    }
    return { ok: true }
  } finally {
    await pdf.loadingTask.destroy()
  }
}
