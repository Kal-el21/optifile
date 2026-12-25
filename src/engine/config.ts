// Angka ambang mesin: nilai awal dari rancangan, disetel lewat uji.

// Langkah otomatis "tidak terlihat bedanya"
export const AUTO_MIN_DPI = 200
export const AUTO_JPEG_QUALITY = 85

// Batas bawah resolusi (DPI)
export const FLOOR_DPI_TEXT_IMAGE = 150 // gambar di halaman berisi teks
export const FLOOR_DPI_SCAN_COLOR = 100 // scan berwarna/abu-abu
export const FLOOR_DPI_SCAN_BW = 150 // scan hitam-putih

export const MIN_JPEG_QUALITY = 40
export const PREFERRED_JPEG_QUALITY = 70 // hasil terbaca diutamakan >= ini; turun ke MIN hanya kalau skala sudah di batas
export const SKIP_MIN_SIDE_PX = 300 // gambar lebih kecil dilewati

export const FEW_COLORS_MAX = 4
export const FEW_COLORS_COVERAGE = 0.95

export const SCAN_IMAGE_COVERAGE = 0.85 // satu gambar menutupi >= 85% halaman
export const IMAGE_MIN_SHORT_SIDE_PX = 600 // batas terbaca untuk gambar lepas

// Akhiran nama hasil; sengaja bukan nama aplikasi
export const OUTPUT_SUFFIX = '-kecil'

// Batas piksel satu render halaman (~64 MB RGBA): halaman besar (A0, MediaBox raksasa) dirender di bawah dpi yang diminta
export const MAX_RENDER_PIXELS = 16_000_000

// Batas piksel satu foto yang di-decode ukuran penuh (~200 MB RGBA).
// Jalur browser memuncak sekitar 2x RGBA (canvas + hasil getImageData; bitmap dilepas sesudah digambar).
export const MAX_DECODE_PIXELS = 50_000_000
// JPEG baseline di atas MAX_DECODE_PIXELS dibuka browser langsung mengecil ke ukuran ini (~64 MB RGBA); target
// portal tidak butuh lebih. PNG, WebP, JPEG progresif, atau browser yang tidak bisa (jSquash tidak punya decode
// berskala) ditolak 'too-large'.
export const REDUCED_DECODE_PIXELS = 16_000_000
// Di atas ini ditolak sebelum dibuka. Chromium tetap men-decode ukuran penuh walau diminta resize (diukur: JPG
// 108 MP memuncak ~0,7 GB, setara foto 50 MP di jalur penuh), jadi mode 108 MP diterima dan 200 MP (~1,2 GB) ditolak.
export const MAX_SOURCE_PIXELS = 110_000_000
