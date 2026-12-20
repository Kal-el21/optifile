import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { RawImage } from '../types'
import { loadAnnotationMode } from './pdfjs'

// Render satu halaman (indeks dari 0) ke piksel, latar putih.
// Canvas dibuat lewat canvas factory dokumen (OffscreenCanvas di Worker, @napi-rs/canvas di Node), lalu dilepas.
export async function renderPage(pdf: PDFDocumentProxy, pageIndex: number, dpi: number): Promise<RawImage> {
  const page = await pdf.getPage(pageIndex + 1)
  const factory = (pdf as any).canvasFactory
  let cc: { canvas: any; context: any } | undefined
  try {
    const viewport = page.getViewport({ scale: dpi / 72 })
    const width = Math.max(1, Math.ceil(viewport.width))
    const height = Math.max(1, Math.ceil(viewport.height))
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
