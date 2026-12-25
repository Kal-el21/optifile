import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { b64, makeEncryptedPdf, makeScanPdf, makeTextPdf, orientedJpeg, p3PatchJpeg, photoJpeg } from './fixtures'

// Satu halaman untuk semua tes, supaya pemeriksaan request mencakup semuanya.
test.describe.configure({ mode: 'serial' })

let page: Page
let origin: string
// WebKit build Playwright untuk Windows tidak punya OffscreenCanvas (Safari asli punya sejak 16.4).
// Tanpa itu pdf.js tidak bisa merender di Worker, jadi tes yang merender PDF dilewati di sana.
let canRenderPdf = true
const requests: string[] = []
// Berkas pdf.js gagal dimuat (mis. path loader tidak sama dengan path yang disalin vite.config.ts).
// vite preview menjawab path yang tidak ada dengan index.html berstatus 200, jadi jawaban HTML juga dihitung gagal.
const pdfjsFailed: string[] = []
const pdfjsVersion: string = JSON.parse(readFileSync('node_modules/pdfjs-dist/package.json', 'utf8')).version

test.beforeAll(async ({ browser, baseURL }) => {
  origin = new URL(baseURL!).origin
  const context = await browser.newContext()
  context.on('request', (r) => requests.push(r.url()))
  context.on('response', (r) => {
    const html = (r.headers()['content-type'] ?? '').includes('text/html')
    if (r.url().includes('/pdfjs/') && (!r.ok() || html)) pdfjsFailed.push(`${r.status()} ${r.url()}`)
  })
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

test('PDF dengan font standar tidak tertanam tetap punya teks setelah kompres', async ({ browserName }) => {
  test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')
  const src = await makeTextPdf({ withPhoto: true }) // Helvetica, tidak tertanam
  const before = requests.length
  const r = await page.evaluate(async ({ s, target }) => {
    const engine = (window as any).engine
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const res: any = await engine.call('compressPdf', bytes, { targetBytes: target, stripMetadata: true, allowSignedOrPdfa: false })
    if (!res.candidates.length) return { count: 0, mean: 255, textMin: 255 }
    const [jpg]: Uint8Array[] = await engine.call('renderPages', res.candidates[0].bytes, [0], 72)
    const bmp = await createImageBitmap(new Blob([jpg as BlobPart], { type: 'image/jpeg' }))
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(bmp, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    const luma = (i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += luma(i)
    // Pita atas halaman (baris teks di y 700-760 pt dari bawah, foto di bawahnya): tanpa teks pita ini putih polos
    let textMin = 255
    for (let i = 0; i < c.width * Math.round(c.height * 0.15) * 4; i += 4) textMin = Math.min(textMin, luma(i))
    return { count: res.candidates.length, mean: sum / (d.length / 4), textMin }
  }, { s: b64(src), target: Math.round(src.length * 0.6) })
  expect(r.count).toBeGreaterThanOrEqual(1)
  expect(r.mean).toBeLessThan(250)
  expect(r.textMin).toBeLessThan(128)
  // Path berisi versi pdf.js, supaya setelah upgrade cache tidak menyajikan berkas versi lama
  expect(requests.slice(before).some((u) => u.includes(`/pdfjs/${pdfjsVersion}/standard_fonts/`))).toBe(true)
  expect(pdfjsFailed).toEqual([])
})

test('foto Display P3 tidak pucat', async ({ browserName }) => {
  // Konversi profil warna butuh createImageBitmap + OffscreenCanvas di Worker; WebKit Playwright Windows tidak punya OffscreenCanvas.
  test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')
  const px = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    // Keluaran WebP: memaksa decode + encode ulang (JPEG yang sudah muat hanya dibuang metadatanya, profilnya ikut tersimpan)
    const r: any = await (window as any).engine.call('compressImage', bytes, { targetBytes: 1 << 20, output: 'webp' })
    const out: Uint8Array = r.candidates[0].bytes
    const bmp = await createImageBitmap(new Blob([out as BlobPart], { type: 'image/webp' }))
    const c = document.createElement('canvas')
    c.width = bmp.width
    c.height = bmp.height
    const ctx = c.getContext('2d')!
    ctx.drawImage(bmp, 0, 0)
    return [...ctx.getImageData(c.width >> 1, c.height >> 1, 1, 1).data]
  }, b64(await p3PatchJpeg()))
  expect(px[0]).toBeGreaterThanOrEqual(240)
  expect(px[1]).toBeLessThanOrEqual(40)
})

test('orientasi EXIF 6 diputar tepat sekali', async () => {
  const dims = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const r: any = await (window as any).engine.call('compressImage', bytes, { targetBytes: 1 << 20 })
    const bmp = await createImageBitmap(new Blob([r.candidates[0].bytes as BlobPart], { type: 'image/jpeg' }))
    return [bmp.width, bmp.height]
  }, b64(orientedJpeg(400, 300, 6)))
  expect(dims).toEqual([300, 400])
})

test('foto di atas 50 MP dibuka mengecil, tidak ditolak', async ({ browserName }) => {
  test.skip(browserName === 'webkit' && !canRenderPdf, 'browser tanpa OffscreenCanvas')
  const r = await page.evaluate(async () => {
    // 8000x6500 = 52 MP, dibuat langsung di browser supaya tidak ada berkas besar di repo
    const c = new OffscreenCanvas(8000, 6500)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#3a6'
    ctx.fillRect(0, 0, 8000, 6500)
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.5 })).arrayBuffer())
    c.width = c.height = 0
    const out: any = await (window as any).engine.call('convertImage', bytes, 'jpeg')
    const bmp = await createImageBitmap(new Blob([out.bytes as BlobPart], { type: 'image/jpeg' }))
    return [bmp.width, bmp.height]
  })
  expect(r[0] * r[1]).toBeLessThanOrEqual(16_000_000)
  expect(r[0] * r[1]).toBeGreaterThan(15_000_000)
  expect(r[0] / r[1]).toBeCloseTo(8000 / 6500, 2)
})

test('tidak ada request ke origin lain', async () => {
  expect(requests.length).toBeGreaterThan(0)
  expect(requests.filter((u) => !u.startsWith(origin + '/'))).toEqual([])
  // Pastikan request dari dalam Worker memang teramati, bukan cuma halaman uji
  expect(requests.some((u) => /\/engine\.worker-[^/]*\.js$/.test(u))).toBe(true)
  expect(requests.some((u) => u.endsWith('.wasm'))).toBe(true)
})
