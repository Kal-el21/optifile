import { registerSW } from 'virtual:pwa-register'
import { flow } from './flow.svelte'

// Versi baru aplikasi siap dipasang. Tidak pernah dipasang sendiri; hanya lewat reloadApp() saat pengguna menekan "Muat ulang".
export const update = $state({ ready: false, installed: false })

let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null

export function startUpdates() {
  updateSW = registerSW({
    onNeedRefresh: () => (update.ready = true),
    // Tanpa ini registerSW memuat ulang semua tab begitu satu tab memasang versi baru, termasuk tab yang sedang bekerja.
    // Di beranda tanpa proses tidak ada yang hilang, jadi langsung dimuat ulang. Selain itu ditandai, dan UpdateNotice
    // memuat ulang begitu pengguna kembali ke beranda tanpa proses (berkas mesin versi lama sudah tidak ada di server).
    onNeedReload: () => {
      if (flow.screen === 'home' && !flow.busy) return location.reload()
      update.installed = true
      update.ready = true
    },
  })
}

export const reloadApp = () => (update.installed ? location.reload() : updateSW?.(true))
