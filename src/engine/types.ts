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
