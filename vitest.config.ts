import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: [
      // Di Node pakai build legacy pdf.js
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
    ],
  },
  test: {
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    // Tes memakai WASM dan fixture besar; di mesin yang sibuk 5 detik bawaan terlalu ketat
    testTimeout: 30000,
  },
})
