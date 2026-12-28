# Struktur Backend Google Apps Script

Direktori ini berisi sumber kode satu aplikasi DIGICLASS yang melayani banyak kelas.

## Struktur file

| File | Tanggung jawab |
|---|---|
| Code.gs | Entry point: doGet dan include |
| Config.gs | Konfigurasi aplikasi dan Script Properties |
| Utils.gs | Validasi umum, respons, logging aman, dan penanganan error |
| MainDatabase.gs | Skema dan inisialisasi Database Utama |
| MainDatabaseService.gs | Pengelolaan profil institusi dan jurusan pada Database Utama (fungsi internal pengelola) |
| ClassDatabase.gs | Skema dan provisioning Database Jurusan/Kelas |
| RegistrationService.gs | Pendaftaran kelas terbuka, verifikasi, dan provisioning terkoordinasi |
| Auth.gs | Autentikasi, logout, PIN/password, dan sesi |
| AccessControl.gs | Resolusi tenant, validasi role, dan izin operasi |
| UserService.gs | Pengelolaan Admin, Dosen, dan Mahasiswa |
| AcademicService.gs | Mata kuliah, SKS, jadwal, pengajar, dan ruangan |
| AttendanceService.gs | Sesi presensi, QR, validasi lokasi, dan pencatatan kehadiran |
| ContentService.gs | Materi, tugas, kuis, informasi, dan kalender |
| Index.html | Entry point antarmuka web |
| Setup.html | Antarmuka setup internal yang dibatasi, bukan pendaftaran kelas publik |

## Prinsip arsitektur

- Satu deployment dan satu backend melayani semua kelas.
- Database Utama menyimpan data global dan direktori Spreadsheet kelas.
- Satu kelas menggunakan satu Spreadsheet database operasional.
- Spreadsheet ID tenant hanya dibaca dari Database Utama oleh backend.
- Setiap operasi harus memvalidasi sesi, akun, keanggotaan kelas, peran, dan izin di server.
- Jangan mempercayai identitas atau role yang dikirim browser.
- Code.gs dijaga ringkas; logika bisnis berada pada file service.
- PIN/password tidak boleh disimpan dalam plaintext.
- Jangan menghapus atau menimpa data/header lama yang tidak sesuai skema.

## Deployment dan identitas

Deployment produksi direncanakan menggunakan identitas pemilik aplikasi agar satu backend dapat membuat dan mengelola Database Utama serta Database Kelas. Spreadsheet yang dibuat akan berada di Drive akun pemilik aplikasi; peran Admin kelas adalah peran aplikasi, bukan kepemilikan Drive.

Sebelum deployment dibuka untuk umum, sistem harus memiliki verifikasi identitas/email, autentikasi, sesi server-side, proteksi pendaftaran ganda, dan isolasi tenant yang sudah diuji. Session.getActiveUser() tidak boleh dianggap selalu mengembalikan email pengguna pada web app publik.

## Workflow browser-only

GitHub Web adalah sumber kode utama. Salin file dari GitHub ke Apps Script Editor melalui browser. Pengujian dan deployment dilakukan di Apps Script Editor. Sinkronisasi tidak otomatis; periksa setiap file setelah penyalinan. Jangan menggunakan clasp atau tool lokal tanpa persetujuan pengguna.
