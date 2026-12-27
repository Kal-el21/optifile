import { describe, expect, it, vi } from 'vitest'
import {
  PDFDict, PDFDocument, PDFName, PDFRawStream, StandardFonts, TextRenderingMode, popGraphicsState, pushGraphicsState, setTextRenderingMode,
} from '@cantoo/pdf-lib'
import { compressPdf, decodesBack, paramsAt } from '../../../src/engine/pdf/compress'
import * as rewrite from '../../../src/engine/pdf/rewrite'
import * as verify from '../../../src/engine/pdf/verify'
import { FLOOR_DPI_SCAN_COLOR, PREFERRED_JPEG_QUALITY } from '../../../src/engine/config'
import { inspectPdf } from '../../../src/engine/pdf/inspect'
import { listImages } from '../../../src/engine/pdf/images'
import { decodePdfImage, replacePdfImage, savePdf } from '../../../src/engine/pdf/rewrite'
import { loadPdfjs } from '../../../src/engine/pdf/pdfjs'
import { renderPage } from '../../../src/engine/pdf/render'
import { readCodes } from '../../../src/engine/codes'
import { encodeImage } from '../../../src/engine/image/codec'
import * as ops from '../../../src/engine/image/ops'
import { isFewColors, resize, scaleToMaxDpi } from '../../../src/engine/image/ops'
import { EngineError, type RawImage } from '../../../src/engine/types'
import { makePhoto, makeQrImage, makeScanPdf, makeSharedImagePdf, makeSignedPdf, makeTextPdf, makePdfWithExifJpeg, makeBookCmykPdf } from '../../fixtures'

async function textOf(bytes: Uint8Array, page = 0): Promise<string> {
  const pdf = await loadPdfjs(bytes)
  try {
    const content = await (await pdf.getPage(page + 1)).getTextContent()
    return content.items.map((i: any) => i.str).join('|')
  } finally {
    await pdf.loadingTask.destroy()
  }
}

async function codesOf(bytes: Uint8Array): Promise<string[]> {
  const pdf = await loadPdfjs(bytes)
  try {
    return await readCodes(await renderPage(pdf, 0, 150))
  } finally {
    await pdf.loadingTask.destroy()
  }
}

// Satu halaman scan 600x800 pt berisi satu gambar besar (JPEG), boleh dengan teks OCR tak terlihat.
async function bigScanPdf(img: RawImage, quality: number, ocr = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const jpg = await doc.embedJpg(await encodeImage(img, 'jpeg', quality))
  const page = doc.addPage([600, 800])
  page.drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
  if (ocr) {
    const font = await doc.embedFont(StandardFonts.Helvetica)
    page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible))
    page.drawText('Surat keterangan hasil pindai', { x: 50, y: 700, size: 14, font })
    page.pushOperators(popGraphicsState())
  }
  return doc.save()
}

// Catatan: brief meminta foto 2480x3508 dengan target 200 KB. Di sini 1000x1414 (~120 dpi di halaman 600 pt)
// dengan target 120 KB supaya tiap tes jauh di bawah 30 detik. Langkah otomatis tidak muat di 120 KB
// (sekitar 190 KB), jadi jalur kandidat tetap teruji.
let photo: RawImage | null = null
const scanPhoto = async () => (photo ??= makePhoto(1000, 1414))

// Kertas putih dengan baris "teks" hitam: sedikit warna.
function paperWithText(w: number, h: number): RawImage {
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let y = 0; y < h; y++) {
    if (y % 40 >= 12) continue
    for (let x = Math.floor(w * 0.1); x < w * 0.9; x++) if ((x >> 4) % 5 !== 0) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3)
  }
  return { data, width: w, height: h }
}

describe('compressPdf', () => {
  it('scan besar, target 120 KB: ada kandidat terbaca <= 120 KB dan halaman tetap scan', async () => {
    const pdf = await bigScanPdf(await scanPhoto(), 95)
    expect(pdf.length).toBeGreaterThan(400 * 1024)
    const r = await compressPdf(pdf, { targetBytes: 120 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.map((c) => c.kind)).not.toContain('auto')
    const ok = r.candidates.filter((c) => c.readable && c.bytes.length <= 120 * 1024)
    expect(ok.length).toBeGreaterThan(0)
    for (const c of ok) expect((await inspectPdf(c.bytes)).pages).toEqual(['scan'])
    // Sekitar 7 detik kalau berjalan sendiri, tapi bisa lebih dari 30 detik saat semua tes berjalan bersamaan.
  }, 90_000)

  it('scan ber-OCR, target 120 KB: kandidat gray ada dan teks OCR tetap sama', async () => {
    const pdf = await bigScanPdf(await scanPhoto(), 95, true)
    const r = await compressPdf(pdf, { targetBytes: 120 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    const gray = r.candidates.find((c) => c.kind === 'gray')
    expect(gray).toBeDefined()
    expect(await textOf(gray!.bytes)).toBe(await textOf(pdf))
    expect(await textOf(pdf)).toContain('Surat keterangan')
  })

  it('halaman scan putih bertulisan hitam (sedikit warna) tetap dikecilkan', async () => {
    // ~216 dpi: lebih besar dari 200 dpi otomatis, jadi seharusnya diperkecil
    const paper = paperWithText(1800, 2400)
    expect(isFewColors(paper)).toBe(true)
    const pdf = await bigScanPdf(paper, 95)
    const r = await compressPdf(pdf, { targetBytes: pdf.length / 2, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.skipped.find((s) => s.reason === 'few-colors')).toBeUndefined()
    const [c] = r.candidates
    const [e] = listImages(await PDFDocument.load(c.bytes))
    expect(e.width).toBeLessThan(1800)
  })

  it('PDF teks dengan foto besar, target 1 MB: hanya auto, teks sama, ukuran turun', async () => {
    const pdf = await makeTextPdf({ withPhoto: true })
    const r = await compressPdf(pdf, { targetBytes: 1024 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.map((c) => c.kind)).toEqual(['auto'])
    expect(r.candidates[0].bytes.length).toBeLessThan(pdf.length)
    expect(await textOf(r.candidates[0].bytes)).toBe(await textOf(pdf))
  })

  // Catatan: brief memakai 1 KB, tapi PDF ini setelah disimpan ulang tepat 1024 byte (auto sah muat). Pakai 500 byte.
  // Tidak ada gambar yang bisa dipaksa kecil dan rasterisasi lebih besar dari 500 byte: daftar kosong yang jujur,
  // bukan file utuh yang diberi label "gray"/paksa.
  it('PDF teks tanpa gambar, target 500 byte: tanpa kandidat, smallestReadableBytes = ukuran simpan ulang', async () => {
    const pdf = await makeTextPdf()
    const r = await compressPdf(pdf, { targetBytes: 500, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates).toEqual([])
    expect(r.smallestReadableBytes).toBe(1024)
  })

  it('smallestReadableBytes null kalau tidak ada versi yang lolos pemeriksaan', async () => {
    const pdf = await makeScanPdf({ pages: 1 })
    const spy = vi.spyOn(verify, 'verifyPdf').mockResolvedValue({ ok: false, reason: 'codes', page: 0 })
    try {
      const r = await compressPdf(pdf, { targetBytes: 2 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
      expect([r.candidates, r.smallestReadableBytes]).toEqual([[], null])
    } finally {
      spy.mockRestore()
    }
  })

  it('scan ber-QR, target 150 KB: setiap kandidat masih memuat kodenya', async () => {
    const pdf = await makeScanPdf({ pages: 1, qr: 'https://contoh.id/v/9' })
    const r = await compressPdf(pdf, { targetBytes: 150 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.length).toBeGreaterThan(0)
    for (const c of r.candidates) expect(await codesOf(c.bytes)).toEqual(['https://contoh.id/v/9'])
  })

  it('scan ber-QR, target 40 KB (jalur kandidat): setiap kandidat masih memuat kodenya', async () => {
    const pdf = await makeScanPdf({ pages: 1, qr: 'https://contoh.id/v/9' })
    const r = await compressPdf(pdf, { targetBytes: 40 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.length).toBeGreaterThan(0)
    expect(r.candidates.map((c) => c.kind)).not.toContain('auto')
    for (const c of r.candidates) {
      expect(await codesOf(c.bytes)).toEqual(['https://contoh.id/v/9'])
      // Kualitas di bawah 70 selalu ditandai
      const q = Number(c.notes.find((n) => n.startsWith('q:'))?.slice(2) ?? 100)
      expect(c.notes.includes('below-preferred-quality')).toBe(q < 70)
    }
  })

  it('PDF teks yang tidak bisa dikecilkan lewat gambar: kandidat rasterized, Info tetap kalau tidak dihapus', async () => {
    const doc = await PDFDocument.load(await makeTextPdf(), { updateMetadata: false })
    doc.setTitle('Lamaran kerja')
    // Objek sampah yang tidak bisa dikompres: membuat file besar tanpa gambar. Harus dirujuk dari katalog,
    // kalau tidak ia dibuang saat disimpan.
    const junk = new Uint8Array(200 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), doc.context.register(doc.context.stream(junk)))
    const pdf = await doc.save()
    const r = await compressPdf(pdf, { targetBytes: 100 * 1024, stripMetadata: false, allowSignedOrPdfa: false })
    expect(r.candidates.map((c) => [c.kind, c.readable, c.notes.includes('text-lost')])).toEqual([['rasterized', true, true]])
    const out = await PDFDocument.load(r.candidates[0].bytes)
    expect([out.getPageCount(), out.getTitle()]).toEqual([1, 'Lamaran kerja'])
    expect(r.candidates[0].bytes.length).toBeLessThanOrEqual(100 * 1024)
  })

  // Halaman buku dengan gambar yang tidak bisa dikecilkan mesin: kualitas 70 terlalu besar (~357 KB), jadi versi
  // halaman jadi gambar harus mencari kualitas lebih rendah (sampai MIN_JPEG_QUALITY) sebelum menyerah.
  it('halaman buku: versi rasterized mencari kualitas lebih rendah sampai muat', async () => {
    const pdf = await makeBookCmykPdf()
    const r = await compressPdf(pdf, { targetBytes: 300 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    const c = r.candidates.find((x) => x.kind === 'rasterized')
    expect(c, JSON.stringify(r.candidates.map((x) => [x.kind, x.bytes.length]))).toBeDefined()
    expect(c!.bytes.length).toBeLessThanOrEqual(300 * 1024)
    expect(c!.readable).toBe(true)
    expect(c!.notes).toEqual(expect.arrayContaining(['text-lost', 'below-preferred-quality']))
  }, 300_000)

  // Target terlalu kecil bahkan untuk versi rasterized: saran "terkecil terbaca" harus memakai ukuran rasterized
  // (kualitas 40) yang jauh lebih kecil dari file asli, dan memberi tahu bahwa teksnya ikut hilang.
  it('halaman buku, target terlalu kecil: terkecil terbaca memakai versi rasterized dan ditandai teks hilang', async () => {
    const pdf = await makeBookCmykPdf()
    const r = await compressPdf(pdf, { targetBytes: 50 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.filter((c) => c.readable)).toEqual([])
    expect(r.smallestReadableBytes).toBeGreaterThan(50 * 1024)
    expect(r.smallestReadableBytes).toBeLessThan(pdf.length / 2)
    expect(r.smallestReadableTextLost).toBe(true)
  }, 300_000)

  it('halaman teks A0: render dibatasi di bawah batas terbaca, jadi tidak ada versi rasterized yang "terbaca"', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([2384, 3370]).drawText('Poster pengumuman', { x: 100, y: 3000, size: 60, font })
    const junk = new Uint8Array(200 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), doc.context.register(doc.context.stream(junk)))
    const r = await compressPdf(await doc.save(), { targetBytes: 150 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.some((c) => c.kind === 'rasterized' && c.readable)).toBe(false)
  })

  it('gambar JPEG kecil yang tidak diganti: Exif/GPS-nya tetap dibuang kalau hapus metadata aktif', async () => {
    const src = await makePdfWithExifJpeg(120)
    const on = await compressPdf(src, { targetBytes: 2 * 1024 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(on.candidates.length).toBeGreaterThan(0)
    for (const c of on.candidates) expect(Buffer.from(c.bytes).toString('latin1')).not.toContain('GPSLatitude')
  })

  it('versi rasterized: halaman scan yang disalin dari file asli ikut dibersihkan metadatanya', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    doc.addPage([600, 800]).drawText('Surat lamaran', { x: 50, y: 700, size: 20, font })
    // Halaman scan dengan gambar kecil (dilewati saringan), membawa data privat aplikasi pembuat.
    const scan = doc.addPage([600, 800])
    scan.drawImage(await doc.embedJpg(await encodeImage(makePhoto(200, 260), 'jpeg', 80)), { x: 0, y: 0, width: 600, height: 800 })
    const ctx = doc.context
    scan.node.set(PDFName.of('PieceInfo'), ctx.obj({ Aplikasi: ctx.obj({ Private: 'catatan internal' }) }))
    scan.node.set(PDFName.of('Metadata'), ctx.register(ctx.stream('<x:xmpmeta>Penulis</x:xmpmeta>')))
    const junk = new Uint8Array(200 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), ctx.register(ctx.stream(junk)))
    const r = await compressPdf(await doc.save(), { targetBytes: 120 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    const c = r.candidates.find((x) => x.kind === 'rasterized')
    expect(c).toBeDefined()
    const out = await PDFDocument.load(c!.bytes, { updateMetadata: false })
    for (const pg of out.getPages()) expect([pg.node.has(PDFName.of('PieceInfo')), pg.node.has(PDFName.of('Metadata'))]).toEqual([false, false])
  })

  it('PDF bertanda tangan: ditolak kecuali diizinkan', async () => {
    const pdf = await makeSignedPdf()
    const opts = { targetBytes: 100 * 1024, stripMetadata: false, allowSignedOrPdfa: false }
    const err = await compressPdf(pdf, opts).catch((e) => e)
    expect(err).toBeInstanceOf(EngineError)
    expect([err.code, err.message]).toEqual(['unsupported', 'signed-or-pdfa'])
    const r = await compressPdf(pdf, { ...opts, allowSignedOrPdfa: true })
    expect(r.candidates.length).toBeGreaterThan(0)
  })

  // Catatan: brief memakai 10 KB, tapi gambar 600x800 fixture ini muat ~7,4 KB sebagai versi terbaca (sah).
  // Di 4 KB versi terbaca tidak muat, versi paksa (~3,9 KB) muat.
  it('scan 3 halaman, target 4 KB: hanya versi paksa yang benar-benar diperkecil, smallestReadableBytes > 4 KB', async () => {
    const pdf = await makeScanPdf({ pages: 3 })
    const r = await compressPdf(pdf, { targetBytes: 4 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates.length).toBeGreaterThan(0)
    expect(r.smallestReadableBytes).toBeGreaterThan(4 * 1024)
    for (const c of r.candidates) {
      expect([c.forced, c.readable]).toEqual([true, false])
      expect(c.bytes.length).toBeLessThanOrEqual(4 * 1024)
      expect(c.notes.some((n) => n.startsWith('q:') || n === 'resized')).toBe(true)
    }
  })

  it('dua gambar berbeda: keduanya diganti; satu gambar yang gagal diolah dibiarkan, yang lain tetap', async () => {
    const doc = await PDFDocument.create()
    for (const [w, h] of [[400, 560], [420, 588]]) {
      const jpg = await doc.embedJpg(await encodeImage(makePhoto(w, h), 'jpeg', 95))
      doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
    }
    const pdf = await doc.save()
    const opts = { targetBytes: 60 * 1024, stripMetadata: true, allowSignedOrPdfa: false }
    const before = listImages(await PDFDocument.load(pdf))
    const sizes = async (b: Uint8Array) => listImages(await PDFDocument.load(b)).map((e) => e.byteLength)

    const r = await compressPdf(pdf, opts)
    expect(r.candidates.length).toBeGreaterThan(0)
    for (const c of r.candidates) (await sizes(c.bytes)).forEach((n, i) => expect(n).toBeLessThan(before[i].byteLength))

    // Gambar pertama selalu melempar saat diganti
    const real = rewrite.replacePdfImage
    const spy = vi.spyOn(rewrite, 'replacePdfImage').mockImplementation((d, e, x) =>
      e.ref.toString() === before[0].ref.toString() ? Promise.reject(new Error('memori habis')) : real(d, e, x))
    try {
      const r2 = await compressPdf(pdf, { ...opts, targetBytes: 200 * 1024 })
      expect(r2.candidates.length).toBeGreaterThan(0)
      for (const c of r2.candidates) {
        const [a, b] = await sizes(c.bytes)
        expect(a).toBe(before[0].byteLength)
        expect(b).toBeLessThan(before[1].byteLength)
      }
    } finally {
      spy.mockRestore()
    }
  })

  it('target di bawah versi paksa terkecil: tidak ada kandidat paksa yang melebihi target', async () => {
    const pdf = await makeScanPdf({ pages: 3 })
    const r = await compressPdf(pdf, { targetBytes: 2 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.candidates).toEqual([])
    expect(r.smallestReadableBytes).toBeGreaterThan(2 * 1024)
  })

  it('garis hitam-putih resolusi tinggi (432 dpi) di halaman teks: dilewati sebagai few-colors, stream tidak berubah', async () => {
    const [w, h] = [1200, 600]
    const data = new Uint8ClampedArray(w * h * 4).fill(255)
    // Coretan halus: 20 garis bergelombang setebal 2 px. Setelah diperkecil ke 200 dpi, tepi antialias
    // membuatnya tidak lagi "sedikit warna" (dipastikan di bawah), jadi tes ini menangkap pemeriksaan pada hasil resize.
    for (let x = 0; x < w; x++) for (let k = 0; k < 20; k++) {
      const y = Math.round(20 + k * 28 + 20 * Math.sin((x + k * 37) / 25))
      for (let t = 0; t < 2; t++) if (y + t >= 0 && y + t < h) data.fill(0, ((y + t) * w + x) * 4, ((y + t) * w + x) * 4 + 3)
    }
    expect(isFewColors({ data, width: w, height: h })).toBe(true)
    expect(isFewColors(await scaleToMaxDpi({ data, width: w, height: h }, 200, 200))).toBe(false)
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const png = await doc.embedPng(await encodeImage({ data, width: w, height: h }, 'png'))
    const page = doc.addPage([600, 800])
    page.drawText('Hormat saya,', { x: 50, y: 700, size: 12, font })
    page.drawImage(png, { x: 50, y: 500, width: 200, height: 100 })
    const pdf = await doc.save()
    const r = await compressPdf(pdf, { targetBytes: 1024 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.skipped).toContainEqual({ reason: 'few-colors', count: 1 })
    const [before] = listImages(await PDFDocument.load(pdf))
    const [after] = listImages(await PDFDocument.load(r.candidates[0].bytes))
    expect([after.byteLength, after.width, after.filter]).toEqual([before.byteLength, before.width, before.filter])
  })

  // Catatan: tes ini menjaga gabungan aturan bw + penggabungan versi identik (bw tanpa gambar scan = sama dengan gray)
  it('halaman scan tanpa gambar yang bisa diolah (CMYK): tidak ada kandidat bw yang sampai ke pengguna', async () => {
    const doc = await PDFDocument.create()
    const ctx = doc.context
    const cmyk = ctx.register(ctx.flateStream(new Uint8Array(400 * 400 * 4), {
      Type: 'XObject', Subtype: 'Image', Width: 400, Height: 400, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8,
    }))
    const scan = doc.addPage([600, 800])
    scan.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream('q 600 0 0 800 0 0 cm /Im0 Do Q')))
    scan.node.set(PDFName.of('Resources'), ctx.obj({ XObject: { Im0: cmyk } }))
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(1200, 900), 'jpeg', 95))
    doc.addPage([600, 800]).drawImage(jpg, { x: 50, y: 300, width: 400, height: 300 })
    const pdf = await doc.save()
    const r = await compressPdf(pdf, { targetBytes: 60 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.info.pages).toContain('scan')
    expect(r.skipped).toContainEqual({ reason: 'unsupported-colorspace', count: 1 })
    expect(r.candidates.length).toBeGreaterThan(0)
    expect(r.candidates.map((c) => c.kind)).not.toContain('bw')
  })

  it('semua gambar sudah abu-abu: kandidat color dan gray yang identik hanya muncul sekali', async () => {
    const doc = await PDFDocument.create()
    const jpg = await doc.embedJpg(await rewrite.encodeGrayJpeg(makePhoto(1200, 900), 95))
    doc.addPage([600, 800]).drawImage(jpg, { x: 50, y: 300, width: 400, height: 300 })
    const pdf = await doc.save()
    expect(listImages(await PDFDocument.load(pdf))[0].colorSpace).toBe('DeviceGray')
    const r = await compressPdf(pdf, { targetBytes: 40 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    const kinds = r.candidates.map((c) => c.kind)
    expect(kinds).toContain('color')
    expect(kinds).not.toContain('gray')
  })

  it('gambar QR 200x200 tercatat dilewati karena kecil', async () => {
    const doc = await PDFDocument.create()
    const png = await doc.embedPng(await encodeImage(makeQrImage('https://contoh.id/v/9', 200), 'png'))
    doc.addPage([600, 800]).drawImage(png, { x: 50, y: 50, width: 150, height: 150 })
    const r = await compressPdf(await doc.save(), { targetBytes: 100 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    expect(r.skipped).toContainEqual({ reason: 'small', count: 1 })
  })

  it('targetBytes tidak valid ditolak', async () => {
    const pdf = await makeTextPdf()
    await expect(compressPdf(pdf, { targetBytes: 0, stripMetadata: true, allowSignedOrPdfa: false })).rejects.toBeInstanceOf(EngineError)
  })
})

describe('paramsAt', () => {
  it('resolusi turun dulu; kualitas < 70 hanya di batas dpi', () => {
    for (let i = 0; i <= 100; i++) {
      const s = i / 100
      const { dpi, q } = paramsAt(s, FLOOR_DPI_SCAN_COLOR, 300)
      if (s <= 0.5) expect(q).toBe(85)
      if (q < PREFERRED_JPEG_QUALITY) expect(dpi).toBe(FLOOR_DPI_SCAN_COLOR)
      expect(dpi).toBeGreaterThanOrEqual(FLOOR_DPI_SCAN_COLOR)
      expect(q).toBeGreaterThanOrEqual(40)
    }
    expect(paramsAt(0, FLOOR_DPI_SCAN_COLOR, 300)).toEqual({ dpi: 200, q: 85 })
    expect(paramsAt(1, FLOOR_DPI_SCAN_COLOR, 300)).toEqual({ dpi: 100, q: 40 })
    expect(paramsAt(2, FLOOR_DPI_SCAN_COLOR, 300)).toEqual({ dpi: 50, q: 20 })
    // dpi asli di bawah batas: resolusi tidak pernah berubah, tidak diperbesar
    expect(paramsAt(0, FLOOR_DPI_SCAN_COLOR, 72).dpi).toBe(72)
    expect(paramsAt(1, FLOOR_DPI_SCAN_COLOR, 72).dpi).toBe(72)
  })
})

describe('decodesBack', () => {
  it('gambar pengganti yang rusak di file hasil terdeteksi', async () => {
    const doc = await PDFDocument.load(await makeTextPdf({ withPhoto: true }), { updateMetadata: false })
    const [e] = listImages(doc)
    const small = await resize((await decodePdfImage(doc, e))!, 600, 450)
    expect(await replacePdfImage(doc, e, { mode: 'jpeg-color', image: small, quality: 70 })).toBeLessThan(e.byteLength)
    const saved = await savePdf(doc)
    const written = [{ ref: e.ref, width: 600, height: 450 }]
    expect(await decodesBack(saved, written)).toBe(true)
    // Ukuran yang dicatat berbeda dengan yang tertulis
    expect(await decodesBack(saved, [{ ref: e.ref, width: 601, height: 450 }])).toBe(false)

    // Isi stream diganti byte sampah: pdf.js akan menggambarnya putih tanpa error
    const bad = await PDFDocument.load(saved, { updateMetadata: false })
    const old = bad.context.lookup(e.ref) as PDFRawStream
    const junk = new Uint8Array(old.getContentsSize()).fill(7)
    const next = bad.context.stream(junk, {})
    for (const [k, v] of old.dict.entries()) if (k !== PDFName.of('Length')) next.dict.set(k, v)
    bad.context.assign(e.ref, next)
    expect(await decodesBack(await savePdf(bad), written)).toBe(false)
  })

  it('gambar hitam-putih (1 bit) yang terpotong terdeteksi', async () => {
    const doc = await PDFDocument.load(await makeTextPdf({ withPhoto: true }), { updateMetadata: false })
    const [e] = listImages(doc)
    const img = (await decodePdfImage(doc, e))!
    expect(await replacePdfImage(doc, e, { mode: 'bilevel', image: img })).toBeLessThan(e.byteLength)
    const saved = await savePdf(doc)
    const written = [{ ref: e.ref, width: 1200, height: 900 }]
    expect(await decodesBack(saved, written)).toBe(true)
    const bad = await PDFDocument.load(saved, { updateMetadata: false })
    const old = bad.context.lookup(e.ref) as PDFRawStream
    const next = bad.context.stream(old.getContents().subarray(0, 20), {})
    for (const [k, v] of old.dict.entries()) if (k !== PDFName.of('Length')) next.dict.set(k, v)
    bad.context.assign(e.ref, next)
    expect(await decodesBack(await savePdf(bad), written)).toBe(false)
  })
})

describe('perbaikan tinjauan akhir', () => {
  it('PDF dengan password pemilik saja (password pengguna kosong) → EngineError encrypted', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([600, 800])
    doc.encrypt({ userPassword: '', ownerPassword: 'pemilik' })
    const pdf = await doc.save()
    await expect(compressPdf(pdf, { targetBytes: 1e6, stripMetadata: true, allowSignedOrPdfa: false })).rejects.toMatchObject({ code: 'encrypted' })
  })

  it('gambar yang ditarik (1000x1000 px tampil 100x500 pt): sumbu tinggi tidak turun di bawah batas', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([600, 800])
    page.drawText('Laporan dengan gambar ditarik', { x: 50, y: 750, size: 14, font: await doc.embedFont(StandardFonts.Helvetica) })
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(1000, 1000), 'jpeg', 90))
    page.drawImage(jpg, { x: 300, y: 100, width: 100, height: 500 })
    const pdf = await doc.save()
    // 1000 px di 500 pt = 144 dpi, sudah di bawah batas 150 dpi halaman teks: resolusi tidak boleh turun.
    const r = await compressPdf(pdf, { targetBytes: Math.round(pdf.length * 0.6), stripMetadata: true, allowSignedOrPdfa: false })
    const readable = r.candidates.filter((c) => c.readable)
    expect(readable.length).toBeGreaterThan(0)
    for (const c of readable) {
      for (const e of listImages(await PDFDocument.load(c.bytes))) expect([e.width, e.height]).toEqual([1000, 1000])
    }
  }, 60_000)

  it('versi rasterized tidak membawa halaman teks asli lewat tautan /Dest halaman scan', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const p0 = doc.addPage([600, 800])
    p0.drawText('Rahasia gaji karyawan', { x: 50, y: 700, size: 20, font })
    const p1 = doc.addPage([600, 800])
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(400, 533), 'jpeg', 80))
    p1.drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
    const ctx = doc.context
    p1.node.set(PDFName.of('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 100, 100], Dest: [p0.ref, 'Fit'] }))]))
    const junk = new Uint8Array(200 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), ctx.register(ctx.stream(junk)))
    const pdf = await doc.save()
    const r = await compressPdf(pdf, { targetBytes: 100 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    const c = r.candidates.find((x) => x.kind === 'rasterized')
    expect(c).toBeDefined()
    const out = await PDFDocument.load(c!.bytes)
    const tree = new Set(out.getPages().map((p) => p.ref))
    for (const [ref, obj] of out.context.enumerateIndirectObjects()) {
      expect(obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Font')).toBe(false)
      if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page')) expect(tree.has(ref)).toBe(true)
    }
    expect([await textOf(c!.bytes, 0), await textOf(c!.bytes, 1)]).toEqual(['', ''])
  }, 60_000)

  it('versi rasterized tidak membawa halaman teks asli lewat kunci anotasi yang tidak diputus cutPageLinks', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const p0 = doc.addPage([600, 800])
    p0.drawText('Rahasia gaji karyawan', { x: 50, y: 700, size: 20, font })
    const p1 = doc.addPage([600, 800])
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(400, 533), 'jpeg', 80))
    p1.drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
    const ctx = doc.context
    p1.node.set(PDFName.of('Annots'), ctx.obj([ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 10, 10], Halaman: p0.ref }))]))
    const junk = new Uint8Array(200 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), ctx.register(ctx.stream(junk)))
    const r = await compressPdf(await doc.save(), { targetBytes: 100 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    // Jaring pengaman membuang versi rasterized yang membawa halaman teks asli.
    expect(r.candidates.some((c) => c.kind === 'rasterized')).toBe(false)
    for (const c of r.candidates.filter((x) => x.kind === 'rasterized')) {
      const out = await PDFDocument.load(c.bytes)
      const tree = new Set(out.getPages().map((p) => p.ref))
      for (const [ref, obj] of out.context.enumerateIndirectObjects()) {
        if (obj instanceof PDFDict && obj.get(PDFName.of('Type')) === PDFName.of('Page')) expect(tree.has(ref)).toBe(true)
      }
    }
  }, 60_000)

  it('hasil s = 1 sudah >= 90% target tapi kualitas lebih tinggi juga muat: yang dipilih kualitas tinggi', async () => {
    // Sampah besar yang tidak bisa dikompres membuat selisih ukuran antar-kualitas kecil dibanding target.
    const doc = await PDFDocument.load(await bigScanPdf(makePhoto(1667, 2222), 90), { updateMetadata: false })
    const junk = new Uint8Array(700 * 1024)
    for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24
    doc.catalog.set(PDFName.of('Sampah'), doc.context.register(doc.context.stream(junk)))
    const r = await compressPdf(await doc.save(), { targetBytes: junk.length + 66 * 1024, stripMetadata: true, allowSignedOrPdfa: false })
    // color dan gray muat di s = 0,5 (kualitas 85). whitened tidak muat di situ, jadi kualitas < 70 di batas dpi sah untuknya.
    for (const kind of ['color', 'gray']) {
      const c = r.candidates.find((x) => x.kind === kind)!
      expect(c.notes).not.toContain('below-preferred-quality')
      expect(Number(c.notes.find((x) => x.startsWith('q:'))!.slice(2))).toBeGreaterThanOrEqual(PREFERRED_JPEG_QUALITY)
    }
  }, 60_000)

  it('QR di halaman 1 rusak walau kualitas dinaikkan: gambar halaman itu dibiarkan asli, halaman 2 tetap dikecilkan', async () => {
    const doc = await PDFDocument.create()
    const qrPage = makePhoto(600, 800)
    const qr = makeQrImage('https://contoh.id/q/1', 200)
    for (let y = 0; y < 200; y++) qrPage.data.set(qr.data.subarray(y * 800, (y + 1) * 800), ((y + 40) * 600 + 40) * 4)
    for (const [img, q] of [[qrPage, 80], [await scanPhoto(), 95]] as const) {
      doc.addPage([600, 800]).drawImage(await doc.embedJpg(await encodeImage(img, 'jpeg', q)), { x: 0, y: 0, width: 600, height: 800 })
    }
    const pdf = await doc.save()
    const before = listImages(await PDFDocument.load(pdf))
    const [p1, p2] = [before.find((e) => e.pages.includes(0))!, before.find((e) => e.pages.includes(1))!]
    const rawOf = async (b: Uint8Array, ref: string) => {
      const d = await PDFDocument.load(b)
      return (d.context.lookup(listImages(d).find((e) => e.ref.toString() === ref)!.ref) as any).getContents() as Uint8Array
    }
    const orig1 = await rawOf(pdf, p1.ref.toString())
    // Gambar halaman 1 selalu diganti versi putih polos: QR-nya hilang di kualitas berapa pun.
    const real = rewrite.replacePdfImage
    const spy = vi.spyOn(rewrite, 'replacePdfImage').mockImplementation((d, e, x) =>
      e.ref.toString() === p1.ref.toString() ? real(d, e, { ...x, image: { ...x.image, data: new Uint8ClampedArray(x.image.data.length).fill(255) } }) : real(d, e, x))
    try {
      const r = await compressPdf(pdf, { targetBytes: p1.byteLength + Math.round(p2.byteLength * 0.4) + 4096, stripMetadata: true, allowSignedOrPdfa: false })
      const kept = r.candidates.filter((c) => c.readable && c.notes.includes('codes-kept-original'))
      expect(kept.length).toBeGreaterThan(0)
      for (const c of kept) {
        expect(Buffer.from(await rawOf(c.bytes, p1.ref.toString())).equals(Buffer.from(orig1))).toBe(true)
        expect((await rawOf(c.bytes, p2.ref.toString())).length).toBeLessThan(p2.byteLength)
        expect(await codesOf(c.bytes)).toEqual(['https://contoh.id/q/1'])
      }
    } finally {
      spy.mockRestore()
    }
  }, 60_000)

  it('ukuran tampil tidak diketahui: olahan abu-abu tidak dibuat ulang tiap langkah pencarian', async () => {
    const doc = await PDFDocument.load(await makeSharedImagePdf([100, 400]), { updateMetadata: false })
    const bad = doc.context.register(doc.context.stream(new Uint8Array([1, 2, 3, 4]), { Filter: 'FlateDecode' }))
    doc.getPage(1).node.set(PDFName.of('Contents'), bad)
    const pdf = await doc.save()
    expect(listImages(await PDFDocument.load(pdf))[0].maxDisplayPt).toBeNull()
    const spy = vi.spyOn(ops, 'toGray')
    try {
      // Target ini memaksa jalur versi paksa (s > 1), tempat dpi berubah tiap langkah.
      await compressPdf(pdf, { targetBytes: Math.round(pdf.length * 0.11), stripMetadata: true, allowSignedOrPdfa: false })
      // Satu gambar: abu-abu cukup dibuat sekali per pergantian mode, bukan per dpi. Render halaman versi
      // rasterized (600x800 pt di 150 dpi = 1250 px) juga memanggil toGray, tapi bukan olahan gambar.
      expect(spy.mock.calls.filter(([img]) => img.width < 1250).length).toBeLessThanOrEqual(3)
    } finally {
      spy.mockRestore()
    }
  }, 60_000)
})
