import QRCode from 'qrcode'
import {
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFHexString,
  PDFRef,
  PDFString,
  StandardFonts,
  popGraphicsState,
  pushGraphicsState,
  setTextRenderingMode,
  TextRenderingMode,
  concatTransformationMatrix,
  drawObject,
} from '@cantoo/pdf-lib'
import { zlibSync } from 'fflate'
import { encodeImage } from '../src/engine/image/codec'
import type { RawImage } from '../src/engine/types'

// Generator acak deterministik agar tes stabil.
function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}

export function makePhoto(w: number, h: number): RawImage {
  const data = new Uint8ClampedArray(w * h * 4)
  const rand = rng(42)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const n = (rand() - 0.5) * 24
      data[i] = (x / w) * 255 + n
      data[i + 1] = (y / h) * 255 + n
      data[i + 2] = ((x + y) / (w + h)) * 255 + n
      data[i + 3] = 255
    }
  }
  return { data, width: w, height: h }
}

export function makeQrImage(text: string, size: number): RawImage {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const n = qr.modules.size
  const quiet = 4
  const total = n + quiet * 2
  const data = new Uint8ClampedArray(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const mx = Math.floor((x * total) / size) - quiet
      const my = Math.floor((y * total) / size) - quiet
      if (mx >= 0 && my >= 0 && mx < n && my < n && qr.modules.get(my, mx)) {
        const i = (y * size + x) * 4
        data[i] = data[i + 1] = data[i + 2] = 0
      }
    }
  }
  return { data, width: size, height: size }
}

// Pembuat JPEG baseline abu-abu yang sinkron (mozjpeg di WASM bersifat async).
// Tabel Huffman buatan sendiri: DC 12 simbol berkode 4 bit, AC 162 simbol berkode 8 bit.
const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20,
  13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52,
  45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
]
const AC_SYMBOLS: number[] = [0x00, 0xf0]
for (let run = 0; run < 16; run++) for (let size = 1; size <= 10; size++) AC_SYMBOLS.push((run << 4) | size)
const AC_CODE = new Map(AC_SYMBOLS.map((s, i) => [s, i]))
const COS = Array.from({ length: 64 }, (_, k) => Math.cos((((2 * Math.floor(k / 8) + 1) * (k % 8)) * Math.PI) / 16))
const Q = 8

function grayJpeg(img: RawImage): Uint8Array {
  const { width: w, height: h, data } = img
  const out: number[] = [0xff, 0xd8]
  const seg = (marker: number, body: number[]) =>
    out.push(0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body)
  seg(0xdb, [0, ...new Array(64).fill(Q)])
  seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0])
  const dcCounts = new Array(16).fill(0)
  dcCounts[3] = 12
  seg(0xc4, [0x00, ...dcCounts, ...Array.from({ length: 12 }, (_, i) => i)])
  const acCounts = new Array(16).fill(0)
  acCounts[7] = AC_SYMBOLS.length
  seg(0xc4, [0x10, ...acCounts, ...AC_SYMBOLS])
  seg(0xda, [1, 1, 0x00, 0, 63, 0])

  let acc = 0
  let nbits = 0
  const put = (code: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      acc = (acc << 1) | ((code >> i) & 1)
      if (++nbits === 8) {
        out.push(acc)
        if (acc === 0xff) out.push(0)
        acc = 0
        nbits = 0
      }
    }
  }
  const sizeOf = (v: number) => (v === 0 ? 0 : 32 - Math.clz32(Math.abs(v)))
  const putVal = (v: number, s: number) => put(v < 0 ? v + (1 << s) - 1 : v, s)

  let prevDc = 0
  const block = new Float64Array(64)
  for (let by = 0; by < Math.ceil(h / 8); by++) {
    for (let bx = 0; bx < Math.ceil(w / 8); bx++) {
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          const i = (Math.min(h - 1, by * 8 + y) * w + Math.min(w - 1, bx * 8 + x)) * 4
          block[y * 8 + x] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2] - 128
        }
      }
      const coef = new Array<number>(64)
      for (let v = 0; v < 8; v++) {
        for (let u = 0; u < 8; u++) {
          let sum = 0
          for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) sum += block[y * 8 + x] * COS[x * 8 + u] * COS[y * 8 + v]
          const cu = u === 0 ? Math.SQRT1_2 : 1
          const cv = v === 0 ? Math.SQRT1_2 : 1
          coef[v * 8 + u] = Math.round((sum * cu * cv) / 4 / Q)
        }
      }
      const z = ZIGZAG.map((k) => coef[k])
      const diff = z[0] - prevDc
      prevDc = z[0]
      const ds = sizeOf(diff)
      put(ds, 4)
      putVal(diff, ds)
      let run = 0
      for (let k = 1; k < 64; k++) {
        if (z[k] === 0) {
          run++
          continue
        }
        while (run > 15) {
          put(AC_CODE.get(0xf0)!, 8)
          run -= 16
        }
        const s = Math.min(10, sizeOf(z[k]))
        put(AC_CODE.get((run << 4) | s)!, 8)
        putVal(Math.max(-1023, Math.min(1023, z[k])), s)
        run = 0
      }
      if (run > 0) put(AC_CODE.get(0x00)!, 8)
    }
  }
  if (nbits) put(0x7f, 8 - nbits)
  out.push(0xff, 0xd9)
  return Uint8Array.from(out)
}

// JPEG baseline CMYK (4 komponen, marker Adobe) berwarna rata: semua koefisien nol, jadi tiap blok
// cukup "DC selisih 0" (4 bit) + EOB (8 bit). Memakai tabel Huffman yang sama dengan grayJpeg.
export function cmykJpeg(w: number, h: number): Uint8Array {
  const out: number[] = [0xff, 0xd8]
  const seg = (marker: number, body: number[]) =>
    out.push(0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body)
  seg(0xee, [...new TextEncoder().encode('Adobe'), 0, 100, 0, 0, 0, 0, 0]) // transform 0 = CMYK apa adanya
  seg(0xdb, [0, ...new Array(64).fill(Q)])
  seg(0xc0, [8, h >> 8, h & 255, w >> 8, w & 255, 4, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 4, 0x11, 0])
  const dcCounts = new Array(16).fill(0)
  dcCounts[3] = 12
  seg(0xc4, [0x00, ...dcCounts, ...Array.from({ length: 12 }, (_, i) => i)])
  const acCounts = new Array(16).fill(0)
  acCounts[7] = AC_SYMBOLS.length
  seg(0xc4, [0x10, ...acCounts, ...AC_SYMBOLS])
  seg(0xda, [4, 1, 0x00, 2, 0x00, 3, 0x00, 4, 0x00, 0, 63, 0])
  // Kode DC 0 = 0000, kode EOB (simbol 0x00 di urutan 0) = 00000000: 12 bit nol per blok.
  const bits = Math.ceil(w / 8) * Math.ceil(h / 8) * 4 * 12
  for (let i = 0; i < bits >> 3; i++) out.push(0)
  if (bits & 7) out.push(0xff >> (bits & 7))
  out.push(0xff, 0xd9)
  return Uint8Array.from(out)
}

// Menyisipkan segmen APP1 EXIF minimal (satu entri Orientation) ke JPEG buatan sendiri.
export function jpegWithOrientation(img: RawImage, orientation: number, bigEndian = false): Uint8Array {
  const jpeg = grayJpeg(img)
  const tiff = new Uint8Array(26)
  const dv = new DataView(tiff.buffer)
  const le = !bigEndian
  tiff.set([bigEndian ? 0x4d : 0x49, bigEndian ? 0x4d : 0x49])
  dv.setUint16(2, 42, le)
  dv.setUint32(4, 8, le)
  dv.setUint16(8, 1, le) // jumlah entri
  dv.setUint16(10, 0x0112, le) // tag Orientation
  dv.setUint16(12, 3, le) // tipe SHORT
  dv.setUint32(14, 1, le)
  dv.setUint16(18, orientation, le)
  const body = new Uint8Array([...new TextEncoder().encode('Exif\0\0'), ...tiff])
  const seg = new Uint8Array(4 + body.length)
  seg.set([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff])
  seg.set(body, 4)
  const out = new Uint8Array(jpeg.length + seg.length)
  out.set(jpeg.subarray(0, 2))
  out.set(seg, 2)
  out.set(jpeg.subarray(2), 2 + seg.length)
  return out
}
// ---- Fixture PDF (dibuat dengan @cantoo/pdf-lib) ----

export async function makeTextPdf(opts: { withPhoto?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const font = await doc.embedFont(StandardFonts.Helvetica)
  page.drawText('Curriculum Vitae - Budi Santoso', { x: 50, y: 740, size: 20, font })
  page.drawText('Pengalaman kerja sepuluh tahun di bidang administrasi.', { x: 50, y: 700, size: 12, font })
  if (opts.withPhoto) {
    const jpg = await doc.embedJpg(await encodeImage(makePhoto(1200, 900), 'jpeg', 90))
    page.drawImage(jpg, { x: 50, y: 300, width: 400, height: 300 })
  }
  return doc.save()
}

// px: ukuran gambar scan (bawaan 600x800, ~72 dpi di halaman); lebih besar = file lebih berat.
export async function makeScanPdf(opts: { pages: number; ocr?: boolean; qr?: string; px?: [number, number] }): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const photo = makePhoto(...(opts.px ?? [600, 800]))
  if (opts.qr) {
    const qr = makeQrImage(opts.qr, 200)
    for (let y = 0; y < qr.height; y++) {
      for (let x = 0; x < qr.width; x++) {
        const s = (y * qr.width + x) * 4
        const d = ((y + 40) * photo.width + x + 40) * 4
        for (let c = 0; c < 4; c++) photo.data[d + c] = qr.data[s + c]
      }
    }
  }
  const jpg = await doc.embedJpg(await encodeImage(photo, 'jpeg', 80))
  for (let i = 0; i < opts.pages; i++) {
    const page = doc.addPage([600, 800])
    page.drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
    if (opts.ocr) {
      // Teks OCR tak terlihat: render mode 3
      page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.Invisible))
      page.drawText('Surat keterangan hasil pindai', { x: 50, y: 700, size: 14, font })
      page.pushOperators(popGraphicsState())
    }
  }
  return doc.save()
}

export async function makeSignedPdf(opts: { objectStreams?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([600, 800])
  const ctx = doc.context
  const sigValue = ctx.register(
    ctx.obj({
      Type: 'Sig',
      Filter: 'Adobe.PPKLite',
      SubFilter: 'adbe.pkcs7.detached',
      ByteRange: [0, 0, 0, 0],
      Contents: PDFHexString.of('00'),
    }),
  )
  const field = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      FT: 'Sig',
      T: PDFString.of('Signature1'),
      V: sigValue,
      Rect: [0, 0, 0, 0],
      P: page.ref,
    }),
  )
  page.node.set(PDFName.of('Annots'), ctx.obj([field]))
  doc.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: [field], SigFlags: 3 }))
  return doc.save({ useObjectStreams: opts.objectStreams ?? false })
}

export async function makePdfA(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([600, 800])
  const xmp =
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">' +
    '<pdfaid:part>1</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance>' +
    '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
  const stream = doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream))
  return doc.save()
}

export async function makeEncryptedPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([600, 800])
  doc.encrypt({ userPassword: 'rahasia', ownerPassword: 'pemilik' })
  return doc.save()
}

// ---- Fixture PDF untuk daftar gambar (tingkat rendah) ----

// Halaman 600x800 dengan content stream mentah dan resource XObject yang disebut.
function addRawPage(doc: PDFDocument, content: string, xobjects: Record<string, PDFRef>) {
  const ctx = doc.context
  const page = doc.addPage([600, 800])
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.flateStream(content)))
  page.node.set(PDFName.of('Resources'), ctx.obj({ XObject: xobjects }))
}

// Gambar yang sama dipakai di dua halaman dengan lebar tampil berbeda.
export async function makeSharedImagePdf(widths: [number, number]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const jpg = await doc.embedJpg(await encodeImage(makePhoto(400, 300), 'jpeg', 90))
  for (const w of widths) doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: w, height: w * 0.75 })
  return doc.save()
}

// Gambar di dalam Form XObject yang punya /Matrix.
export async function makeFormImagePdf(matrix: number[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const jpg = await doc.embedJpg(await encodeImage(makePhoto(400, 300), 'jpeg', 90))
  const form = ctx.register(
    ctx.flateStream('q 100 0 0 50 0 0 cm /Im0 Do Q', {
      Type: 'XObject',
      Subtype: 'Form',
      BBox: [0, 0, 600, 800],
      Matrix: matrix,
      Resources: { XObject: { Im0: jpg.ref } },
    }),
  )
  addRawPage(doc, '/Fm0 Do', { Fm0: form })
  return doc.save()
}

// Gambar mentah (tanpa JPEG) dengan ruang warna dan kedalaman bit tertentu.
export async function makeRawImagePdf(kind: 'bilevel' | 'cmyk', size = 400): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const ctx = doc.context
  const bilevel = kind === 'bilevel'
  const bytes = new Uint8Array(bilevel ? (size * size) / 8 : size * size * 4)
  const img = ctx.register(
    ctx.flateStream(bytes, {
      Type: 'XObject',
      Subtype: 'Image',
      Width: size,
      Height: size,
      ColorSpace: bilevel ? 'DeviceGray' : 'DeviceCMYK',
      BitsPerComponent: bilevel ? 1 : 8,
    }),
  )
  addRawPage(doc, 'q 200 0 0 200 0 0 cm /Im0 Do Q', { Im0: img })
  return doc.save()
}

// Satu halaman dengan content stream mentah; /Im0 adalah foto 400x300.
export async function makeContentPdf(content: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const jpg = await doc.embedJpg(await encodeImage(makePhoto(400, 300), 'jpeg', 90))
  addRawPage(doc, content, { Im0: jpg.ref })
  return doc.save()
}

// Gambar PNG yang ditanam pdf-lib (Flate tanpa predictor); kalau transparan, ada /SMask.
export async function makePngPdf(opts: { alpha?: boolean; size?: number } = {}): Promise<Uint8Array> {
  const size = opts.size ?? 320
  const doc = await PDFDocument.create()
  const img = makePhoto(size, size)
  if (opts.alpha) for (let i = 3; i < img.data.length; i += 4) img.data[i] = (i >> 2) % 2 ? 128 : 255
  const png = await doc.embedPng(await encodeImage(img, 'png'))
  doc.addPage([600, 800]).drawImage(png, { x: 0, y: 0, width: 300, height: 300 })
  return doc.save()
}

// Gambar Flate dengan predictor buatan tangan. PNG: tipe filter 0-4 bergantian per baris.
// TIFF: selisih dengan piksel di kirinya. Sumber piksel: makePhoto(w, h) (gray = kanal merah).
export async function makePredictorPdf(kind: 'png' | 'tiff', comps: 1 | 3, w = 37, h = 11): Promise<Uint8Array> {
  const photo = makePhoto(w, h)
  const rowBytes = w * comps
  const rows: Uint8Array[] = []
  for (let y = 0; y < h; y++) {
    const row = new Uint8Array(rowBytes)
    for (let x = 0; x < w; x++) for (let c = 0; c < comps; c++) row[x * comps + c] = photo.data[(y * w + x) * 4 + c]
    rows.push(row)
  }
  const out: number[] = []
  rows.forEach((row, y) => {
    const prev = y > 0 ? rows[y - 1] : new Uint8Array(rowBytes)
    const type = y % 5
    if (kind === 'png') out.push(type)
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= comps ? row[i - comps] : 0
      const b = prev[i]
      const c = i >= comps ? prev[i - comps] : 0
      let pred = 0
      if (kind === 'tiff') pred = a
      else if (type === 1) pred = a
      else if (type === 2) pred = b
      else if (type === 3) pred = (a + b) >> 1
      else if (type === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      out.push((row[i] - pred) & 255)
    }
  })
  const doc = await PDFDocument.create()
  const img = doc.context.register(
    doc.context.stream(zlibSync(Uint8Array.from(out)), {
      Type: 'XObject',
      Subtype: 'Image',
      Width: w,
      Height: h,
      ColorSpace: comps === 3 ? 'DeviceRGB' : 'DeviceGray',
      BitsPerComponent: 8,
      Filter: 'FlateDecode',
      DecodeParms: { Predictor: kind === 'png' ? 15 : 2, Colors: comps, Columns: w },
    }),
  )
  addRawPage(doc, 'q 200 0 0 200 0 0 cm /Im0 Do Q', { Im0: img })
  return doc.save()
}

// JPEG abu-abu 64x32 (kiri hitam, kanan putih) dengan EXIF Orientation=3, ditanam apa adanya.
export async function makeExifJpegPdf(): Promise<Uint8Array> {
  const w = 64
  const h = 32
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) data.set([(i % w) < w / 2 ? 0 : 255, (i % w) < w / 2 ? 0 : 255, (i % w) < w / 2 ? 0 : 255, 255], i * 4)
  const doc = await PDFDocument.create()
  const jpg = await doc.embedJpg(jpegWithOrientation({ data, width: w, height: h }, 3))
  doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 200, height: 100 })
  return doc.save()
}

// PDF teks n halaman; halaman ke-i memuat "<label> halaman <i+1>".
export async function makeTextPages(n: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < n; i++) doc.addPage([600, 800]).drawText(`${label} halaman ${i + 1}`, { x: 50, y: 700, size: 20, font })
  return doc.save()
}

// PDF berisi foto JPEG yang membawa Exif berlokasi GPS di dalam stream-nya (seperti foto HP yang dimasukkan ke PDF).
export async function makePdfWithExifJpeg(sidePx: number, filterAsArray = false): Promise<Uint8Array> {
  const jpeg = await encodeImage(makePhoto(sidePx, sidePx), 'jpeg', 80)
  const body = new TextEncoder().encode('Exif\0\0MM\0*GPSLatitude -6.2 lokasi rumah')
  const app1 = Uint8Array.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body])
  const withExif = Uint8Array.from([...jpeg.subarray(0, 2), ...app1, ...jpeg.subarray(2)])
  const doc = await PDFDocument.create()
  const img = await doc.embedJpg(withExif)
  doc.addPage([300, 300]).drawImage(img, { x: 0, y: 0, width: 300, height: 300 })
  // Bentuk /Filter [/DCTDecode] juga sah menurut standar PDF.
  if (filterAsArray) {
    await doc.flush()
    const stream = doc.context.lookup(img.ref)
    if (!(stream instanceof PDFRawStream)) throw new Error('stream gambar tidak ditemukan')
    stream.dict.set(PDFName.of('Filter'), doc.context.obj([PDFName.of('DCTDecode')]))
  }
  return doc.save({ useObjectStreams: false })
}

// Halaman mirip buku cetak: teks padat + gambar CMYK berderau (dilewati mesin sebagai 'unsupported-colorspace'),
// jadi satu-satunya cara mengecilkannya adalah versi halaman jadi gambar.
export async function makeBookCmykPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([595, 842])
  const n = 700
  const raw = new Uint8Array(n * n * 4)
  let x = 1
  for (let i = 0; i < raw.length; i++) raw[i] = (x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 24
  const img = doc.context.register(doc.context.flateStream(raw, { Type: 'XObject', Subtype: 'Image', Width: n, Height: n, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8 }))
  const name = page.node.newXObject('ImC', img)
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(300, 0, 0, 300, 150, 300), drawObject(name), popGraphicsState())
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const line = 'Pada suatu pagi yang cerah, para murid berkumpul di halaman sekolah untuk mendengarkan pengumuman tentang lomba membaca.'
  for (let y = 800; y > 40; y -= 11) page.drawText(line, { x: 40, y, size: 9, font })
  return doc.save()
}

