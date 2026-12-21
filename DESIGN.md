---
name: Optifile
description: Perkecil dokumen sampai muat ke batas portal, langsung di HP, tanpa unggah.
colors:
  ink: "#10343a"
  paper: "#f7f9fa"
  surface: "#ffffff"
  line: "#c9d3d6"
  track: "#e3e8ea"
  limit: "#e8b100"
  limit-edge: "#10343a"
  ok: "#1f7a4d"
  over: "#b42318"
  muted: "#3d5a60"
  ink-dark: "#e6f0f1"
  paper-dark: "#0f2226"
  surface-dark: "#16302f"
  line-dark: "#2c4a4e"
  track-dark: "#23393c"
  limit-dark: "#f2c230"
  limit-edge-dark: "#0f2226"
  ok-dark: "#5cc28e"
  over-dark: "#ff8a7a"
  muted-dark: "#a9c3c6"
typography:
  display:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "40px"
    fontWeight: 700
    lineHeight: 1.1
  headline:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "32px"
    fontWeight: 700
    lineHeight: 1.15
  title:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.25
  body:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.4
  stamp:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.2
rounded:
  stamp: "6px"
  gauge: "7px"
  field: "12px"
  card: "14px"
  dropzone: "18px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  gutter: "22px"
  top: "28px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.card}"
    padding: "17px"
    height: "56px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "17px"
    height: "56px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "10px 16px"
    height: "48px"
  chip-selected:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.field}"
  field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.field}"
    padding: "13px 14px"
    height: "48px"
  version-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "12px"
  stamp-ok:
    textColor: "{colors.ok}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    padding: "3px 8px"
  stamp-over:
    textColor: "{colors.over}"
    typography: "{typography.stamp}"
    rounded: "{rounded.stamp}"
    padding: "3px 8px"
---

# Design System: Optifile

## Overview

**Creative North Star: "Timbangan di loket"**

Optifile dipakai orang yang sedang mengisi formulir dan baru saja ditolak portal karena filenya kebesaran. Pertanyaan mereka hanya satu: sudah muat atau belum? Seluruh tampilan dibangun untuk menjawab pertanyaan itu sekilas, tanpa membaca angka. Elemen utamanya garis ukur: batang yang panjangnya sebanding dengan ukuran file, dengan garis kuning yang menandai batas portal. Setiap versi hasil diberi cap ukuran yang miring sedikit seperti stempel petugas loket, hijau kalau muat dan merah kalau lewat.

Selain garis ukur dan cap, semuanya tenang: tinta hijau tua di atas putih kebiruan, satu jenis huruf yang dirancang untuk mudah dibaca, tanpa bayangan dan tanpa hiasan. Tampilan dirancang untuk HP dan satu jempol. Layar lebar hanya memberi ruang lebih, tidak mengubah susunan.

Pemilik proyek memilih arah ini dan menolak dua arah lain: tampilan yang meniru aplikasi bank atau dompet digital, dan tampilan berbentuk map kantor secara penuh. Dari arah map, yang diambil hanya cap ukurannya.

**Key Characteristics:**
- Garis ukur dengan garis batas portal tampil di setiap layar yang menyangkut ukuran.
- Cap ukuran miring -5° pada setiap ukuran hasil.
- Satu huruf (Atkinson Hyperlegible), dua ketebalan.
- Datar: kedalaman ditunjukkan dengan garis tepi, bukan bayangan.
- Satu tindakan utama per layar, di bagian bawah supaya terjangkau jempol.

## Colors

Palet tinta dan kertas dengan tiga warna penanda yang masing-masing punya satu arti.

### Primary
- **Tinta hijau tua** (#10343a, gelap: #e6f0f1): teks utama, tombol utama, isi garis ukur, tepi kartu terpilih, chip terpilih.

### Secondary
- **Kuning batas** (#e8b100, gelap: #f2c230): hanya untuk garis batas portal di garis ukur dan tepi kiri catatan peringatan. Tidak pernah dipakai untuk teks atau tombol.
- **Tepi batas** (#10343a, gelap: #0f2226): garis 1 px di kedua sisi garis batas, supaya garis kuning tetap terlihat di atas jalur kosong (mode terang) dan di atas isi garis ukur (mode gelap).

### Tertiary
- **Hijau muat** (#1f7a4d, gelap: #5cc28e): cap ukuran yang sudah di bawah batas, dan isi garis ukur setelah file muat.
- **Merah lewat** (#b42318, gelap: #ff8a7a): cap ukuran yang masih di atas batas.

### Neutral
- **Kertas** (#f7f9fa, gelap: #0f2226): latar halaman.
- **Permukaan** (#ffffff, gelap: #16302f): kartu versi, isian, catatan.
- **Abu tinta** (#3d5a60, gelap: #a9c3c6): teks pendukung dan tepi komponen interaktif yang belum dipilih (isian, chip).
- **Garis** (#c9d3d6, gelap: #2c4a4e): tepi kartu versi dan pemisah. Hanya untuk tepi yang bukan satu-satunya penanda batas komponen.
- **Jalur** (#e3e8ea, gelap: #23393c): jalur kosong garis ukur.

### Named Rules
**Aturan Satu Arti.** Kuning hanya berarti "batas portal", hijau hanya berarti "sudah muat", merah hanya berarti "masih lewat". Ketiganya tidak dipakai untuk hiasan, merek, atau status lain.

**Aturan Bukan Warna Saja.** Setiap arti warna juga ditulis: garis batas selalu disertai label "batas portal 200 KB", dan setiap cap memuat angka ukurannya. Kartu yang lewat batas juga diberi keterangan "melewati batas portal".

## Typography

**Display Font:** Atkinson Hyperlegible (dengan Arial, sans-serif)
**Body Font:** Atkinson Hyperlegible (dengan Arial, sans-serif)

**Character:** Huruf yang dirancang Braille Institute supaya setiap karakter mudah dibedakan, termasuk angka 1, huruf l, dan huruf I. Ini penting karena pengguna membandingkan angka ukuran seperti 186 KB dan 168 KB. Font disajikan dari server aplikasi sendiri (WOFF2, ketebalan 400 dan 700, lisensi SIL OFL), tidak dari Google Fonts.

### Hierarchy
- **Display** (700, 40px, 1.1): hasil akhir, misalnya "Sudah muat". Paling banyak satu per layar.
- **Headline** (700, 32px, 1.15): judul halaman pertama.
- **Title** (700, 22px, 1.25): pertanyaan atau judul langkah, misalnya "Batas ukuran di portal berapa?".
- **Body** (400, 16px, 1.5): penjelasan dan isi. Lebar baris paling banyak 65ch.
- **Label** (400, 14px, 1.4): keterangan kartu versi dan catatan kecil. Label garis ukur memakai 13px tebal.
- **Stamp** (700, 15px, angka tabular): cap ukuran. Cap di layar hasil memakai 22px.

### Named Rules
**Aturan Angka Sejajar.** Semua angka ukuran memakai `font-variant-numeric: tabular-nums` supaya mudah dibandingkan antar kartu.

**Aturan Huruf Biasa.** Tidak ada teks huruf kapital semua, dan tidak ada label kecil di atas judul. Kalimat ditulis dengan huruf besar hanya di awal.

## Layout

Satu kolom, dirancang untuk lebar 360–430 px. Jarak tepi kiri-kanan 22px, jarak atas 28px, jarak antar-blok 16px. Di layar yang lebih lebar dari 520px, kolom tetap selebar 480px dan diletakkan di tengah.

Urutan setiap layar tetap sama: nama file dan ukurannya, garis ukur, penjelasan atau pertanyaan, pilihan, lalu tindakan utama yang didorong ke bagian bawah layar supaya terjangkau jempol. Tindakan kedua (tombol garis) diletakkan tepat di atas tindakan utama.

Skala jarak: 4, 8, 12, 16, 22, 28 px. Chip berjarak 8px, isi kartu 12px, blok 16px.

## Elevation & Depth

Tidak ada bayangan. Kedalaman ditunjukkan dengan perbedaan latar (kertas dan permukaan) dan garis tepi. Kartu terpilih ditandai tepi tinta 3px, bukan diangkat.

### Named Rules
**Aturan Datar.** Tidak ada `box-shadow` dan tidak ada gradien di komponen mana pun. Kalau sebuah elemen perlu lebih menonjol, pertebal tepinya atau pakai warna tinta.

## Shapes

Sudut membulat sedang, dan besarnya mengikuti ukuran elemen: cap 6px, garis ukur 7px (setengah tingginya), isian dan chip 12px, tombol dan kartu 14px, area pilih file 18px, label "tanpa unggah" berbentuk kapsul. Area pilih file memakai garis putus-putus 2px. Cap ukuran adalah satu-satunya elemen yang diputar (-5°).

## Components

### Buttons
- **Shape:** sudut 14px, tinggi minimal 56px, lebar penuh kolom.
- **Primary:** latar tinta, teks kertas, 18px tebal. Satu per layar.
- **Ghost:** latar transparan, tepi tinta 2px, teks tinta. Untuk tindakan kedua seperti "Lihat lebih dekat" atau "Perkecil file lain".
- **Focus:** garis fokus tinta 3px dengan jarak 2px dari tombol. Di mode gelap garis fokus memakai tinta mode gelap.
- **Pressed:** latar sedikit lebih gelap (campur 15% hitam), tanpa animasi skala.
- **Teks tombol** menyebut akibatnya: "Unduh versi berwarna", "Unduh KTP-scan-kecil.pdf", bukan "OK" atau "Lanjut".

### Chips
- **Style:** tepi abu tinta 1.5px, teks tinta 16px tebal, tinggi minimal 48px.
- **Selected:** latar tinta, teks kertas, tepi tinta.
- **Dipakai untuk** pilihan target ukuran (200 KB, 500 KB, 1 MB, 2 MB). Secara semantik berupa grup radio.

### Cards / Containers
- **Kartu versi:** sudut 14px, latar permukaan, tepi garis 1.5px, isi 12px. Isinya pratinjau kecil (60×42px, dari dokumen pengguna yang sebenarnya), nama versi 17px tebal, keterangan akibatnya 14px abu tinta, lalu cap ukuran di kanan.
- **Terpilih:** tepi tinta 3px (isi dikurangi menjadi 10.5px supaya ukuran kartu tidak bergeser). Kartu-kartu versi adalah satu grup radio.
- **Catatan peringatan:** latar permukaan, tepi kiri kuning batas 4px, sudut kanan 10px, teks 15px. Untuk kabar yang perlu dibaca sebelum memilih, misalnya "Ukuran terkecil yang masih terbaca 260 KB."

### Inputs / Fields
- **Style:** latar permukaan, tepi abu tinta 1.5px, sudut 12px, tinggi minimal 48px, teks 16px (supaya iOS tidak memperbesar halaman).
- **Focus:** tepi berubah tinta 2px, ditambah garis fokus yang sama dengan tombol.
- **Error:** tepi merah lewat dan pesan di bawah isian yang menyebut cara memperbaikinya.

### Navigation
Tidak ada menu navigasi. Baris atas hanya berisi nama aplikasi (20px tebal) dan label "tanpa unggah" (kapsul bertepi tinta, 13px). Alat lain disebut sebagai satu baris teks di halaman pertama dan ditawarkan lewat tombol di layar hasil ("Lanjut: perkecil ukuran").

### Garis ukur (komponen khas)
- **Jalur:** tinggi 14px, sudut 7px, warna jalur.
- **Isi:** panjangnya sebanding dengan ukuran file terhadap skala layar. Warna tinta selama file belum muat, hijau muat setelah muat.
- **Garis batas:** lebar 3px, kuning batas, dengan tepi batas 1px di kedua sisi, menjorok 18px di atas jalur. Selalu disertai label "batas portal [target]" 13px tebal di sebelah kanannya.
- **Skala:** kalau file jauh lebih besar dari target, isi penuh dan garis batas digeser ke kiri sesuai perbandingannya, dengan posisi minimal 4% supaya labelnya tetap terbaca.
- **Aksesibilitas:** diberi `role="img"` dan label teks lengkap, misalnya "1,8 MB, batas portal 200 KB, belum muat".

### Cap ukuran (komponen khas)
- **Bentuk:** tepi 2px, sudut 6px, diputar -5°, teks 15px tebal dengan angka tabular.
- **Warna:** hijau muat kalau di bawah target, merah lewat kalau di atas target. Teks dan tepi memakai warna yang sama, latar mengikuti kartu.
- **Di layar hasil:** 22px dengan isi 6px 14px.
- **Gerak:** muncul tanpa animasi. Kalau pengguna tidak mematikan gerakan, cap boleh "dicap" sekali saat layar hasil terbuka (skala 1.15 ke 1, 150ms). Di `prefers-reduced-motion: reduce`, tanpa animasi.

## Do's and Don'ts

### Do:
- **Do** tampilkan garis ukur dengan garis batas di setiap layar yang menyangkut ukuran file.
- **Do** tulis akibat setiap versi dengan bahasa sehari-hari ("tulisan tetap tajam", "foto di KTP jadi kasar"), bukan istilah teknis seperti dpi atau kualitas JPEG.
- **Do** beri label "kualitas rendah, periksa tulisannya dulu" dan tombol "Lihat lebih dekat" pada versi yang dipaksa muat, bukan tombol unduh langsung.
- **Do** jaga target sentuh minimal 48px dan tindakan utama di bagian bawah layar.
- **Do** sajikan font, ikon, dan semua aset dari server aplikasi sendiri.
- **Do** uji setiap layar di mode terang dan gelap, dan pastikan kontras teks minimal 4,5:1 dan tepi komponen interaktif minimal 3:1.

### Don't:
- **Don't** pakai kuning, hijau, atau merah di luar artinya (lihat Aturan Satu Arti).
- **Don't** pakai bayangan, gradien, atau kartu yang diangkat.
- **Don't** tampilkan tujuh alat sebagai kisi kotak di halaman pertama. Halaman pertama dimulai dari "Pilih file".
- **Don't** pilih versi yang mengubah tampilan secara otomatis. Pengguna selalu memilih sendiri dari pratinjau.
- **Don't** muat font atau aset dari Google Fonts atau CDN lain, termasuk untuk pratinjau.
- **Don't** tiru tampilan aplikasi bank atau dompet digital (kepala berwarna penuh dengan kisi ikon).
