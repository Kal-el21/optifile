import { beforeEach, expect, it, vi } from 'vitest'
import { render } from 'svelte/server'

// index.svelte.ts menulis document.documentElement.lang saat dimuat; Node tidak punya document.
vi.stubGlobal('document', { documentElement: { lang: '' } })

// registerSW tiruan: simpan onNeedRefresh supaya tes bisa memicu "versi baru tersedia".
const sw = vi.hoisted(() => ({ onNeedRefresh: undefined as undefined | (() => void), updateSW: vi.fn(async (_reload?: boolean) => {}) }))
vi.mock('virtual:pwa-register', () => ({
  registerSW: (opts: { onNeedRefresh?: () => void }) => {
    sw.onNeedRefresh = opts.onNeedRefresh
    return sw.updateSW
  },
}))

const { flow } = await import('../../src/ui/flow.svelte')
const { default: UpdateNotice } = await import('../../src/ui/components/UpdateNotice.svelte')
const { reloadApp } = await import('../../src/ui/update.svelte')

beforeEach(() => {
  flow.screen = 'home'
  flow.busy = false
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
