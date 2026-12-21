import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig(({ mode }) => ({
  plugins: [svelte()],
  worker: { format: 'es' },
  // Halaman uji e2e hanya ikut di build mode 'e2e', tidak pernah di build produksi.
  build: mode === 'e2e'
    ? { outDir: 'dist-e2e', rolldownOptions: { input: { index: 'index.html', harness: 'e2e/harness.html' } } }
    : {},
}))
