import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EngineError } from '../types'

// Pabrik canvas untuk Worker (tanpa DOM): semua canvas sementara pdf.js dibuat dari OffscreenCanvas.
class OffscreenCanvasFactory {
  create(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error('Invalid canvas size')
    const canvas = new OffscreenCanvas(width, height)
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) }
  }
  reset({ canvas }: { canvas: OffscreenCanvas }, width: number, height: number) {
    canvas.width = width
    canvas.height = height
  }
  destroy(c: { canvas: OffscreenCanvas | null; context: unknown }) {
    if (c.canvas) c.canvas.width = c.canvas.height = 0
    c.canvas = null
    c.context = null
  }
  getNoAlphaContext(canvas: OffscreenCanvas) {
    return canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  }
}

// Pengganti DOMFilterFactory (butuh document) untuk Worker: tanpa filter SVG, semua metode tidak berbuat apa-apa.
// Nama metode mengikuti BaseFilterFactory pdfjs-dist 6.5.
class NoopFilterFactory {
  addFilter() { return 'none' }
  addHCMFilter() { return 'none' }
  addAlphaFilter() { return 'none' }
  addLuminosityFilter() { return 'none' }
  addKnockoutFilter() { return 'none' }
  addHighlightHCMFilter() { return 'none' }
  addSelectionHCMFilter() { return 'none' }
  addSelectionFilter() { return 'none' }
  createSelectionStyle() { return null }
  destroy() {}
}

// Satu-satunya titik import pdf.js. Di browser, worker-nya harus dari origin sendiri (tanpa CDN).
export async function loadPdfjs(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await import('pdfjs-dist')
  const isNode = typeof process !== 'undefined' && !!process.versions?.node
  if (!isNode && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default
  }
  // Salinan: pdf.js bisa memindahkan (detach) buffer yang diberikan
  // disableFontFace: Worker tidak punya document.fonts. Dengan OffscreenCanvas, canvas sementara tidak butuh DOM.
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    verbosity: 0,
    disableFontFace: true,
    ...(typeof OffscreenCanvas !== 'undefined' ? { CanvasFactory: OffscreenCanvasFactory } : {}),
    ...(typeof document === 'undefined' && typeof OffscreenCanvas !== 'undefined' ? { FilterFactory: NoopFilterFactory } : {}),
  })
  try {
    return await task.promise
  } catch (e) {
    await task.destroy().catch(() => {}) // lepas worker kalau gagal dibuka
    if (e instanceof pdfjs.PasswordException) throw new EngineError('encrypted')
    throw new EngineError('corrupt', e instanceof Error ? e.message : undefined)
  }
}

// Kode operator pdf.js (diambil dari titik import yang sama)
export async function loadOps() {
  return (await import('pdfjs-dist')).OPS
}

// Mode anotasi yang menggambar isian formulir dan tampilan widget ke canvas
export async function loadAnnotationMode() {
  return (await import('pdfjs-dist')).AnnotationMode.ENABLE
}
