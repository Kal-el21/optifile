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
export type Candidate = {
  kind: CandidateKind
  bytes: Uint8Array
  readable: boolean
  forced: boolean
  notes: string[] // kode mesin, mis. 'alpha-flattened'
}
