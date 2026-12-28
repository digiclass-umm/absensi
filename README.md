# Absensi Digital

Sistem manajemen kelas dan presensi digital untuk Program Studi Bisnis Digital, Universitas Muhammadiyah Maluku.

## Arsitektur

- **Frontend:** HTML, CSS, JavaScript (mobile-first).
- **Backend:** Google Apps Script.
- **Database:** Google Spreadsheet, satu Spreadsheet untuk setiap kelas.
- **Source control:** GitHub.
- **Deployment:** Google Apps Script menggunakan `clasp`.

## Struktur proyek

- `frontend/` — sumber antarmuka web.
- `gas/` — kode backend dan file proyek Google Apps Script.
- `docs/` — dokumentasi arsitektur, setup, dan pengujian.

## Status pengembangan

PHASE 1 — Project Foundation.

Belum ada kredensial, ID Spreadsheet, atau data pengguna yang disimpan di repository. Jangan commit PIN, password, token, API key, atau file rahasia.

## Keputusan arsitektur

- Satu aplikasi dapat melayani banyak kelas.
- Setiap kelas memiliki Master Registry dan database kelas di Google Drive kelas tersebut.
- Satu kelas menggunakan satu Spreadsheet.
- Spreadsheet dibuat oleh akun Google pengelola kelas saat proses first-use, atau menggunakan Spreadsheet ID yang sudah tersedia setelah aksesnya diverifikasi.
