import { beforeEach, expect, it, vi } from 'vitest'

// Mesin palsu: byte pertama menentukan hasil. 'P' = PDF, 'L' = PDF terkunci, 'J' = JPEG, selain itu tidak dikenal.
// File bernama "lambat*" baru selesai setelah release() dipanggil.
let release: () => void = () => {}
let started: Promise<void>
let markStarted: () => void = () => {}
const resetStarted = () => (started = new Promise<void>((r) => (markStarted = r)))
vi.mock('../../src/ui/engine-client', () => ({
  call: vi.fn(async (op: string, bytes: Uint8Array) => {
    const c = String.fromCharCode(bytes[0])
    if (op === 'sniff' && bytes[1] === 1) {
      const wait = new Promise<void>((r) => (release = r))
      markStarted()
      await wait
    }
    if (op === 'sniff') return c === 'P' || c === 'L' ? 'pdf' : c === 'J' ? 'jpeg' : null
    if (c === 'L') throw Object.assign(new Error(), { code: 'encrypted' })
    return []
  }),
}))

const { flow, pickFiles, reset } = await import('../../src/ui/flow.svelte')
const file = (name: string, c: string, slow = false) => new File([new Uint8Array([c.charCodeAt(0), slow ? 1 : 0])], name)

beforeEach(() => {
  reset()
  resetStarted()
})

it('setiap file yang gagal disebut bersama alasannya sendiri', async () => {
  await pickFiles([file('klip.mp4', 'x'), file('rahasia.pdf', 'L'), file('surat.pdf', 'P'), file('lagu.mp3', 'y')])
  expect(flow.screen).toBe('action')
  expect(flow.files.map((f) => f.name)).toEqual(['surat.pdf'])
  expect(flow.errors).toEqual([
    { code: 'unsupported', files: ['klip.mp4', 'lagu.mp3'] },
    { code: 'encrypted', message: '', files: ['rahasia.pdf'] },
  ])
})

it('tidak ada file yang dikenali: layar galat', async () => {
  await pickFiles([file('klip.mp4', 'x')])
  expect(flow.screen).toBe('error')
})

it('pilihan lama yang selesai belakangan tidak menimpa pilihan baru', async () => {
  const old = pickFiles([file('lama.pdf', 'P', true)])
  expect(flow.busy).toBe(true)
  await started
  const slow = release
  await pickFiles([file('baru.jpg', 'J')])
  slow()
  await old
  expect(flow.files.map((f) => f.name)).toEqual(['baru.jpg'])
  expect(flow.busy).toBe(false)
})

it('reset membatalkan pilihan yang masih dibaca', async () => {
  const old = pickFiles([file('lama.pdf', 'P', true)])
  await started
  reset()
  release()
  await old
  expect(flow.screen).toBe('home')
  expect(flow.files).toEqual([])
})
