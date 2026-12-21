import { expect, test, type Page } from '@playwright/test'
import { b64, makeEncryptedPdf, makeScanPdf, photoJpeg } from './fixtures'

// Satu halaman untuk semua tes, supaya pemeriksaan request mencakup semuanya.
test.describe.configure({ mode: 'serial' })

let page: Page
let origin: string
// WebKit build Playwright untuk Windows tidak punya OffscreenCanvas (Safari asli punya sejak 16.4).
// Tanpa itu pdf.js tidak bisa merender di Worker, jadi tes yang merender PDF dilewati di sana.
let canRenderPdf = true
const requests: string[] = []

test.beforeAll(async ({ browser, baseURL }) => {
  origin = new URL(baseURL!).origin
  const context = await browser.newContext()
  context.on('request', (r) => requests.push(r.url()))
  page = await context.newPage()
  await page.goto('/e2e/harness.html')
  await page.waitForFunction(() => 'engine' in window)
  canRenderPdf = await page.evaluate(() => typeof OffscreenCanvas !== 'undefined')
})

test.afterAll(async () => {
  await page.context().close()
})

test('compressPdf di Worker menghasilkan versi yang lolos pemeriksaan', async ({ browserName }) => {
  test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')
  const pdf = b64(await makeScanPdf({ pages: 1, qr: 'OPTIFILE-UJI' }))
  const sizes = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const r: any = await (window as any).engine.call('compressPdf', bytes, { targetBytes: 204800, stripMetadata: true, allowSignedOrPdfa: false })
    return r.candidates.map((c: any) => c.bytes.length as number)
  }, pdf)
  expect(sizes.length).toBeGreaterThanOrEqual(1)
  for (const n of sizes) expect(n).toBeLessThanOrEqual(204800)
})

test('compressImage di Worker', async () => {
  const jpeg = b64(await photoJpeg(3000, 2000))
  const first = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const r: any = await (window as any).engine.call('compressImage', bytes, { targetBytes: 204800 })
    return r.candidates[0].bytes.length as number
  }, jpeg)
  expect(first).toBeLessThanOrEqual(204800)
})

test('cancel menghentikan pekerjaan dan Worker berikutnya tetap jalan', async () => {
  const job = b64(await makeScanPdf({ pages: 4 }))
  const pdf = b64(await makeEncryptedPdf())
  const r = await page.evaluate(async ({ job, pdf }) => {
    const engine = (window as any).engine
    const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const running = engine.call('compressPdf', bytes(job), { targetBytes: 204800, stripMetadata: true, allowSignedOrPdfa: false })
    // Satu tick: pesan sudah terkirim ke Worker, sedangkan compressPdf 4 halaman butuh jauh lebih lama,
    // jadi pekerjaan pasti masih jalan saat dibatalkan (tanpa menebak waktu 300 ms)
    await new Promise((r) => setTimeout(r, 0))
    engine.cancel()
    const error = await running.then(() => null, (e: any) => e?.name as string)
    const kind = await engine.call('sniff', bytes(pdf))
    return { error, kind }
  }, { job, pdf })
  expect(r.error).toBe('AbortError')
  expect(r.kind).toBe('pdf')
})

test('renderPages menghasilkan JPEG per halaman', async ({ browserName }) => {
  test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')
  const pdf = b64(await makeScanPdf({ pages: 1 }))
  const heads = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const out: Uint8Array[] = await (window as any).engine.call('renderPages', bytes, [0], 36)
    return out.map((b) => (b instanceof Uint8Array ? [b[0], b[1]] : null))
  }, pdf)
  expect(heads).toEqual([[0xff, 0xd8]])
})

test('galat mesin sampai ke UI sebagai kode', async () => {
  const pdf = b64(await makeEncryptedPdf())
  const code = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    return (window as any).engine.call('inspectPdf', bytes).then(() => null, (e: any) => e?.code)
  }, pdf)
  expect(code).toBe('encrypted')
})

test('byte yang sudah dipindahkan ditolak dan antrean tetap jalan', async () => {
  const pdf = b64(await makeEncryptedPdf())
  const r = await page.evaluate(async (s) => {
    const engine = (window as any).engine
    const bytes = () => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    // Batas waktu supaya janji yang menggantung jadi kegagalan cepat, bukan timeout tes
    const within = (p: Promise<unknown>) =>
      Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('menggantung')), 5000))])
    const used = bytes()
    await engine.call('sniff', used)
    const second = await within(engine.call('sniff', used)).then(() => 'resolved', (e: any) => e?.message ?? String(e))
    const kind = await within(engine.call('sniff', bytes())).catch((e: any) => e?.message)
    return { second, kind }
  }, pdf)
  expect(r.second).not.toBe('resolved')
  expect(r.second).not.toBe('menggantung')
  expect(r.kind).toBe('pdf')
})

test('tidak ada request ke origin lain', async () => {
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.filter((u) => !u.startsWith(origin + '/'))).toEqual([])
  // Pastikan request dari dalam Worker memang teramati, bukan cuma halaman uji
  expect(requests.some((u) => /\/engine\.worker-[^/]*\.js$/.test(u))).toBe(true)
  expect(requests.some((u) => u.endsWith('.wasm'))).toBe(true)
})
