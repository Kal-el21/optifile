import { PDFDict, PDFDocument, PDFObjectCopier, PDFRawStream, type PDFRef } from '@cantoo/pdf-lib'
import { unzlibSync } from 'fflate'
import {
  AUTO_JPEG_QUALITY, AUTO_MIN_DPI, FLOOR_DPI_SCAN_BW, FLOOR_DPI_SCAN_COLOR, FLOOR_DPI_TEXT_IMAGE,
  MIN_JPEG_QUALITY, PREFERRED_JPEG_QUALITY, SCAN_IMAGE_COVERAGE,
} from '../config'
import { isFewColors, looksLikePhonePhoto, scaleToMaxDpi, toBlackWhite, toGray, whitenBackground } from '../image/ops'
import { EngineError, type Candidate, type CandidateKind, type Note, type RawImage } from '../types'
import { listImages, prefilterImage, type ImageEntry, type SkipReason } from './images'
import { inspectPdf, type PdfInfo } from './inspect'
import { loadPdfjs } from './pdfjs'
import { renderPage } from './render'
import { cutPageLinks, noStrayPages } from './tools'
import { decodePdfImage, encodeGrayJpeg, loadDoc, replacePdfImage, savePdf, stripPdfMetadata, type Replacement } from './rewrite'
import { collectExpectations, verifyPdf, type VerifyExpect, type VerifyResult } from './verify'

export type PdfCompressOptions = { targetBytes: number; stripMetadata: boolean; allowSignedOrPdfa: boolean }
export type PdfCompressResult = {
  info: PdfInfo
  original: number
  candidates: Candidate[]
  smallestReadableBytes: number | null
  // true: ukuran terkecil terbaca berasal dari versi halaman jadi gambar (teks tidak bisa dicari/disalin lagi).
  smallestReadableTextLost?: boolean
  skipped: { reason: SkipReason; count: number }[]
}

const SEARCH_STEPS = 7 // s = 1 dulu, lalu 6 langkah biner
const AIM = 0.95 // taksiran mengincar sedikit di bawah target
const NEAR = 0.9 // hasil >= 90% target dianggap cukup dekat; pencarian berhenti (hemat waktu di HP)
const CODE_RETRY_STEP = 0.1
const FORCED_MIN_DPI = 50
const FORCED_MIN_Q = 20

type Mode = 'auto' | 'color' | 'gray' | 'bw' | 'whitened'
type Plan = { entry: ImageEntry; scan: boolean; photo: boolean }
export type Written = { ref: PDFRef; width: number; height: number }
type Built = { bytes: Uint8Array; written: Written[]; minQ: number; resized: boolean }

// Pemetaan s (keputusan pemilik: resolusi turun dulu, kualitas < 70 hanya di batas resolusi):
//  s 0..0,5  dpi 200 -> batas, kualitas 85
//  s 0,5..1  dpi = batas, kualitas 85 -> 40
//  s 1..2    versi paksa: dpi batas -> 50, kualitas 40 -> 20
// Semua dpi dibatasi dpi asli gambar, supaya rentang s tidak terbuang di wilayah yang tidak mengubah apa pun.
export function paramsAt(s: number, floor: number, native: number): { dpi: number; q: number } {
  const top = Math.min(AUTO_MIN_DPI, native)
  const low = Math.min(floor, native)
  if (s <= 0.5) return { dpi: Math.max(low, top - (top - low) * s * 2), q: AUTO_JPEG_QUALITY }
  if (s <= 1) return { dpi: low, q: Math.round(AUTO_JPEG_QUALITY - (AUTO_JPEG_QUALITY - MIN_JPEG_QUALITY) * (s - 0.5) * 2) }
  const t = Math.min(1, s - 1)
  return { dpi: low - (low - Math.min(FORCED_MIN_DPI, low)) * t, q: Math.round(MIN_JPEG_QUALITY - (MIN_JPEG_QUALITY - FORCED_MIN_Q) * t) }
}

const floorOf = (p: Plan, mode: Mode) => (!p.scan ? FLOOR_DPI_TEXT_IMAGE : mode === 'bw' ? FLOOR_DPI_SCAN_BW : FLOOR_DPI_SCAN_COLOR)
// pt per piksel di sumbu yang paling besar: gambar yang ditarik tidak boleh jatuh di bawah batas dpi di sumbu mana pun.
// null = ukuran tampil tidak diketahui.
const ptPerPx = (e: ImageEntry) => (e.maxDisplayPt ? Math.max(e.maxDisplayPt.width / e.width, e.maxDisplayPt.height / e.height) : null)
const isGrayCs = (e: ImageEntry) => e.colorSpace === 'DeviceGray' || e.colorSpace === 'ICCBased:1'

// Tanpa kualitas: kualitas ditambahkan saat encode supaya hasil olahan bisa dipakai ulang antar-percobaan.
function replacement(mode: Mode, p: Plan, img: RawImage): Replacement {
  if (mode === 'bw' && p.scan) return { mode: 'bilevel', image: toBlackWhite(img) }
  if (mode === 'gray' || mode === 'bw' || isGrayCs(p.entry)) return { mode: 'jpeg-gray', image: toGray(img) }
  if (mode === 'whitened' && p.scan) return { mode: 'jpeg-color', image: whitenBackground(img) }
  return { mode: 'jpeg-color', image: img }
}

// Gambar pengganti harus bisa dibaca ulang dari file hasil dengan ukuran yang sama.
// pdf.js menggambar gambar rusak sebagai putih tanpa error, jadi verifyPdf saja tidak cukup.
export async function decodesBack(bytes: Uint8Array, written: Written[]): Promise<boolean> {
  if (!written.length) return true
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false })
    const entries = new Map(listImages(doc).map((e) => [e.ref.toString(), e]))
    for (const w of written) {
      const e = entries.get(w.ref.toString())
      if (!e || e.width !== w.width || e.height !== w.height) return false
      if (e.bpc === 1) {
        // Hitam-putih 1 bit tidak didukung decodePdfImage: cukup pastikan panjang hasil inflate tepat.
        const s = doc.context.lookup(e.ref)
        if (!(s instanceof PDFRawStream) || unzlibSync(s.getContents()).length !== ((e.width + 7) >> 3) * e.height) return false
      } else if (!(await decodePdfImage(doc, e))) return false
    }
    return true
  } catch {
    return false
  }
}

export async function compressPdf(bytes: Uint8Array, opts: PdfCompressOptions): Promise<PdfCompressResult> {
  const max = opts.targetBytes
  if (!Number.isFinite(max) || max <= 0) throw new EngineError('unsupported', 'targetBytes tidak valid')
  const info = await inspectPdf(bytes)
  if ((info.signed || info.pdfa) && !opts.allowSignedOrPdfa) throw new EngineError('unsupported', 'signed-or-pdfa')
  // Kalau gagal, biarkan error naik: expect kosong akan mematikan pemeriksaan teks dan kode.
  const expect = await collectExpectations(bytes, { textPages: info.hasText.flatMap((t, i) => (t ? [i] : [])) })

  const source = await loadDoc(bytes)
  const pageArea = source.getPages().map((pg) => pg.getWidth() * pg.getHeight())
  const skipCount = new Map<SkipReason, number>()
  const skip = (r: SkipReason) => skipCount.set(r, (skipCount.get(r) ?? 0) + 1)

  // Hanya satu gambar asli hasil decode yang ditahan di memori (gambar yang sedang diproses).
  let slot: { key: string; img: RawImage | null } | null = null
  const original = async (e: ImageEntry) => {
    const key = e.ref.toString()
    if (slot?.key !== key) {
      slot = null // lepas gambar sebelumnya sebelum decode berikutnya
      slot = { key, img: await decodePdfImage(source, e) }
    }
    return slot.img
  }

  const plans: Plan[] = []
  for (const entry of listImages(source)) {
    if (!entry.pages.length) continue // tidak digambar di halaman mana pun
    const reason = prefilterImage(entry)
    if (reason) {
      skip(reason)
      continue
    }
    try {
      // Pemeriksaan warna memakai gambar asli resolusi penuh: hasil resize menambah abu-abu di tepi garis.
      const img = await original(entry)
      if (!img) continue // tidak bisa dibaca dengan setia: biarkan apa adanya
      const d = entry.maxDisplayPt
      // Gambar halaman scan tidak pernah dilewati karena sedikit warna; kodenya dijaga lewat verifikasi.
      // Ragu (juga dipakai di halaman teks) = bukan gambar scan, supaya batas dpi yang lebih tinggi berlaku.
      const scan = !!d && entry.pages.every((p) => info.pages[p] === 'scan' && d.width * d.height >= SCAN_IMAGE_COVERAGE * pageArea[p])
      if (!scan && isFewColors(img)) {
        skip('few-colors')
        continue
      }
      plans.push({ entry, scan, photo: scan && looksLikePhonePhoto(img) })
    } catch {
      // Gagal diolah (mis. memori habis): gambar ini dibiarkan apa adanya
    }
  }

  // Satu hasil olahan (skala + warna) disimpan: di s > 0,5 dpi tetap, jadi pencarian cukup encode ulang.
  let made: { key: string; r: Replacement } | null = null
  const prepare = async (p: Plan, mode: Mode, dpi: number): Promise<Replacement | null> => {
    const k = ptPerPx(p.entry)
    // Ukuran tampil tidak diketahui: dpi tidak berpengaruh, jadi tidak ikut kunci (olahan dipakai ulang).
    const key = `${p.entry.ref}|${mode}|${k ? dpi : 0}`
    if (made?.key === key) return made.r
    made = null
    let img = await original(p.entry)
    if (!img) return null
    // Ukuran tampil tidak diketahui: resolusi tidak pernah diturunkan, hanya kualitas/warna.
    if (k) img = await scaleToMaxDpi(img, p.entry.width * k, dpi)
    made = { key, r: replacement(mode, p, img) }
    return made.r
  }

  // Urutan gambar dibalik tiap percobaan: gambar terakhir percobaan sebelumnya diproses lebih dulu, jadi
  // hasil decode (dan olahan, kalau mode/dpi sama) yang masih ditahan langsung terpakai tanpa memori tambahan.
  // Isi file hasil tidak bergantung pada urutan ini (gambar ditulis ke ref masing-masing).
  let reversed = false
  // Setiap percobaan memuat ulang file asli agar tidak saling mencemari.
  // sOf null = gambar itu dibiarkan asli.
  const build = async (mode: Mode, sOf: (p: Plan) => number | null): Promise<Built> => {
    const doc = await loadDoc(bytes)
    const out: Built = { bytes, written: [], minQ: Infinity, resized: false }
    reversed = !reversed
    for (const p of reversed ? [...plans].reverse() : plans) {
      const s = sOf(p)
      if (s === null) continue
      const k = ptPerPx(p.entry)
      const { dpi, q } = paramsAt(s, floorOf(p, mode), k ? 72 / k : Infinity)
      try {
        const prepared = await prepare(p, mode, dpi)
        if (!prepared) continue
        const r = { ...prepared, quality: q }
        if ((await replacePdfImage(doc, p.entry, r)) < p.entry.byteLength) {
          out.written.push({ ref: p.entry.ref, width: r.image.width, height: r.image.height })
          if (r.mode !== 'bilevel') out.minQ = Math.min(out.minQ, q)
          if (r.image.width !== p.entry.width) out.resized = true
        }
      } catch {
        // Satu gambar gagal (encode/resize): dibiarkan apa adanya, gambar lain tetap diproses.
        // replacePdfImage baru menulis setelah encode berhasil, jadi dokumen tidak setengah berubah.
      }
    }
    if (opts.stripMetadata) stripPdfMetadata(doc)
    out.bytes = await savePdf(doc)
    return out
  }

  const check = async (b: Built, exp: VerifyExpect): Promise<VerifyResult> =>
    (await decodesBack(b.bytes, b.written)) ? verifyPdf(b.bytes, exp) : { ok: false, reason: 'render' }

  const make = (kind: CandidateKind, b: Built, forced = false, extra: Note[] = []): Candidate => ({
    kind, bytes: b.bytes, readable: !forced, forced,
    notes: [...extra, ...((kind === 'gray' || kind === 'bw') && info.pages.includes('text') ? ['photos-only' as const] : []), ...(b.resized ? ['resized' as const] : []),
      ...(b.minQ < Infinity ? [`q:${b.minQ}` as const] : []), ...(b.minQ < PREFERRED_JPEG_QUALITY ? ['below-preferred-quality' as const] : [])],
  })
  const result = (candidates: Candidate[], smallestReadableBytes: number | null = null, smallestReadableTextLost = false): PdfCompressResult => ({
    info, original: bytes.length, candidates, smallestReadableBytes, ...(smallestReadableTextLost && { smallestReadableTextLost }), skipped: [...skipCount].map(([reason, count]) => ({ reason, count })),
  })

  // Langkah otomatis (s = 0)
  let auto: Built | null = await build('auto', () => 0)
  if (auto.bytes.length <= max && (await check(auto, expect)).ok) return result([make('auto', auto)])
  // Sesudah ini hanya ukurannya yang dipakai: byte hasil otomatis dilepas, tidak ditahan selama pencarian.
  const autoSize = auto.bytes.length
  auto = null

  // Nilai s terkecil (kualitas terbaik) yang muat, dicari di [lo, hi]. Kalau hi pun tidak muat, b = top (tidak muat).
  // Titik uji ditaksir dari ukuran di kedua ujung (skala log), dijaga tetap di 10-90% selang; tanpa ukuran lo = biner biasa.
  // Catatan: taksiran ini memangkas jumlah encode/resize yang mahal di HP; tetap maksimal 7 percobaan seperti pencarian biner.
  const search = async (mode: Mode, lo: number, hi: number, loSize = NaN): Promise<{ b: Built; s: number; top: Built }> => {
    const top = await build(mode, () => hi)
    let best = top
    if (top.bytes.length > max) return { b: top, s: hi, top }
    // Paling tidak satu s di dalam selang selalu diuji: top (kualitas terendah) yang kebetulan dekat target
    // tidak boleh menghentikan pencarian; NEAR hanya berlaku untuk hasil di dalam selang.
    for (let i = 1; i < SEARCH_STEPS && (best === top || best.bytes.length < NEAR * max); i++) {
      const f = Math.log(loSize / (AIM * max)) / Math.log(loSize / best.bytes.length)
      // Batas resolusi/kualitas (s = 0,5) diuji dulu: memakai gambar berskala yang sama dengan s = 1, dan taksiran tidak melintasi dua wilayah.
      const mid = lo < 0.5 && hi > 0.5 ? 0.5 : lo + (hi - lo) * (Number.isFinite(f) ? Math.min(0.9, Math.max(0.1, f)) : 0.5)
      const b = await build(mode, () => mid)
      // Ukuran persis sama = s tidak berpengaruh lagi di wilayah ini (mis. hitam-putih yang sudah di batas dpi): berhenti.
      if (b.bytes.length === best.bytes.length) break
      if (b.bytes.length <= max) (best = b), (hi = mid)
      else (lo = mid), (loSize = b.bytes.length)
    }
    return { b: best, s: hi, top }
  }

  const kinds: Mode[] = ['color', 'gray', ...(plans.some((p) => p.scan) ? (['bw'] as const) : []), ...(plans.some((p) => p.photo) ? (['whitened'] as const) : [])]
  const candidates: Candidate[] = []
  // Hasil yang persis sama dengan kandidat sebelumnya tidak ditawarkan dua kali.
  const push = (c: Candidate) => {
    if (!candidates.some((o) => o.bytes.length === c.bytes.length && o.bytes.every((v, i) => v === c.bytes[i]))) candidates.push(c)
  }
  // Hasil s = 1 yang tidak muat: hanya ukurannya yang disimpan (byte dilepas), dibangun ulang saat diperiksa.
  const overTarget: { kind: Mode; size: number }[] = []
  for (const kind of kinds) {
    const { b, s, top } = await search(kind, 0, 1, autoSize)
    if (top.bytes.length > max) {
      overTarget.push({ kind, size: top.bytes.length })
      continue
    }
    let best = b
    let v = await check(best, expect)
    const extra: Note[] = []
    // Kode hilang: naikkan kualitas gambar di halaman itu sekali (s turun 0,1). Masih hilang: gambar di
    // halaman yang gagal dibiarkan asli (spesifikasi 6.5) dan pengguna diberi tahu lewat catatan.
    if (!v.ok && v.reason === 'codes' && v.page !== undefined) {
      const bad = new Set([v.page])
      const on = (p: Plan) => p.entry.pages.some((x) => bad.has(x))
      best = await build(kind, (p) => (on(p) ? Math.max(0, s - CODE_RETRY_STEP) : s))
      const retry = best.bytes.length <= max ? await check(best, expect) : v
      if (!retry.ok && retry.reason === 'codes' && retry.page !== undefined) bad.add(retry.page)
      v = retry
      if (!v.ok && v.reason === 'codes') {
        best = await build(kind, (p) => (on(p) ? null : s))
        v = best.bytes.length <= max ? await check(best, expect) : v
        extra.push('codes-kept-original')
      }
    }
    if (v.ok) push(make(kind as CandidateKind, best, false, extra))
  }
  if (candidates.length) return result(candidates)

  // Ukuran versi rasterized terkecil yang terbaca tapi tidak muat: ikut dihitung sebagai "terkecil terbaca".
  let rasterSmallest: number | null = null
  if (info.pages.includes('text')) {
    const gray = plans.some((p) => p.scan) ? await build('gray', () => 1) : null
    // Halaman scan abu-abu dipakai ulang di tiap percobaan, jadi cukup diperiksa sekali.
    if (!gray || (await decodesBack(gray.bytes, gray.written))) {
      const at = (q: number) => rasterize(bytes, info, opts.stripMetadata, gray, q)
      const readable = async (r: Built | null) => !!r && (await check(r, { ...expect, textPages: [] })).ok
      // Kualitas tertinggi yang muat, dicari di [MIN_JPEG_QUALITY, PREFERRED_JPEG_QUALITY] seperti versi lain.
      // Catatan: tiap percobaan merender ulang halaman (memori tetap satu halaman, maksimal 4 render);
      // render sekali lalu encode beberapa kualitas akan menahan semua halaman di memori sekaligus.
      let r = await at(PREFERRED_JPEG_QUALITY)
      let low: Built | null = null
      if (r && r.bytes.length > max) {
        low = await at(MIN_JPEG_QUALITY)
        if (low && low.bytes.length <= max) {
          let [lo, hi] = [MIN_JPEG_QUALITY, PREFERRED_JPEG_QUALITY]
          r = low
          for (let i = 0; i < 2 && hi - lo > 5; i++) {
            const mid = Math.round((lo + hi) / 2)
            const m = await at(mid)
            if (m && m.bytes.length <= max) (r = m), (lo = mid)
            else hi = mid
          }
        } else {
          // Tidak ada yang muat: catat ukuran terkecil yang terbaca, lalu lepas bytes-nya.
          const near = low ?? r
          if (await readable(near)) rasterSmallest = near.bytes.length
          r = low = null
        }
      }
      if (r && r.bytes.length <= max) {
        if (await readable(r)) return result([make('rasterized', r, false, ['text-lost'])])
        // Kualitas tengah bisa merusak QR; kualitas terendah yang muat diperiksa sendiri.
        if (low && low !== r && (await readable(low))) return result([make('rasterized', low, false, ['text-lost'])])
      }
    }
  }

  // Ukuran terkecil yang benar-benar terbaca: hanya hasil s = 1 yang lolos pemeriksaan (selalu > target).
  let smallest: number | null = null
  for (const t of overTarget.sort((a, b) => a.size - b.size)) {
    const again = await build(t.kind, () => 1)
    if ((await check(again, expect)).ok) {
      smallest = again.bytes.length
      break
    }
  }
  const textLost = rasterSmallest !== null && (smallest === null || rasterSmallest < smallest)
  if (textLost) smallest = rasterSmallest

  // Versi paksa: melewati batas terbaca (s > 1) sampai 50 dpi / kualitas 20. Hanya kalau benar-benar
  // mengubah gambar dan muat di target; kalau tidak, tidak ada kandidat paksa.
  const { b } = await search('gray', 1, 2)
  if (b.written.length && b.bytes.length <= max && (await check(b, expect)).ok) push(make('gray', b, true))
  return result(candidates, smallest, textLost)
}

// Halaman teks dirender abu-abu di FLOOR_DPI_TEXT_IMAGE dengan kualitas q; halaman scan diambil dari hasil 'gray'.
async function rasterize(original: Uint8Array, info: PdfInfo, strip: boolean, gray: Built | null, q: number): Promise<Built | null> {
  const src = await loadDoc(gray?.bytes ?? original)
  const out = await PDFDocument.create({ updateMetadata: false })
  const scanIdx = info.pages.flatMap((k, i) => (k === 'scan' ? [i] : []))
  // Disalin sekaligus supaya gambar yang dipakai beberapa halaman tidak tergandakan.
  const copied = new Map((await out.copyPages(src, scanIdx)).map((pg, n) => [scanIdx[n], pg]))
  const written: Written[] = []
  const pdf = await loadPdfjs(original)
  try {
    for (let i = 0; i < info.pageCount; i++) {
      const pg = copied.get(i)
      if (pg) {
        out.addPage(pg)
        continue
      }
      // Ukuran halaman diambil dari halaman asli: render halaman besar bisa dibatasi di bawah FLOOR_DPI_TEXT_IMAGE.
      const { width: w, height: h } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 })
      const img = toGray(await renderPage(pdf, i, FLOOR_DPI_TEXT_IMAGE))
      // Halaman yang terlalu besar tidak bisa dijadikan gambar yang masih terbaca: lebih baik tidak ada versi ini.
      if (img.width < Math.floor((w / 72) * FLOOR_DPI_TEXT_IMAGE)) return null
      const jpg = await out.embedJpg(await encodeGrayJpeg(img, q))
      out.addPage([w, h]).drawImage(jpg, { x: 0, y: 0, width: w, height: h })
      written.push({ ref: jpg.ref, width: img.width, height: img.height })
    }
  } finally {
    await pdf.loadingTask.destroy()
  }
  // Info dokumen ikut dibawa kalau metadata tidak diminta dihapus.
  // Tautan halaman scan (/Dest, /P, ...) menyeret halaman teks asli ikut tersalin: diputus supaya terbuang saat disimpan.
  cutPageLinks(out)
  const meta = src.context.lookup(src.context.trailerInfo.Info)
  if (!strip && meta instanceof PDFDict) out.context.trailerInfo.Info = out.context.register(PDFObjectCopier.for(src.context, out.context).copy(meta))
  // Halaman scan bisa disalin dari file asli yang belum dibersihkan: metadatanya dibuang di sini.
  if (strip) stripPdfMetadata(out)
  const saved = await savePdf(out)
  // Rujukan lain (kunci yang tidak diputus) masih bisa menyeret halaman teks asli: lebih baik tanpa versi ini.
  if (!(await noStrayPages(saved))) return null
  return { bytes: saved, written, minQ: Math.min(gray?.minQ ?? Infinity, q), resized: true }
}
