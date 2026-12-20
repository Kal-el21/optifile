import { readBarcodes, setZXingModuleOverrides } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'
import type { RawImage } from './types'

// Di browser/worker, WASM diambil dari asal sendiri (bukan CDN bawaan zxing-wasm).
// Di Node (tes), tests/setup.ts yang menyiapkannya.
if (typeof window !== 'undefined' || 'WorkerGlobalScope' in globalThis) {
  setZXingModuleOverrides({ locateFile: (name, prefix) => (name.endsWith('.wasm') ? wasmUrl : prefix + name) })
}

const FORMATS = ['QRCode', 'Code128', 'Code39', 'EAN13', 'EAN8', 'UPCA', 'DataMatrix', 'PDF417', 'Aztec'] as const

// tryHarder/tryRotate/tryInvert/tryDownscale dipasang eksplisit demi keandalan, bukan kecepatan.
export async function readCodes(img: RawImage): Promise<string[]> {
  const results = await readBarcodes(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), {
    formats: [...FORMATS],
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
    maxNumberOfSymbols: 255,
  })
  return [...new Set(results.filter((r) => r.isValid).map((r) => r.text))].sort()
}

export function sameCodes(a: string[], b: string[]): boolean {
  const sa = new Set(a)
  const sb = new Set(b)
  return sa.size === sb.size && [...sa].every((x) => sb.has(x))
}
