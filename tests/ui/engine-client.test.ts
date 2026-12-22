import { afterEach, expect, it, vi } from 'vitest'

// Worker palsu: menyimpan pesan dan bisa memicu event dari tes.
class FakeWorker {
  static all: FakeWorker[] = []
  onmessage: ((e: any) => void) | null = null
  onerror: ((e: any) => void) | null = null
  onmessageerror: ((e: any) => void) | null = null
  posted: any[] = []
  terminated = false
  constructor() {
    FakeWorker.all.push(this)
  }
  postMessage(msg: any) {
    this.posted.push(msg)
  }
  terminate() {
    this.terminated = true
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWorker.all = []
})

it('balasan yang gagal dibaca (messageerror) menolak pekerjaan dan Worker diganti', async () => {
  vi.stubGlobal('Worker', FakeWorker)
  vi.resetModules()
  const { call } = await import('../../src/ui/engine-client')
  const job = call('sniff', new Uint8Array([1]))
  await vi.waitFor(() => expect(FakeWorker.all[0]?.posted.length).toBe(1))
  const w = FakeWorker.all[0]
  expect(w.onmessageerror).toBeTypeOf('function')
  w.onmessageerror!({ data: null })
  await expect(job).rejects.toMatchObject({ code: 'internal' })
  expect(w.terminated).toBe(true)
  // Antrean tidak macet: call berikutnya memakai Worker baru
  const next = call('sniff', new Uint8Array([2]))
  await vi.waitFor(() => expect(FakeWorker.all[1]?.posted.length).toBe(1))
  const w2 = FakeWorker.all[1]
  w2.onmessage!({ data: { id: w2.posted[0].id, ok: true, value: 'pdf' } })
  await expect(next).resolves.toBe('pdf')
})
