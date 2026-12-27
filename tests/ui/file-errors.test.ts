import { expect, it, vi } from 'vitest'
import { render } from 'svelte/server'

vi.stubGlobal('document', { documentElement: { lang: '' } })
const { default: FileErrors } = await import('../../src/ui/components/FileErrors.svelte')
const { errorDetail } = await import('../../src/ui/i18n/codes')

// Pesan asli dari browser ditampilkan di "Detail teknis" supaya laporan pengguna membawa penyebabnya.
it('detail teknis muncul kalau ada pesan asli', () => {
  const { body } = render(FileErrors, { props: { errors: [{ code: 'memory', message: 'Array buffer allocation failed', files: ['a.jpg'] }] } })
  expect(body).toContain('<details')
  expect(body).toContain('Array buffer allocation failed')
})

it('tanpa pesan asli, tidak ada detail teknis', () => {
  const { body } = render(FileErrors, { props: { errors: [{ code: 'encrypted', files: ['a.pdf'] }] } })
  expect(body).not.toContain('<details')
})

it('errorDetail: kode alasan dan pesan yang sama dengan kode tidak dianggap detail, pesan panjang dipotong', () => {
  expect(errorDetail('unsupported', 'too-large')).toBeNull()
  expect(errorDetail('corrupt', 'corrupt')).toBeNull()
  expect(errorDetail('corrupt', undefined)).toBeNull()
  expect(errorDetail('corrupt', 'x'.repeat(400))!.length).toBeLessThanOrEqual(150)
})
