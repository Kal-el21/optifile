import { outputName } from '../engine/zip'
import { call } from './engine-client'
import { flow, type Picked } from './flow.svelte'

// Blob URL, bukan data: URL. Dilepas sesaat setelah unduhan dimulai; Safari bisa membatalkan unduhan
// kalau URL-nya langsung dilepas, jadi diberi jeda.
export function downloadBytes(bytes: Uint8Array, name: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// Gambar selalu jadi JPG (portal seperti SSCASN mewajibkan JPG).
export const nameOf = (f: Picked) => outputName(f.name, f.kind === 'pdf' ? 'pdf' : 'jpg')
export const mimeOf = (f: Picked) => (f.kind === 'pdf' ? 'application/pdf' : 'image/jpeg')
export const resultName = () => nameOf(flow.files[0])

// Unduh versi yang dipilih lalu tampilkan layar Sudah muat.
export function downloadSelected(): void {
  const c = flow.result?.candidates[flow.selected]
  if (!c) return
  downloadBytes(c.bytes, resultName(), mimeOf(flow.files[0]))
  flow.screen = 'done'
}

// Satu file dari layar banyak file, dengan versi yang dipilih.
export function downloadItem(i: number): void {
  const it = flow.batch[i]
  if (it.chosen === undefined) return
  downloadBytes(it.result!.candidates[it.chosen].bytes, nameOf(flow.files[i]), mimeOf(flow.files[i]))
}

// Semua file yang sudah punya versi terpilih, dalam satu ZIP. Nama yang sama diberi akhiran " (2)" oleh mesin.
export async function downloadZip(): Promise<void> {
  const files = flow.batch.flatMap((it, i) =>
    it.chosen === undefined ? [] : [{ name: nameOf(flow.files[i]), bytes: it.result!.candidates[it.chosen].bytes.slice() }],
  )
  // Salinan di atas: call memindahkan buffer, sedangkan hasil tetap bisa diunduh satu per satu.
  downloadBytes(await call<Uint8Array>('zip', files), 'hasil-kecil.zip', 'application/zip')
}
