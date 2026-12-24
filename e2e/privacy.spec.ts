import { expect, test } from '@playwright/test'
import { photoJpeg } from './fixtures'
import { makeTextPages } from '../tests/fixtures'

let foreign: string[] = []

test.beforeEach(async ({ page, baseURL }) => {
  foreign = []
  const origin = new URL(baseURL!).origin
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http') && u.origin !== origin) foreign.push(r.url())
  })
})

test.afterEach(async ({ page }) => {
  expect(foreign).toEqual([])
  await page.evaluate(() => localStorage.clear()).catch(() => {})
})

const REPO = 'https://github.com/Kal-el21/optifile'

test('label "tanpa unggah" membuka halaman privasi', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toHaveText('File Anda tidak pernah dikirim')
  await expect(h1).toBeFocused()
  await expect(page).toHaveURL(/#privasi$/)
  const main = page.getByRole('main')
  await expect(main).toContainText('mode pesawat')
  await expect(main).toContainText('Network')
  await expect(main).toContainText('AGPL-3.0')
  await expect(main).toContainText('Report a vulnerability')
  const repo = page.getByRole('link', { name: 'github.com/Kal-el21/optifile' })
  await expect(repo).toHaveAttribute('href', REPO)
  await expect(repo).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
})

test('tombol kembali kembali ke beranda', async ({ page }) => {
  // Dibuka dari beranda: tombol kembali memakai riwayat browser.
  await page.goto('/')
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')
  await expect(page).not.toHaveURL(/#privasi/)

  // Dibuka langsung lewat alamat (muat ulang, bukan hanya ganti #): tombol kembali tetap ke beranda.
  await page.goto('/#privasi')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File Anda tidak pernah dikirim')
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')
  await expect(page).not.toHaveURL(/#privasi/)

  // Tombol kembali browser juga menutup halaman privasi.
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File Anda tidak pernah dikirim')
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')
})

test('halaman privasi tersedia dalam bahasa Inggris', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Bahasa').selectOption('en')
  await page.getByRole('link', { name: 'no upload' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your files are never sent anywhere')
  await expect(page.getByRole('main')).toContainText('airplane mode')
  await expect(page.getByRole('button', { name: 'Back to home' })).toBeVisible()
})

test('tidak ada request saat halaman privasi dibuka', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const requests: string[] = []
  page.on('request', (r) => requests.push(r.url()))
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File Anda tidak pernah dikirim')
  await page.evaluate(() => document.fonts.ready)
  // Beri waktu untuk request yang mungkin menyusul (prefetch, gambar, font).
  await page.waitForTimeout(500)
  expect(requests).toEqual([])
  // Kontrol di halaman ini juga memenuhi target sentuh 48px.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main a')]
      // Layar di bawahnya ikut ada di DOM tapi disembunyikan; hanya kontrol halaman privasi yang dihitung.
      .filter((e) => !e.closest('[hidden]') && e.getBoundingClientRect().height < 48)
      .map((e) => e.outerHTML.slice(0, 80)),
  )
  expect(small).toEqual([])
})

test('membuka halaman privasi lewat tombol maju browser tidak menghapus hasil', async ({ page }) => {
  await page.goto('/')
  // Riwayat [/, /#privasi], lalu kembali: #privasi tersisa sebagai langkah maju.
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')

  const buffer = Buffer.from(await photoJpeg(1600, 1200))
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'foto-hasil.jpg', mimeType: 'image/jpeg', buffer })
  await page.locator('.actions button').first().click()
  await page.getByRole('radio').first().check({ force: true })
  await page.locator('.bottom button.primary').click()
  const result = page.locator('.version').first().or(page.getByRole('heading', { level: 1, name: 'Sudah muat' }))
  await expect(result).toBeVisible({ timeout: 90_000 })
  const title = await page.getByRole('heading', { level: 1 }).textContent()

  await page.goForward()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File Anda tidak pernah dikirim')
  // Tombol kembali di halaman privasi: layar hasil yang tadi muncul lagi, lengkap dengan hasilnya.
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!)
  await expect(page.getByRole('main')).toContainText('foto-hasil.jpg')
  await expect(result).toBeVisible()

  // Sama lewat tombol maju lalu tombol kembali browser.
  await page.goForward()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File Anda tidak pernah dikirim')
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title!)
  await expect(page.getByRole('main')).toContainText('foto-hasil.jpg')
})

test('membuka halaman privasi tidak menghapus suntingan di layar atur halaman', async ({ page }) => {
  await page.goto('/')
  // Riwayat [/, /#privasi], lalu kembali: #privasi tersisa sebagai langkah maju.
  await page.getByRole('link', { name: 'tanpa unggah' }).click()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')

  const buffer = Buffer.from(await makeTextPages(3, 'Laporan'))
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'laporan.pdf', mimeType: 'application/pdf', buffer })
  await page.locator('.actions').getByRole('button', { name: 'Atur atau pisah halaman' }).click()
  const title = await page.getByRole('heading', { level: 1 }).textContent()
  await page.getByRole('button', { name: 'Hapus halaman 2' }).click()
  await page.getByRole('button', { name: 'Putar halaman 3' }).click()
  // Thumbnail hanya ada di browser yang bisa merender PDF di Worker (WebKit Windows tidak punya OffscreenCanvas).
  const thumbs = await page.evaluate(() => typeof OffscreenCanvas !== 'undefined')
  const thumb3 = page.locator('.reorder li').nth(2).locator('img')
  if (thumbs) await expect(thumb3).toHaveCSS('rotate', '90deg')

  const edited = async () => {
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toHaveText(title!)
    await expect(h1).toBeFocused()
    await expect(page.getByRole('button', { name: 'Kembalikan halaman 2' })).toBeVisible()
    if (thumbs) await expect(thumb3).toHaveCSS('rotate', '90deg')
  }
  const privacy = async () => {
    const h1 = page.getByRole('heading', { level: 1 })
    await expect(h1).toHaveText('File Anda tidak pernah dikirim')
    await expect(h1).toBeFocused()
    // Layar yang disembunyikan tidak terbaca dan tidak bisa dicapai dengan Tab.
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Kembalikan halaman 2' })).toHaveCount(0)
  }

  await page.goForward()
  await privacy()
  await page.getByRole('button', { name: 'Kembali ke beranda' }).click()
  await edited()

  await page.goForward()
  await privacy()
  await page.goBack()
  await edited()
})
