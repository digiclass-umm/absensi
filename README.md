# DIGICLASS Mobile

Sistem manajemen kelas dan presensi digital untuk Program Studi Bisnis Digital, Universitas Muhammadiyah Maluku.

## Arsitektur aplikasi

- **Satu aplikasi:** satu web app Google Apps Script melayani semua pengguna dan kelas.
- **Frontend:** HTML, CSS, dan JavaScript, dirancang mobile-first.
- **Backend:** Google Apps Script.
- **Database:** Google Spreadsheet dengan dua lapisan.
- **Source control:** GitHub.
- **Workflow:** GitHub Web sebagai sumber kode; perubahan disalin ke Apps Script Editor melalui browser.

### 1. Database Utama

Database Utama adalah pusat informasi dan direktori DIGICLASS. Isinya mencakup informasi institusi, jurusan, data dosen/informasi umum, akun global, pendaftaran kelas, direktori database kelas, pengaturan, dan log sistem.

Database Utama menyimpan identitas setiap kelas dan Spreadsheet ID database kelasnya. Database ini menjadi sumber rujukan saat backend menentukan database yang harus digunakan.

### 2. Database Jurusan/Kelas

Setiap kelas yang terdaftar memiliki satu Spreadsheet database operasional sendiri. Isinya mencakup pengguna dan peran kelas, mahasiswa, dosen yang ditugaskan, mata kuliah, SKS, jadwal, pengajar, ruangan, presensi QR/lokasi, materi, tugas, kuis, informasi, kalender, sesi, dan log aktivitas.

Data operasional setiap kelas dipisahkan. Backend wajib memeriksa identitas pengguna, status akun, keanggotaan kelas, peran, dan izin pada setiap permintaan. Browser tidak boleh menentukan Spreadsheet ID atau hak akses.

## Pendaftaran kelas terbuka

- Siapa pun dapat mengajukan pendaftaran kelas melalui aplikasi.
- Pendaftar harus menyelesaikan verifikasi identitas/email sebelum kelas dibuat.
- Kode kelas harus unik secara global dan diperiksa di Database Utama.
- Setelah pendaftaran tervalidasi, backend membuat database kelas, mencatat direktori kelas di Database Utama, lalu menetapkan pendaftar sebagai Admin/Pengelola awal kelas tersebut.
- Pembuatan database dan pencatatan direktori harus dirancang aman terhadap pengiriman ganda dan kegagalan sebagian.
- Pendaftaran terbuka tidak berarti akses data terbuka: setiap kelas tetap terisolasi.

## Identitas dan kepemilikan file

Untuk satu backend yang melayani banyak pengguna, deployment produksi direncanakan berjalan sebagai akun pemilik aplikasi. Karena itu Spreadsheet yang dibuat backend berada di Drive akun pemilik aplikasi, bukan otomatis di Drive pendaftar. Peran Admin/Pengelola adalah peran aplikasi, bukan kepemilikan Google Drive.

Email yang diketik di formulir tidak dianggap sebagai bukti identitas. Mekanisme verifikasi dan autentikasi harus diselesaikan sebelum deployment dibuka untuk umum. Jangan mengandalkan Session.getActiveUser() sebagai satu-satunya metode identifikasi pada deployment publik.

## Struktur proyek

- `frontend/` — sumber antarmuka web.
- `gas/` — backend dan file HTML Google Apps Script.
- `docs/` — dokumentasi arsitektur, setup, dan pengujian.

## Tahapan pengembangan

1. Fondasi proyek dan konfigurasi.
2. Database Utama dan skema Database Jurusan/Kelas.
3. Pendaftaran terbuka, verifikasi identitas, autentikasi, dan sesi.
4. Isolasi tenant dan kontrol akses.
5. Manajemen pengguna dan data akademik.
6. Presensi QR dan lokasi.
7. Materi, tugas, kuis, informasi, dan kalender.
8. Dashboard, laporan, pengujian keamanan, dan deployment.

## Keamanan dan workflow

- Jangan commit PIN, password, token, API key, Spreadsheet ID rahasia, atau rahasia deployment ke GitHub.
- Simpan konfigurasi sensitif di Script Properties.
- PIN/password harus di-hash dengan mekanisme yang sesuai; jangan simpan plaintext.
- GitHub Web adalah sumber kode utama. Salin perubahan secara manual ke Apps Script Editor dan verifikasi setiap file.
- Jangan gunakan `clasp push` atau workflow lokal tanpa persetujuan pengguna.
