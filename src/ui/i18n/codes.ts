import { NOTE_CODES, type CandidateKind, type EngineErrorCode, type NoteCode } from '../../engine/types'
import type { SkipReason } from '../../engine/pdf/images'
import type { id } from './id'

// Record memaksa daftar ini lengkap: kode baru di tipe mesin membuat check gagal sampai ditambahkan
// di sini, lalu tes i18n gagal sampai kodenya diterjemahkan.
const all = <T extends string>(r: Record<T, 0>) => Object.keys(r) as T[]

export const CANDIDATE_KINDS = all<CandidateKind>({ auto: 0, color: 0, gray: 0, bw: 0, whitened: 0, rasterized: 0 })
export const ERROR_CODES = all<EngineErrorCode | 'internal'>({ corrupt: 0, encrypted: 0, unsupported: 0, 'verify-failed': 0, memory: 0, 'engine-load': 0, internal: 0 })
export const SKIP_REASONS = all<SkipReason>({
  bilevel: 0, small: 0, 'few-colors': 0, 'unsupported-colorspace': 0, 'unsupported-filter': 0, mask: 0,
})
// Alasan yang dibawa EngineError('unsupported', alasan); alasan lain memakai pesan umum.
export const UNSUPPORTED_REASONS = ['too-large', 'jpeg-cmyk', 'signed-or-pdfa'] as const
export { NOTE_CODES }

type Key = keyof typeof id

export function errorKey(code: EngineErrorCode | 'internal', message?: string): Key {
  if (code === 'unsupported' && (UNSUPPORTED_REASONS as readonly string[]).includes(message ?? '')) {
    return `error.unsupported.${message as (typeof UNSUPPORTED_REASONS)[number]}`
  }
  // Kode lain (mis. kode angka DOMException dari Worker) tidak punya pesan sendiri.
  return (ERROR_CODES as readonly unknown[]).includes(code) ? `error.${code}` : 'error.internal'
}

// Pesan asli dari browser/library untuk "Detail teknis", atau null kalau pesannya hanya kode atau alasan yang
// sudah punya teks sendiri. Dipotong supaya tidak memenuhi layar; nama file tidak pernah masuk ke mesin.
export function errorDetail(code: string, message: string | undefined): string | null {
  const m = message?.trim()
  if (!m || m === code || (UNSUPPORTED_REASONS as readonly string[]).includes(m)) return null
  return m.length > 150 ? m.slice(0, 149) + '…' : m
}

// Gabung dan atur halaman menolak PDF dengan 'unsupported' kalau isian formulir tidak bisa digambar ulang atau
// halaman yang tersisa tidak bisa dipastikan bersih dari isi halaman yang dihapus. Mesin tidak membedakan keduanya
// untuk pengguna, jadi pesannya satu yang mencakup kedua alasan.
export function toolErrorKey(code: EngineErrorCode | 'internal', message: string | undefined, rewritesPdf: boolean): Key {
  const key = errorKey(code, message)
  return rewritesPdf && key === 'error.unsupported' ? 'tool.rejected' : key
}

export function noteKey(note: string): Key | null {
  return (NOTE_CODES as readonly string[]).includes(note) ? `note.${note as NoteCode}` : null
}
