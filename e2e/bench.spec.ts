import { expect, test } from '@playwright/test'

// Halaman pengukur kecepatan untuk dicoba di HP: di sini cukup dipastikan semua langkah selesai tanpa galat.
test('halaman ukur menjalankan semua langkah dan menampilkan ringkasan', async ({ page, browserName, baseURL }) => {
  // WebKit build Playwright untuk Windows tidak punya OffscreenCanvas, jadi langkah PDF pasti gagal di sana.
  test.skip(browserName === 'webkit', 'browser tanpa OffscreenCanvas')
  test.setTimeout(600_000)
  const origin = new URL(baseURL!).origin
  const asing: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http') && u.origin !== origin) asing.push(r.url())
  })
  await page.goto('/e2e/bench.html')
  await page.getByRole('button', { name: 'Mulai ukur' }).click()
  const ringkasan = page.locator('#ringkasan')
  await expect(ringkasan).toHaveValue(/Selesai/, { timeout: 590_000 })
  const teks = await ringkasan.inputValue()
  expect(teks).not.toMatch(/gagal|dibatalkan/)
  for (const langkah of ['PDF 3 halaman, pertama', 'PDF 3 halaman, kedua', 'Foto 4000x3000, pertama', 'Foto 4000x3000, kedua']) {
    expect(teks).toMatch(new RegExp(`${langkah}: \\d+ ms`))
  }
  expect(asing).toEqual([])
})
