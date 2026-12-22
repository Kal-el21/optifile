import { expect, it, vi } from 'vitest'

// index.svelte.ts menulis document.documentElement.lang saat dimuat; Node tidak punya document.
vi.stubGlobal('document', { documentElement: { lang: '' } })
const { t } = await import('../../src/ui/i18n/index.svelte')
const { id } = await import('../../src/ui/i18n/id')

it('kunci yang tidak ada memakai pesan galat umum, tidak undefined dan tidak melempar', () => {
  expect(t('error.0' as never)).toBe(id['error.internal'])
  expect(t('error.25' as never, { name: 'x' })).toBe(id['error.internal'])
})

it('kunci yang ada tetap diterjemahkan dengan nilainya', () => {
  expect(t('batch.count', { count: 3 })).toContain('3')
})
