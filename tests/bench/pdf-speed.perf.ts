// Benchmark manual, tidak ikut `npm test`. Dari akar proyek: npx vitest run --config tests/bench/vitest.config.ts
// LOG=1 mencetak lebar hasil tiap resize; PROF=<file.cpuprofile> menyimpan profil CPU.
import { it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { PDFDocument } from '@cantoo/pdf-lib'
import { compressPdf } from '../../src/engine/pdf/compress'
import * as ops from '../../src/engine/image/ops'
import * as rewrite from '../../src/engine/pdf/rewrite'
import * as verify from '../../src/engine/pdf/verify'
import { encodeImage } from '../../src/engine/image/codec'
import { makePhoto } from '../fixtures'
import type { RawImage } from '../../src/engine/types'

// Tiga halaman scan 1800x2400 yang berbeda: foto sintetis yang digeser/diwarnai beda per halaman.
function page(k: number): RawImage {
  const img = makePhoto(1800, 2400)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const p = i / 4, x = p % 1800, y = (p / 1800) | 0
    d[i + (k % 3)] = (d[i + (k % 3)] + k * 60 + ((x * (k + 1)) >> 3) + ((y >> 5) % 2) * 30) & 255
  }
  return img
}

async function timed<T extends object>(mod: T, name: keyof T, acc: Record<string, [number, number]>) {
  const real = (mod as any)[name]
  return vi.spyOn(mod as any, name as any).mockImplementation(async (...a: any[]) => {
    const t = performance.now()
    try { return await real(...a) } finally { const e = (acc[name as string] ??= [0, 0]); e[0]++; e[1] += performance.now() - t }
  })
}

async function run(label: string, pdf: Uint8Array, target: number) {
  const acc: Record<string, [number, number]> = {}
  const spies: { mockRestore(): void }[] = [await timed(rewrite, 'replacePdfImage', acc), await timed(rewrite, 'decodePdfImage', acc), await timed(verify, 'verifyPdf', acc), await timed(rewrite, 'savePdf', acc)]
  const log: string[] = []
  const real = ops.scaleToMaxDpi
  spies.push(vi.spyOn(ops, 'scaleToMaxDpi').mockImplementation(async (img, w, dpi) => { const t = performance.now(); const r = await real(img, w, dpi); const e = (acc.scaleToMaxDpi ??= [0, 0]); e[0]++; e[1] += performance.now() - t; log.push(`${r.width}`); return r }))
  const { Session } = await import('node:inspector/promises')
  const sess = new Session()
  if (process.env.PROF) { sess.connect(); await sess.post('Profiler.enable'); await sess.post('Profiler.start') }
  const cpu0 = process.cpuUsage()
  const t = performance.now()
  const r = await compressPdf(pdf, { targetBytes: target, stripMetadata: true, allowSignedOrPdfa: false })
  const total = performance.now() - t
  const cpu = process.cpuUsage(cpu0)
  if (process.env.PROF) { const { profile } = await sess.post('Profiler.stop'); (await import('node:fs')).writeFileSync(process.env.PROF, JSON.stringify(profile)) }
  spies.forEach((s) => s.mockRestore())
  if (process.env.LOG) console.log('lebar resize:', log.join(' '))
  console.log(`${label}: ${(total / 1000).toFixed(1)} s (CPU ${((cpu.user + cpu.system) / 1e6).toFixed(1)} s)`, Object.entries(acc).map(([k, [n, ms]]) => `${k} ${n}x ${(ms / 1000).toFixed(1)}s`).join(', '),
    '| kandidat', r.candidates.map((c) => `${c.kind}:${c.bytes.length}:${createHash('sha1').update(c.bytes).digest('hex').slice(0, 8)}:${c.notes.join(',')}`).join(' '))
}

it('3 halaman scan 1800x2400', async () => {
  const doc = await PDFDocument.create()
  for (let k = 0; k < 3; k++) {
    const jpg = await doc.embedJpg(await encodeImage(page(k), 'jpeg', 92))
    doc.addPage([600, 800]).drawImage(jpg, { x: 0, y: 0, width: 600, height: 800 })
  }
  const pdf = await doc.save()
  console.log('ukuran asli', pdf.length)
  await run('3 halaman, target 25%', pdf, Math.round(pdf.length / 4))
})
