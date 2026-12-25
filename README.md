# Optifile

Aplikasi web untuk memperkecil dan mengonversi dokumen (PDF, gambar) langsung di perangkat Anda. File tidak pernah diunggah ke server mana pun.

Buka aplikasinya di **https://optifile.pages.dev**. Bisa langsung dipakai di browser, atau dipasang ke layar utama HP.

## Prinsip privasi

- Tidak ada server: semua proses berjalan di browser.
- Tidak ada analytics, pelacak, atau CDN pihak ketiga.
- File Anda hanya ada di memori selama dipakai, tidak disimpan.

## Status

Ketujuh alat sudah bisa dipakai: perkecil PDF dan gambar (satu atau banyak
sekaligus), ubah format gambar, gambar ke PDF, PDF ke gambar, gabung, serta
atur dan pisah halaman. Aplikasi bisa dipasang di HP dan dipakai tanpa
internet setelah dibuka sekali. Uji di HP sungguhan masih berjalan.

Rancangan dan alasan di balik keputusan teknisnya ada di
[docs/rancangan](docs/rancangan/2026-12-20-v1-design.md).

## Cara memastikan sendiri bahwa file tidak dikirim

- Di HP: saat ada internet, buka aplikasi dan perkecil satu file. Lalu
  nyalakan mode pesawat dan perkecil file yang sama sekali lagi. Kalau tetap
  berhasil, file diproses di HP Anda, bukan di server.
- Di laptop: buka DevTools (F12), tab Network, lalu perkecil sebuah file.
  Tidak ada file Anda yang diunggah.

Penjelasan yang sama ada di halaman privasi di dalam aplikasi (label "tanpa
unggah" di beranda).

## Pengembangan

```
npm install
npm run dev          # buka alamat yang tampil di terminal
npm test             # tes mesin dan logika tampilan
npm run check        # pemeriksaan tipe
npx playwright install chromium webkit   # sekali, untuk uji di browser
npm run e2e          # uji di Chromium, WebKit, dan emulasi Pixel 7/iPhone 13 (sekitar 20 menit)
```

## Deploy

Setiap push ke `main` menjalankan tes, pemeriksaan tipe, dan build lewat GitHub
Actions, lalu men-deploy ke Cloudflare Pages kalau semuanya lulus. PR hanya
dites. Deploy butuh dua secret repo: `CLOUDFLARE_API_TOKEN` (izin Cloudflare
Pages: Edit) dan `CLOUDFLARE_ACCOUNT_ID`.

## Lisensi

[AGPL-3.0](LICENSE)
