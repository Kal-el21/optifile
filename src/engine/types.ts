// RGBA, 4 byte per piksel
export type RawImage = { data: Uint8ClampedArray; width: number; height: number }

export type EngineErrorCode = 'corrupt' | 'encrypted' | 'unsupported' | 'verify-failed' | 'memory' | 'engine-load'

export class EngineError extends Error {
  code: EngineErrorCode
  constructor(code: EngineErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'EngineError'
    this.code = code
  }
}

// Galat library dipilah supaya "file rusak" hanya untuk file yang memang rusak. RangeError biasa (mis. offset
// di luar DataView) sering berasal dari file terpotong, jadi hanya pesan alokasi yang dianggap memori habis.
const MEMORY = /out of memory|allocation failed|cannot allocate|could not allocate|cannot enlarge memory|invalid array buffer length|\bOOM\b/i
const ENGINE_LOAD = /failed to fetch|load failed|networkerror|dynamically imported module|importing a module script failed|fetching of the wasm failed/i
export function toEngineError(e: unknown): EngineError {
  if (e instanceof EngineError) return e
  return new EngineError(failureKind(e) ?? 'corrupt', readError(e).message)
}

// Memori habis atau mesin gagal dimuat, atau null kalau bukan keduanya. Dipakai juga oleh Worker untuk galat
// di luar blok yang membungkus decode (mis. impor pdf.js), yang selain dua jenis ini tetap 'internal'.
export function failureKind(e: unknown): 'memory' | 'engine-load' | null {
  const { name, message } = readError(e)
  const text = `${name} ${message ?? ''}`
  if (MEMORY.test(text)) return 'memory'
  if (name === 'CompileError' || name === 'LinkError' || ENGINE_LOAD.test(text)) return 'engine-load'
  return null
}

function readError(e: unknown): { name: string; message: string | undefined } {
  // Emscripten (jSquash) melempar objek bukan Error, mis. ExitStatus { name, message }: dibaca seperti Error.
  const o = (typeof e === 'object' && e) || {}
  const name = 'name' in o && typeof o.name === 'string' ? o.name : ''
  const message = 'message' in o && typeof o.message === 'string' ? o.message : typeof e === 'string' ? e : undefined
  return { name, message }
}

export type FileKind = 'jpeg' | 'png' | 'webp' | 'heic' | 'avif' | 'pdf'

// Versi hasil yang ditawarkan ke pengguna; tampilan yang menerjemahkan kodenya.
export type CandidateKind = 'auto' | 'color' | 'gray' | 'bw' | 'whitened' | 'rasterized'
// Kode catatan kandidat. Tampilan wajib menerjemahkan setiap kode; "q:NN" adalah data (kualitas JPEG).
export const NOTE_CODES = [
  'alpha-flattened', 'not-smaller', 'codes-kept-original', 'below-preferred-quality', 'resized', 'maybe-truncated', 'photos-only', 'text-lost', 'opened-smaller',
] as const
export type NoteCode = (typeof NOTE_CODES)[number]
export type Note = NoteCode | `q:${number}`

export type Candidate = {
  kind: CandidateKind
  bytes: Uint8Array
  readable: boolean
  forced: boolean
  notes: Note[]
}
