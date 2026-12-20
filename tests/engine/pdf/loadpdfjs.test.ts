import { expect, it, vi } from 'vitest'

// Catat tiap loading task pdf.js agar bisa dicek apakah dilepas
const tasks: { destroyed: boolean }[] = []
vi.mock('pdfjs-dist', async (orig) => {
  const mod = await orig<typeof import('pdfjs-dist')>()
  return {
    ...mod,
    getDocument: (src: any) => {
      const t = mod.getDocument(src)
      tasks.push(t)
      return t
    },
  }
})

import { loadPdfjs } from '../../../src/engine/pdf/pdfjs'
import { makeEncryptedPdf } from '../../fixtures'

it('task pdf.js dilepas saat file korup atau terenkripsi', async () => {
  await expect(loadPdfjs(new TextEncoder().encode('bukan pdf'))).rejects.toMatchObject({ code: 'corrupt' })
  await expect(loadPdfjs(await makeEncryptedPdf())).rejects.toMatchObject({ code: 'encrypted' })
  expect(tasks).toHaveLength(2)
  expect(tasks.every((t) => t.destroyed)).toBe(true)
})
