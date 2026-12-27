/// <reference lib="webworker" />
import { compressImage, convertImage } from '../engine/image/compress'
import { compressPdf } from '../engine/pdf/compress'
import { inspectPdf } from '../engine/pdf/inspect'
import { arrangePages, imagesToPdf, mergePdfs, pdfPageCount, pdfToImages, splitPages } from '../engine/pdf/tools'
import { sniff } from '../engine/sniff'
import { EngineError, failureKind } from '../engine/types'
import { zipFiles } from '../engine/zip'
import { transferables, type Request, type Response } from './protocol'

// Argumen datang dari UI sendiri (bukan dari luar), jadi diteruskan apa adanya.
function run(op: Request['op'], a: any[]): unknown {
  switch (op) {
    case 'sniff': return sniff(a[0])
    case 'inspectPdf': return inspectPdf(a[0])
    case 'compressPdf': return compressPdf(a[0], a[1])
    case 'compressImage': return compressImage(a[0], a[1])
    case 'convertImage': return convertImage(a[0], a[1], a[2])
    case 'mergePdfs': return mergePdfs(a[0])
    case 'arrangePages': return arrangePages(a[0], a[1])
    case 'splitPages': return splitPages(a[0])
    case 'imagesToPdf': return imagesToPdf(a[0], a[1])
    case 'pdfToImages': return pdfToImages(a[0], a[1])
    // JPEG per halaman untuk thumbnail dan pratinjau (satu halaman per giliran di dalam pdfToImages)
    case 'renderPages': return pdfToImages(a[0], { pages: a[1], format: 'jpeg', dpi: a[2] })
    case 'pdfPageCount': return pdfPageCount(a[0])
    case 'zip': return zipFiles(a[0])
  }
}

self.onmessage = async (e: MessageEvent<Request>) => {
  const { id, op, args } = e.data
  let res: Response
  try {
    res = { id, ok: true, value: await run(op, args) }
  } catch (err) {
    res = err instanceof EngineError
      ? { id, ok: false, code: err.code, message: err.message }
      : { id, ok: false, code: failureKind(err) ?? 'internal', message: err instanceof Error ? err.message : String(err) }
  }
  try {
    self.postMessage(res, { transfer: res.ok ? transferables(res.value) : [] })
    return
  } catch {
    // Mis. buffer yang tidak bisa dipindahkan (memori WASM): coba sekali lagi dengan disalin
  }
  try {
    self.postMessage(res)
  } catch (err) {
    // Nilai yang tidak bisa disalin: jangan biarkan janji di UI menggantung.
    self.postMessage({ id, ok: false, code: 'internal', message: err instanceof Error ? err.message : String(err) } satisfies Response)
  }
}
