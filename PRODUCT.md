# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Svelte 5 + Vite + TypeScript, dipasang sebagai PWA. Mesin pemrosesan (`src/engine/`) berjalan di Web Worker, tanpa DOM dan tanpa Node.

## Users

Pengguna HP dari semua kalangan yang harus mengunggah dokumen (KTP, ijazah, CV, pas foto, surat lamaran) ke portal pendaftaran, lamaran kerja, atau layanan pemerintah. Portal semacam itu sering membatasi ukuran file sampai 200 KB, dan alat kompres daring yang umum sering berhenti di 300–500 KB. Banyak pengguna memakai HP kelas bawah dengan memori dan kuota terbatas. Sebagian kecil memakai laptop.

Pemilik proyek juga memakainya sendiri, supaya dokumen pribadi tidak perlu diserahkan ke layanan mana pun.

## Product Purpose

Memperkecil dan mengubah format dokumen sepenuhnya di perangkat pengguna, sampai muat ke batas ukuran portal, tanpa membuat dokumen tidak terbaca. Berhasil kalau pengguna mendapat file yang muat, teksnya masih bisa dibaca dan disalin, QR-nya masih terbaca, dan tidak ada data yang keluar dari perangkat.

## Positioning

Semua proses terjadi di browser pengguna: tidak ada unggahan, analytics, atau server pihak ketiga, dan siapa pun bisa memeriksanya karena kodenya terbuka (AGPL-3.0). Aplikasi mengejar target ukuran yang dipilih pengguna, dan setiap perubahan yang terlihat (warna, ketajaman, latar) dipilih pengguna lewat pratinjau, tidak dilakukan diam-diam.

## Operating Context

- Alur utama: pilih file dulu, pilih target ukuran (200 KB, 500 KB, 1 MB, 2 MB, atau isi sendiri), lalu pilih salah satu versi hasil yang sudah muat, lalu unduh.
- Dokumen yang diproses: scan dari aplikasi scanner HP, foto dokumen dari kamera HP, PDF dari Word atau Google Docs, foto HEIC dari iPhone.
- Dipakai sekali-sekali, biasanya saat sedang mengisi formulir pendaftaran dan sedang terburu-buru.

## Capabilities and Constraints

- Tujuh alat versi 1: perkecil PDF, perkecil gambar, ubah format gambar (termasuk HEIC), gambar ke PDF, PDF ke gambar, gabung PDF, atur dan pisah halaman PDF.
- Banyak file sekaligus dengan unduhan ZIP, hapus metadata aktif secara bawaan, bisa dipakai offline, halaman verifikasi privasi, bahasa Indonesia dan Inggris, mode gelap.
- Teks PDF tidak pernah diubah menjadi gambar tanpa peringatan. Tanda tangan, stempel, dan QR dijaga. Setiap hasil diperiksa ulang sebelum ditawarkan.
- CSP ketat: font, WASM, dan worker disajikan dari server aplikasi sendiri.
- Nama "Optifile" masih sementara. Hosting belum diputuskan.

## Brand Commitments

- Arah visual yang disetujui pemilik: "Timbangan" (garis ukur yang membandingkan ukuran file dengan batas portal) ditambah cap ukuran dari arah "Stopmap". Rinciannya di `DESIGN.md`.
- Bahasa antarmuka: bahasa Indonesia sehari-hari yang jujur soal akibat setiap pilihan, tanpa istilah teknis.

## Evidence on Hand

Belum ada pengguna, testimoni, atau angka pemakaian. Jangan menulis klaim jumlah pengguna, ulasan, atau perbandingan kecepatan dengan layanan lain.

## Product Principles

1. File yang aman lebih penting daripada file yang paling kecil.
2. Pengguna yang memutuskan setiap perubahan yang terlihat, berdasarkan pratinjau.
3. Tidak ada data yang keluar dari perangkat, dan klaim itu bisa dibuktikan.
4. Harus tetap nyaman di HP kelas bawah dengan satu jempol.

## Accessibility & Inclusion

Pengguna dari semua kalangan, termasuk yang jarang memakai aplikasi baru dan yang penglihatannya terbatas. Target WCAG 2.2 AA: kontras teks minimal 4,5:1, batas komponen interaktif minimal 3:1, target sentuh minimal 48 px, bisa dipakai dengan keyboard dan pembaca layar, dan menghormati pengaturan kurangi gerakan.
