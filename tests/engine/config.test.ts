import { describe, it, expect } from 'vitest'
import {
  AUTO_MIN_DPI,
  FLOOR_DPI_SCAN_COLOR,
  FLOOR_DPI_TEXT_IMAGE,
  OUTPUT_SUFFIX,
} from '../../src/engine/config'

describe('config mesin', () => {
  it('nilai ambang sesuai rancangan', () => {
    expect(AUTO_MIN_DPI).toBe(200)
    expect(FLOOR_DPI_SCAN_COLOR).toBeLessThan(FLOOR_DPI_TEXT_IMAGE)
    expect(OUTPUT_SUFFIX).toBe('-kecil')
  })
})
