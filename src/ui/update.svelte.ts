import { registerSW } from 'virtual:pwa-register'

// Versi baru aplikasi siap dipasang. Tidak pernah dipasang sendiri; hanya lewat reloadApp() saat pengguna menekan "Muat ulang".
export const update = $state({ ready: false })

let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null

export function startUpdates() {
  updateSW = registerSW({ onNeedRefresh: () => (update.ready = true) })
}

export const reloadApp = () => updateSW?.(true)
