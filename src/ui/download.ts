import { outputName } from '../engine/zip'
import { flow } from './flow.svelte'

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
export const resultName = () => outputName(flow.files[0].name, flow.files[0].kind === 'pdf' ? 'pdf' : 'jpg')

// Unduh versi yang dipilih lalu tampilkan layar Sudah muat.
export function downloadSelected(): void {
  const c = flow.result?.candidates[flow.selected]
  if (!c) return
  downloadBytes(c.bytes, resultName(), flow.files[0].kind === 'pdf' ? 'application/pdf' : 'image/jpeg')
  flow.screen = 'done'
}
