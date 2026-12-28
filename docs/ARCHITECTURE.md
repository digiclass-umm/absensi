# Arsitektur Absensi Digital

## Prinsip

1. Satu frontend dan backend GAS digunakan untuk banyak kelas.
2. Setiap kelas memiliki tepat satu Spreadsheet database.
3. Spreadsheet kelas berada di Google Drive pengelola kelas dan dibuat saat first-use oleh identitas Google yang memiliki hak Drive yang sesuai.
4. Master Registry tidak terpusat. Metadata registrasi kelas disimpan pada sheet khusus di Spreadsheet kelas yang sama.
5. Spreadsheet ID boleh disediakan saat first-use. Jika kosong, sistem membuat Spreadsheet baru.
6. Email pengelola adalah identitas/tujuan akses, bukan dengan sendirinya bukti bahwa Apps Script berjalan sebagai akun tersebut.
7. Backend harus mengikat sesi pengguna ke class_id dan memverifikasi otorisasi setiap operasi. Jangan mempercayai class_id yang dikirim browser tanpa validasi server.

## Catatan implementasi Google Apps Script

Pembuatan file di Drive mengikuti identitas efektif eksekusi Apps Script. Jika harus benar-benar dibuat oleh akun Google pengelola kelas, proses setup perlu dijalankan dalam konteks akun itu atau melalui mekanisme delegasi/otorisasi Google yang sah. Memasukkan alamat email pada formulir saja tidak dapat mengubah pemilik file.

## Data sensitif

Jangan menyimpan PIN plaintext, password, access token, API key, atau rahasia deployment di GitHub. Gunakan Script Properties dan hashing PIN yang sesuai.


## Alur pengembangan melalui browser

1. Simpan dan tinjau kode sumber di GitHub Web.
2. Salin file yang diperlukan dari GitHub ke Apps Script Editor.
3. Uji fungsi di Apps Script Editor.
4. Deploy web app dari menu Deploy di Apps Script Editor.
5. Setelah perubahan diuji, perbarui sumber kode di GitHub Web.

Pengembangan standar tidak mensyaratkan instalasi Git, Node.js, VS Code, atau clasp. Sinkronisasi antara GitHub dan Apps Script Editor dilakukan secara manual dan harus diperiksa setelah setiap perubahan.
