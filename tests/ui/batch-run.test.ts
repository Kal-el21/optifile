import { beforeEach, expect, it, vi } from 'vitest'

// Mesin diganti janji yang dikendalikan tes: tiap call menunggu sampai tes menyelesaikannya.
const calls: { resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = []
vi.mock('../../src/ui/engine-client', () => ({
  call: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
  cancel: () => {},
}))

const { flow, reset, startBatch } = await import('../../src/ui/flow.svelte')

const auto = { original: 10, candidates: [{ kind: 'auto', bytes: new Uint8Array(5), readable: true, forced: false, notes: [] }], smallestReadableBytes: null }
const tick = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  calls.length = 0
  reset()
  flow.files = ['a.jpg', 'b.jpg', 'c.jpg'].map((name) => ({ name, bytes: new Uint8Array(10), kind: 'jpeg' as const }))
})

it('batal: file yang sudah selesai tetap ada, sisanya ditandai dibatalkan', async () => {
  const run = startBatch(1000)
  await tick()
  calls[0].resolve(auto)
  await tick()
  calls[1].reject(new DOMException('dibatalkan', 'AbortError'))
  await run
  expect(flow.batch.map((it) => [it.status, it.error])).toEqual([
    ['done', undefined], ['failed', 'batch.cancelled'], ['failed', 'batch.cancelled'],
  ])
  expect(flow.batch[0].chosen).toBe(0)
})

it('antrean lama tidak menulis ke antrean baru', async () => {
  const old = startBatch(1000)
  await tick()
  const next = startBatch(2000)
  await tick()
  calls[0].resolve(auto) // jawaban untuk antrean lama
  await old
  expect(flow.batch.map((it) => it.status)).toEqual(['working', 'waiting', 'waiting'])
  void next
})

it('antrean lama tidak menulis setelah reset', async () => {
  const old = startBatch(1000)
  await tick()
  reset()
  calls[0].resolve(auto)
  await old
  expect(flow.batch).toEqual([])
  expect(flow.screen).toBe('home')
})
