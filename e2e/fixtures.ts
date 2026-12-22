// Fixture dibuat di sisi Node (Playwright), lalu dikirim ke halaman sebagai base64.
import '../tests/setup'
import { encodeImage } from '../src/engine/image/codec'
import { jpegWithOrientation, makePhoto } from '../tests/fixtures'

export { makeEncryptedPdf, makeScanPdf, makeSignedPdf, makeTextPdf } from '../tests/fixtures'

export const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')

export const photoJpeg = (w: number, h: number) => encodeImage(makePhoto(w, h), 'jpeg', 90)

// PNG dengan separuh kiri transparan
export const alphaPng = (w: number, h: number) => {
  const img = makePhoto(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w / 2; x++) img.data[(y * w + x) * 4 + 3] = 0
  return encodeImage(img, 'png')
}

export const orientedJpeg = (w: number, h: number, o: number) => jpegWithOrientation(makePhoto(w, h), o)

// Profil ICC v4 Display P3 minimal (matriks + kurva sRGB), ditulis byte demi byte.
// Primer sudah diadaptasi ke D50 (nilai sama dengan profil Display P3 Apple).
function displayP3Icc(): Uint8Array {
  const s15 = (v: number) => Math.round(v * 65536)
  const xyz = (x: number, y: number, z: number) => [0x58595a20, 0, s15(x), s15(y), s15(z)] // 'XYZ '
  // Kurva parametrik tipe 3 = kurva sRGB
  const para = () => [0x70617261, 0, 0x00030000, s15(2.4), s15(1 / 1.055), s15(0.055 / 1.055), s15(1 / 12.92), s15(0.04045)]
  const mluc = (text: string) => {
    const words = [0x6d6c7563, 0, 1, 12, 0x656e5553, text.length * 2, 28] // 'mluc', 1 rekaman en-US
    const bytes = [...text].flatMap((c) => [0, c.charCodeAt(0)])
    while (bytes.length % 4) bytes.push(0)
    for (let i = 0; i < bytes.length; i += 4) words.push(((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0)
    return words
  }
  const tags: [string, number[]][] = [
    ['desc', mluc('Display P3 uji')],
    ['cprt', mluc('CC0')],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.515121, 0.241196, -0.001053)],
    ['gXYZ', xyz(0.291977, 0.692245, 0.041885)],
    ['bXYZ', xyz(0.157104, 0.066574, 0.784073)],
    ['rTRC', para()],
    ['gTRC', para()],
    ['bTRC', para()],
  ]
  const tagTable = 4 + tags.length * 12
  let offset = 128 + tagTable
  const table: number[] = [tags.length]
  const data: number[] = []
  for (const [sig, words] of tags) {
    table.push(sig.split('').reduce((n, c) => (n << 8) | c.charCodeAt(0), 0) >>> 0, offset, words.length * 4)
    data.push(...words)
    offset += words.length * 4
  }
  const out = new Uint8Array(offset)
  const dv = new DataView(out.buffer)
  const tag4 = (at: number, s: string) => out.set([...s].map((c) => c.charCodeAt(0)), at)
  dv.setUint32(0, offset)
  dv.setUint32(8, 0x04300000) // versi 4.3
  tag4(12, 'mntr'), tag4(16, 'RGB '), tag4(20, 'XYZ '), tag4(36, 'acsp')
  dv.setUint16(24, 2026), dv.setUint16(26, 12), dv.setUint16(28, 21)
  dv.setInt32(68, s15(0.9642)), dv.setInt32(72, s15(1)), dv.setInt32(76, s15(0.8249)) // iluminan PCS D50
  ;[...table, ...data].forEach((w, i) => dv.setUint32(128 + i * 4, w >>> 0))
  return out
}

// JPEG 64x64 berprofil Display P3, warnanya merah sRGB murni yang ditulis dalam koordinat P3 (234, 51, 35).
// Kalau profil diabaikan, hasilnya pucat (merah 234, hijau 51); kalau dikonversi, kembali ke sekitar (255, 0, 0).
export async function p3PatchJpeg(): Promise<Uint8Array> {
  const w = 64, h = 64
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < data.length; i += 4) data.set([234, 51, 35, 255], i)
  const jpeg = await encodeImage({ data, width: w, height: h }, 'jpeg', 95)
  const icc = displayP3Icc()
  const body = [...new TextEncoder().encode('ICC_PROFILE\0'), 1, 1, ...icc]
  const seg = [0xff, 0xe2, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]
  // Disisipkan sesudah SOI dan APP0 JFIF
  const at = jpeg[3] === 0xe0 ? 4 + ((jpeg[4] << 8) | jpeg[5]) : 2
  return Uint8Array.from([...jpeg.subarray(0, at), ...seg, ...jpeg.subarray(at)])
}
