import { THUMB_DPI } from './config'
import { call } from './engine-client'

// Thumbnail halaman PDF, dirender satu halaman per call supaya muncul bertahap dan pekerjaan pengguna (yang
// antre sesudahnya) tidak menunggu semua halaman. Mengembalikan fungsi berhenti yang juga melepas semua URL.
// Catatan: setiap call membuka (parse) ulang seluruh PDF di Worker. Kalau PDF besar terasa lambat, simpan dokumen
// yang sudah dibuka di Worker selama layar ini terbuka.
// Halaman yang gagal dirender (mis. browser tanpa OffscreenCanvas) dibiarkan tanpa gambar; labelnya tetap ada.
export function pageThumbs(bytes: Uint8Array, count: number, onThumb: (page: number, url: string) => void): () => void {
  let alive = true
  const urls: string[] = []
  ;(async () => {
    for (let i = 0; i < count && alive; i++) {
      try {
        // Salinan: call memindahkan buffer
        const [jpg] = await call<Uint8Array[]>('renderPages', bytes.slice(), [i], THUMB_DPI)
        if (!alive) return
        const u = URL.createObjectURL(new Blob([jpg as BlobPart], { type: 'image/jpeg' }))
        urls.push(u)
        onThumb(i, u)
      } catch (e) {
        // Pengguna membatalkan pekerjaan lain (cancel menghentikan Worker): halaman ini dicoba lagi di Worker baru.
        if ((e as { name?: string }).name === 'AbortError') i--
        else if (i === 0) return // halaman pertama pun gagal: halaman lain tidak dicoba
      }
    }
  })()
  return () => {
    alive = false
    for (const u of urls) URL.revokeObjectURL(u)
  }
}
