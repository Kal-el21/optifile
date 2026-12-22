# Optifile

Aplikasi web untuk memperkecil dan mengonversi dokumen (PDF, gambar) langsung di perangkat Anda. File tidak pernah diunggah ke server mana pun.

## Prinsip privasi

- Tidak ada server: semua proses berjalan di browser.
- Tidak ada analytics, pelacak, atau CDN pihak ketiga.
- File Anda hanya ada di memori selama dipakai, tidak disimpan.

## Status

Dalam pengembangan. Mesin pemrosesan (memperkecil PDF dan gambar, mengubah
format, gabung, atur, dan pisah PDF) sudah ada dan teruji otomatis. Tampilan
belum dibuat.

Rancangan dan alasan di balik keputusan teknisnya ada di
[docs/rancangan](docs/rancangan/2026-12-20-v1-design.md).

## Pengembangan

```
npm install
npm run dev
npm test
npx playwright install chromium webkit   # sekali, untuk uji di browser
npm run e2e
```

## Lisensi

[AGPL-3.0](LICENSE)
