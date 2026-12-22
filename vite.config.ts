import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// Berkas pendukung pdf.js disajikan dari origin sendiri (lihat src/engine/pdf/pdfjs.ts)
// Dari wasm/ hanya decoder gambar (JPX, JBIG2) dan pengelola warna; quickjs (skrip PDF) dan cadangan non-WASM tidak dipakai.
const pdfjsAssets = [
  ['standard_fonts', '*'],
  ['cmaps', '*'],
  ['wasm', '{openjpeg.wasm,jbig2.wasm,qcms_bg.wasm,LICENSE_*JBIG2,LICENSE_*OPENJPEG,LICENSE_*QCMS}'],
].map(([dir, files]) => ({
  src: `node_modules/pdfjs-dist/${dir}/${files}`,
  dest: `pdfjs/${dir}`,
  rename: { stripBase: true as const },
}))

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), viteStaticCopy({ targets: pdfjsAssets })],
  worker: { format: 'es' },
  // Halaman uji e2e hanya ikut di build mode 'e2e', tidak pernah di build produksi.
  build: mode === 'e2e'
    ? { outDir: 'dist-e2e', rolldownOptions: { input: { index: 'index.html', harness: 'e2e/harness.html', gallery: 'e2e/gallery.html' } } }
    : {},
}))
