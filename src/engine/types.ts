// RGBA, 4 byte per piksel
export type RawImage = { data: Uint8ClampedArray; width: number; height: number }

export type EngineErrorCode = 'corrupt' | 'encrypted' | 'unsupported' | 'verify-failed'

export class EngineError extends Error {
  code: EngineErrorCode
  constructor(code: EngineErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'EngineError'
    this.code = code
  }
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
