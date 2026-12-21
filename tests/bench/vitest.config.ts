import { defineConfig, mergeConfig } from 'vitest/config'
import base from '../../vitest.config'

// Benchmark manual, tidak ikut `npm test`: npx vitest run --config tests/bench/vitest.config.ts
export default mergeConfig(base, defineConfig({
  test: { include: ['tests/bench/*.perf.ts'], silent: false, testTimeout: 600_000 },
}))
