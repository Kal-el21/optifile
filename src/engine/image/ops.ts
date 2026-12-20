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

const luma = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
const blank = (img: RawImage): RawImage => ({ data: new Uint8ClampedArray(img.data.length), width: img.width, height: img.height })

export async function resize(img: RawImage, width: number, height: number): Promise<RawImage> {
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
