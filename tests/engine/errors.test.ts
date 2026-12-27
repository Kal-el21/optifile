import { describe, expect, it } from 'vitest'
import { EngineError, failureKind, toEngineError } from '../../src/engine/types'

// Galat dari library dipilah: memori habis dan mesin gagal dimuat tidak boleh tampil sebagai "file rusak".
describe('toEngineError', () => {
  const code = (e: unknown) => toEngineError(e).code

  it('memori habis', () => {
    expect(code(new RangeError('Array buffer allocation failed'))).toBe('memory')
    expect(code(new Error('Out of memory'))).toBe('memory')
    expect(code(new Error('Aborted(OOM). Build with -sASSERTIONS for more info.'))).toBe('memory')
    expect(code(new Error('Aborted(Cannot enlarge memory arrays to size 123)'))).toBe('memory')
    expect(code(new RangeError('Invalid array buffer length'))).toBe('memory')
  })

  it('mesin gagal dimuat', () => {
    const compile = new Error('WebAssembly.instantiate(): expected magic word')
    compile.name = 'CompileError'
    expect(code(compile)).toBe('engine-load')
    expect(code(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a.js'))).toBe('engine-load')
    expect(code(new TypeError('Importing a module script failed.'))).toBe('engine-load')
    expect(code(new TypeError('error loading dynamically imported module: https://x/a.js'))).toBe('engine-load')
    expect(code(new Error('Aborted(both async and sync fetching of the wasm failed)'))).toBe('engine-load')
  })

  it('selain itu tetap rusak, pesan asli disimpan', () => {
    const e = toEngineError(new RangeError('Offset is outside the bounds of the DataView'))
    expect(e.code).toBe('corrupt')
    expect(e.message).toBe('Offset is outside the bounds of the DataView')
    expect(code(42)).toBe('corrupt')
    // jSquash/Emscripten: objek bukan Error, pesannya tetap dibawa untuk "Detail teknis".
    const exit = toEngineError({ name: 'ExitStatus', message: 'Program terminated with exit(1)', status: 1 })
    expect(exit.code).toBe('corrupt')
    expect(exit.message).toBe('Program terminated with exit(1)')
  })

  it('EngineError diteruskan apa adanya', () => {
    const e = new EngineError('encrypted')
    expect(toEngineError(e)).toBe(e)
  })
})

// Worker: galat di luar blok decode (mis. impor pdf.js gagal) dipilah; selain dua jenis ini tetap 'internal'.
it('failureKind untuk Worker', () => {
  expect(failureKind(new TypeError('Failed to fetch dynamically imported module: x'))).toBe('engine-load')
  expect(failureKind(new RangeError('Array buffer allocation failed'))).toBe('memory')
  expect(failureKind(new TypeError('x is not a function'))).toBeNull()
})
