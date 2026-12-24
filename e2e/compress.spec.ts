import { statSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { alphaPng, makeScanPdf, makeSignedPdf, makeTextPdf, photoJpeg } from './fixtures'

let foreign: string[] = []
// WebKit build Playwright untuk Windows tidak punya OffscreenCanvas, jadi PDF tidak bisa dirender di Worker.
let canRenderPdf = true

test.beforeEach(async ({ page, baseURL }) => {
  foreign = []
  const origin = new URL(baseURL!).origin
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http') && u.origin !== origin) foreign.push(r.url())
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  canRenderPdf = await page.evaluate(() => typeof OffscreenCanvas !== 'undefined')
})

test.afterEach(async ({ page }) => {
  expect(foreign).toEqual([])
  await page.evaluate(() => localStorage.clear()).catch(() => {})
})

const KB = 1024
// Scan ~260 dpi: jauh di atas 200 KB, jadi harus lewat layar versi
const KTP_PX: [number, number] = [2200, 2900]
const needsPdf = (browserName: string) => test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')

// Pilih file, pilih "Perkecil ukuran" (aksi pertama), lalu target. Tidak bergantung pada bahasa.
async function shrink(page: Page, file: { name: string; mimeType: string; buffer: Uint8Array }, target: { chip?: number; text?: string }) {
  await page.locator('input[type=file][multiple]').setInputFiles({ ...file, buffer: Buffer.from(file.buffer) })
  await page.locator('.actions button').first().click()
  if (target.text !== undefined) await page.locator('input.field').fill(target.text)
  else await page.getByRole('radio').nth(target.chip ?? 0).check({ force: true })
  await page.locator('.bottom button.primary').click()
}

const pdf = (name: string, buffer: Uint8Array) => ({ name, mimeType: 'application/pdf', buffer })

test('KTP scan ke 200 KB menampilkan versi bercap hijau dan unduhan di bawah 200 KB', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('KTP-scan.pdf', await makeScanPdf({ pages: 1, px: KTP_PX })), { chip: 0 })
  const cards = page.locator('.version')
  await expect(cards.first()).toBeVisible({ timeout: 90_000 })
  await expect(page.getByRole('group', { name: /versi/i })).toBeVisible()
  await expect(cards.first().locator('.stamp')).not.toHaveClass(/over/)
  // Versi yang mengubah tampilan tidak pernah dipilih otomatis
  await expect(page.locator('.version input:checked')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Pilih salah satu versi dulu' })).toBeDisabled()
  await cards.first().click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /^Unduh versi/ }).click()
  const d = await download
  expect(d.suggestedFilename()).toMatch(/^KTP-scan-kecil\.pdf$/)
  expect(statSync(await d.path()).size).toBeLessThanOrEqual(200 * KB)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat')
})

test('PDF teks kecil yang sudah muat langsung ke Sudah muat', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('surat.pdf', await makeTextPdf()), { chip: 3 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Unduh surat-kecil.pdf' })).toBeVisible()
  // Pratinjau tetap bisa dibuka
  await page.getByRole('button', { name: 'Lihat lebih dekat' }).click()
  await expect(page.locator('dialog[open] img').first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Tutup' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

test('garis ukur berubah hijau di layar Sudah muat', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('surat.pdf', await makeTextPdf()), { chip: 3 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  const colors = await page.locator('.gauge .fill').evaluate((el) => ({
    fill: getComputedStyle(el).backgroundColor,
    ok: getComputedStyle(document.documentElement).getPropertyValue('--ok').trim(),
  }))
  const hex = colors.ok.replace('#', '')
  const rgb = `rgb(${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`
  expect(colors.fill).toBe(rgb)
})

// Gambar uji berupa gradasi yang mudah dikompres: masih terbaca sampai ~5 KB, jadi targetnya 3 KB (bukan 10 KB).
test('target 3 KB untuk scan 3 halaman menampilkan layar target terlalu kecil', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('Ijazah.pdf', await makeScanPdf({ pages: 3, px: KTP_PX })), { text: '3 KB' })
  await expect(page.getByText('Ukuran terkecil yang masih terbaca')).toBeVisible({ timeout: 110_000 })
  // Unduh langsung tidak ditawarkan untuk versi paksa
  await expect(page.getByRole('button', { name: /^Unduh/ })).toHaveCount(0)
  // Kartu bercap merah untuk ukuran terkecil yang masih terbaca, lalu kartu versi paksa
  await expect(page.locator('.version', { hasText: 'melewati batas portal' }).locator('.stamp')).toHaveClass(/over/)
  const forced = page.locator('.version', { hasText: 'Dipaksa muat' })
  await forced.first().click()
  await page.getByRole('button', { name: 'Lihat lebih dekat' }).click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog.locator('img').first()).toBeVisible({ timeout: 30_000 })
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Unduh Ijazah-kecil.pdf' }).click()
  expect(statSync(await (await download).path()).size).toBeLessThanOrEqual(3 * KB)
})

test('PDF bertanda tangan meminta konfirmasi dulu', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('kontrak.pdf', await makeSignedPdf()), { chip: 0 })
  await expect(page.getByRole('main')).toContainText('tanda tangan', { timeout: 30_000 })
  await expect(page.getByRole('button', { name: /lanjutkan/i })).toBeVisible()
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
  await page.locator('.bottom button.primary').click()
  await page.getByRole('button', { name: /lanjutkan/i }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
})

test('target isian sendiri "0,3 MB" dipakai', async ({ page, browserName }) => {
  needsPdf(browserName)
  await shrink(page, pdf('surat.pdf', await makeTextPdf()), { text: '0,3 MB' })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  await expect(page.getByRole('main')).toContainText('batas portal 307 KB')
})

test('isian "abc" menampilkan galat di bawah isian', async ({ page }) => {
  await shrink(page, { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(200, 150) }, { text: 'abc' })
  const field = page.locator('input.field')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Atau ketik sendiri, misalnya 300 KB' })).toBeVisible()
  const msg = page.locator('#' + (await field.getAttribute('aria-describedby'))!.split(' ')[0])
  await expect(msg).toContainText('KB atau MB')
  await expect(page.getByRole('alert')).toContainText('KB atau MB')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
})

test('foto PNG transparan ke JPG memberi tahu latar jadi putih', async ({ page }) => {
  await shrink(page, { name: 'logo.png', mimeType: 'image/png', buffer: await alphaPng(300, 200) }, { chip: 3 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  await expect(page.getByRole('main')).toContainText('latar putih')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Unduh logo-kecil.jpg' }).click()
  expect((await download).suggestedFilename()).toBe('logo-kecil.jpg')
})

test('foto yang tampak terpotong diberi peringatan', async ({ page }) => {
  const full = await photoJpeg(400, 300)
  const cut = full.slice(0, Math.floor(full.length * 0.8))
  await shrink(page, { name: 'ktp.jpg', mimeType: 'image/jpeg', buffer: cut }, { chip: 3 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  await expect(page.getByRole('main')).toContainText('mungkin tidak lengkap')
})

test('batal saat proses kembali ke layar target', async ({ page }) => {
  await shrink(page, { name: 'besar.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(4000, 3000) }, { text: '10 KB' })
  // Tunggu sampai proses benar-benar berjalan (teks status muncul) sebelum membatalkan
  await expect(page.getByRole('status').filter({ hasText: 'Sedang memperkecil' })).toHaveText('Sedang memperkecil…')
  await page.getByRole('button', { name: 'Batalkan' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
})

test('tidak ada teks Indonesia di bahasa Inggris', async ({ page, browserName }) => {
  needsPdf(browserName)
  await page.evaluate(() => localStorage.setItem('optifile.lang', 'en'))
  await page.reload()
  await shrink(page, pdf('KTP-scan.pdf', await makeScanPdf({ pages: 1, px: KTP_PX })), { chip: 0 })
  const cards = page.locator('.version')
  await expect(cards.first()).toBeVisible({ timeout: 90_000 })
  const main = page.getByRole('main')
  for (const word of ['Pilih', 'Unduh', 'batas portal']) await expect(main).not.toContainText(word)
  await cards.first().click()
  const download = page.waitForEvent('download')
  await page.locator('.bottom button.primary').click()
  await download
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('It fits')
  for (const word of ['Pilih', 'Unduh', 'batas portal']) await expect(main).not.toContainText(word)
})

test('kembali ke layar target tidak mengubah target isian sendiri', async ({ page }) => {
  // Catat targetBytes yang benar-benar dikirim ke mesin, supaya tidak bergantung pada teks yang dibulatkan.
  await page.addInitScript(() => {
    const sent: number[] = ((window as any).__targets = [])
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, msg: any, ...rest: any[]) {
      const t = msg?.args?.[1]?.targetBytes
      if (typeof t === 'number') sent.push(t)
      return (post as any).call(this, msg, ...rest)
    }
  })
  await page.reload()
  // 2,5 KB = 2560 B; teks yang dibulatkan ("3 KB") akan terbaca 3072 B.
  await shrink(page, { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(400, 300) }, { text: '2,5' })
  const change = page.getByRole('button', { name: 'Ganti target' })
  await expect(change.first()).toBeVisible({ timeout: 60_000 })
  await change.first().click()
  await expect(page.locator('input.field')).toHaveValue('2,5')
  await page.locator('.bottom button.primary').click()
  await expect(change.first()).toBeVisible({ timeout: 60_000 })
  expect(await page.evaluate(() => (window as any).__targets)).toEqual([2560, 2560])
})

// Safari tidak memfokus tombol yang diklik, jadi fokus harus dikembalikan sendiri setelah pratinjau ditutup.
async function previewReturnsFocus(page: Page) {
  const open = page.getByRole('button', { name: 'Lihat lebih dekat' })
  await open.click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog.locator('img').first()).toBeVisible({ timeout: 30_000 })
  await dialog.getByRole('button', { name: 'Tutup' }).click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(open).toBeFocused()
}

test('fokus kembali ke tombol pembuka setelah pratinjau di layar Sudah muat ditutup', async ({ page }) => {
  await shrink(page, { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(400, 300) }, { chip: 3 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
  await previewReturnsFocus(page)
})

test('fokus kembali ke tombol pembuka setelah pratinjau di layar pilih versi ditutup', async ({ page }) => {
  await shrink(page, { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: await photoJpeg(1600, 1200) }, { chip: 0 })
  const cards = page.locator('.version')
  await expect(cards.first()).toBeVisible({ timeout: 90_000 })
  await cards.first().click()
  await previewReturnsFocus(page)
})
