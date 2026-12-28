# Absensi Digital

Sistem manajemen kelas dan presensi digital untuk Program Studi Bisnis Digital, Universitas Muhammadiyah Maluku.

## Arsitektur

- **Frontend:** HTML, CSS, JavaScript, mobile-first.
- **Backend:** Google Apps Script.
- **Database:** Google Spreadsheet.
- **Source control:** GitHub.
- **Deployment:** Google Apps Script Editor melalui browser (tanpa instalasi lokal).

## Keputusan multi-kelas

- Satu aplikasi dan satu codebase melayani banyak kelas.
- Setiap kelas memiliki satu Spreadsheet sendiri.
- Spreadsheet dibuat oleh akun Google pengelola kelas saat first-use, atau menggunakan Spreadsheet ID yang sudah ada setelah akses diverifikasi.
- Master Registry berada di Google Drive masing-masing kelas. Tidak ada Master Registry pusat.
- Untuk menjaga aturan satu kelas = satu Spreadsheet, metadata registry kelas disimpan di dalam Spreadsheet kelas itu sendiri (sheet khusus), bersama sheet operasional kelas.
- Setiap permintaan backend harus memverifikasi identitas kelas dan hak akses sebelum membaca atau menulis data.

## Struktur proyek

- `frontend/` — sumber antarmuka web.
- `gas/` — kode backend dan file HTML yang dijalankan oleh Google Apps Script.
- `docs/` — dokumentasi arsitektur, setup, dan pengujian.

## Alur kerja tanpa instalasi lokal

- GitHub Web adalah sumber kode utama.
- Perubahan dibuat dan disimpan melalui GitHub Web.
- Kode dipindahkan ke Apps Script Editor melalui browser.
- Pengujian dan deployment dilakukan dari Apps Script Editor.
- `.clasp.json` dan konfigurasi lokal tidak perlu dimasukkan ke repository.

## Status pengembangan

PHASE 1 — Project Foundation.

Belum ada kredensial, ID Spreadsheet, atau data pengguna yang disimpan di repository. Jangan commit PIN, password, token, API key, `.clasp.json`, atau file rahasia.

## Tahapan

1. Project Foundation
2. Database Initialization
3. Authentication & Authorization
4. User & Academic Management
5. QR Attendance System
6. Academic Information
7. Dashboard & Reporting
8. Final Testing & Deployment
