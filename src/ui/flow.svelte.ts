import { call, cancel } from './engine-client'
import type { Candidate, CandidateKind, EngineErrorCode, FileKind } from '../engine/types'
import type { PdfInfo } from '../engine/pdf/inspect'
import type { SkipReason } from '../engine/pdf/images'
import { errorKey } from './i18n/codes'

export type Picked = { name: string; bytes: Uint8Array; kind: FileKind }
export type Screen =
  | 'home' | 'action' | 'target' | 'busy' | 'versions' | 'done' | 'batch'
  | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange' | 'convert' | 'error' | 'confirm'
export type Action = 'compress' | 'convert' | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange'
// Galat dikelompokkan menurut pesan yang akan tampil; files berisi nama file yang kena.
// message: alasan dari mesin (lihat errorKey).
export type FlowError = { code: string; message?: string; files: string[] }

export type CompressResult = {
  original: number
  candidates: Candidate[]
  smallestReadableBytes: number | null
  info?: PdfInfo
  skipped?: { reason: SkipReason; count: number }[]
}

export const flow = $state<{
  screen: Screen
  files: Picked[]
  errors: FlowError[]
  busy: boolean
  // Target terakhir (byte); layar target memakainya lagi saat pengguna kembali.
  target: number | null
  result: CompressResult | null
  // Indeks di result.candidates; -1 = belum ada yang dipilih.
  selected: number
}>({
  screen: 'home',
  files: [],
  errors: [],
  busy: false,
  target: null,
  result: null,
  selected: -1,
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
  // Perkecil banyak file sekaligus menyusul di layar sendiri; layar target hanya untuk satu file.
  flow.screen = action !== 'compress' ? action : flow.files.length > 1 ? 'batch' : 'target'
}

const ORDER: CandidateKind[] = ['auto', 'color', 'gray', 'bw', 'whitened', 'rasterized']

// Indeks kandidat yang ditawarkan di layar versi, urut dari yang paling mirip aslinya.
// Kalau tidak ada yang terbaca, yang ditawarkan versi paksa.
export function versionList(cs: Candidate[]): number[] {
  const ok = cs.flatMap((c, i) => (c.readable && !c.forced ? [i] : []))
  const list = ok.length ? ok : cs.flatMap((c, i) => (c.forced ? [i] : []))
  return list.sort((a, b) => ORDER.indexOf(cs[a].kind) - ORDER.indexOf(cs[b].kind))
}

const quality = (c: Candidate) => {
  const q = c.notes.find((n) => n.startsWith('q:'))
  return q ? Number(q.slice(2)) : 100
}

// Yang terkecil di antara versi terbaca berkualitas >= 70. Versi paksa dan versi berkualitas rendah tidak pernah disarankan.
export function recommended(cs: Candidate[]): number {
  let best = -1
  for (const i of versionList(cs)) {
    const c = cs[i]
    if (!c.readable || c.forced || c.notes.includes('below-preferred-quality') || quality(c) < 70) continue
    if (best < 0 || c.bytes.length < cs[best].bytes.length) best = i
  }
  return best
}

// Pilihan target yang lebih baru (batal, reset) membuat hasil yang masih dihitung dibuang.
export async function startCompress(targetBytes: number, allowSignedOrPdfa = false): Promise<void> {
  const f = flow.files[0]
  if (!f) return
  const mine = ++generation
  revokeUrls() // pratinjau hasil sebelumnya
  flow.target = targetBytes
  flow.errors = []
  flow.result = null
  flow.selected = -1
  flow.screen = 'busy'
  try {
    // Salinan: call memindahkan buffer, sedangkan byte asli dipakai lagi kalau pengguna mencoba target lain.
    const r = await call<CompressResult>(
      f.kind === 'pdf' ? 'compressPdf' : 'compressImage',
      f.bytes.slice(),
      f.kind === 'pdf' ? { targetBytes, stripMetadata: true, allowSignedOrPdfa } : { targetBytes },
    )
    if (mine !== generation) return
    flow.result = r
    const auto = r.candidates[0]?.kind === 'auto'
    // Versi yang mengubah tampilan tidak pernah dipilih otomatis; pengguna memilih sendiri.
    flow.selected = auto ? 0 : -1
    flow.screen = auto ? 'done' : 'versions'
  } catch (e) {
    if (mine !== generation) return
    const err = e as { name?: string; code?: string; message?: string }
    if (err.name === 'AbortError') flow.screen = 'target'
    else if (err.code === 'unsupported' && err.message === 'signed-or-pdfa') flow.screen = 'confirm'
    else {
      flow.errors = [{ code: err.code ?? 'internal', message: err.message, files: [f.name] }]
      flow.screen = 'error'
    }
  }
}

// Pengguna sudah membaca peringatan tanda tangan / PDF/A dan memilih lanjut.
export function confirmSigned(): void {
  if (flow.target) startCompress(flow.target, true)
}

export function cancelCompress(): void {
  cancel() // janji compress ditolak AbortError, lalu startCompress kembali ke layar target
}

// Blob URL (pratinjau, unduhan) dibuat lewat sini supaya reset() bisa melepas semuanya.
const urls: string[] = []
export function objectUrl(blob: Blob): string {
  const u = URL.createObjectURL(blob)
  urls.push(u)
  return u
}

function revokeUrls() {
  for (const u of urls.splice(0)) URL.revokeObjectURL(u)
}

export function reset() {
  revokeUrls()
  generation++
  flow.busy = false
  flow.files = []
  flow.errors = []
  flow.target = null
  flow.result = null
  flow.selected = -1
  flow.screen = 'home'
}
