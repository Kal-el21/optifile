import { expect, test, type Page } from '@playwright/test'
import { b64, makeEncryptedPdf, makeTextPdf, photoJpeg } from './fixtures'

let foreign: string[] = []

test.beforeEach(async ({ page, baseURL }) => {
  foreign = []
  const origin = new URL(baseURL!).origin
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http') && u.origin !== origin) foreign.push(r.url())
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
})

test.afterEach(async ({ page }) => {
  expect(foreign).toEqual([])
  await page.evaluate(() => localStorage.clear()).catch(() => {})
})

const pick = (page: Page, name: string, mimeType: string, buffer: Uint8Array) =>
  page.locator('input[type=file][multiple]').setInputFiles({ name, mimeType, buffer: Buffer.from(buffer) })

// Awal file MP4: kotak ftyp bermerek isom (bukan HEIC/AVIF)
const mp4 = () => {
  const b = new Uint8Array(64)
  b.set([0, 0, 0, 24, ...new TextEncoder().encode('ftypisom')])
  return { name: 'klip-wawancara.mp4', mimeType: 'video/mp4', buffer: Buffer.from(b) }
}

test('beranda sesuai mockup', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File terlalu besar untuk portal? Perkecil di sini.')
  await expect(page.getByRole('button', { name: /^Pilih file/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ambil foto dokumen' })).toBeVisible()
  await expect(page.locator('input[type=file][capture=environment][accept="image/*"]')).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'tanpa unggah' })).toHaveAttribute('href', '#privasi')
})

test('pilih satu PDF menampilkan aksi dengan Perkecil ukuran di atas', async ({ page }) => {
  await pick(page, 'surat.pdf', 'application/pdf', await makeTextPdf())
  await expect(page.getByText('surat.pdf')).toBeVisible()
  const actions = page.locator('.actions button')
  await expect(actions).toHaveText(['Perkecil ukuran', 'Atur atau pisah halaman', 'Jadikan gambar'])
})

test('seret dan lepas file di laptop', async ({ page }) => {
  const jpeg = b64(await photoJpeg(200, 150))
  const dt = await page.evaluateHandle((s) => {
    const dt = new DataTransfer()
    dt.items.add(new File([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], 'foto.jpg', { type: 'image/jpeg' }))
    return dt
  }, jpeg)
  await page.locator('.drop').dispatchEvent('drop', { dataTransfer: dt })
  await expect(page.getByText('foto.jpg')).toBeVisible()
  await expect(page.locator('.actions button')).toHaveText(['Perkecil ukuran', 'Ubah format', 'Jadikan PDF'])
})

test('file video ditolak dengan pesan yang menyebut nama filenya dan jenis yang didukung', async ({ page }) => {
  await page.locator('input[type=file][multiple]').setInputFiles(mp4())
  const main = page.getByRole('main')
  await expect(main).toContainText('klip-wawancara.mp4')
  await expect(main).toContainText('PDF, JPG, PNG, WebP, AVIF, atau foto HEIC')
})

test('PDF ber-password menampilkan pesan khusus password, bukan "file rusak"', async ({ page }) => {
  await pick(page, 'rahasia.pdf', 'application/pdf', await makeEncryptedPdf())
  const main = page.getByRole('main')
  await expect(main).toContainText('kata sandi')
  await expect(main).toContainText('rahasia.pdf')
  await expect(main).not.toContainText('rusak')
})

test('PDF dan video: video disebut di catatan layar aksi', async ({ page }) => {
  const pdf = { name: 'surat.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await makeTextPdf()) }
  await page.locator('input[type=file][multiple]').setInputFiles([pdf, mp4()])
  await expect(page.locator('.actions button').first()).toHaveText('Perkecil ukuran')
  const note = page.locator('.note')
  await expect(note).toContainText('klip-wawancara.mp4')
  await expect(note).toContainText('PDF, JPG, PNG, WebP, AVIF, atau foto HEIC')
})

test('setiap file yang gagal disebut dengan alasannya sendiri', async ({ page }) => {
  await page.locator('input[type=file][multiple]').setInputFiles([
    mp4(),
    { name: 'rahasia.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await makeEncryptedPdf()) },
    { name: 'surat.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await makeTextPdf()) },
  ])
  const lines = page.locator('.note li')
  await expect(lines).toHaveCount(2)
  await expect(lines.filter({ hasText: 'klip-wawancara.mp4' })).toContainText('Jenis file belum didukung')
  await expect(lines.filter({ hasText: 'rahasia.pdf' })).toContainText('kata sandi')
})

test('pilihan bahasa dan tampilan tersimpan', async ({ page }) => {
  await page.getByLabel('Bahasa').selectOption('en')
  await page.getByLabel('Theme').selectOption('dark')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('File too big for the portal? Shrink it here.')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByLabel('Theme')).toHaveValue('dark')
})

test('kontrol beranda minimal 48px', async ({ page }) => {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main a, main select')]
      .filter((e) => e.getBoundingClientRect().height < 48)
      .map((e) => e.outerHTML.slice(0, 80)),
  )
  expect(small).toEqual([])
})
