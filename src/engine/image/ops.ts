import resizeWasm from '@jsquash/resize'
import { FEW_COLORS_COVERAGE, FEW_COLORS_MAX } from '../config'
import type { RawImage } from '../types'

const GRAY_TOLERANCE = 16 // selisih kanal maksimum yang masih dianggap abu-abu
const GRAYISH_SHARE = 0.98 // porsi piksel abu-abu agar gambar dianggap abu-abu
const BLOCK = 32 // ukuran blok estimasi latar
const WHITE_PERCENTILE = 0.9
const MIN_WHITE_LEVEL = 96 // cegah blok penuh teks "diputihkan"
const PHOTO_CORNER_LUMA = 230
const PHOTO_CORNER_SPREAD = 15
const SAMPLE_PIXELS = 250_000 // colorStats/looksLikePhonePhoto memeriksa paling banyak segini piksel

export const luma = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
const blank = (img: RawImage): RawImage => ({ data: new Uint8ClampedArray(img.data.length), width: img.width, height: img.height })

// Tabel konversi sRGB <-> linear. Resize dikerjakan di ruang linear (sama seperti bawaan jSquash),
// supaya garis tipis tidak menjadi lebih gelap/tebal setelah diperkecil.
const LIN_STEPS = 16384
const TO_LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
const TO_SRGB = Uint8ClampedArray.from({ length: LIN_STEPS + 1 }, (_, i) => {
  const l = i / LIN_STEPS
  return Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055))
})
const toSrgb = (l: number) => TO_SRGB[Math.round(Math.min(1, Math.max(0, l)) * LIN_STEPS)]

const lanczos3 = (x: number) => {
  if (x === 0) return 1
  if (x <= -3 || x >= 3) return 0
  const p = Math.PI * x
  return (3 * Math.sin(p) * Math.sin(p / 3)) / (p * p)
}

// Bobot lanczos3 per piksel keluaran (indeks awal + bobot ternormalisasi, jendela dipotong di tepi).
// span = lebar sebenarnya yang ditutup masukan (dalam piksel masukan); setelah rata-rata blok, blok terakhir
// bisa tidak penuh sehingga span < inSize.
function lanczosWeights(inSize: number, outSize: number, span = inSize) {
  const f = Math.min(1, outSize / span) // saat memperkecil, kernel dilebarkan
  const support = 3 / f
  const taps = Math.ceil(support * 2) + 1
  const start = new Int32Array(outSize)
  const count = new Int32Array(outSize)
  const w = new Float32Array(outSize * taps)
  for (let o = 0; o < outSize; o++) {
    const c = ((o + 0.5) * span) / outSize - 0.5
    const lo = Math.max(0, Math.ceil(c - support))
    const hi = Math.min(inSize - 1, Math.floor(c + support))
    let sum = 0
    for (let i = lo; i <= hi; i++) sum += w[o * taps + i - lo] = lanczos3((i - c) * f)
    for (let i = lo; i <= hi; i++) w[o * taps + i - lo] /= sum
    start[o] = lo
    count[o] = hi - lo + 1
  }
  return { start, count, w, taps }
}

// Lanczos3 di ruang linear untuk gambar tanpa transparansi, diproses per baris keluaran.
// Memori tambahan: cincin V.taps baris masukan (Float32, 12 B/piksel) + satu baris + tabel bobot.
// Catatan: dibuat sendiri karena jalur linear jSquash (powf per piksel) 3-4x lebih lambat; hasilnya diuji
// tetap setara (PSNR) dengan jSquash. Gambar berkanal alpha tetap lewat jSquash (butuh premultiply).
function resizeOpaque(img: RawImage, ow: number, oh: number, spanW = img.width, spanH = img.height): RawImage {
  const { width: iw, height: ih, data } = img
  const H = lanczosWeights(iw, ow, spanW), V = lanczosWeights(ih, oh, spanH)
  const n = iw * 3
  // Baris masukan yang sudah linear disimpan di cincin seukuran jendela kernel: tiap baris dikonversi sekali.
  const ring = new Float32Array(V.taps * n)
  const ringRow = new Int32Array(V.taps).fill(-1)
  const row = new Float32Array(n)
  const out = new Uint8ClampedArray(ow * oh * 4)
  for (let oy = 0; oy < oh; oy++) {
    const c = V.count[oy], wb = oy * V.taps, y0 = V.start[oy]
    const at = (t: number) => ((y0 + t) % V.taps) * n
    for (let t = 0; t < c; t++) {
      const y = y0 + t, base = at(t)
      if (ringRow[y % V.taps] === y) continue
      ringRow[y % V.taps] = y
      for (let i = 0, si = y * iw * 4; i < n; i += 3, si += 4) {
        ring[base + i] = TO_LINEAR[data[si]]
        ring[base + i + 1] = TO_LINEAR[data[si + 1]]
        ring[base + i + 2] = TO_LINEAR[data[si + 2]]
      }
    }
    // Empat tap sekaligus: baris akumulasi lebih jarang ditulis (~20% lebih cepat).
    row.fill(0)
    let t = 0
    for (; t + 3 < c; t += 4) {
      const k0 = V.w[wb + t], k1 = V.w[wb + t + 1], k2 = V.w[wb + t + 2], k3 = V.w[wb + t + 3]
      const b0 = at(t), b1 = at(t + 1), b2 = at(t + 2), b3 = at(t + 3)
      for (let i = 0; i < n; i++) row[i] += k0 * ring[b0 + i] + k1 * ring[b1 + i] + k2 * ring[b2 + i] + k3 * ring[b3 + i]
    }
    for (; t < c; t++) {
      const k = V.w[wb + t], b = at(t)
      for (let i = 0; i < n; i++) row[i] += k * ring[b + i]
    }
    for (let ox = 0, di = oy * ow * 4; ox < ow; ox++, di += 4) {
      let r = 0, g = 0, b = 0
      for (let t = 0, s = H.start[ox] * 3, wi = ox * H.taps; t < H.count[ox]; t++, s += 3, wi++) {
        const k = H.w[wi]
        r += k * row[s]
        g += k * row[s + 1]
        b += k * row[s + 2]
      }
      out[di] = toSrgb(r)
      out[di + 1] = toSrgb(g)
      out[di + 2] = toSrgb(b)
      out[di + 3] = 255
    }
  }
  return { data: out, width: ow, height: oh }
}

// Perkecil k kali dengan rata-rata blok k x k (di ruang linear). Blok di tepi kanan/bawah boleh tidak penuh.
export function boxDownscale(img: RawImage, k: number): RawImage {
  const { width: iw, height: ih, data } = img
  const ow = Math.ceil(iw / k), oh = Math.ceil(ih / k)
  const acc = new Float32Array(ow * 3)
  const out = new Uint8ClampedArray(ow * oh * 4)
  for (let oy = 0; oy < oh; oy++) {
    acc.fill(0)
    const y1 = Math.min(ih, (oy + 1) * k)
    for (let y = oy * k; y < y1; y++) {
      for (let x = 0, si = y * iw * 4; x < iw; x++, si += 4) {
        const a = ((x / k) | 0) * 3
        acc[a] += TO_LINEAR[data[si]]
        acc[a + 1] += TO_LINEAR[data[si + 1]]
        acc[a + 2] += TO_LINEAR[data[si + 2]]
      }
    }
    for (let ox = 0, di = oy * ow * 4; ox < ow; ox++, di += 4) {
      const n = (y1 - oy * k) * (Math.min(iw, (ox + 1) * k) - ox * k)
      out[di] = toSrgb(acc[ox * 3] / n)
      out[di + 1] = toSrgb(acc[ox * 3 + 1] / n)
      out[di + 2] = toSrgb(acc[ox * 3 + 2] / n)
      out[di + 3] = 255
    }
  }
  return { data: out, width: ow, height: oh }
}

export async function resize(img: RawImage, width: number, height: number): Promise<RawImage> {
  if (!hasAlpha(img)) {
    // Pengecilan besar: rata-rata blok dulu sampai sekitar 2x ukuran tujuan, sisanya lanczos3.
    // Langkah blok ini juga membatasi memori: sisa rasio < 4 sehingga jendela kernel (dan cincin baris)
    // tetap kecil; tanpanya 4000x3000 -> 7x5 butuh ribuan tap (~160 MB).
    const k = Math.floor(Math.min(img.width / width, img.height / height) / 2)
    if (k < 2) return resizeOpaque(img, width, height)
    return resizeOpaque(boxDownscale(img, k), width, height, img.width / k, img.height / k)
  }
  const out = await resizeWasm(new ImageData(img.data as any, img.width, img.height), { width, height, method: 'lanczos3' })
  return { data: out.data, width: out.width, height: out.height }
}

// Catatan: bila tidak perlu diperkecil (atau masukan tidak valid), mengembalikan objek yang SAMA, bukan salinan.
// Pemanggil jangan memutasi/mentransfer hasilnya kalau sumber asli masih dipakai.
export async function scaleToMaxDpi(img: RawImage, displayWidthPt: number, dpi: number): Promise<RawImage> {
  if (!Number.isFinite(displayWidthPt) || !Number.isFinite(dpi) || displayWidthPt <= 0 || dpi <= 0) return img
  const target = Math.max(1, Math.ceil((displayWidthPt / 72) * dpi))
  if (target >= img.width) return img
  return resize(img, target, Math.max(1, Math.round((img.height * target) / img.width)))
}

export function toGray(img: RawImage): RawImage {
  const out = blank(img)
  for (let i = 0; i < img.data.length; i += 4) {
    out.data[i] = out.data[i + 1] = out.data[i + 2] = luma(img.data, i)
    out.data[i + 3] = img.data[i + 3]
  }
  return out
}

export function toBlackWhite(img: RawImage): RawImage {
  const hist = new Array<number>(256).fill(0)
  const n = img.data.length / 4
  const grays = new Uint8Array(n)
  for (let p = 0; p < n; p++) hist[(grays[p] = Math.round(luma(img.data, p * 4)))]++
  // Otsu: pilih ambang yang memaksimalkan varians antar-kelas
  let sumAll = 0
  for (let t = 0; t < 256; t++) sumAll += t * hist[t]
  let wB = 0, sumB = 0, best = -1, threshold = 127
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0 || wB === n) continue
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / (n - wB)
    const v = wB * (n - wB) * (mB - mF) ** 2
    if (v > best) (best = v), (threshold = t)
  }
  const out = blank(img)
  for (let p = 0; p < n; p++) {
    const v = grays[p] > threshold ? 255 : 0
    out.data[p * 4] = out.data[p * 4 + 1] = out.data[p * 4 + 2] = v
    out.data[p * 4 + 3] = img.data[p * 4 + 3]
  }
  return out
}

// Level putih lokal per blok (persentil luma), lalu tiap piksel diskalakan agar level itu jadi 255.
// Level diinterpolasi bilinear antar pusat blok supaya tidak ada tepi blok yang terlihat.
export function whitenBackground(img: RawImage): RawImage {
  const { width: w, height: h, data } = img
  const bw = Math.ceil(w / BLOCK)
  const bh = Math.ceil(h / BLOCK)
  const levels = new Float32Array(bw * bh)
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const hist = new Uint32Array(256)
      let count = 0
      for (let y = by * BLOCK; y < Math.min(h, (by + 1) * BLOCK); y++) {
        for (let x = bx * BLOCK; x < Math.min(w, (bx + 1) * BLOCK); x++) {
          hist[Math.round(luma(data, (y * w + x) * 4))]++
          count++
        }
      }
      let acc = 0, v = 0
      while (v < 255 && (acc += hist[v]) < count * WHITE_PERCENTILE) v++
      levels[by * bw + bx] = Math.max(MIN_WHITE_LEVEL, v)
    }
  }
  const at = (bx: number, by: number) => levels[Math.min(bh - 1, Math.max(0, by)) * bw + Math.min(bw - 1, Math.max(0, bx))]
  const out = blank(img)
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / BLOCK - 0.5
    const y0 = Math.floor(fy), ty = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / BLOCK - 0.5
      const x0 = Math.floor(fx), tx = fx - x0
      const top = at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx
      const bottom = at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx
      const k = 255 / (top * (1 - ty) + bottom * ty)
      const i = (y * w + x) * 4
      out.data[i] = data[i] * k
      out.data[i + 1] = data[i + 1] * k
      out.data[i + 2] = data[i + 2] * k
      out.data[i + 3] = data[i + 3]
    }
  }
  return out
}

export function hasAlpha(img: RawImage): boolean {
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] !== 255) return true
  return false
}

export function flattenAlpha(img: RawImage): RawImage {
  const out = blank(img)
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255
    for (let c = 0; c < 3; c++) out.data[i + c] = img.data[i + c] * a + 255 * (1 - a)
    out.data[i + 3] = 255
  }
  return out
}

// Catatan: gambar besar hanya diperiksa sebagian (stride piksel) agar cepat; statistik tetap representatif.
const strideFor = (img: RawImage) => Math.max(1, Math.floor((img.width * img.height) / SAMPLE_PIXELS))

export function colorStats(img: RawImage): { dominantColors: number; coverage: number; isGrayish: boolean } {
  const stride = strideFor(img)
  const counts = new Map<number, number>()
  let total = 0, gray = 0
  for (let p = 0; p < img.width * img.height; p += stride) {
    const i = p * 4
    const r = img.data[i], g = img.data[i + 1], b = img.data[i + 2]
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b)) <= GRAY_TOLERANCE) gray++
    total++
  }
  const top = [...counts.values()].sort((a, b) => b - a).slice(0, FEW_COLORS_MAX)
  return {
    dominantColors: counts.size,
    coverage: total ? top.reduce((s, c) => s + c, 0) / total : 0,
    isGrayish: total > 0 && gray / total >= GRAYISH_SHARE,
  }
}

export function isFewColors(img: RawImage): boolean {
  const s = colorStats(img)
  return s.dominantColors <= FEW_COLORS_MAX || s.coverage >= FEW_COLORS_COVERAGE
}

// Foto dokumen dari kamera: pojok tidak putih dan tidak rata (bayangan/gradasi).
export function looksLikePhonePhoto(img: RawImage): boolean {
  const { width: w, height: h, data } = img
  const cw = Math.max(1, Math.floor(w / 10))
  const ch = Math.max(1, Math.floor(h / 10))
  const stride = strideFor(img)
  const means = [0, w - cw].flatMap((x0) =>
    [0, h - ch].map((y0) => {
      let sum = 0, n = 0
      for (let y = y0; y < y0 + ch; y += Math.max(1, Math.floor(Math.sqrt(stride)))) {
        for (let x = x0; x < x0 + cw; x += Math.max(1, Math.floor(Math.sqrt(stride)))) {
          sum += luma(data, (y * w + x) * 4)
          n++
        }
      }
      return sum / n
    }),
  )
  const avg = means.reduce((s, m) => s + m, 0) / means.length
  return avg < PHOTO_CORNER_LUMA && Math.max(...means) - Math.min(...means) >= PHOTO_CORNER_SPREAD
}
