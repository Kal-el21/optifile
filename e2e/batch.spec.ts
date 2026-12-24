import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'
import { alphaPng, photoJpeg } from './fixtures'
import { decodeImage } from '../src/engine/image/codec'
import { WARN_FILE_BYTES } from '../src/ui/config'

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

test.afterEach(async () => {
  expect(foreign).toEqual([])
})

const KB = 1024
const jpg = (name: string, buffer: Uint8Array) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(buffer) })

// Pilih file, "Perkecil ukuran", lalu chip target ke-n.
async function shrink(page: Page, files: ReturnType<typeof jpg>[], chip: number) {
  await page.locator('input[type=file][multiple]').setInputFiles(files)
  await page.locator('.actions button').first().click()
  await page.getByRole('radio').nth(chip).check({ force: true })
  await page.locator('.bottom button.primary').click()
}

async function zipEntries(page: Page, button: string) {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click()
  const d = await download
  expect(d.suggestedFilename()).toBe('hasil-kecil.zip')
  return unzipSync(readFileSync(await d.path()))
}

// Foto uji berwarna penuh: pojok kanan atas merah-ungu, jadi selisih merah dan biru besar kalau warnanya masih ada.
async function isGray(bytes: Uint8Array) {
  const img = await decodeImage(bytes)
  const i = (img.width - 1) * 4
  return Math.abs(img.data[i] - img.data[i + 2]) < 16
}

// Noise membuat foto tidak muat 200 KB tanpa mengubah tampilan, jadi pengguna harus memilih versi.
const photos = async () => [jpg('a.jpg', await photoJpeg(1600, 1200)), jpg('b.jpg', await photoJpeg(1600, 1200)), jpg('c.jpg', await photoJpeg(1600, 1200))]

test('tiga foto ke 200 KB, pilih abu-abu untuk semua, unduh ZIP berisi tiga file ≤ 200 KB', async ({ page }) => {
  test.setTimeout(300_000)
  await shrink(page, await photos(), 0)
  const gray = page.getByRole('radio', { name: 'Abu-abu' })
  await expect(gray).toBeVisible({ timeout: 200_000 })
  // Versi yang mengubah tampilan tidak dipilih otomatis: ZIP belum bisa diunduh
  await expect(page.getByRole('button', { name: 'Unduh semua (ZIP)' })).toBeDisabled()
  await gray.check({ force: true })
  await expect(page.getByRole('button', { name: 'Unduh semua (ZIP)' })).toBeEnabled({ timeout: 200_000 })
  const entries = await zipEntries(page, 'Unduh semua (ZIP)')
  expect(Object.keys(entries).sort()).toEqual(['a-kecil.jpg', 'b-kecil.jpg', 'c-kecil.jpg'])
  for (const b of Object.values(entries)) {
    expect(b.length).toBeLessThanOrEqual(200 * KB)
    expect(await isGray(b)).toBe(true)
  }
})

test('satu file rusak di antara tiga tetap menghasilkan dua file', async ({ page }) => {
  const broken = new Uint8Array(4000).map((_, i) => (i * 37) & 0xff)
  broken.set([0xff, 0xd8, 0xff, 0xe0])
  await shrink(page, [jpg('a.jpg', await photoJpeg(400, 300)), jpg('rusak.jpg', broken), jpg('c.jpg', await photoJpeg(400, 300))], 3)
  const zip = page.getByRole('button', { name: 'Unduh semua (ZIP)' })
  await expect(zip).toBeEnabled({ timeout: 60_000 })
  await expect(page.locator('.item', { hasText: 'rusak.jpg' })).toContainText('rusak atau tidak lengkap')
  const entries = await zipEntries(page, 'Unduh semua (ZIP)')
  expect(Object.keys(entries).sort()).toEqual(['a-kecil.jpg', 'c-kecil.jpg'])
  // Unduh satu per satu juga bisa
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Unduh a-kecil.jpg' }).click()
  expect((await download).suggestedFilename()).toBe('a-kecil.jpg')
})

test('peringatan file besar', async ({ page }) => {
  // JPEG kecil yang diberi ekor nol sampai melewati batas: tetap bisa dibuka, tapi ukurannya memicu peringatan
  const small = await photoJpeg(200, 150)
  const big = new Uint8Array(WARN_FILE_BYTES + 1)
  big.set(small)
  await shrink(page, [jpg('besar.jpg', big)], 3)
  await expect(page.getByRole('button', { name: 'Tetap lanjutkan' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('besar.jpg')
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
  await page.locator('.bottom button.primary').click()
  await page.getByRole('button', { name: 'Tetap lanjutkan' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sudah muat', { timeout: 60_000 })
})

test('ganti versi satu file sebelum unduh', async ({ page }) => {
  test.setTimeout(300_000)
  await shrink(page, await photos(), 0)
  const zip = page.getByRole('button', { name: 'Unduh semua (ZIP)' })
  await expect(page.getByRole('radio', { name: 'Abu-abu' })).toBeVisible({ timeout: 200_000 })
  await page.getByRole('radio', { name: 'Abu-abu' }).check({ force: true })
  await expect(zip).toBeEnabled({ timeout: 200_000 })
  const select = page.getByRole('combobox', { name: 'Versi b.jpg' })
  const color = await select.locator('option', { hasText: 'Berwarna' }).getAttribute('value')
  await select.selectOption(color!)
  const entries = await zipEntries(page, 'Unduh semua (ZIP)')
  expect(await isGray(entries['a-kecil.jpg'])).toBe(true)
  expect(await isGray(entries['b-kecil.jpg'])).toBe(false)
  expect(await isGray(entries['c-kecil.jpg'])).toBe(true)
})

test('pratinjau satu file sebelum unduh', async ({ page }) => {
  await shrink(page, [jpg('a.jpg', await photoJpeg(400, 300)), jpg('b.jpg', await photoJpeg(400, 300))], 3)
  await expect(page.getByRole('button', { name: 'Unduh semua (ZIP)' })).toBeEnabled({ timeout: 60_000 })
  const open = page.locator('.item', { hasText: 'b.jpg' }).getByRole('button', { name: 'Lihat lebih dekat' })
  await open.click()
  const dialog = page.locator('dialog[open]')
  await expect(dialog.locator('img').first()).toBeVisible()
  await expect(dialog).toContainText('b-kecil.jpg')
  const close = dialog.getByRole('button', { name: 'Tutup' })
  // Tautan teks pendek tetap punya area sentuh 48px
  expect((await close.boundingBox())!.width).toBeGreaterThanOrEqual(48)
  await close.click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('fokus pindah ke judul hasil setelah semua file selesai', async ({ page }) => {
  await shrink(page, [jpg('a.jpg', await photoJpeg(1600, 1200)), jpg('b.jpg', await photoJpeg(1600, 1200))], 3)
  // Tombol batal hilang saat selesai; fokus tidak boleh jatuh ke body
  await page.getByRole('button', { name: 'Batalkan' }).focus()
  const h1 = page.getByRole('heading', { level: 1 })
  await expect(h1).toContainText('2 dari 2 file', { timeout: 60_000 })
  await expect(h1).toBeFocused()
})

test('catatan versi yang dipakai tiap file tampil di daftar', async ({ page }) => {
  const png = async (name: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await alphaPng(300, 200)) })
  await shrink(page, [await png('logo.png'), jpg('a.jpg', await photoJpeg(400, 300))], 3)
  await expect(page.getByRole('button', { name: 'Unduh semua (ZIP)' })).toBeEnabled({ timeout: 60_000 })
  await expect(page.locator('.item', { hasText: 'logo.png' })).toContainText('latar putih')
  await expect(page.locator('.item', { hasText: 'a.jpg' })).not.toContainText('latar putih')
})

// Ruang di dalam kartu dibandingkan lebar isinya: tidak ada yang meluber ke luar kartu atau layar.
test('nama file panjang tetap di dalam kartu di layar 360px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await shrink(page, [jpg('foto-dengan-nama-yang-panjang.jpg', await photoJpeg(400, 300)), jpg('b.jpg', await photoJpeg(400, 300))], 3)
  await expect(page.getByRole('button', { name: 'Unduh semua (ZIP)' })).toBeEnabled({ timeout: 60_000 })
  const spill = await page.locator('.item').evaluateAll((items) => items.filter((el) => el.scrollWidth > el.clientWidth).length)
  expect(spill).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
