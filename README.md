# Optifile

Aplikasi web untuk memperkecil dan mengonversi dokumen (PDF, gambar) langsung di perangkat Anda. File tidak pernah diunggah ke server mana pun.

## Prinsip privasi

- Tidak ada server: semua proses berjalan di browser.
- Tidak ada analytics, pelacak, atau CDN pihak ketiga.
- File Anda hanya ada di memori selama dipakai, tidak disimpan.

## Status

Dalam pengembangan. Mesin pemrosesan (memperkecil PDF dan gambar, mengubah
format, gabung, atur, dan pisah PDF) sudah ada dan teruji otomatis. Ketujuh
alat sudah bisa dipakai dari tampilan: perkecil PDF dan gambar (satu atau
banyak sekaligus), ubah format gambar, gambar ke PDF, PDF ke gambar, gabung,
serta atur dan pisah halaman. Mode offline dan halaman privasi menyusul.

Rancangan dan alasan di balik keputusan teknisnya ada di
[docs/rancangan](docs/rancangan/2026-12-20-v1-design.md).

## Pengembangan

```
npm install
npm run dev          # buka alamat yang tampil di terminal
npm test             # tes mesin dan logika tampilan
npm run check        # pemeriksaan tipe
npx playwright install chromium webkit   # sekali, untuk uji di browser
npm run e2e          # uji di Chromium dan WebKit
```

## Lisensi

[AGPL-3.0](LICENSE)
