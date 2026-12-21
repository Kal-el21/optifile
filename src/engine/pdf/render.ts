import type { PDFDocumentProxy } from 'pdfjs-dist'
import { MAX_RENDER_PIXELS } from '../config'
import type { RawImage } from '../types'
import { loadAnnotationMode } from './pdfjs'

// Render satu halaman (indeks dari 0) ke piksel, latar putih.
// Canvas dibuat lewat canvas factory dokumen (OffscreenCanvas di Worker, @napi-rs/canvas di Node), lalu dilepas.
// Halaman sangat besar dibatasi MAX_RENDER_PIXELS: hasilnya di bawah dpi yang diminta (juga untuk rasterize dan pdfToImages).
export async function renderPage(pdf: PDFDocumentProxy, pageIndex: number, dpi: number): Promise<RawImage> {
  const page = await pdf.getPage(pageIndex + 1)
  const factory = (pdf as any).canvasFactory
  let cc: { canvas: any; context: any } | undefined
  try {
    const base = page.getViewport({ scale: 1 })
    const cap = Math.sqrt(MAX_RENDER_PIXELS / (base.width * base.height))
    const viewport = page.getViewport({ scale: Math.min(dpi / 72, cap) })
    // Saat dibatasi, dibulatkan ke bawah supaya tidak melewati batas karena pembulatan.
    const round = cap < dpi / 72 ? Math.floor : Math.ceil
    const width = Math.max(1, round(viewport.width))
    const height = Math.max(1, round(viewport.height))
    cc = factory.create(width, height)
    await page.render({
      canvasContext: cc!.context,
      canvas: cc!.canvas,
      viewport,
      background: 'rgb(255,255,255)',
      annotationMode: await loadAnnotationMode(),
    }).promise
    const { data } = cc!.context.getImageData(0, 0, width, height)
    return { data, width, height }
  } finally {
    if (cc) factory.destroy(cc)
    page.cleanup()
  }
}
