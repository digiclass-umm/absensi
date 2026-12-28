# Struktur Backend Google Apps Script

Semua file di direktori ini merupakan sumber kode untuk proyek Apps Script.

## Struktur yang ditetapkan

| File | Tanggung jawab |
|---|---|
| Code.gs | Entry point: doGet dan include |
| Config.gs | Konfigurasi aplikasi dan Script Properties |
| Database.gs | Inisialisasi Spreadsheet kelas, MasterRegistry, dan skema sheet |
| Auth.gs | Login, logout, PIN, dan sesi |
| AccessControl.gs | Validasi role, class context, dan izin operasi |
| UserService.gs | Operasi pengguna admin, dosen, mahasiswa |
| AcademicService.gs | Mata kuliah, SKS, jadwal, pengajar, ruangan |
| AttendanceService.gs | Sesi presensi, QR, validasi dan pencatatan kehadiran |
| ContentService.gs | Materi, tugas, kuis, informasi, kalender |
| Utils.gs | Validasi umum, respons, dan penanganan error |
| Index.html | Entry point antarmuka web yang disajikan GAS |
| Setup.html | Form first-use untuk menyiapkan database kelas |

## Aturan implementasi

- Satu codebase melayani banyak kelas.
- Satu kelas menggunakan satu Spreadsheet database.
- Metadata registry kelas disimpan di dalam Spreadsheet kelas itu sendiri.
- Backend tidak boleh mempercayai class_id atau role yang hanya dikirim browser.
- PIN dan rahasia tidak boleh disimpan dalam plaintext atau di-commit ke GitHub.
- Code.gs dijaga tetap ringkas; logika bisnis berada di file service.
- Semua operasi Spreadsheet menggunakan validasi dan akses batch bila memungkinkan.
- Inisialisasi database harus dijalankan oleh akun Google pengelola yang sesuai. Untuk membuat file di Drive pengelola saat melalui web app, deployment harus menggunakan identitas pengguna yang mengakses.
- Inisialisasi tidak boleh menghapus atau menimpa header/data yang sudah ada dan tidak sesuai skema.

## Workflow browser-only

GitHub Web adalah sumber kode utama. File dari direktori ini dipindahkan ke Apps Script Editor melalui browser. Pengujian dan deployment dilakukan dari Apps Script Editor. Sinkronisasi tidak otomatis; setiap perubahan harus disalin dan diverifikasi secara manual.
