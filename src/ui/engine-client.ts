import { EngineError, type EngineErrorCode } from '../engine/types'
import { transferables, type Op, type Response } from '../worker/protocol'

type Pending = { resolve: (v: any) => void; reject: (e: unknown) => void }

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, Pending>()
// Satu pekerjaan per giliran: mesin memakan banyak memori, jadi tidak dijalankan bersamaan.
let queue: Promise<unknown> = Promise.resolve()

function rejectAll(err: unknown) {
  for (const p of pending.values()) p.reject(err)
  pending.clear()
}

function getWorker(): Worker {
  if (worker) return worker
  const w = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<Response>) => {
    const res = e.data
    const p = pending.get(res.id)
    if (!p) return
    pending.delete(res.id)
    // Catatan: code bisa 'internal' (galat di luar mesin), di luar EngineErrorCode.
    if (res.ok) p.resolve(res.value)
    else p.reject(new EngineError(res.code as EngineErrorCode, res.message))
  }
  // Worker gagal dimuat, mati, atau balasannya tidak bisa dibaca (messageerror): tolak semua dan buat Worker
  // baru pada call berikutnya. Worker yang dibunuh diam-diam (mis. kehabisan memori tanpa event) tidak
  // terdeteksi di sini; layar Busy selalu punya tombol batal, yang memanggil cancel() dan mengosongkan antrean.
  const fail = (message: string) => {
    w.terminate()
    if (worker !== w) return // Worker lama yang sudah diganti; janji yang tertunda milik Worker baru
    worker = null
    rejectAll(new EngineError('internal' as EngineErrorCode, message))
  }
  w.onerror = (e) => {
    e.preventDefault()
    fail(e.message || 'worker error')
  }
  w.onmessageerror = () => fail('messageerror')
  return (worker = w)
}

// Uint8Array di argumen dipindahkan (transfer) ke Worker: setelah dikirim, buffer itu kosong di sisi pemanggil.
// Memindahkan sebuah view mengosongkan seluruh buffer di bawahnya, jadi tiap call butuh byte sendiri
// (baca ulang File atau kirim bytes.slice()).
export function call<T>(op: Op, ...args: unknown[]): Promise<T> {
  const id = nextId++
  const result = new Promise<T>((resolve, reject) => pending.set(id, { resolve, reject }))
  queue = queue.then(() => {
    const p = pending.get(id)
    if (!p) return // sudah dibatalkan sebelum gilirannya
    try {
      getWorker().postMessage({ id, op, args }, transferables(args))
    } catch (e) {
      // Mis. DataCloneError karena byte sudah dipindahkan, atau Worker gagal dibuat
      pending.delete(id)
      p.reject(e)
    }
    // Rantai antrean tidak boleh ikut gagal, supaya call berikutnya tetap jalan
    return result.catch(() => {})
  })
  return result
}

// Menghentikan pekerjaan yang sedang jalan dan yang antre.
export function cancel(): void {
  worker?.terminate()
  worker = null
  queue = Promise.resolve()
  rejectAll(new DOMException('dibatalkan', 'AbortError'))
}
