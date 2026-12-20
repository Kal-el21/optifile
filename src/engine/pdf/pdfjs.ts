import type { PDFDocumentProxy } from 'pdfjs-dist'
import { EngineError } from '../types'

// Satu-satunya titik import pdf.js. Di browser, worker-nya harus dari origin sendiri (tanpa CDN).
export async function loadPdfjs(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  const pdfjs = await import('pdfjs-dist')
  const isNode = typeof process !== 'undefined' && !!process.versions?.node
  if (!isNode && !pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default
  }
  // Salinan: pdf.js bisa memindahkan (detach) buffer yang diberikan
  const task = pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 })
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
