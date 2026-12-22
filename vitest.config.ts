import { configDefaults, defineConfig } from 'vitest/config'
import { svelte } from '@sveltejs/vite-plugin-svelte'

export default defineConfig({
  // Modul .svelte.ts (rune $state) perlu dikompilasi Svelte
  plugins: [svelte()],
  resolve: {
    alias: [
      // Di Node pakai build legacy pdf.js
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
    ],
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // Tes Playwright (e2e/) dijalankan lewat npm run e2e, bukan Vitest
    exclude: [...configDefaults.exclude, 'e2e/**'],
    // Tes memakai WASM dan fixture besar; di mesin yang sibuk 5 detik bawaan terlalu ketat
    testTimeout: 30000,
  },
})
