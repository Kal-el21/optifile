import { expect, it } from 'vitest'
import { formatBytes, parseTarget } from '../../src/ui/format'

it('formatBytes memakai koma untuk id, titik untuk en, KB bulat dan MB satu desimal', () => {
  expect(formatBytes(1887437, 'id')).toBe('1,8 MB')
  expect(formatBytes(1887437, 'en')).toBe('1.8 MB')
  expect(formatBytes(190464, 'id')).toBe('186 KB')
  expect(formatBytes(512, 'id')).toBe('512 B')
  // MB bulat tanpa ",0"; jangan sampai tampil "1024 KB"
  expect(formatBytes(1048576, 'id')).toBe('1 MB')
  expect(formatBytes(2 * 1048576, 'en')).toBe('2 MB')
  expect(formatBytes(1024 * 1024 - 10, 'id')).toBe('1 MB')
})

it('parseTarget menerima KB/MB dengan koma atau titik; angka tanpa satuan = KB', () => {
  expect(parseTarget('300 KB')).toBe(307200)
  expect(parseTarget('0,5 MB')).toBe(524288)
  expect(parseTarget('1.5mb')).toBe(1572864)
  expect(parseTarget('200')).toBe(204800)
  for (const bad of ['-5', 'abc', '', '0', '0 KB']) expect(parseTarget(bad)).toBeNull()
})
