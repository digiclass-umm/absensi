# Arsitektur DIGICLASS Mobile

## 1. Prinsip utama

1. Hanya ada satu aplikasi, satu frontend, dan satu backend Google Apps Script untuk seluruh kelas.
2. Data dibagi menjadi Database Utama dan Database Jurusan/Kelas.
3. Database Utama menjadi sumber kebenaran untuk direktori kelas dan lokasi database masing-masing.
4. Setiap kelas memiliki satu Spreadsheet database operasional terpisah.
5. Pendaftaran kelas bersifat terbuka: pendaftar yang berhasil diverifikasi menjadi Admin/Pengelola awal kelas yang didaftarkannya.
6. Keterbukaan pendaftaran tidak memberikan akses lintas kelas.
7. Backend menentukan tenant dan hak akses dari sesi tervalidasi, bukan dari parameter browser.

## 2. Database Utama

Database Utama menyimpan informasi global yang dipakai bersama aplikasi.

Rancangan sheet awal:

| Sheet | Isi utama |
|---|---|
| Institusi | Nama institusi, pimpinan, pengaturan identitas institusi |
| Jurusan | Data jurusan/program studi |
| DosenUtama | Profil dosen global yang dapat ditautkan ke beberapa kelas |
| PenggunaUtama | Identitas akun global dan status verifikasi |
| RegistrasiKelas | Permohonan/pembuatan kelas, pendaftar, waktu, status |
| DirektoriDatabase | class_id, kode kelas, nama, Spreadsheet ID, status, versi skema |
| PengaturanUtama | Konfigurasi global aplikasi |
| LogUtama | Jejak peristiwa global dan administratif |

DirektoriDatabase adalah rujukan backend untuk memetakan class_id/kode kelas ke Spreadsheet ID. Spreadsheet ID tidak boleh diterima begitu saja dari browser.

## 3. Database Jurusan/Kelas

Setiap kelas memiliki Spreadsheet terpisah untuk kegiatan operasional. Rancangan sheet:

- MasterRegistry
- Pengaturan
- Pengguna
- Mahasiswa
- Dosen
- MataKuliah
- Jadwal
- Pengajar
- Ruangan
- SesiPresensi
- Presensi
- Materi
- Tugas
- Quiz
- CatatanKelas
- Informasi
- KalenderAkademik
- PermintaanPIN
- SesiLogin
- LogAktivitas

Profil dosen/institusi yang bersifat global dapat dirujuk melalui ID global. Penugasan dosen, mata kuliah, jadwal, dan keanggotaan tetap disimpan pada database kelas yang relevan.

## 4. Alur pendaftaran kelas terbuka

1. Pengguna membuka satu URL DIGICLASS.
2. Pengguna mengisi nama kelas/jurusan, kode kelas yang diinginkan, nama, dan email.
3. Backend memvalidasi format, memeriksa kode kelas secara global, serta memulai verifikasi identitas/email.
4. Kelas belum dibuat dan pendaftar belum diberi hak Admin sebelum verifikasi berhasil.
5. Setelah verifikasi, backend mengambil lock global dan memeriksa ulang keunikan kode.
6. Backend membuat Spreadsheet kelas dan seluruh sheet sesuai skema.
7. Backend menulis metadata MasterRegistry pada database kelas.
8. Backend mencatat kelas dan Spreadsheet ID di DirektoriDatabase serta registrasi di Database Utama.
9. Backend membuat akun Admin awal dan mengikat akun tersebut ke class_id.
10. Pengguna masuk ke dashboard kelasnya.

Implementasi harus idempoten atau memiliki mekanisme pemulihan. Jika pembuatan Spreadsheet berhasil tetapi penulisan direktori gagal, sistem harus dapat mendeteksi dan memulihkan pendaftaran tanpa membuat database duplikat.

## 5. Isolasi tenant dan otorisasi

Untuk setiap operasi setelah login, backend harus:

1. Memvalidasi sesi/token dan masa berlakunya.
2. Memuat identitas akun dari penyimpanan server.
3. Memastikan akun aktif dan terverifikasi.
4. Memastikan akun memiliki keanggotaan pada class_id yang diminta.
5. Memastikan peran memiliki izin terhadap operasi tersebut.
6. Mengambil Spreadsheet ID dari DirektoriDatabase server-side.
7. Membuka hanya database kelas yang telah diotorisasi.

Jangan mempercayai email, role, user_id, class_id, Spreadsheet ID, atau status yang dikirim browser tanpa pencocokan server-side. Gunakan lock untuk operasi pendaftaran dan perubahan data yang rawan konflik. Catat tindakan penting di LogUtama dan LogAktivitas.

## 6. Identitas, deployment, dan kepemilikan Google Drive

Rencana deployment satu backend untuk banyak pengguna adalah **Execute as: pemilik aplikasi**. Konsekuensinya, Spreadsheet yang dibuat backend berada di Drive akun pemilik aplikasi. Admin kelas adalah pemilik peran di dalam DIGICLASS, bukan otomatis pemilik file Google Drive.

Alamat email yang dimasukkan pada formulir bukan bukti kepemilikan akun. Deployment publik tidak boleh menganggap Session.getActiveUser().getEmail() selalu tersedia. Mekanisme verifikasi identitas/email, autentikasi, pengelolaan sesi, dan pemulihan akun harus dirancang dan diuji sebelum akses publik diaktifkan.

Database Utama dibuat dan dihubungkan melalui konfigurasi server-side, misalnya Script Properties. Spreadsheet ID dan rahasia konfigurasi tidak ditanam dalam frontend atau repository publik.

## 7. Konsistensi dan pemulihan

Google Spreadsheet tidak menyediakan transaksi lintas-file. Karena itu pendaftaran kelas perlu memakai status tahapan, lock global, ID permohonan yang unik, dan prosedur pemulihan. Status registrasi dapat mencakup `pending_verification`, `provisioning`, `active`, dan `failed`. DirektoriDatabase hanya boleh menandai kelas `active` setelah database kelas berhasil disiapkan dan metadata penting tervalidasi.

## 8. Prinsip data sensitif

- Jangan simpan PIN/password plaintext.
- Jangan commit token, API key, rahasia deployment, atau data pribadi ke GitHub.
- Gunakan Script Properties untuk konfigurasi server-side.
- Batasi akses Spreadsheet Database Utama dan Database Kelas ke akun operasional yang berwenang.
- Hindari mengembalikan Spreadsheet ID atau detail internal yang tidak diperlukan ke browser.
- Log tidak boleh memuat password, PIN, token, atau kode verifikasi.

## 9. Workflow pengembangan

1. GitHub Web menjadi sumber kode utama.
2. Perubahan ditinjau sebelum disalin ke Apps Script Editor.
3. Uji fungsi dan skema dengan database uji; jangan menghapus Spreadsheet uji yang sudah ada.
4. Uji autentikasi, isolasi kelas, dan skenario kegagalan sebelum deployment publik.
5. Sinkronisasi GitHub dan Apps Script dilakukan manual dan diverifikasi per file.
