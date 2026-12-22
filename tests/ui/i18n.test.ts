import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { id } from '../../src/ui/i18n/id'
import { en } from '../../src/ui/i18n/en'
import { CANDIDATE_KINDS, ERROR_CODES, NOTE_CODES, SKIP_REASONS, UNSUPPORTED_REASONS, errorKey, noteKey } from '../../src/ui/i18n/codes'

it('kamus id dan en berkunci sama, tanpa nilai kosong', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(id).sort())
  for (const dict of [id, en]) for (const [k, v] of Object.entries(dict)) expect(v.trim(), k).not.toBe('')
})

it('setiap kode mesin punya terjemahan', () => {
  const keys = [
    ...CANDIDATE_KINDS.flatMap((k) => [`kind.${k}`, `kind.${k}.hint`]),
    ...ERROR_CODES.map((c) => `error.${c}`),
    ...UNSUPPORTED_REASONS.map((r) => `error.unsupported.${r}`),
    ...SKIP_REASONS.map((r) => `skip.${r}`),
    ...NOTE_CODES.map((n) => `note.${n}`),
  ]
  for (const dict of [id, en]) for (const k of keys) expect(dict, k).toHaveProperty([k])
})

it('alasan "unsupported" yang dikenal dapat pesan sendiri, sisanya pesan umum', () => {
  expect(errorKey('unsupported', 'too-large')).toBe('error.unsupported.too-large')
  expect(errorKey('unsupported', 'targetBytes tidak valid')).toBe('error.unsupported')
  expect(errorKey('corrupt', 'xref rusak')).toBe('error.corrupt')
  expect(errorKey('internal')).toBe('error.internal')
})

it('catatan q:NN adalah data, bukan teks', () => {
  expect(noteKey('resized')).toBe('note.resized')
  expect(noteKey('q:62')).toBeNull()
})

it('setiap alasan EngineError(\'unsupported\', ...) di mesin terdaftar', () => {
  // Teks debug, bukan alasan untuk pengguna; jatuh ke pesan umum.
  const debug = new Set(['targetBytes tidak valid'])
  const files = readdirSync('src/engine', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'))
  const reasons = files.flatMap((f) =>
    [...readFileSync(join('src/engine', f), 'utf8').matchAll(/EngineError\('unsupported',\s*'([^']+)'\)/g)].map((m) => m[1]),
  )
  expect(reasons.length).toBeGreaterThan(0)
  for (const r of reasons) if (!debug.has(r)) expect(UNSUPPORTED_REASONS, r).toContain(r)
})

it('kode galat di luar daftar (mis. kode angka DOMException) memakai pesan galat umum', () => {
  expect(errorKey(0 as never)).toBe('error.internal')
  expect(errorKey(25 as never, 'DataCloneError')).toBe('error.internal')
  expect(errorKey('AbortError' as never)).toBe('error.internal')
  expect(errorKey(undefined as never)).toBe('error.internal')
})
