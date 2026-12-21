// Node tidak punya ImageData; pasang versi minimal agar kode mesin bisa dites.
if (!('ImageData' in globalThis)) {
  class ImageDataPolyfill {
    data: Uint8ClampedArray
    width: number
    height: number
    constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
      if (typeof data === 'number') {
        this.width = data
        this.height = width
        this.data = new Uint8ClampedArray(this.width * this.height * 4)
      } else {
        this.data = data
        this.width = width
        this.height = height ?? data.length / 4 / width
      }
    }
  }
  ;(globalThis as any).ImageData = ImageDataPolyfill
}

// Di Node, WASM jSquash tidak bisa di-fetch dari URL berkas; beri modul dari disk.
// Di browser, bundler yang mengurusnya (src/engine tidak berisi kode Node).
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { init as initJpegDec } from '@jsquash/jpeg/decode.js'
import { init as initJpegEnc } from '@jsquash/jpeg/encode.js'
import { init as initPngDec } from '@jsquash/png/decode.js'
import { init as initPngEnc } from '@jsquash/png/encode.js'
import { init as initWebpDec } from '@jsquash/webp/decode.js'
import { init as initWebpEnc } from '@jsquash/webp/encode.js'
import { init as initAvifDec } from '@jsquash/avif/decode.js'
import { init as initAvifEnc } from '@jsquash/avif/encode.js'
import { initResize } from '@jsquash/resize'

const require = createRequire(import.meta.url)
const wasm = (spec: string) => new WebAssembly.Module(readFileSync(require.resolve(spec)))

await Promise.all([
  initJpegDec(wasm('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm')),
  initJpegEnc(wasm('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')),
  initPngDec(wasm('@jsquash/png/codec/pkg/squoosh_png_bg.wasm') as any),
  initPngEnc(wasm('@jsquash/png/codec/pkg/squoosh_png_bg.wasm') as any),
  initWebpDec(wasm('@jsquash/webp/codec/dec/webp_dec.wasm')),
  initWebpEnc(wasm('@jsquash/webp/codec/enc/webp_enc_simd.wasm')), // Node 24 mendukung SIMD
  initAvifDec(wasm('@jsquash/avif/codec/dec/avif_dec.wasm')),
  initAvifEnc(wasm('@jsquash/avif/codec/enc/avif_enc.wasm')),
  initResize(wasm('@jsquash/resize/lib/resize/pkg/squoosh_resize_bg.wasm') as any),
])

// zxing-wasm: di Node beri biner WASM dari disk (di browser lihat src/engine/codes.ts).
import { prepareZXingModule } from 'zxing-wasm/reader'

await prepareZXingModule({
  overrides: { wasmBinary: readFileSync(require.resolve('zxing-wasm/reader/zxing_reader.wasm')).buffer as ArrayBuffer },
  fireImmediately: true,
})
