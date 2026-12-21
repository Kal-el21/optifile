// Fixture dibuat di sisi Node (Playwright), lalu dikirim ke halaman sebagai base64.
import '../tests/setup'
import { encodeImage } from '../src/engine/image/codec'
import { makePhoto } from '../tests/fixtures'

export { makeEncryptedPdf, makeScanPdf } from '../tests/fixtures'

export const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

export const photoJpeg = (w: number, h: number) => encodeImage(makePhoto(w, h), 'jpeg', 90)
