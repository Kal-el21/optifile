import { expect, test, type Page } from '@playwright/test'

async function open(page: Page, theme?: 'light' | 'dark') {
  await page.goto('/e2e/gallery.html')
  await page.waitForFunction(() => 'prefs' in window)
  if (theme) await page.evaluate((t) => (window as any).prefs.setTheme(t), theme)
}

test.afterEach(async ({ page }) => {
  // Pilihan bahasa/tema tersimpan di localStorage; jangan bocor ke tes berikutnya.
  await page.evaluate(() => localStorage.clear()).catch(() => {})
})

for (const theme of ['light', 'dark'] as const) {
  test(`kontras teks dan tepi memenuhi batas (${theme})`, async ({ page }) => {
    await open(page, theme)
    const fails = await page.evaluate(() => {
      const rgb = (c: string) => {
        const m = c.match(/[\d.]+/g)!.map(Number)
        return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }
      }
      const lum = (c: { r: number; g: number; b: number }) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
      }
      const ratio = (a: string, b: ReturnType<typeof rgb>) => {
        const [x, y] = [lum(rgb(a)), lum(b)].sort((p, q) => q - p)
        return (x + 0.05) / (y + 0.05)
      }
      // Latar efektif: latar tak transparan terdekat dari elemen ke atas
      const bgOf = (el: Element | null) => {
        for (let e = el; e; e = e.parentElement) {
          const c = rgb(getComputedStyle(e).backgroundColor)
          if (c.a > 0) return c
        }
        return { r: 255, g: 255, b: 255, a: 1 }
      }
      const out: string[] = []
      const root = document.getElementById('app')!
      for (const el of root.querySelectorAll('*')) {
        if (el.closest(':disabled')) continue // tombol nonaktif dikecualikan WCAG
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())
        if (own && ratio(getComputedStyle(el).color, bgOf(el)) < 4.5) out.push(`teks: ${el.className} "${el.textContent!.trim().slice(0, 30)}"`)
      }
      for (const input of root.querySelectorAll('input[placeholder]')) {
        const c = getComputedStyle(input, '::placeholder').color
        if (ratio(c, bgOf(input)) < 4.5) out.push(`placeholder: ${c}`)
      }
      // Tepi yang jadi satu-satunya penanda batas komponen interaktif: chip, isian, tombol garis,
      // dan kartu versi terpilih. Tepi kartu versi yang belum dipilih memakai warna garis
      // (DESIGN.md: "hanya untuk tepi yang bukan satu-satunya penanda batas komponen").
      const edged = root.querySelectorAll('.chip, input.field, .btn.ghost, .version:has(:checked)')
      if (edged.length < 4) out.push(`komponen bertepi kurang: ${edged.length}`)
      for (const el of edged) {
        const s = getComputedStyle(el)
        if (ratio(s.borderTopColor, bgOf(el.parentElement)) < 3) out.push(`tepi: ${el.className}`)
      }
      return out
    })
    expect(fails).toEqual([])
  })
}

test('target sentuh minimal 48px', async ({ page }) => {
  await open(page)
  const small = await page.evaluate(() => {
    const els = [
      ...document.querySelectorAll('button, input:not([type=radio])'),
      ...[...document.querySelectorAll('input[type=radio]')].map((r) => r.closest('label')!),
    ]
    return els.filter((e) => e.getBoundingClientRect().height < 48).map((e) => e.outerHTML.slice(0, 80))
  })
  expect(small).toEqual([])
})

test('font dimuat dari origin sendiri', async ({ page, baseURL }) => {
  const foreign: string[] = []
  const fonts: string[] = []
  page.on('request', (r) => {
    const u = new URL(r.url())
    if (u.protocol.startsWith('http') && u.origin !== new URL(baseURL!).origin) foreign.push(r.url())
    if (r.resourceType() === 'font') fonts.push(u.pathname)
  })
  await open(page)
  const ok = await page.evaluate(async () => {
    // WebKit menunda status 'loaded' sampai diminta; load() memaksa unduh dan urai kedua ketebalan.
    await Promise.all([document.fonts.load('16px "Atkinson Hyperlegible"'), document.fonts.load('700 16px "Atkinson Hyperlegible"')])
    const loaded = [...document.fonts].filter((f) => f.family.includes('Atkinson Hyperlegible') && f.status === 'loaded')
    return loaded.length === 2 && document.fonts.check('16px "Atkinson Hyperlegible"')
  })
  expect(ok).toBe(true)
  expect(fonts.length).toBeGreaterThan(0)
  expect(fonts.every((u) => u.endsWith('.woff2'))).toBe(true)
  expect(foreign).toEqual([])
})

test('bahasa dan tema tersimpan', async ({ page }) => {
  await open(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'id')
  await page.evaluate(() => {
    ;(window as any).prefs.setLang('en')
    ;(window as any).prefs.setTheme('dark')
  })
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
})

test('grup chip punya nama aksesibel', async ({ page }) => {
  await open(page)
  const group = page.getByRole('group', { name: 'Batas ukuran di portal berapa?' })
  await expect(group).toBeVisible()
  await expect(group.getByRole('radio')).toHaveCount(4)
})

for (const width of [360, 390]) {
  test(`chip target satu baris di lebar ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await open(page)
    await page.evaluate(() => document.fonts.load('700 16px "Atkinson Hyperlegible"'))
    const tops = await page.locator('.chip').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
    expect(tops.length).toBe(4)
    expect(new Set(tops).size).toBe(1)
  })
}

test('garis ukur hasil: isi hijau kecil di kiri garis batas', async ({ page }) => {
  await open(page)
  const g = page.locator('[data-case="hasil"] .gauge')
  const pos = await g.evaluate((el) => {
    const r = (s: string) => el.querySelector(s)!.getBoundingClientRect()
    return { fill: r('.fill').right, limit: r('.limit').left }
  })
  expect(pos.fill).toBeLessThan(pos.limit)
})

test('fokus terlihat', async ({ page }) => {
  await open(page)
  await page.keyboard.press('Tab')
  const focus = await page.evaluate(() => {
    const el = document.activeElement!
    return { tag: el.tagName, width: getComputedStyle(el).outlineWidth, style: getComputedStyle(el).outlineStyle }
  })
  expect(focus).toEqual({ tag: 'BUTTON', width: '3px', style: 'solid' })
})
