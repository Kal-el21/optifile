import { describe, expect, it } from 'vitest'
import { IMAGE_MIN_SHORT_SIDE_PX, PREFERRED_JPEG_QUALITY } from '../../../src/engine/config'
import { decodeImage, encodeImage } from '../../../src/engine/image/codec'
import { compressImage, convertImage, fitToTarget } from '../../../src/engine/image/compress'
import { sniff } from '../../../src/engine/sniff'
import { readCodes } from '../../../src/engine/codes'
import { jpegWithOrientation, makePhoto, makeQrImage } from '../../fixtures'

const fake = async (q: number) => new Uint8Array(q * 1000)
const shortSide = async (b: Uint8Array) => {
  const i = await decodeImage(b)
  return Math.min(i.width, i.height)
}
const hasExif = (b: Uint8Array) => new TextDecoder('latin1').decode(b).includes('Exif')
const qOf = (c: { notes: string[] }) => Number(c.notes.find((n) => n.startsWith('q:'))?.slice(2) ?? NaN)
// Catatan 'below-preferred-quality' harus ada tepat bila kualitas JPEG < PREFERRED (PNG tidak punya q:)
const noteConsistent = (c: { notes: string[] }) =>
  c.notes.includes('below-preferred-quality') === (!Number.isNaN(qOf(c)) && qOf(c) < PREFERRED_JPEG_QUALITY)
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

// Menyisipkan APP1 Exif berisi data mirip GPS ke JPEG.
function withExif(jpeg: Uint8Array): Uint8Array {
  const body = new TextEncoder().encode('Exif\0\0MM\0*GPSLatitudeRef N 12.345')
  const seg = Uint8Array.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body])
  const out = new Uint8Array(jpeg.length + seg.length)
  out.set(jpeg.subarray(0, 2)); out.set(seg, 2); out.set(jpeg.subarray(2), 2 + seg.length)
  return out
}

describe('fitToTarget', () => {
  it('kualitas tertinggi yang muat', async () => {
    expect((await fitToTarget(fake, 55_000, 1, 100))?.quality).toBe(55)
  })
  it('null kalau minQ pun tidak muat', async () => {
    expect(await fitToTarget(fake, 10, 1, 100)).toBeNull()
  })
  it('batas: maxQ muat, hanya minQ muat, sama persis dengan maxBytes dianggap muat', async () => {
    expect((await fitToTarget(fake, 100_000, 1, 100))?.quality).toBe(100)
    expect((await fitToTarget(fake, 1000, 1, 100))?.quality).toBe(1)
    expect((await fitToTarget(fake, 42_000, 1, 100))?.quality).toBe(42)
  })
})

describe('compressImage', () => {
  it('foto 3000x2000 ke 200 KB: terbaca, muat, sisi pendek di atas batas, kualitas terjaga', async () => {
    const jpg = await encodeImage(makePhoto(3000, 2000), 'jpeg', 95)
    const r = await compressImage(jpg, { targetBytes: 200 * 1024 })
    expect(r.original).toBe(jpg.length)
    const readable = r.candidates.filter((c) => c.readable)
    expect(readable.length).toBeGreaterThan(0)
    expect(r.candidates.map((c) => c.kind)).toEqual(expect.arrayContaining(['color', 'gray', 'bw', 'whitened']))
    const shorts = await Promise.all(r.candidates.map((c) => shortSide(c.bytes)))
    r.candidates.forEach((c, i) => {
      expect(c.bytes.length).toBeLessThanOrEqual(200 * 1024)
      expect(c.notes).toContain('resized')
      expect(shorts[i]).toBeGreaterThanOrEqual(IMAGE_MIN_SHORT_SIDE_PX)
    })
    for (const c of r.candidates) expect(noteConsistent(c)).toBe(true)
    // Kualitas >= PREFERRED atau skala sudah di batas bawah
    const ok = r.candidates.map((c, i) => c.readable && ((qOf(c) || Infinity) >= PREFERRED_JPEG_QUALITY || shorts[i] <= IMAGE_MIN_SHORT_SIDE_PX + 1))
    r.candidates.forEach((c, i) => { if (c.readable) expect(ok[i]).toBe(true) })
  }, 60_000)

  it('target longgar: satu kandidat auto, tanpa metadata dan bukan byte asli', async () => {
    const orig = withExif(await encodeImage(makePhoto(800, 600), 'jpeg', 90))
    const r = await compressImage(orig, { targetBytes: 5 * 1024 * 1024 })
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0].kind).toBe('auto')
    expect(hasExif(r.candidates[0].bytes)).toBe(false)
    expect(same(r.candidates[0].bytes, orig)).toBe(false)
  })

  it('kandidat hasil perkecilan tidak membawa Exif', async () => {
    const orig = withExif(await encodeImage(makePhoto(1000, 800), 'jpeg', 95))
    const r = await compressImage(orig, { targetBytes: 40 * 1024 })
    expect(r.candidates.length).toBeGreaterThan(0)
    for (const c of r.candidates) {
      expect(hasExif(c.bytes)).toBe(false)
      expect(same(c.bytes, orig)).toBe(false)
    }
  }, 30_000)

  it('target mustahil: tidak melempar, semua kandidat forced dan sisi pendek >= 200', async () => {
    const jpg = await encodeImage(makePhoto(1200, 900), 'jpeg', 95)
    const r = await compressImage(jpg, { targetBytes: 2048 })
    expect(r.candidates.length).toBeGreaterThan(0)
    for (const c of r.candidates) {
      expect(c.forced).toBe(true)
      expect(c.readable).toBe(false)
      expect(await shortSide(c.bytes)).toBeGreaterThanOrEqual(200)
    }
    expect(r.smallestReadableBytes).toBeGreaterThan(2048)
    for (const c of r.candidates) expect(noteConsistent(c)).toBe(true)
    expect(r.candidates.some((c) => c.notes.includes('below-preferred-quality'))).toBe(true)
  }, 30_000)

  it('dokumen bersih: bw berupa PNG, tanpa whitened', async () => {
    const w = 1600, h = 1200
    const doc = { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h }
    for (let line = 0; line < 30; line++) {
      for (let y = 60 + line * 36; y < 80 + line * 36; y++) {
        for (let x = 100 + (line % 3) * 40; x < 1400 - (line % 5) * 60; x++) {
          doc.data[(y * w + x) * 4] = doc.data[(y * w + x) * 4 + 1] = doc.data[(y * w + x) * 4 + 2] = 0
        }
      }
    }
    const png = await encodeImage(doc, 'png')
    const r = await compressImage(png, { targetBytes: 16 * 1024 })
    const bw = r.candidates.find((c) => c.kind === 'bw')
    expect(bw).toBeDefined()
    expect(sniff(bw!.bytes)).toBe('png')
    expect(bw!.notes.some((n) => n.startsWith('q:') || n === 'below-preferred-quality')).toBe(false)
    expect(r.candidates.some((c) => c.kind === 'whitened')).toBe(false)
  }, 30_000)

  it('output webp menghasilkan webp', async () => {
    const jpg = await encodeImage(makePhoto(800, 600), 'jpeg', 95)
    const r = await compressImage(jpg, { targetBytes: 30 * 1024, output: 'webp' })
    const c = r.candidates.find((x) => x.kind === 'color' || x.kind === 'auto')!
    expect(sniff(c.bytes)).toBe('webp')
  }, 30_000)

  it('tengah ramai di latar polos: langkah otomatis tetap dicoba', async () => {
    const w = 3000, h = 2000
    const img = { data: new Uint8ClampedArray(w * h * 4).fill(200), width: w, height: h }
    const patch = makePhoto(1300, 1000)
    for (let y = 0; y < 1000; y++) img.data.set(patch.data.subarray(y * 1300 * 4, (y + 1) * 1300 * 4), ((500 + y) * w + 850) * 4)
    const q85 = (await encodeImage(img, 'jpeg', 85)).length
    const r = await compressImage(await encodeImage(img, 'jpeg', 95), { targetBytes: Math.round(q85 * 1.7) })
    expect(r.candidates.map((c) => c.kind)).toEqual(['auto'])
  }, 60_000)

  it('targetBytes tidak valid ditolak', async () => {
    const jpg = await encodeImage(makePhoto(50, 50), 'jpeg', 90)
    for (const t of [0, -1, NaN, Infinity]) await expect(compressImage(jpg, { targetBytes: t })).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('JPEG terpotong', () => {
  // JPEG tanpa penanda akhir tetap diproses (bisa saja utuh), tapi diberi catatan supaya tampilan memperingatkan.
  it('diberi catatan maybe-truncated di kompres dan ubah format, JPEG utuh tidak', async () => {
    const jpeg = await encodeImage(makePhoto(640, 480), 'jpeg', 90)
    const cut = jpeg.slice(0, jpeg.length - 40)
    const big = await compressImage(cut, { targetBytes: 2000 })
    expect(big.candidates.every((c) => c.notes.includes('maybe-truncated'))).toBe(true)
    const fits = await compressImage(cut, { targetBytes: 10_000_000 })
    expect(fits.candidates[0].notes).toContain('maybe-truncated')
    expect((await convertImage(cut, 'png')).notes).toContain('maybe-truncated')
    const whole = await compressImage(jpeg, { targetBytes: 2000 })
    expect(whole.candidates.some((c) => c.notes.includes('maybe-truncated'))).toBe(false)
  })
})

describe('convertImage', () => {
  it('PNG transparan ke JPEG: alpha diratakan', async () => {
    const img = makePhoto(40, 40)
    for (let i = 3; i < img.data.length; i += 4) img.data[i] = 100
    const r = await convertImage(await encodeImage(img, 'png'), 'jpeg')
    expect(r.notes).toContain('alpha-flattened')
    expect((await decodeImage(r.bytes)).width).toBe(40)
  })
})

// Foto dengan QR ditempel di pojok kiri atas.
function photoWithQr(w: number, h: number, text: string, qrSize: number) {
  const img = makePhoto(w, h)
  const qr = makeQrImage(text, qrSize)
  for (let y = 0; y < qrSize; y++) img.data.set(qr.data.subarray(y * qrSize * 4, (y + 1) * qrSize * 4), ((y + 40) * w + 40) * 4)
  return img
}

describe('compressImage: perbaikan tinjauan akhir', () => {
  it('JPEG yang sudah muat: metadata dibuang tanpa encode ulang, ukuran piksel dan piksel tetap', async () => {
    const orig = withExif(await encodeImage(makePhoto(1200, 900), 'jpeg', 50))
    const r = await compressImage(orig, { targetBytes: Math.round(orig.length * 1.05) })
    expect(r.candidates).toHaveLength(1)
    const c = r.candidates[0]
    expect(c.kind).toBe('auto')
    expect(c.readable).toBe(true)
    expect(c.notes).not.toContain('not-smaller')
    expect(c.notes).not.toContain('resized')
    expect(hasExif(c.bytes)).toBe(false)
    expect(new TextDecoder('latin1').decode(c.bytes)).not.toContain('GPS')
    expect(same(c.bytes, orig)).toBe(false)
    const [a, b] = [await decodeImage(orig), await decodeImage(c.bytes)]
    expect([b.width, b.height]).toEqual([1200, 900])
    expect(same(b.data as any, a.data as any)).toBe(true)
  }, 30_000)

  it('JPEG berorientasi 6 yang muat: tetap encode ulang (diputar), tanpa Exif', async () => {
    const orig = jpegWithOrientation(makePhoto(400, 300), 6)
    const r = await compressImage(orig, { targetBytes: 5 * 1024 * 1024 })
    const c = r.candidates[0]
    expect(hasExif(c.bytes)).toBe(false)
    const i = await decodeImage(c.bytes)
    expect([i.width, i.height]).toEqual([300, 400])
  })

  it('asli muat tapi tidak bisa dibuang metadatanya (PNG ke JPEG): tidak diperkecil kalau versi tanpa resize muat', async () => {
    const w = 1600, h = 1200
    const doc = { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h }
    for (let line = 0; line < 30; line++) {
      for (let y = 60 + line * 36; y < 80 + line * 36; y++) {
        for (let x = 100 + (line % 3) * 40; x < 1400 - (line % 5) * 60; x++) {
          doc.data[(y * w + x) * 4] = doc.data[(y * w + x) * 4 + 1] = doc.data[(y * w + x) * 4 + 2] = 0
        }
      }
    }
    const png = await encodeImage(doc, 'png')
    const r = await compressImage(png, { targetBytes: Math.round(png.length * 1.2) })
    expect(r.candidates.length).toBeGreaterThan(0)
    for (const c of r.candidates) {
      expect(c.notes).not.toContain('resized')
      expect((await decodeImage(c.bytes)).width).toBe(w)
    }
  }, 60_000)

  it('catatan not-smaller hanya ada kalau hasil encode ulang tidak lebih kecil dari asli', async () => {
    // Output WebP dari JPEG: selalu encode ulang (pembuangan metadata tanpa encode hanya untuk format yang sama).
    const orig = await encodeImage(makePhoto(800, 600), 'jpeg', 95)
    const r = await compressImage(orig, { targetBytes: 5 * 1024 * 1024, output: 'webp' })
    for (const c of r.candidates) expect(c.notes.includes('not-smaller')).toBe(c.bytes.length >= orig.length)
  })

  it('QR besar tetap terbaca di setiap kandidat terbaca', async () => {
    const orig = await encodeImage(photoWithQr(1600, 1200, 'TIKET-2026-ABC', 500), 'jpeg', 92)
    const r = await compressImage(orig, { targetBytes: 120 * 1024 })
    const readable = r.candidates.filter((c) => c.readable)
    expect(readable.length).toBeGreaterThan(0)
    for (const c of readable) expect(await readCodes(await decodeImage(c.bytes))).toEqual(['TIKET-2026-ABC'])
  }, 60_000)

  it('QR kecil yang rusak saat diperkecil: kandidat itu tidak ditawarkan sebagai terbaca', async () => {
    const orig = await encodeImage(photoWithQr(3000, 2000, 'SERTIFIKAT-0001', 130), 'jpeg', 92)
    expect(await readCodes(await decodeImage(orig))).toEqual(['SERTIFIKAT-0001'])
    // Di 25 KB versi hitam-putih dan whitened kehilangan QR; color dan gray masih membawanya.
    const r = await compressImage(orig, { targetBytes: 25 * 1024 })
    const readable = r.candidates.filter((x) => x.readable)
    expect(readable.length).toBeGreaterThan(0)
    for (const c of readable) expect(await readCodes(await decodeImage(c.bytes))).toEqual(['SERTIFIKAT-0001'])
  }, 60_000)

  it('versi paksa yang tetap tidak muat tidak ditawarkan', async () => {
    const jpg = await encodeImage(makePhoto(1200, 900), 'jpeg', 95)
    const r = await compressImage(jpg, { targetBytes: 500 })
    for (const c of r.candidates) expect(c.bytes.length).toBeLessThanOrEqual(500)
    expect(r.smallestReadableBytes).toBeGreaterThan(500)
  }, 30_000)
})
