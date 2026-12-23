import type { PageOps } from '../engine/pdf/tools'
import { outputName } from '../engine/zip'

// Salinan daftar dengan satu item dipindah dari posisi from ke posisi to. Posisi di luar daftar: tidak berubah.
export function move<T>(list: T[], from: number, to: number): T[] {
  const out = [...list]
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return out
  out.splice(to, 0, ...out.splice(from, 1))
  return out
}

// Geser: item yang diseret ditukar dengan item tujuan hanya setelah pointer melewati titik tengah item tujuan,
// searah gerakan. Tanpa ini, baris pendek yang diseret ke baris tinggi bolak-balik di setiap gerakan, karena
// setelah ditukar baris tinggi itu masih di bawah pointer. pos dan rect pada sumbu yang sama (y/top/height).
export function shouldSwap(from: number, to: number, pos: number, rect: { top: number; height: number }): boolean {
  const mid = rect.top + rect.height / 2
  return to > from ? pos > mid : to < from && pos < mid
}

// Nama hasil per halaman, mis. surat.pdf halaman 2 → surat-2-kecil.jpg
export function pageName(name: string, n: number, ext: string): string {
  const dot = name.lastIndexOf('.')
  return outputName(`${dot > 0 ? name.slice(0, dot) : name}-${n}`, ext)
}

// Satu halaman di layar atur halaman. index: nomor halaman di PDF asli (mulai 0).
export type PageState = { index: number; rotate: 0 | 90 | 180 | 270; deleted: boolean; selected: boolean }

// Susunan untuk mesin: halaman yang dihapus dibuang; onlySelected = hanya halaman yang dipilih.
export function arrangeOps(pages: PageState[], onlySelected = false): PageOps {
  const kept = pages.filter((p) => !p.deleted && (!onlySelected || p.selected))
  const rotate: Record<number, 90 | 180 | 270> = {}
  for (const p of kept) if (p.rotate) rotate[p.index] = p.rotate
  return { order: kept.map((p) => p.index), rotate }
}
