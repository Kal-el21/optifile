import { expect, test, type Page } from '@playwright/test'
import { makeScanPdf, photoJpeg } from './fixtures'

const KTP_PX: [number, number] = [2200, 2900]

// Tunggu sampai Service Worker aktif dan sudah mengendalikan halaman ini.
async function waitForSW(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (navigator.serviceWorker.controller) return
    await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }))
  })
}

async function shrink(page: Page, file: { name: string; mimeType: string; buffer: Uint8Array }) {
  await page.locator('input[type=file][multiple]').setInputFiles({ ...file, buffer: Buffer.from(file.buffer) })
  await page.locator('.actions button').first().click()
  await page.getByRole('radio').first().check({ force: true })
  await page.locator('.bottom button.primary').click()
  // Hasil: pilihan versi, atau langsung "Sudah muat"
  await expect(page.locator('.version').first().or(page.getByRole('heading', { level: 1, name: 'Sudah muat' }))).toBeVisible({ timeout: 90_000 })
}

const scan = async () => ({ name: 'KTP-scan.pdf', mimeType: 'application/pdf', buffer: await makeScanPdf({ pages: 1, px: KTP_PX }) })
const photo = async () => ({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(1600, 1200) })

async function home(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function compressBoth(page: Page) {
  await shrink(page, await scan())
  await home(page)
  await shrink(page, await photo())
}

test.describe('offline', () => {
  // Service Worker dan mode offline hanya diuji di Chromium. WebKit build Playwright untuk Windows juga tidak punya
  // OffscreenCanvas, jadi kompres PDF memang sudah dilewati di sana.
  test.skip(({ browserName }) => browserName !== 'chromium', 'Service Worker offline hanya diuji di Chromium')

  test('setelah sekali kompres PDF dan gambar, aplikasi tetap jalan offline', async ({ page, context }) => {
    await home(page)
    await waitForSW(page)
    await compressBoth(page)

    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await shrink(page, await scan())
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await shrink(page, await photo())
  })

  test('cache tidak berisi file pengguna', async ({ page, baseURL }) => {
    await home(page)
    await waitForSW(page)
    await compressBoth(page)

    const entries = await page.evaluate(async () => {
      const out: { cache: string; url: string }[] = []
      for (const name of await caches.keys()) {
        for (const req of await (await caches.open(name)).keys()) out.push({ cache: name, url: req.url })
      }
      return out
    })
    const origin = new URL(baseURL!).origin
    const appPath = /^\/(|index\.html|manifest\.webmanifest|registerSW\.js|assets\/[^/]+|pdfjs\/.+|icons\/[^/]+)$/
    for (const { url } of entries) {
      const u = new URL(url)
      expect(u.origin, url).toBe(origin)
      expect(u.pathname, url).toMatch(appPath)
    }
    // Mesin berat disimpan di cache sendiri saat dipakai
    expect(entries.some((e) => e.cache === 'optifile-mesin' && e.url.endsWith('.wasm'))).toBe(true)
  })
  test('halaman HTML di alamat aset tidak disimpan ke cache mesin', async ({ page }) => {
    // Setelah deploy baru, tab lama meminta berkas versi lama yang sudah tidak ada. Server yang menjawab dengan
    // index.html status 200 (vite preview juga begitu) tidak boleh membuat HTML itu tersimpan sebagai berkas mesin.
    await home(page)
    await waitForSW(page)
    const type = await page.evaluate(async () => (await fetch('/assets/tidak-ada.js')).headers.get('content-type'))
    expect(type).toContain('text/html')
    // Workbox menyimpan ke cache sesudah jawaban dikirim; beri waktu supaya penyimpanan yang salah sempat terjadi.
    await page.waitForTimeout(1000)
    const cached = await page.evaluate(async () => !!(await (await caches.open('optifile-mesin')).match('/assets/tidak-ada.js')))
    expect(cached).toBe(false)
  })
})

test('manifest valid', async ({ page }) => {
  await home(page)
  await expect(page.locator('link[rel=manifest]')).toHaveCount(1)
  const href = await page.locator('link[rel=manifest]').getAttribute('href')
  expect(href).toBeTruthy()
  const res = await page.request.get(new URL(href!, page.url()).href)
  expect(res.ok()).toBe(true)
  const manifest = await res.json()
  expect(manifest).toMatchObject({ name: 'Optifile', display: 'standalone', lang: 'id', start_url: '.', theme_color: '#f7f9fa', background_color: '#f7f9fa' })
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find((i: { sizes: string }) => i.sizes === size)
    expect(icon, size).toBeTruthy()
    const img = await page.request.get(new URL(icon.src, res.url()).href)
    expect(img.ok(), icon.src).toBe(true)
    expect(img.headers()['content-type']).toContain('image/png')
  }
})
