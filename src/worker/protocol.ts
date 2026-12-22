import type { EngineErrorCode } from '../engine/types'

export type Op =
  | 'sniff'
  | 'inspectPdf'
  | 'compressPdf'
  | 'compressImage'
  | 'convertImage'
  | 'mergePdfs'
  | 'arrangePages'
  | 'splitPages'
  | 'imagesToPdf'
  | 'pdfToImages'
  | 'renderPages'
  | 'pdfPageCount'
  | 'zip'

export type Request = { id: number; op: Op; args: unknown[] }

export type Response =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; code: EngineErrorCode | 'internal'; message?: string }

// Semua buffer Uint8Array di dalam nilai (bertingkat lewat array/objek) untuk dikirim sebagai transferable.
// Buffer yang sama tidak boleh muncul dua kali di daftar transfer.
export function transferables(value: unknown, out = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (value instanceof Uint8Array) {
    if (value.buffer instanceof ArrayBuffer) out.add(value.buffer)
  } else if (Array.isArray(value)) {
    for (const v of value) transferables(v, out)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) transferables(v, out)
  }
  return [...out]
}
