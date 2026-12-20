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
  },
})
