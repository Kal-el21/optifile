import { call, cancel } from './engine-client'
import type { Candidate, CandidateKind, EngineErrorCode, FileKind, Note } from '../engine/types'
import type { PdfInfo } from '../engine/pdf/inspect'
import type { SkipReason } from '../engine/pdf/images'
import { errorKey, toolErrorKey } from './i18n/codes'
import type { Key } from './i18n/index.svelte'
import { WARN_FILE_BYTES, WARN_FILE_BYTES_LOW_RAM, WARN_PDF_PAGES } from './config'

// pageCount: jumlah halaman PDF (dibaca saat file dipilih), untuk peringatan PDF yang terlalu banyak halamannya.
export type Picked = { name: string; bytes: Uint8Array; kind: FileKind; pageCount?: number }
export type Screen =
  | 'home' | 'action' | 'target' | 'busy' | 'versions' | 'done' | 'batch'
  | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange' | 'convert' | 'error' | 'confirm' | 'warn'
export type Action = 'compress' | 'convert' | 'images-to-pdf' | 'pdf-to-images' | 'merge' | 'arrange'
// Galat dikelompokkan menurut pesan yang akan tampil; files berisi nama file yang kena.
// message: alasan dari mesin (lihat errorKey).
export type FlowError = { code: string; message?: string; files: string[] }

// Hasil alat selain perkecil. pages: jumlah halaman kalau hasilnya PDF (untuk pratinjau).
// Disimpan di flow supaya layar hasil (dan nanti "Lanjut: perkecil ukuran") bisa memakai byte-nya.
export type Output = { name: string; bytes: Uint8Array; pages?: number; notes?: Note[] }

export type CompressResult = {
  original: number
  candidates: Candidate[]
  smallestReadableBytes: number | null
  smallestReadableTextLost?: boolean
  info?: PdfInfo
  skipped?: { reason: SkipReason; count: number }[]
}

// Satu baris di layar banyak file. chosen: indeks di result.candidates; kosong = pengguna belum memilih.
// fallback: file ini tidak punya versi pilihan pengguna, jadi memakai versi lain. error: kunci kamus pesannya.
export type BatchItem = {
  name: string
  status: 'waiting' | 'working' | 'done' | 'failed'
  result?: CompressResult
  chosen?: number
  fallback?: boolean
  error?: string
}

export const flow = $state<{
  screen: Screen
  files: Picked[]
  errors: FlowError[]
  busy: boolean
  // Target terakhir (byte); layar target memakainya lagi saat pengguna kembali.
  target: number | null
  // Teks target yang diketik pengguna ('' = memakai chip). Dipakai lagi apa adanya, karena teks ukuran yang
  // dibulatkan (mis. "1,5 MB") terbaca sebagai byte yang berbeda.
  targetText: string
  result: CompressResult | null
  // Indeks di result.candidates; -1 = belum ada yang dipilih.
  selected: number
  batch: BatchItem[]
  // Jenis versi yang dipilih pengguna untuk semua file; null = belum memilih.
  batchKind: CandidateKind | null
  // Hasil alat lain; kosong = layar alat masih di langkah pengaturan.
  outputs: Output[]
  // Pesan galat alat lain (kunci kamus); null = tidak ada.
  toolError: Key | null
  // Nama PDF bertanda tangan / PDF/A yang akan ditulis ulang alat lain; tidak kosong = layar alat menampilkan konfirmasi.
  signed: string[]
}>({
  screen: 'home',
  files: [],
  errors: [],
  busy: false,
  target: null,
  targetText: '',
  result: null,
  selected: -1,
  batch: [],
  batchKind: null,
  outputs: [],
  toolError: null,
  signed: [],
})

// sniff hanya membaca byte awal (kotak ftyp HEIC/AVIF jauh di bawah ini), jadi tidak perlu menyalin seluruh file.
const SNIFF_BYTES = 4096

async function check(f: File): Promise<Picked | { code: string; message?: string }> {
  try {
    // Hanya byte awal yang dibaca dulu: file besar yang tidak didukung (mis. video) ditolak tanpa dimuat ke memori.
    const kind = await call<FileKind | null>('sniff', new Uint8Array(await f.slice(0, SNIFF_BYTES).arrayBuffer()))
    if (!kind) return { code: 'unsupported' }
    const bytes = new Uint8Array(await f.arrayBuffer())
    // Membuka PDF tanpa merender halaman apa pun: PDF terkunci atau rusak ketahuan sekarang, bukan setelah pengguna
    // memilih target. Salinan, karena call memindahkan buffer argumen ke Worker.
    const pageCount = kind === 'pdf' ? await call<number>('pdfPageCount', bytes.slice()) : undefined
    return { name: f.name, bytes, kind, pageCount }
  } catch (e) {
    const err = e as { name?: string; code?: string; message?: string }
    // Dibatalkan pengguna (cancel): bukan galat file, pemanggil yang memutuskan.
    if (err.name === 'AbortError') throw e
    return { code: err.code ?? 'internal', message: err.message }
  }
}

// Pilihan file yang lebih baru (atau reset) membatalkan hasil pilihan yang masih dibaca.
let generation = 0

export async function pickFiles(list: FileList | File[]): Promise<void> {
  const files = [...list]
  if (!files.length) return
  const mine = ++generation
  warned = false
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
  } catch {
    // Dibatalkan (check hanya melempar AbortError): tetap di layar sekarang tanpa pesan galat.
    return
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

// Alat yang menunggu jawaban peringatan file besar; 'compress' = peringatan dari layar target.
let afterWarning: Action = 'compress'
const maxPages = () => Math.max(0, ...flow.files.map((f) => f.pageCount ?? 0))
const totalPages = () => flow.files.reduce((n, f) => n + (f.pageCount ?? 0), 0)
// Alat yang memproses semua file sekaligus; peringatannya memakai jumlah ukuran dan halaman.
const ALL_AT_ONCE: Action[] = ['merge', 'images-to-pdf']

// Alat lain langsung memproses file (thumbnail, hasil), jadi peringatan file besar muncul sebelum layarnya dibuka.
export function choose(action: Action) {
  flow.errors = []
  flow.outputs = []
  flow.toolError = null
  flow.signed = []
  if (action === 'compress') return void (flow.screen = 'target')
  const all = ALL_AT_ONCE.includes(action)
  if (!warned && needsSizeWarning(flow.files, all ? totalPages() : maxPages(), all)) {
    afterWarning = action
    return void (flow.screen = 'warn')
  }
  flow.screen = action
}

// Jawaban layar peringatan file besar.
export function proceedWarning(): void {
  warned = true
  if (afterWarning === 'compress') begin(flow.target!, true)
  else flow.screen = afterWarning
}

export function cancelWarning(): void {
  flow.screen = afterWarning === 'compress' ? 'target' : 'action'
}

// Perkiraan memori perangkat (GB). Hanya ada di browser berbasis Chromium.
const deviceMemory = () => (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory

// File besar (atau PDF dengan banyak halaman) bisa menghabiskan memori HP. Kebanyakan alat memproses file satu
// per satu, jadi yang dihitung file terbesar. all: semua file diproses sekaligus (gabung, gambar jadi PDF), jadi
// yang dihitung jumlah ukurannya; pages juga diisi jumlah halaman semua file.
export function needsSizeWarning(files: Picked[], pages?: number, all = false): boolean {
  const mem = deviceMemory()
  const limit = mem !== undefined && mem <= 2 ? WARN_FILE_BYTES_LOW_RAM : WARN_FILE_BYTES
  const bytes = all ? files.reduce((n, f) => n + f.bytes.length, 0) : Math.max(0, ...files.map((f) => f.bytes.length))
  return bytes > limit || (pages ?? 0) > WARN_PDF_PAGES
}

// Peringatan cukup sekali per pilihan file; pengguna yang sudah memilih lanjut tidak ditanya lagi.
let warned = false

// Dipanggil layar target: tampilkan peringatan file besar dulu kalau perlu, lalu mulai memproses.
export function begin(targetBytes: number, skipWarning = false): void {
  flow.target = targetBytes
  if (skipWarning) warned = true
  afterWarning = 'compress'
  if (!warned && needsSizeWarning(flow.files, maxPages())) return void (flow.screen = 'warn')
  if (flow.files.length > 1) startBatch(targetBytes)
  else startCompress(targetBytes)
}

export const ORDER: CandidateKind[] = ['auto', 'color', 'gray', 'bw', 'whitened', 'rasterized']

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

// Versi terbaca terkecil yang muat, untuk file yang tidak punya versi pilihan pengguna. "Jadi gambar" (teks tidak
// bisa disalin lagi) dan "Latar diputihkan" (tidak pernah dijalankan otomatis) tidak dipilih diam-diam; kalau hanya
// itu yang ada, pengguna memilih sendiri.
const NEVER_FALLBACK: CandidateKind[] = ['rasterized', 'whitened']
function pick(cs: Candidate[], kind: CandidateKind): { chosen?: number; fallback: boolean } {
  const list = versionList(cs).filter((i) => cs[i].readable && !cs[i].forced)
  const same = list.find((i) => cs[i].kind === kind)
  if (same !== undefined) return { chosen: same, fallback: false }
  const rest = list.filter((i) => !NEVER_FALLBACK.includes(cs[i].kind)).sort((a, b) => cs[a].bytes.length - cs[b].bytes.length)
  return { chosen: rest[0], fallback: rest.length > 0 }
}

// File yang sudah muat tanpa mengubah tampilan tetap memakai versi otomatis.
export const needsChoice = (it: BatchItem) => it.status === 'done' && it.result!.candidates[0]?.kind !== 'auto'

export function applyKindToAll(kind: CandidateKind): void {
  flow.batchKind = kind
  for (const it of flow.batch) {
    if (!needsChoice(it)) continue
    const p = pick(it.result!.candidates, kind)
    // Tidak ada versi yang cocok: pilihan manual yang sudah ada dibiarkan.
    if (p.chosen !== undefined || it.chosen === undefined) Object.assign(it, p)
  }
}

export function chooseFor(index: number, candidateIndex: number): void {
  const it = flow.batch[index]
  it.chosen = candidateIndex
  it.fallback = false
}

// File diproses satu per satu supaya memori HP tidak dipakai beberapa file sekaligus.
// Catatan: hasil semua file (semua versinya) tetap disimpan sampai reset, kira-kira jumlah file × jumlah versi ×
// target. Untuk target portal (ratusan KB sampai beberapa MB) itu masih kecil, dan pengguna butuh semuanya untuk
// mengganti versi per file dan membuat ZIP.
// Satu file gagal tidak menghentikan yang lain; batal menghentikan seluruh antrean.
export async function startBatch(targetBytes: number): Promise<void> {
  const mine = ++generation
  flow.target = targetBytes
  flow.errors = []
  flow.batchKind = null
  flow.batch = flow.files.map((f) => ({ name: f.name, status: 'waiting' }))
  flow.screen = 'batch'
  for (const [i, f] of flow.files.entries()) {
    const it = flow.batch[i]
    it.status = 'working'
    try {
      const r = await call<CompressResult>(
        f.kind === 'pdf' ? 'compressPdf' : 'compressImage',
        f.bytes.slice(),
        // Tanda tangan / PDF/A tidak bisa dikonfirmasi per file di sini: file itu dilewati dengan pesannya.
        f.kind === 'pdf' ? { targetBytes, stripMetadata: true, allowSignedOrPdfa: false } : { targetBytes },
      )
      if (mine !== generation) return
      // Hanya versi yang ditawarkan yang disimpan; versi paksa butuh pratinjau satu per satu, jadi tidak dipakai di sini.
      const offered = new Set(versionList(r.candidates).filter((j) => !r.candidates[j].forced))
      if (!offered.size) {
        Object.assign(it, { status: 'failed', error: 'batch.noFit' })
        continue
      }
      it.result = { ...r, candidates: r.candidates.filter((_, j) => offered.has(j)) }
      it.status = 'done'
      if (!needsChoice(it)) it.chosen = 0
      else if (flow.batchKind) Object.assign(it, pick(it.result.candidates, flow.batchKind))
    } catch (e) {
      if (mine !== generation) return
      const err = e as { name?: string; code?: string; message?: string }
      if (err.name === 'AbortError') {
        // File yang sudah selesai tetap bisa diunduh; sisanya ditandai dibatalkan.
        for (const rest of flow.batch.slice(i)) Object.assign(rest, { status: 'failed', error: 'batch.cancelled' })
        return
      }
      Object.assign(it, { status: 'failed', error: errorKey((err.code ?? 'internal') as EngineErrorCode, err.message) })
    }
  }
}

// Galat satu file dicatat di list, dikelompokkan menurut pesan yang akan tampil (seperti saat memilih file).
export function addFileError(list: FlowError[], e: unknown, name: string): void {
  const err = e as { code?: string; message?: string }
  const code = err.code ?? 'internal'
  const key = errorKey(code as EngineErrorCode, err.message)
  const g = list.find((x) => errorKey(x.code as EngineErrorCode, x.message) === key)
  if (g) g.files.push(name)
  else list.push({ code, message: err.message, files: [name] })
}

// Hasil satu PDF dari alat lain dipakai sebagai file baru untuk alat berikutnya, tanpa diunduh dulu. Namanya nama hasil
// (mis. KTP-depan-kecil.pdf); outputName tidak menambah akhiran lagi, jadi unduhan akhirnya tetap KTP-depan-kecil.pdf.
// Peringatan file besar ditanyakan lagi karena filenya berbeda.
export async function continueWith(action: Action): Promise<void> {
  const o = flow.outputs[0]
  if (!o || flow.busy) return
  const mine = ++generation
  flow.busy = true
  // Dibaca lewat jalur yang sama dengan file pilihan pengguna (jenis file dan jumlah halaman).
  let r: Awaited<ReturnType<typeof check>>
  try {
    r = await check(new File([o.bytes as BlobPart], o.name))
  } catch {
    // Dibatalkan: tetap di layar hasil tanpa pesan galat.
    if (mine === generation) flow.busy = false
    return
  }
  if (mine !== generation) return
  flow.busy = false
  revokeUrls()
  warned = false
  flow.result = null
  flow.selected = -1
  flow.batch = []
  flow.target = null
  flow.targetText = ''
  if (!('bytes' in r)) {
    flow.errors = [{ ...r, files: [o.name] }]
    flow.screen = 'error'
    return
  }
  flow.files = [r]
  choose(action)
}

// Tombol "Tetap lanjutkan" di konfirmasi tanda tangan alat lain; null = tidak ada yang menunggu.
let afterSigned: (() => void) | null = null

export function confirmToolSigned(): void {
  const go = afterSigned
  afterSigned = null
  flow.signed = []
  go?.()
}

export function cancelToolSigned(): void {
  afterSigned = null
  flow.signed = []
}

// Menjalankan satu alat lain. Pekerjaan yang dibatalkan atau digantikan (reset, pekerjaan baru) tidak menulis hasil.
// rewritesPdf: alat yang menulis ulang PDF (gabung, atur halaman); penolakannya memakai pesan umum alat.
// failed: tempat work mencatat file yang gagal tanpa menghentikan file lain; ditulis ke flow.errors di akhir,
// juga kalau work akhirnya gagal.
// Batal (cancel) membuat call di dalam work ditolak AbortError; layar kembali ke pengaturan tanpa pesan.
// signedCheck: PDF yang diperiksa dulu. Kalau ada yang bertanda tangan atau PDF/A, work baru dijalankan setelah pengguna
// memilih lanjut di layar konfirmasi.
export async function runTool(work: (failed: FlowError[]) => Promise<Output[]>, rewritesPdf = false, signedCheck: Picked[] = []): Promise<void> {
  const mine = ++generation
  const failed: FlowError[] = []
  flow.outputs = []
  flow.errors = []
  flow.toolError = null
  flow.signed = []
  afterSigned = null
  flow.busy = true
  try {
    const signed: string[] = []
    for (const f of signedCheck) {
      // Salinan: call memindahkan buffer ke Worker.
      const info = await call<PdfInfo>('inspectPdf', f.bytes.slice())
      if (mine !== generation) return
      if (info.signed || info.pdfa) signed.push(f.name)
    }
    if (signed.length) {
      afterSigned = () => runTool(work, rewritesPdf)
      flow.signed = signed
      return
    }
    const out = await work(failed)
    if (mine === generation) flow.outputs = out
  } catch (e) {
    if (mine !== generation) return
    const err = e as { name?: string; code?: string; message?: string }
    if (err.name !== 'AbortError') flow.toolError = toolErrorKey((err.code ?? 'internal') as EngineErrorCode, err.message, rewritesPdf)
  } finally {
    if (mine === generation) {
      flow.busy = false
      flow.errors = failed
    }
  }
}

export function reset() {
  revokeUrls()
  generation++
  warned = false
  flow.batch = []
  flow.batchKind = null
  flow.busy = false
  flow.files = []
  flow.errors = []
  flow.target = null
  flow.targetText = ''
  flow.result = null
  flow.selected = -1
  flow.outputs = []
  flow.toolError = null
  flow.signed = []
  afterSigned = null
  flow.screen = 'home'
}
