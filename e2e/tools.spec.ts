import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { PDFDocument } from '@cantoo/pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { alphaPng, makeSignedPdf, photoJpeg } from './fixtures'
import { makeTextPages } from '../tests/fixtures'
import { pageContent } from '../src/engine/pdf/content'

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

test.afterEach(async () => {
  expect(foreign).toEqual([])
})

const needsRender = (browserName: string) => test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')

type F = { name: string; mimeType: string; buffer: Uint8Array }
const jpg = (name: string, buffer: Uint8Array): F => ({ name, mimeType: 'image/jpeg', buffer })
const pdf = (name: string, buffer: Uint8Array): F => ({ name, mimeType: 'application/pdf', buffer })

async function open(page: Page, files: F[], tool: string) {
  await page.locator('input[type=file][multiple]').setInputFiles(files.map((f) => ({ ...f, buffer: Buffer.from(f.buffer) })))
  await page.locator('.actions').getByRole('button', { name: tool }).click()
}

async function download(page: Page, button: string | RegExp) {
  const d = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click({ timeout: 60_000 })
  const done = await d
  return { name: done.suggestedFilename(), bytes: new Uint8Array(readFileSync(await done.path())) }
}

// Teks halaman dari content stream: pdf-lib menulis teks font standar sebagai string hex.
function pageHas(doc: PDFDocument, i: number, text: string) {
  const s = new TextDecoder('latin1').decode(pageContent(doc.getPage(i))!)
  const hex = Buffer.from(text, 'latin1').toString('hex').toUpperCase()
  return s.includes(text) || s.toUpperCase().includes(hex)
}

test('dua foto jadi satu PDF A4 dua halaman', async ({ page }) => {
  await open(page, [jpg('a.jpg', await photoJpeg(400, 300)), jpg('b.jpg', await photoJpeg(300, 400))], 'Jadikan PDF')
  await expect(page.getByRole('radio', { name: 'A4' })).toBeChecked()
  await page.locator('.bottom').getByRole('button', { name: 'Jadikan PDF' }).click()
  const out = await download(page, 'Unduh a-kecil.pdf')
  expect(out.name).toBe('a-kecil.pdf')
  const doc = await PDFDocument.load(out.bytes)
  expect(doc.getPageCount()).toBe(2)
  // Orientasi otomatis: foto mendatar jadi A4 mendatar, foto tegak jadi A4 tegak
  const sizes = doc.getPages().map((p) => p.getSize()).map(({ width, height }) => [Math.round(width), Math.round(height)])
  expect(sizes).toEqual([[842, 595], [595, 842]])
})

test('PDF 3 halaman jadi 3 JPG dalam ZIP', async ({ page, browserName }) => {
  needsRender(browserName)
  await open(page, [pdf('surat.pdf', await makeTextPages(3, 'Surat'))], 'Jadikan gambar')
  await expect(page.getByRole('radio', { name: 'JPG' })).toBeChecked()
  await page.locator('.bottom').getByRole('button', { name: 'Jadikan 3 gambar' }).click()
  const out = await download(page, 'Unduh surat-kecil.zip')
  const entries = unzipSync(out.bytes)
  expect(Object.keys(entries).sort()).toEqual(['surat-1-kecil.jpg', 'surat-2-kecil.jpg', 'surat-3-kecil.jpg'])
  for (const b of Object.values(entries)) expect([...b.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
})

test('gabung dua PDF urutan dibalik', async ({ page }) => {
  await open(page, [pdf('pertama.pdf', await makeTextPages(2, 'Pertama')), pdf('kedua.pdf', await makeTextPages(1, 'Kedua'))], 'Gabung jadi satu PDF')
  await expect(page.getByText('tidak bisa diisi lagi')).toBeVisible()
  await page.getByRole('button', { name: 'Pindahkan kedua.pdf ke depan' }).click()
  await page.locator('.bottom').getByRole('button', { name: 'Gabung jadi satu PDF' }).click()
  const out = await download(page, 'Unduh kedua-kecil.pdf')
  const doc = await PDFDocument.load(out.bytes)
  expect(doc.getPageCount()).toBe(3)
  expect(pageHas(doc, 0, 'Kedua halaman 1')).toBe(true)
  expect(pageHas(doc, 1, 'Pertama halaman 1')).toBe(true)
})

test('atur halaman: hapus halaman 2 dan putar halaman 3', async ({ page }) => {
  await open(page, [pdf('laporan.pdf', await makeTextPages(3, 'Laporan'))], 'Atur atau pisah halaman')
  await expect(page.getByText('Tautan dari satu halaman')).toBeVisible()
  await page.getByRole('button', { name: 'Hapus halaman 2' }).click()
  await page.getByRole('button', { name: 'Putar halaman 3' }).click()
  await page.locator('.bottom').getByRole('button', { name: 'Simpan jadi satu PDF' }).click()
  const out = await download(page, 'Unduh laporan-kecil.pdf')
  const doc = await PDFDocument.load(out.bytes)
  expect(doc.getPageCount()).toBe(2)
  expect(doc.getPage(0).getRotation().angle).toBe(0)
  expect(doc.getPage(1).getRotation().angle).toBe(90)
  expect(pageHas(doc, 1, 'Laporan halaman 3')).toBe(true)
})

test('atur halaman di layar 360px tidak bergulir ke samping, juga saat halaman dihapus', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await open(page, [pdf('laporan.pdf', await makeTextPages(3, 'Laporan'))], 'Atur atau pisah halaman')
  await page.getByRole('button', { name: 'Hapus halaman 2' }).click()
  await expect(page.getByRole('button', { name: 'Kembalikan halaman 2' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  const spill = await page.locator('.reorder li').evaluateAll((items) => items.filter((el) => el.scrollWidth > el.clientWidth).length)
  expect(spill).toBe(0)
  // Pegangan seret dan tombol panah tetap 48px
  for (const b of await page.locator('.reorder li').first().locator('.grip, .tool').all()) {
    const box = (await b.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48)
  }
})

test('pisah per halaman', async ({ page }) => {
  await open(page, [pdf('laporan.pdf', await makeTextPages(3, 'Laporan'))], 'Atur atau pisah halaman')
  await page.getByRole('button', { name: 'Pisah per halaman (ZIP)' }).click()
  const out = await download(page, 'Unduh laporan-kecil.zip')
  const entries = unzipSync(out.bytes)
  expect(Object.keys(entries).sort()).toEqual(['laporan-1-kecil.pdf', 'laporan-2-kecil.pdf', 'laporan-3-kecil.pdf'])
  for (const [name, b] of Object.entries(entries)) {
    const doc = await PDFDocument.load(b)
    expect(doc.getPageCount()).toBe(1)
    expect(pageHas(doc, 0, `Laporan halaman ${name[8]}`)).toBe(true)
  }
})

test('ubah PNG transparan ke JPG', async ({ page }) => {
  await open(page, [{ name: 'logo.png', mimeType: 'image/png', buffer: await alphaPng(300, 200) }], 'Ubah format')
  await expect(page.getByRole('radio', { name: 'JPG' })).toBeChecked()
  // Catatan latar putih tampil sebelum proses
  await expect(page.getByText('latar putih')).toBeVisible()
  await page.locator('.bottom').getByRole('button', { name: 'Ubah ke JPG' }).click()
  const out = await download(page, 'Unduh logo-kecil.jpg')
  expect([...out.bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
  await expect(page.getByText('Bagian transparan diganti latar putih.')).toBeVisible()
})

test('susun ulang dengan keyboard', async ({ page }) => {
  await open(page, [jpg('a.jpg', await photoJpeg(200, 150)), jpg('b.jpg', await photoJpeg(200, 150))], 'Jadikan PDF')
  const rows = page.locator('.reorder li')
  await expect(rows).toHaveText([/a\.jpg/, /b\.jpg/])
  const later = page.getByRole('button', { name: 'Pindahkan a.jpg ke belakang' })
  await later.focus()
  await page.keyboard.press('Enter')
  await expect(rows).toHaveText([/b\.jpg/, /a\.jpg/])
  await expect(page.locator('.reorder-live')).toHaveText('a.jpg sekarang di posisi 2 dari 2.')
  // Fokus tetap di baris yang dipindah (tombol "ke belakang" sudah mentok, jadi pindah ke "ke depan")
  await expect(page.getByRole('button', { name: 'Pindahkan a.jpg ke depan' })).toBeFocused()
})

test('ubah format dua file, satu rusak: hasil yang lain tetap ada dan file rusak disebut', async ({ page }) => {
  const broken = new Uint8Array(4000).map((_, i) => (i * 37) & 0xff)
  broken.set([0xff, 0xd8, 0xff, 0xe0])
  await open(page, [jpg('a.jpg', await photoJpeg(200, 150)), jpg('rusak.jpg', broken)], 'Ubah format')
  await page.getByRole('radio', { name: 'PNG' }).check({ force: true })
  await page.locator('.bottom').getByRole('button', { name: 'Ubah ke PNG' }).click()
  const out = await download(page, 'Unduh a-kecil.png')
  expect([...out.bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
  await expect(page.getByRole('main')).toContainText('rusak.jpg')
  await expect(page.getByRole('main')).toContainText('rusak atau tidak lengkap')
})

test('geser dengan mouse lalu lepas di luar daftar tidak meninggalkan item tersangkut', async ({ page }) => {
  await open(page, [jpg('a.jpg', await photoJpeg(200, 150)), jpg('b.jpg', await photoJpeg(200, 150)), jpg('c.jpg', await photoJpeg(200, 150))], 'Jadikan PDF')
  const rows = page.locator('.reorder li')
  const grip = (await rows.nth(0).locator('.grip').boundingBox())!
  const last = (await rows.nth(2).boundingBox())!
  await page.mouse.move(grip.x + 20, grip.y + 20)
  await page.mouse.down()
  // Sampai tiga perempat baris terakhir: item baru ditukar setelah pointer melewati titik tengah item tujuan.
  const y = last.y + last.height * 0.75
  await page.mouse.move(grip.x + 20, y, { steps: 10 })
  // Lepas di luar daftar: ke tepi kiri (di luar baris), lalu ke bawah layar, tanpa melewati baris lain
  await page.mouse.move(2, y, { steps: 5 })
  await page.mouse.move(2, 800, { steps: 5 })
  await page.mouse.up()
  await expect(rows.nth(2)).toContainText('a.jpg')
  await expect(page.locator('.reorder li.dragging')).toHaveCount(0)
  // Gerakan berikutnya tanpa menekan tidak memindahkan apa pun
  await page.mouse.move(grip.x + 20, grip.y + 20, { steps: 5 })
  await expect(rows.nth(2)).toContainText('a.jpg')
})

test('dua foto KTP jadi PDF lalu diperkecil ke 200 KB tanpa memilih file lagi', async ({ page, browserName }) => {
  needsRender(browserName)
  await open(page, [jpg('KTP-depan.jpg', await photoJpeg(1200, 1600)), jpg('KTP-belakang.jpg', await photoJpeg(1200, 1600))], 'Jadikan PDF')
  await page.locator('.bottom').getByRole('button', { name: 'Jadikan PDF' }).click()
  await page.getByRole('button', { name: 'Lanjut: perkecil ukuran' }).click({ timeout: 60_000 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
  await expect(page.locator('.file b')).toHaveText('KTP-depan-kecil.pdf')
  await page.getByRole('radio', { name: '200 KB' }).check({ force: true })
  await page.locator('.bottom button.primary').click()
  const cards = page.locator('.version')
  await expect(cards.first()).toBeVisible({ timeout: 90_000 })
  await cards.first().click()
  const out = await download(page, /^Unduh versi/)
  expect(out.name).toBe('KTP-depan-kecil.pdf')
  expect(out.bytes.length).toBeLessThanOrEqual(204800)
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(2)
})

test('gabung dengan PDF bertanda tangan meminta konfirmasi dan menyebut nama filenya', async ({ page }) => {
  await open(page, [pdf('kontrak.pdf', await makeSignedPdf()), pdf('lampiran.pdf', await makeTextPages(1, 'Lampiran'))], 'Gabung jadi satu PDF')
  await page.locator('.bottom').getByRole('button', { name: 'Gabung jadi satu PDF' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tanda tangan elektroniknya bisa tidak sah lagi', { timeout: 30_000 })
  const main = page.getByRole('main')
  await expect(main).toContainText('kontrak.pdf')
  await expect(main).not.toContainText('lampiran.pdf')
  // Batal adalah pilihan aman: kembali ke pengaturan gabung tanpa memproses
  await page.getByRole('button', { name: 'Batal' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Atur urutan, lalu gabungkan')
  await page.locator('.bottom').getByRole('button', { name: 'Gabung jadi satu PDF' }).click()
  await page.getByRole('button', { name: 'Tetap lanjutkan' }).click()
  const out = await download(page, 'Unduh kontrak-kecil.pdf')
  expect((await PDFDocument.load(out.bytes)).getPageCount()).toBe(2)
})

test('baris pendek diseret ke baris tinggi tertukar sekali dan tidak bolak-balik', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'gerak pointer kecil diuji di Chromium')
  await page.setViewportSize({ width: 1280, height: 1400 })
  // Nama tanpa spasi yang sangat panjang dibungkus jadi banyak baris, jadi barisnya jauh lebih tinggi.
  const long = `${'panjang'.repeat(70)}.jpg`
  await open(page, [jpg('a.jpg', await photoJpeg(200, 150)), jpg(long, await photoJpeg(200, 150))], 'Jadikan PDF')
  const rows = page.locator('.reorder li')
  await expect(rows).toHaveText([/a\.jpg/, /panjang/])
  const short = (await rows.nth(0).boundingBox())!
  const tall = (await rows.nth(1).boundingBox())!
  // Setelah ditukar, baris tinggi harus masih ada di bawah pointer; kalau tidak, tes ini tidak menguji apa-apa.
  const gap = tall.y - short.y - short.height
  expect(tall.height * 0.4).toBeGreaterThan(short.height + gap)
  const grip = (await rows.nth(0).locator('.grip').boundingBox())!
  const x = grip.x + grip.width / 2
  await page.mouse.move(x, grip.y + grip.height / 2)
  await page.mouse.down()
  // Langkah kecil sampai 60% tinggi baris tinggi (melewati titik tengahnya), lalu beberapa gerakan 1px lagi.
  const end = tall.y + tall.height * 0.6
  await page.mouse.move(x, end, { steps: 30 })
  for (let i = 1; i <= 4; i++) {
    await page.mouse.move(x, end + i)
    await expect(rows).toHaveText([/panjang/, /a\.jpg/])
  }
  await page.mouse.up()
  await expect(rows).toHaveText([/panjang/, /a\.jpg/])
  await expect(page.locator('.reorder-live')).toHaveText('a.jpg sekarang di posisi 2 dari 2.')
})

test('selama "Lanjut: perkecil ukuran" membaca hasil, semua tombol layar hasil mati', async ({ page }) => {
  await open(page, [jpg('KTP.jpg', await photoJpeg(300, 400))], 'Jadikan PDF')
  await page.locator('.bottom').getByRole('button', { name: 'Jadikan PDF' }).click()
  const next = page.getByRole('button', { name: 'Lanjut: perkecil ukuran' })
  await expect(next).toBeVisible({ timeout: 60_000 })
  // Pesan 'sniff' ke Worker ditahan sampai __release() dipanggil, supaya keadaan "sedang membaca" bisa diperiksa.
  await page.evaluate(() => {
    const proto = Worker.prototype
    const orig = proto.postMessage as (this: Worker, msg: unknown, transfer: Transferable[]) => void
    const held: (() => void)[] = []
    ;(window as unknown as { __release: () => void }).__release = () => {
      proto.postMessage = orig as typeof proto.postMessage
      for (const go of held.splice(0)) go()
    }
    const hold = function (this: Worker, msg: unknown, transfer: Transferable[]) {
      if ((msg as { op?: string })?.op === 'sniff') return void held.push(() => orig.call(this, msg, transfer))
      orig.call(this, msg, transfer)
    }
    proto.postMessage = hold as typeof proto.postMessage
  })
  await next.click()
  const buttons = page.locator('.bottom button')
  await expect(next).toBeDisabled()
  const n = await buttons.count()
  expect(n).toBeGreaterThanOrEqual(4)
  for (let i = 0; i < n; i++) await expect(buttons.nth(i)).toBeDisabled()
  await expect(page.getByText('Membaca file…')).toBeVisible()
  await page.evaluate(() => (window as unknown as { __release: () => void }).__release())
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Batas ukuran di portal berapa?')
})
