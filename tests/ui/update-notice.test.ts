import { beforeEach, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'

// index.svelte.ts menulis document.documentElement.lang saat dimuat; Node tidak punya document.
vi.stubGlobal('document', { documentElement: { lang: '' } })

// Muat ulang halaman diganti tiruan supaya tes bisa memeriksa kapan aplikasi dimuat ulang.
const reload = vi.fn()
vi.stubGlobal('location', { reload })

// registerSW tiruan: simpan onNeedRefresh supaya tes bisa memicu "versi baru tersedia", dan onNeedReload
// untuk "versi baru sudah dipasang oleh tab lain".
const sw = vi.hoisted(() => ({
  onNeedRefresh: undefined as undefined | (() => void),
  onNeedReload: undefined as undefined | (() => void),
  updateSW: vi.fn(async (_reload?: boolean) => {}),
}))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (opts: { onNeedRefresh?: () => void; onNeedReload?: () => void }) => {
    sw.onNeedRefresh = opts.onNeedRefresh
    sw.onNeedReload = opts.onNeedReload
    return sw.updateSW
  },
}))

const { flow } = await import('../../src/ui/flow.svelte')
const { default: UpdateNotice } = await import('../../src/ui/components/UpdateNotice.svelte')
const { reloadApp, update } = await import('../../src/ui/update.svelte')

beforeEach(() => {
  flow.screen = 'home'
  flow.busy = false
  update.ready = false
  update.installed = false
  reload.mockClear()
  sw.updateSW.mockClear()
})

const html = () => render(UpdateNotice).body

it('wadah role=status selalu ada dan kosong sebelum ada versi baru', () => {
  const body = html()
  expect(body).toMatch(/role="status"/)
  expect(body).not.toContain('Versi baru tersedia')
})

it('catatan hanya tampil di beranda dan saat tidak ada yang diproses', () => {
  html()
  sw.onNeedRefresh!()
  flow.busy = true
  expect(html()).not.toContain('Versi baru tersedia')
  flow.busy = false
  flow.screen = 'done'
  expect(html()).not.toContain('Versi baru tersedia')
  flow.screen = 'home'
  const body = html()
  expect(body).toContain('Versi baru tersedia')
  expect(body).toContain('Muat ulang')
  // Tombol tidak punya keadaan mati lagi
  expect(body).not.toMatch(/disabled/)
})

it('Muat ulang memanggil updateSW(true)', async () => {
  html()
  await reloadApp()
  expect(sw.updateSW).toHaveBeenCalledWith(true)
})

it('versi baru dipasang tab lain: di beranda tanpa proses langsung dimuat ulang', () => {
  html()
  sw.onNeedReload!()
  expect(reload).toHaveBeenCalledOnce()
})

it('versi baru dipasang tab lain saat bekerja: tidak dimuat ulang, catatan muncul lagi di beranda', async () => {
  html()
  flow.screen = 'done'
  sw.onNeedReload!()
  flow.screen = 'home'
  flow.busy = true
  sw.onNeedReload!()
  expect(reload).not.toHaveBeenCalled()
  expect(html()).not.toContain('Versi baru tersedia')

  flow.busy = false
  expect(html()).toContain('Versi baru tersedia')
  // Versi baru sudah aktif, jadi tombol cukup memuat ulang halaman (updateSW tidak memicu muat ulang lagi).
  await reloadApp()
  expect(reload).toHaveBeenCalledOnce()
  expect(sw.updateSW).not.toHaveBeenCalled()
})
