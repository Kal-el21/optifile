import { defineConfig, devices } from '@playwright/test'

const PORT = 4173

export default defineConfig({
  testDir: '.',
  // WASM di browser lambat, apalagi di mesin yang sibuk
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}` },
  // Build terpisah (mode e2e, ke dist-e2e) yang memuat halaman uji; build produksi tidak menyentuhnya.
  webServer: {
    command: `npx vite build --mode e2e && npx vite preview --mode e2e --port ${PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${PORT}/e2e/harness.html`,
    timeout: 180_000,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    // Emulasi HP, terang dan gelap: hanya alur tampilan. Mesin, Worker, dan offline sudah diuji di desktop,
    // dan diulang di sini hanya memperlama uji. iPhone memakai WebKit, jadi uji PDF ikut dilewati di sana.
    ...(['light', 'dark'] as const).flatMap((colorScheme) =>
      ([['pixel7', 'Pixel 7'], ['iphone13', 'iPhone 13']] as const).map(([name, device]) => ({
        name: colorScheme === 'light' ? name : `${name}-dark`,
        testMatch: /(foundation|home|compress|batch|tools|privacy)\.spec\.ts$/,
        use: { ...devices[device], colorScheme },
      })),
    ),
  ],
})
