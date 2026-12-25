import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { VitePWA } from 'vite-plugin-pwa'

// Path memuat versi pdf.js (sama dengan pdfjs.version di src/engine/pdf/pdfjs.ts): setelah upgrade URL-nya baru,
// jadi cache CacheFirst tidak pernah menyajikan WASM atau font versi lama ke pdf.js versi baru.
const pdfjsVersion: string = JSON.parse(readFileSync('node_modules/pdfjs-dist/package.json', 'utf8')).version

// Berkas pendukung pdf.js disajikan dari origin sendiri (lihat src/engine/pdf/pdfjs.ts)
// Dari wasm/ hanya decoder gambar (JPX, JBIG2) dan pengelola warna; quickjs (skrip PDF) dan cadangan non-WASM tidak dipakai.
const pdfjsAssets = [
  ['standard_fonts', '*'],
  ['cmaps', '*'],
  ['wasm', '{openjpeg.wasm,jbig2.wasm,qcms_bg.wasm,LICENSE_*JBIG2,LICENSE_*OPENJPEG,LICENSE_*QCMS}'],
].map(([dir, files]) => ({
  src: `node_modules/pdfjs-dist/${dir}/${files}`,
  dest: `pdfjs/${pdfjsVersion}/${dir}`,
  rename: { stripBase: true as const },
}))

// Nama aplikasi sementara untuk manifest (juga tertulis di <title> index.html dan kamus 'app.name').
const APP_NAME = 'Optifile'
const PAPER = '#f7f9fa' // --paper mode terang (src/ui/theme.css)

// Tampilan (HTML, CSS, JS utama, font, ikon) disimpan saat dipasang. Mesin berat (WASM, chunk worker, pdf.js)
// baru disimpan saat pertama kali diminta, supaya kunjungan pertama tidak mengunduh semua mesin sekaligus.
const pwa = VitePWA({
  registerType: 'prompt',
  injectRegister: false,
  includeManifestIcons: false, // ikon sudah masuk lewat globPatterns
  manifest: {
    name: APP_NAME,
    short_name: APP_NAME,
    lang: 'id',
    start_url: '.',
    display: 'standalone',
    theme_color: PAPER,
    background_color: PAPER,
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    // Semua JS/CSS tampilan ikut disimpan saat pasang, termasuk chunk bersama yang dimuat sebelum SW mengendalikan halaman.
    // Mesin berat (pdf.js, worker mesin, wasm-bundle) tidak ikut; disimpan saat pertama dipakai (optifile-mesin).
    globPatterns: ['index.html', 'assets/*.{js,css,woff2}', 'icons/*'],
    globIgnores: ['e2e/**', 'assets/engine.worker-*', 'assets/pdf-*', 'assets/wasm-bundle-*'],
    // Halaman uji e2e tidak pernah diganti index.html
    navigateFallbackDenylist: [/^\/e2e\//],
    // Kunjungan pertama: SW langsung mengendalikan halaman supaya mesin yang dipakai di kunjungan itu ikut tersimpan.
    // Pembaruan tetap menunggu pengguna (registerType 'prompt' tidak memakai skipWaiting).
    clientsClaim: true,
    runtimeCaching: [
      {
        // Hanya aset aplikasi dari origin sendiri; blob:, data:, dan file pengguna tidak pernah lewat sini.
        urlPattern: ({ url, sameOrigin }) => sameOrigin && (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/')),
        handler: 'CacheFirst',
        options: {
          cacheName: 'optifile-mesin',
          cacheableResponse: { statuses: [200] },
          // Berkas versi lama menumpuk setelah tiap pembaruan; yang paling lama tidak dipakai dibuang lebih dulu.
          // Satu versi aplikasi memakai sekitar 30 berkas mesin; pdf.js punya 169 CMap (teks CJK) dan belasan font.
          // Batas 400 cukup untuk semuanya ditambah beberapa versi lama, jadi CMap tidak sampai menggeser mesin.
          expiration: { maxEntries: 400, purgeOnQuotaError: true },
          // Berkas yang sudah tidak ada (mis. versi lama yang diminta tab lama) bisa dijawab server dengan halaman HTML
          // berstatus 200. Jawaban HTML tidak pernah disimpan, supaya tidak tersaji selamanya sebagai berkas mesin.
          plugins: [{ cacheWillUpdate: async ({ response }) => (response.headers.get('content-type')?.includes('text/html') ? null : response) }],
        },
      },
    ],
  },
})

export default defineConfig(({ mode }) => ({
  plugins: [svelte(), viteStaticCopy({ targets: pdfjsAssets }), pwa],
  worker: { format: 'es' },
  // Halaman uji e2e hanya ikut di build mode 'e2e', tidak pernah di build produksi.
  build: mode === 'e2e'
    ? { outDir: 'dist-e2e', rolldownOptions: { input: { index: 'index.html', harness: 'e2e/harness.html', gallery: 'e2e/gallery.html', bench: 'e2e/bench.html' } } }
    : {},
}))
