// Halaman ukur kecepatan untuk HP asli (hanya ada di build mode e2e). Dibuka lewat HTTP biasa di jaringan lokal,
// jadi tidak memakai service worker atau API yang butuh konteks aman, kecuali Clipboard yang punya cadangan.
import { PDFDocument } from '@cantoo/pdf-lib'
import { call, cancel } from '../src/ui/engine-client'
import { makePhoto } from '../tests/fixtures'
import type { Candidate, RawImage } from '../src/engine/types'

const TARGET = 200 * 1024
const $ = (id: string) => document.getElementById(id)!
const kb = (n: number) => `${Math.round(n / 1024)} KB`
const mb = (n: number) => `${Math.round(n / 1048576)} MB`
// Hanya Chrome; mengukur heap JS halaman ini saja, bukan Worker mesin.
const heap = () => (performance as any).memory?.usedJSHeapSize as number | undefined

const dm = (navigator as any).deviceMemory as number | undefined
const info: [string, string][] = [
  ['Browser', navigator.userAgent],
  ['Memori perangkat', dm ? `${dm} GB` : 'tidak diketahui'],
  ['Inti CPU', String(navigator.hardwareConcurrency ?? 'tidak diketahui')],
  ['Layar', `${screen.width}x${screen.height} @${devicePixelRatio}x`],
  ['OffscreenCanvas', typeof OffscreenCanvas !== 'undefined' ? 'ada' : 'tidak ada (PDF kemungkinan gagal)'],
  ['Konteks aman', isSecureContext ? 'ya' : 'tidak'],
  ['crossOriginIsolated', crossOriginIsolated ? 'ya' : 'tidak'],
]
const row = (table: HTMLElement, texts: string[]) => {
  const tr = document.createElement('tr')
  for (const text of texts) tr.insertCell().textContent = text
  table.append(tr)
}
for (const kv of info) row($('info'), kv)

// Kanvas biasa (bukan OffscreenCanvas) supaya juga jalan di Safari lama. Encoder JPEG mesin sengaja tidak dipakai,
// supaya WASM-nya belum terunduh sebelum langkah "pertama".
async function jpeg(img: RawImage, quality: number): Promise<Uint8Array> {
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  c.getContext('2d')!.putImageData(new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0)
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', quality))
  c.width = c.height = 0 // melepas memori kanvas (penting di iOS)
  if (!blob) throw new Error('kanvas gagal membuat JPEG')
  return new Uint8Array(await blob.arrayBuffer())
}

// Sama dengan tests/bench/pdf-speed.perf.ts: tiga halaman scan 1800x2400 yang berbeda (digeser/diwarnai per halaman).
function scanPage(k: number): RawImage {
  const img = makePhoto(1800, 2400)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const p = i / 4, x = p % 1800, y = (p / 1800) | 0
    d[i + (k % 3)] = (d[i + (k % 3)] + k * 60 + ((x * (k + 1)) >> 3) + ((y >> 5) % 2) * 30) & 255
  }
  return img
}

async function makeFixtures() {
  const doc = await PDFDocument.create()
  for (let k = 0; k < 3; k++) {
    const jpg = await doc.embedJpg(await jpeg(scanPage(k), 0.92))
    doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
  }
  return { pdf: await doc.save(), photo: await jpeg(makePhoto(4000, 3000), 0.9) }
}

let fixtures: Awaited<ReturnType<typeof makeFixtures>> | null = null
let round = 0
let cancelled = false

$('batal').onclick = () => {
  cancelled = true
  cancel()
}

$('mulai').onclick = async () => {
  const start = $('mulai') as HTMLButtonElement, stop = $('batal') as HTMLButtonElement
  start.disabled = true
  stop.disabled = false
  cancelled = false
  // Worker baru, supaya langkah "pertama" kembali memuat dan mengompilasi WASM.
  // Unduhannya bisa sudah ada di cache browser sejak putaran sebelumnya.
  cancel()
  round++
  $('hasil').textContent = ''
  ;($('ringkasan') as HTMLTextAreaElement).value = ''
  const lines = ['Optifile ukur kecepatan', ...info.map(([k, v]) => `${k}: ${v}`), `Putaran: ${round}${round > 1 ? ' (WASM mungkin sudah di cache browser)' : ''}`]
  try {
    $('status').textContent = 'Membuat berkas uji…'
    fixtures ??= await makeFixtures()
    const { pdf, photo } = fixtures
    lines.push(`PDF uji: 3 halaman 1800x2400, ${kb(pdf.length)} | Foto uji: 4000x3000, ${kb(photo.length)} | Target: ${kb(TARGET)}`)
    // Byte dipindahkan ke Worker saat dikirim, jadi tiap langkah memakai salinan sendiri.
    const pdfStep = () => call<{ candidates: Candidate[] }>('compressPdf', pdf.slice(), { targetBytes: TARGET, stripMetadata: true, allowSignedOrPdfa: false })
    const photoStep = () => call<{ candidates: Candidate[] }>('compressImage', photo.slice(), { targetBytes: TARGET })
    const steps: [string, typeof pdfStep][] = [
      ['PDF 3 halaman, pertama', pdfStep],
      ['PDF 3 halaman, kedua', pdfStep],
      ['Foto 4000x3000, pertama', photoStep],
      ['Foto 4000x3000, kedua', photoStep],
    ]
    for (const [name, run] of steps) {
      if (cancelled) break
      $('status').textContent = `Mengukur: ${name}…`
      let peak = heap()
      const poll = setInterval(() => (peak = Math.max(peak ?? 0, heap() ?? 0)), 100)
      const t = performance.now()
      let cells: string[]
      try {
        const r = await run()
        const ms = Math.round(performance.now() - t)
        cells = [`${ms} ms`, r.candidates.map((c) => kb(c.bytes.length)).join(' / '), String(r.candidates.length), peak ? mb(peak) : 'tidak tersedia']
        lines.push(`${name}: ${cells[0]}, hasil ${cells[1]}, ${cells[2]} versi, memori puncak halaman ${cells[3]}`)
      } catch (e) {
        const msg = cancelled ? 'dibatalkan' : `gagal (${(e as Error)?.message ?? e})`
        cells = [msg, '', '', '']
        lines.push(`${name}: ${msg}`)
      } finally {
        clearInterval(poll)
      }
      row($('hasil'), [name, ...cells])
    }
    lines.push(cancelled ? 'Dibatalkan' : 'Selesai')
  } catch (e) {
    lines.push(`Berkas uji gagal dibuat (${(e as Error)?.message ?? e})`)
  }
  $('status').textContent = lines.at(-1)!
  ;($('ringkasan') as HTMLTextAreaElement).value = lines.join('\n')
  start.disabled = false
  stop.disabled = true
}

$('salin').onclick = async () => {
  const box = $('ringkasan') as HTMLTextAreaElement
  try {
    // Clipboard API hanya ada di konteks aman (HTTPS/localhost); lewat IP jaringan lokal tidak ada.
    await navigator.clipboard.writeText(box.value)
    $('salin-status').textContent = 'Tersalin.'
  } catch {
    box.focus()
    box.select()
    const ok = document.execCommand('copy')
    $('salin-status').textContent = ok ? 'Tersalin.' : 'Teks sudah dipilih. Tekan lama lalu pilih Salin.'
  }
}
