import { AUTO_JPEG_QUALITY, IMAGE_MIN_SHORT_SIDE_PX, MIN_JPEG_QUALITY, PREFERRED_JPEG_QUALITY } from '../config'
import { readCodes, sameCodes } from '../codes'
import { EngineError, type Candidate, type CandidateKind, type Note, type RawImage } from '../types'
import { sniff } from '../sniff'
import { decodeImage, encodeImage, looksComplete, openedSmaller, stripMetadata } from './codec'
import { flattenAlpha, hasAlpha, looksLikePhonePhoto, resize, toBlackWhite, toGray, whitenBackground } from './ops'

const MAX_Q = 90
const Q_STEP = 5 // pencarian kualitas >= wantQ memakai langkah 5 (lebih sedikit encode); di bawah wantQ (batas bawah) tetap bilangan bulat
const PROBE_PIXELS = 1_000_000
const FORCED_MIN_SHORT_SIDE_PX = 200
const FORCED_MIN_Q = 20
const SAFETY = 0.9 // prediksi sengaja sedikit di bawah target
const AUTO_SKIP_RATIO = 1.5 // auto dilewati bila perkiraannya > 1,5x target
const MAX_ROUNDS = 3 // percobaan awal + 2 koreksi

type Out = 'jpeg' | 'webp'
// quality null = PNG. fit=false hanya dikembalikan saat sudah di skala batas bawah.
type Found = { bytes: Uint8Array; fit: boolean; scale: number; quality: number | null }

// Satu slot saja: hanya skala yang sedang dipakai yang ditahan di memori.
function scaler(base: RawImage) {
  let cur: { scale: number; img: RawImage } | null = null
  return async (scale: number): Promise<RawImage> => {
    if (scale === 1) return base
    if (cur?.scale === scale) return cur.img
    cur = null
    const img = await resize(base, Math.max(1, Math.round(base.width * scale)), Math.max(1, Math.round(base.height * scale)))
    cur = { scale, img }
    return img
  }
}

// Pencarian biner bilangan bulat: kualitas tertinggi yang hasilnya muat di maxBytes.
export async function fitToTarget(
  encode: (q: number) => Promise<Uint8Array>,
  maxBytes: number,
  minQ: number,
  maxQ: number,
): Promise<{ bytes: Uint8Array; quality: number } | null> {
  let lo = minQ, hi = maxQ
  let best: { bytes: Uint8Array; quality: number } | null = null
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const bytes = await encode(mid)
    if (bytes.length <= maxBytes) (best = { bytes, quality: mid }), (lo = mid + 1)
    else hi = mid - 1
  }
  return best
}

// Mencari versi yang muat. Dari skala prediksi: cek kualitas yang diinginkan (wantQ) dulu; kalau tidak muat,
// skala dikoreksi (paling banyak 2 kali, lalu langsung ke batas bawah). Kualitas turun ke minQ hanya di batas bawah.
async function findVariant(
  scaled: (s: number) => Promise<RawImage>, build: (i: RawImage) => RawImage,
  out: Out, max: number, start: number, floor: number, minQ: number, wantQ: number, lossless: boolean, hintQ?: number,
): Promise<Found> {
  let scale = Math.min(1, Math.max(floor, start))
  for (let round = 1; ; round++) {
    const img = build(await scaled(scale))
    const memo = new Map<number, Uint8Array>()
    const enc = async (q: number) => memo.get(q) ?? (memo.set(q, await encodeImage(img, out, q)), memo.get(q)!)
    let hit: { bytes: Uint8Array; quality: number } | null = null
    // Petunjuk dari varian sebelumnya: kalau kualitas itu muat di skala ini, langsung dipakai.
    const hinted = hintQ !== undefined && hintQ >= wantQ
    const atHint = hinted ? await enc(hintQ) : null
    if (atHint && atHint.length <= max) hit = { bytes: atHint, quality: hintQ! }
    else {
      const atWant = await enc(wantQ)
      if (atWant.length <= max) {
        const top = Math.floor(((hinted ? hintQ! - 1 : MAX_Q) - wantQ) / Q_STEP)
        const r = await fitToTarget((i) => enc(wantQ + i * Q_STEP), max, 0, top)
        hit = r && { bytes: r.bytes, quality: wantQ + r.quality * Q_STEP }
      }
      else if (scale > floor) {
        scale = round < MAX_ROUNDS ? Math.max(floor, scale * Math.sqrt(max / atWant.length) * 0.95) : floor
        continue
      } else hit = await fitToTarget(enc, max, minQ, wantQ - 1)
    }

    // PNG hanya dicoba di skala akhir (untuk hitam-putih).
    const png = lossless ? await encodeImage(img, 'png') : null
    if (png && png.length <= max && (!hit || png.length < hit.bytes.length)) return { bytes: png, fit: true, scale, quality: null }
    if (hit) return { bytes: hit.bytes, fit: true, scale, quality: hit.quality }
    const lowest = await enc(minQ)
    return png && png.length < lowest.length
      ? { bytes: png, fit: false, scale, quality: null }
      : { bytes: lowest, fit: false, scale, quality: minQ }
  }
}

async function tileBpp(img: RawImage, out: Out): Promise<number> {
  const tw = Math.min(img.width, Math.round(Math.sqrt(PROBE_PIXELS / 5)))
  const th = Math.min(img.height, Math.round(PROBE_PIXELS / 5 / tw))
  const spots: [number, number][] = [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]
  const data = new Uint8ClampedArray(tw * th * spots.length * 4)
  spots.forEach(([fx, fy], n) => {
    const x0 = Math.round((img.width - tw) * fx), y0 = Math.round((img.height - th) * fy)
    for (let y = 0; y < th; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + tw) * 4), ((n * th + y) * tw) * 4)
  })
  const stack = { data, width: tw, height: th * spots.length }
  return (await encodeImage(stack, out, PREFERRED_JPEG_QUALITY)).length / (stack.width * stack.height)
}

// JPEG/WebP tanpa penanda akhir yang utuh bisa jadi terpotong (bagian bawah abu-abu) atau memang ditulis begitu
// oleh kamera. Tetap diproses kalau decoder sanggup; catatan ini membuat tampilan meminta pengguna memeriksa gambarnya.
// Foto raksasa yang dibuka mengecil juga diberi tahu, karena resolusinya turun walau pengguna tidak memintanya.
const fileNotes = (bytes: Uint8Array, img: RawImage): Note[] => {
  const k = sniff(bytes)
  return [
    ...((k === 'jpeg' || k === 'webp') && !looksComplete(bytes, k) ? ['maybe-truncated' as const] : []),
    ...(openedSmaller(bytes, img) ? ['opened-smaller' as const] : []),
  ]
}

export async function compressImage(
  bytes: Uint8Array,
  opts: { targetBytes: number; output?: Out },
): Promise<{ original: number; candidates: Candidate[]; smallestReadableBytes: number | null }> {
  const max = opts.targetBytes
  if (!Number.isFinite(max) || max <= 0) throw new EngineError('unsupported', 'targetBytes tidak valid')
  const out = opts.output ?? 'jpeg'
  let img = await decodeImage(bytes)
  const baseNotes = fileNotes(bytes, img)
  if (out === 'jpeg' && hasAlpha(img)) (img = flattenAlpha(img)), baseNotes.push('alpha-flattened')
  // 'not-smaller': hasil tetap encode ulang (metadata hilang), tapi tidak lebih kecil dari file asli.
  const make = (kind: CandidateKind, f: Found, forced = false): Candidate => ({
    kind, bytes: f.bytes, readable: f.fit && !forced, forced,
    notes: [...baseNotes, ...(f.bytes.length >= bytes.length ? ['not-smaller' as const] : []), ...(f.scale !== 1 ? ['resized' as const] : []),
      ...(f.quality !== null ? [`q:${f.quality}` as const] : []),
      ...(f.quality !== null && f.quality < PREFERRED_JPEG_QUALITY ? ['below-preferred-quality' as const] : [])],
  })

  // Asli sudah muat: cukup buang metadatanya tanpa encode ulang (piksel sama, kode tetap terbaca).
  // Hanya kalau formatnya sama dengan format hasil (portal bisa mewajibkan JPG).
  const fits = bytes.length <= max
  const stripped = fits && sniff(bytes) === out ? stripMetadata(bytes) : null
  if (stripped) return { original: bytes.length, candidates: [{ kind: 'auto', bytes: stripped, readable: true, forced: false, notes: baseNotes }], smallestReadableBytes: null }

  // QR/barcode yang terbaca di asli harus tetap terbaca (spesifikasi "masih terbaca"). Dibaca sekali dari asli;
  // tanpa kode, pemeriksaan per kandidat dilewati.
  const codes = await readCodes(img)
  const keepsCodes = async (b: Uint8Array) => !codes.length || sameCodes(await readCodes(await decodeImage(b)).catch(() => []), codes)

  // Probe 1 (prediksi skala): turunkan ke ~1 MP, ukur byte per piksel.
  const fullPixels = img.width * img.height
  const small = fullPixels <= PROBE_PIXELS
  const probeImg = small
    ? img
    : await resize(img, Math.round(img.width * Math.sqrt(PROBE_PIXELS / fullPixels)), Math.round(img.height * Math.sqrt(PROBE_PIXELS / fullPixels)))
  const probeBytes = (await encodeImage(probeImg, out, PREFERRED_JPEG_QUALITY)).length
  const bpp = probeBytes / (probeImg.width * probeImg.height)
  // Probe 2 (prediksi ukuran penuh): ~5 petak beresolusi asli (tengah + dekat 4 pojok) ditumpuk jadi satu gambar,
  // supaya tengah yang ramai di latar polos tidak salah menyingkirkan langkah otomatis. Gambar <= 1 MP memakai probe 1.
  const predictedFull = small ? bpp * fullPixels : (await tileBpp(img, out)) * fullPixels
  const predictedScaleFull = bpp * fullPixels

  // Langkah otomatis: tanpa resize, selalu hasil encode ulang (bersih dari metadata). Dilewati bila jelas tidak muat,
  // kecuali asli sudah muat (taksiran bisa meleset untuk gambar yang sudah sangat ringkas).
  if (fits || predictedFull <= AUTO_SKIP_RATIO * max) {
    let auto = await encodeImage(img, out, AUTO_JPEG_QUALITY)
    let q = AUTO_JPEG_QUALITY
    // Asli sudah lebih kecil (mis. JPEG yang sudah dioptimalkan): coba juga kualitas PREFERRED, ambil yang terkecil.
    if (auto.length >= bytes.length) {
      const alt = await encodeImage(img, out, PREFERRED_JPEG_QUALITY)
      if (alt.length < auto.length) (auto = alt), (q = PREFERRED_JPEG_QUALITY)
    }
    if (auto.length <= max && (await keepsCodes(auto))) {
      return { original: bytes.length, candidates: [make('auto', { bytes: auto, fit: true, scale: 1, quality: q })], smallestReadableBytes: null }
    }
  }

  const short = Math.min(img.width, img.height)
  const floor = short > IMAGE_MIN_SHORT_SIDE_PX ? IMAGE_MIN_SHORT_SIDE_PX / short : 1
  // Asli muat: mulai dari skala 1, supaya versi tanpa resize (kualitas >= PREFERRED) diutamakan bila muat.
  const predicted = fits ? 1 : Math.min(1, Math.max(floor, Math.sqrt((SAFETY * max) / predictedScaleFull)))
  const scaled = scaler(img)

  const variants: [CandidateKind, (i: RawImage) => RawImage, boolean][] = [
    ['color', (i) => i, false],
    ['gray', toGray, false],
    ['bw', toBlackWhite, true],
  ]
  if (looksLikePhonePhoto(img)) variants.push(['whitened', whitenBackground, false])

  const candidates: Candidate[] = []
  const floorSizes: number[] = []
  let start = predicted
  let hintQ: number | undefined
  for (const [kind, build, lossless] of variants) {
    const f = await findVariant(scaled, build, out, max, start, floor, MIN_JPEG_QUALITY, PREFERRED_JPEG_QUALITY, lossless, hintQ)
    // Skala dan kualitas hasil 'color' jadi titik awal varian lain (hampir selalu tidak lebih besar).
    if (kind === 'color') (start = f.scale), (hintQ = f.quality ?? undefined)
    // Kode yang hilang = tidak terbaca: tidak ditawarkan, dan ukurannya tidak dihitung sebagai terbaca.
    if (!(await keepsCodes(f.bytes))) continue
    floorSizes.push(f.bytes.length)
    if (f.fit) candidates.push(make(kind, f))
  }
  if (candidates.length > 0) return { original: bytes.length, candidates, smallestReadableBytes: null }

  // Tidak ada yang terbaca: versi paksa mulai dari batas terbaca, boleh turun sampai 200 px / kualitas 20.
  const forcedFloor = short > FORCED_MIN_SHORT_SIDE_PX ? Math.min(floor, FORCED_MIN_SHORT_SIDE_PX / short) : 1
  for (const [kind, build] of variants.filter(([k]) => k === 'gray' || k === 'color')) {
    const f = await findVariant(scaled, build, out, max, floor, forcedFloor, FORCED_MIN_Q, FORCED_MIN_Q, false)
    if (f.fit) candidates.push(make(kind, f, true))
  }
  return { original: bytes.length, candidates, smallestReadableBytes: floorSizes.length ? Math.min(...floorSizes) : null }
}

export async function convertImage(
  bytes: Uint8Array,
  to: 'jpeg' | 'png' | 'webp' | 'avif',
  quality = AUTO_JPEG_QUALITY,
): Promise<{ bytes: Uint8Array; notes: Note[] }> {
  let img = await decodeImage(bytes)
  const notes = fileNotes(bytes, img)
  if (to === 'jpeg' && hasAlpha(img)) (img = flattenAlpha(img)), notes.push('alpha-flattened')
  return { bytes: await encodeImage(img, to, quality), notes }
}
