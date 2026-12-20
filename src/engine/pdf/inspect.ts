import { PDFDict, PDFDocument, PDFName, PDFSignature } from '@cantoo/pdf-lib'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { SCAN_IMAGE_COVERAGE } from '../config'
import { EngineError } from '../types'
import { loadOps, loadPdfjs } from './pdfjs'

export type PageKind = 'text' | 'scan'
export type PdfInfo = { pageCount: number; signed: boolean; pdfa: boolean; pages: PageKind[]; hasText: boolean[] }

type Matrix = [number, number, number, number, number, number]

// Hasil kali a lalu b (urutan konvensi PDF: m x CTM)
function mul(m: Matrix, c: Matrix): Matrix {
  return [
    m[0] * c[0] + m[1] * c[2], m[0] * c[1] + m[1] * c[3],
    m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3],
    m[4] * c[0] + m[5] * c[2] + c[4], m[4] * c[1] + m[5] * c[3] + c[5],
  ]
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

async function analyzePage(page: PDFPageProxy, OPS: Awaited<ReturnType<typeof loadOps>>): Promise<{ kind: PageKind; hasText: boolean }> {
  const [x0, y0, x1, y1] = page.view
  const pageArea = Math.abs((x1 - x0) * (y1 - y0))
  const { fnArray, argsArray } = await page.getOperatorList()

  let ctm = IDENTITY
  let mode = 0
  const stack: { ctm: Matrix; mode: number }[] = []
  let visibleText = false
  let bigImage = false

  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i]
    switch (fnArray[i]) {
      case OPS.save:
        stack.push({ ctm, mode })
        break
      case OPS.restore: {
        const s = stack.pop()
        if (s) ({ ctm, mode } = s)
        break
      }
      case OPS.transform:
        ctm = mul(args as Matrix, ctm)
        break
      case OPS.paintFormXObjectBegin:
        stack.push({ ctm, mode })
        if (args?.[0]) ctm = mul(args[0] as Matrix, ctm)
        break
      case OPS.paintFormXObjectEnd: {
        const s = stack.pop()
        if (s) ({ ctm, mode } = s)
        break
      }
      case OPS.setTextRenderingMode:
        mode = args[0]
        break
      case OPS.showText:
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        if (mode !== 3) visibleText = true
        break
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject: {
        // Luas gambar di halaman = |det| bagian 2x2 CTM (kotak satuan 1x1)
        const area = Math.abs(ctm[0] * ctm[3] - ctm[1] * ctm[2])
        if (pageArea > 0 && area / pageArea >= SCAN_IMAGE_COVERAGE) bigImage = true
        break
      }
    }
  }

  const content = await page.getTextContent()
  const hasText = content.items.some((it) => 'str' in it && it.str.trim() !== '')
  page.cleanup()
  // Ragu = anggap teks (tidak dirasterisasi)
  return { kind: !visibleText && bigImage ? 'scan' : 'text', hasText }
}

function hasBytes(bytes: Uint8Array, text: string): boolean {
  const n = text.length
  const first = text.charCodeAt(0)
  for (let i = bytes.indexOf(first); i !== -1 && i <= bytes.length - n; i = bytes.indexOf(first, i + 1)) {
    let j = 1
    while (j < n && bytes[i + j] === text.charCodeAt(j)) j++
    if (j === n) return true
  }
  return false
}

function inheritedV(dict: PDFDict): boolean {
  for (let d: PDFDict | undefined = dict, depth = 0; d && depth < 32; depth++) {
    if (d.has(PDFName.of('V'))) return true
    d = d.lookupMaybe(PDFName.of('Parent'), PDFDict) as PDFDict | undefined
  }
  return false
}

async function detectSigned(bytes: Uint8Array): Promise<boolean> {
  if (hasBytes(bytes, '/ByteRange')) return true
  // Field tanda tangan tanpa /ByteRange mentah: biasanya tersimpan di object stream
  if (!hasBytes(bytes, '/AcroForm') && !hasBytes(bytes, '/ObjStm')) return false
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    return doc.getForm().getFields().some((f) => f instanceof PDFSignature && inheritedV(f.acroField.dict))
  } catch {
    return false
  }
}

async function detectPdfA(pdf: PDFDocumentProxy): Promise<boolean> {
  try {
    const { metadata } = await pdf.getMetadata()
    return String(metadata?.getRaw() ?? '').includes('pdfaid:part')
  } catch {
    return false
  }
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInfo> {
  const OPS = await loadOps()
  const pdf = await loadPdfjs(bytes)
  try {
    const pages: PageKind[] = []
    const hasText: boolean[] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const r = await analyzePage(await pdf.getPage(n), OPS)
      pages.push(r.kind)
      hasText.push(r.hasText)
    }
    return { pageCount: pdf.numPages, signed: await detectSigned(bytes), pdfa: await detectPdfA(pdf), pages, hasText }
  } catch (e) {
    if (e instanceof EngineError) throw e
    throw new EngineError('corrupt', e instanceof Error ? e.message : undefined)
  } finally {
    await pdf.loadingTask.destroy()
  }
}
