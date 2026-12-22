import { call } from './engine-client'
import type { EngineErrorCode, FileKind } from '../engine/types'
import { errorKey } from './i18n/codes'

export type Picked = { name: string; bytes: Uint8Array; kind: FileKind }
export type Screen =
  | 'home' | 'action' | 'target' | 'busy' | 'versions' | 'done' | 'batch'
  | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange' | 'convert' | 'error'
export type Action = 'compress' | 'convert' | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange'
// Galat dikelompokkan menurut pesan yang akan tampil; files berisi nama file yang kena.
// message: alasan dari mesin (lihat errorKey).
export type FlowError = { code: string; message?: string; files: string[] }

export const flow = $state<{ screen: Screen; files: Picked[]; errors: FlowError[]; busy: boolean }>({
  screen: 'home',
  files: [],
  errors: [],
  busy: false,
})

// sniff hanya membaca byte awal (kotak ftyp HEIC/AVIF jauh di bawah ini), jadi tidak perlu menyalin seluruh file.
const SNIFF_BYTES = 4096

async function check(f: File): Promise<Picked | { code: string; message?: string }> {
  try {
    const bytes = new Uint8Array(await f.arrayBuffer())
    // Salinan, karena call memindahkan buffer argumen ke Worker.
    const kind = await call<FileKind | null>('sniff', bytes.slice(0, SNIFF_BYTES))
    if (!kind) return { code: 'unsupported' }
    // Membuka PDF tanpa merender halaman apa pun: cara murah supaya PDF terkunci atau rusak ketahuan sekarang,
    // bukan setelah pengguna memilih target.
    if (kind === 'pdf') await call('renderPages', bytes.slice(), [], 0)
    return { name: f.name, bytes, kind }
  } catch (e) {
    const err = e as { code?: string; message?: string }
    return { code: err.code ?? 'internal', message: err.message }
  }
}

// Pilihan file yang lebih baru (atau reset) membatalkan hasil pilihan yang masih dibaca.
let generation = 0

export async function pickFiles(list: FileList | File[]): Promise<void> {
  const files = [...list]
  if (!files.length) return
  const mine = ++generation
  flow.busy = true
  const ok: Picked[] = []
  const groups = new Map<string, FlowError>()
  try {
    for (const f of files) {
      const r = await check(f)
      if (mine !== generation) return
      if ('bytes' in r) {
        ok.push(r)
        continue
      }
      const key = errorKey(r.code as EngineErrorCode, r.message)
      const g = groups.get(key)
      if (g) g.files.push(f.name)
      else groups.set(key, { ...r, files: [f.name] })
    }
  } finally {
    if (mine === generation) flow.busy = false
  }
  flow.files = ok
  flow.errors = [...groups.values()]
  flow.screen = ok.length ? 'action' : 'error'
}

export function actionsFor(files: Picked[]): Action[] {
  const pdfs = files.filter((f) => f.kind === 'pdf').length
  if (pdfs && pdfs < files.length) return ['compress']
  const many = files.length > 1
  if (pdfs) return many ? ['compress', 'merge'] : ['compress', 'arrange', 'pdf-to-images']
  return many ? ['compress', 'images-to-pdf', 'convert'] : ['compress', 'convert', 'images-to-pdf']
}

export function choose(action: Action) {
  flow.errors = []
  flow.screen = action === 'compress' ? 'target' : action
}

// Blob URL (pratinjau, unduhan) dibuat lewat sini supaya reset() bisa melepas semuanya.
const urls: string[] = []
export function objectUrl(blob: Blob): string {
  const u = URL.createObjectURL(blob)
  urls.push(u)
  return u
}

export function reset() {
  for (const u of urls.splice(0)) URL.revokeObjectURL(u)
  generation++
  flow.busy = false
  flow.files = []
  flow.errors = []
  flow.screen = 'home'
}
