import { beforeEach, expect, it, vi } from 'vitest'

// Mesin palsu: byte pertama menentukan hasil. 'P' = PDF, 'L' = PDF terkunci, 'J' = JPEG, selain itu tidak dikenal.
// File bernama "lambat*" baru selesai setelah release() dipanggil. 'B' = PDF 61 halaman.
// Byte kedua 2 = pekerjaan dibatalkan (cancel) saat dibaca.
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
    if (bytes[1] === 2) throw new DOMException('dibatalkan', 'AbortError')
    if (op === 'sniff') return c === 'P' || c === 'L' || c === 'B' ? 'pdf' : c === 'J' ? 'jpeg' : null
    if (c === 'L') throw Object.assign(new Error(), { code: 'encrypted' })
    if (op === 'pdfPageCount') return c === 'B' ? 61 : 1
    return []
  }),
}))

const { begin, continueWith, flow, pickFiles, reset } = await import('../../src/ui/flow.svelte')
const { WARN_PDF_PAGES } = await import('../../src/ui/config')
const file = (name: string, c: string, slow = false) => new File([new Uint8Array([c.charCodeAt(0), slow ? 1 : 0])], name)
const aborted = (name: string) => new File([new Uint8Array(['P'.charCodeAt(0), 2])], name)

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

it('file yang tidak didukung ditolak tanpa membaca seluruh isinya', async () => {
  const big = file('video.mp4', 'x')
  const whole = vi.spyOn(big, 'arrayBuffer').mockRejectedValue(new Error('jangan baca seluruh file'))
  await pickFiles([big])
  expect(whole).not.toHaveBeenCalled()
  expect(flow.errors).toEqual([{ code: 'unsupported', files: ['video.mp4'] }])
})

it('file yang didukung dibaca utuh sekali', async () => {
  const pdf = file('surat.pdf', 'P')
  const whole = vi.spyOn(pdf, 'arrayBuffer')
  await pickFiles([pdf])
  expect(whole).toHaveBeenCalledTimes(1)
  expect(flow.files[0].bytes.length).toBe(2)
})

it('PDF dengan halaman di atas batas memunculkan peringatan sebelum diproses', async () => {
  vi.stubGlobal('navigator', {})
  await pickFiles([file('surat.pdf', 'P'), file('buku.pdf', 'B')])
  expect(flow.files.map((f) => f.pageCount)).toEqual([1, WARN_PDF_PAGES + 1])
  begin(200 * 1024)
  expect(flow.screen).toBe('warn')
  vi.unstubAllGlobals()
})

it('pilihan file yang dibatalkan tidak menampilkan galat', async () => {
  await pickFiles([aborted('surat.pdf')])
  expect(flow.screen).toBe('home')
  expect(flow.errors).toEqual([])
  expect(flow.busy).toBe(false)
})

it('"Lanjut: perkecil ukuran" yang dibatalkan tetap di layar hasil tanpa galat', async () => {
  const out = { name: 'gabung-kecil.pdf', bytes: new Uint8Array(['P'.charCodeAt(0), 2]) }
  flow.outputs = [out]
  flow.screen = 'merge'
  const job = continueWith('compress')
  expect(flow.busy).toBe(true)
  await job
  expect(flow.screen).toBe('merge')
  expect(flow.errors).toEqual([])
  expect(flow.outputs).toEqual([out])
  expect(flow.busy).toBe(false)
})
