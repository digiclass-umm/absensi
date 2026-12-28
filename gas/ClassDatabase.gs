/**
 * DIGICLASS — Database Jurusan/Kelas.
 *
 * Fungsi di file ini hanya dipanggil oleh service backend setelah identitas
 * pendaftar diverifikasi. Jangan jadikan fungsi pembuatan database sebagai
 * endpoint publik dan jangan menerima Spreadsheet ID dari browser.
 */

const CLASS_DATABASE_SCHEMA_VERSION = '1.0.0';

const CLASS_DATABASE_SHEETS = Object.freeze({
  MasterRegistry: ['key', 'value'],
  Pengaturan: ['kunci', 'nilai', 'diperbarui_pada'],
  Pengguna: [
    'user_id', 'nama', 'email', 'nomor_induk', 'peran', 'status',
    'pin_salt', 'pin_hash', 'wajib_ganti_pin', 'dibuat_pada', 'diperbarui_pada'
  ],
  Mahasiswa: [
    'user_id', 'nim', 'nama', 'program_studi', 'angkatan', 'kelas', 'status'
  ],
  Dosen: [
    'user_id', 'dosen_id', 'nidn', 'nama', 'email', 'program_studi', 'status'
  ],
  MataKuliah: [
    'mata_kuliah_id', 'kode_mk', 'nama_mk', 'sks', 'semester', 'status'
  ],
  Jadwal: [
    'jadwal_id', 'mata_kuliah_id', 'hari', 'jam_mulai', 'jam_selesai',
    'ruangan_id', 'kelas', 'status'
  ],
  Pengajar: [
    'pengajar_id', 'mata_kuliah_id', 'dosen_user_id', 'kelas',
    'tahun_akademik', 'semester', 'status'
  ],
  Ruangan: [
    'ruangan_id', 'nama_ruangan', 'latitude', 'longitude', 'radius_meter', 'status'
  ],
  SesiPresensi: [
    'sesi_id', 'mata_kuliah_id', 'pengajar_id', 'tanggal', 'jam_mulai',
    'jam_selesai', 'token_hash', 'token_expired_at', 'status', 'dibuat_pada'
  ],
  Presensi: [
    'presensi_id', 'sesi_id', 'user_id', 'waktu_presensi', 'status',
    'latitude', 'longitude', 'akurasi_meter', 'keterangan', 'bukti_url'
  ],
  Materi: [
    'materi_id', 'mata_kuliah_id', 'dosen_user_id', 'judul', 'deskripsi',
    'file_url', 'dibuat_pada', 'status'
  ],
  Tugas: [
    'tugas_id', 'mata_kuliah_id', 'dosen_user_id', 'judul', 'deskripsi',
    'tenggat', 'file_url', 'status', 'dibuat_pada'
  ],
  Quiz: [
    'quiz_id', 'mata_kuliah_id', 'dosen_user_id', 'judul', 'deskripsi',
    'pertanyaan_json', 'dibuka_pada', 'ditutup_pada', 'status'
  ],
  CatatanKelas: [
    'catatan_id', 'mata_kuliah_id', 'dosen_user_id', 'isi', 'dibuat_pada'
  ],
  Informasi: [
    'informasi_id', 'judul', 'isi', 'target_peran', 'dibuat_pada', 'status'
  ],
  KalenderAkademik: [
    'kalender_id', 'judul', 'tanggal_mulai', 'tanggal_selesai', 'keterangan', 'status'
  ],
  PermintaanPIN: [
    'permintaan_id', 'user_id', 'status', 'diajukan_pada',
    'diproses_pada', 'diproses_oleh'
  ],
  SesiLogin: [
    'session_id', 'user_id', 'token_hash', 'dibuat_pada',
    'kedaluwarsa_pada', 'status'
  ],
  LogAktivitas: [
    'log_id', 'user_id', 'aksi', 'entitas', 'entitas_id',
    'waktu', 'detail_json'
  ]
});

/**
 * Membuat Spreadsheet operasional untuk satu kelas.
 * Hanya service backend tepercaya yang boleh memanggil fungsi internal ini.
 *
 * @param {{classId:string, classCode:string, className:string,
 *   departmentId:string}} classInfo Data yang sudah divalidasi server.
 * @return {{spreadsheetId:string, spreadsheetUrl:string,
 *   spreadsheetName:string, schemaVersion:string}}
 */
function createClassDatabase_(classInfo) {
  const info = validateClassDatabaseInfo_(classInfo);
  const spreadsheet = SpreadsheetApp.create('DIGICLASS - ' + info.className);

  try {
    createClassDatabaseSheets_(spreadsheet);
    writeClassDatabaseRegistry_(spreadsheet, info);

    return {
      spreadsheetId: spreadsheet.getId(),
      spreadsheetUrl: spreadsheet.getUrl(),
      spreadsheetName: spreadsheet.getName(),
      schemaVersion: CLASS_DATABASE_SCHEMA_VERSION
    };
  } catch (error) {
    // Jangan hapus file otomatis. ID dan file perlu dipertahankan untuk
    // pemeriksaan/pemulihan jika provisioning berhenti di tengah proses.
    logEvent_('class_database_provisioning_incomplete', {
      classId: info.classId,
      classCode: info.classCode,
      spreadsheetId: spreadsheet.getId(),
      message: error && error.message ? error.message : 'unknown'
    });
    throw error;
  }
}

/**
 * Validasi data kelas dari proses backend; tidak menerima Spreadsheet ID.
 * @param {*} classInfo
 * @return {{classId:string, classCode:string, className:string, departmentId:string}}
 */
function validateClassDatabaseInfo_(classInfo) {
  if (!classInfo || typeof classInfo !== 'object') {
    throw new Error('Informasi kelas tidak tersedia.');
  }

  const info = {
    classId: String(classInfo.classId || '').trim(),
    classCode: String(classInfo.classCode || '').trim().toUpperCase(),
    className: String(classInfo.className || '').trim(),
    departmentId: String(classInfo.departmentId || '').trim()
  };

  if (!/^[A-Za-z0-9_-]{8,80}$/.test(info.classId)) {
    throw new Error('ID kelas internal tidak valid.');
  }
  if (!/^[A-Z0-9_-]{2,24}$/.test(info.classCode)) {
    throw new Error('Kode kelas tidak valid.');
  }
  if (info.className.length < 2 || info.className.length > 100) {
    throw new Error('Nama kelas harus terdiri dari 2 sampai 100 karakter.');
  }
  if (!info.departmentId || info.departmentId.length > 80) {
    throw new Error('ID jurusan tidak valid.');
  }

  return info;
}

/**
 * Membuat semua sheet dan header tanpa menimpa sheet yang sudah berisi data.
 * Spreadsheet baru biasanya memiliki satu sheet kosong bawaan.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 */
function createClassDatabaseSheets_(spreadsheet) {
  const sheetNames = Object.keys(CLASS_DATABASE_SHEETS);

  sheetNames.forEach(function(sheetName, index) {
    let sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet && index === 0 && spreadsheet.getSheets().length === 1) {
      const firstSheet = spreadsheet.getSheets()[0];
      if (firstSheet.getLastRow() === 0 && firstSheet.getLastColumn() === 0) {
        firstSheet.setName(sheetName);
        sheet = firstSheet;
      }
    }

    if (!sheet) sheet = spreadsheet.insertSheet(sheetName);

    const headers = CLASS_DATABASE_SHEETS[sheetName];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
      return;
    }

    const actual = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0];
    const matches = headers.every(function(header, columnIndex) {
      return actual[columnIndex] === header;
    });

    if (!matches) {
      throw new Error('Header sheet "' + sheetName + '" tidak sesuai.');
    }
    sheet.setFrozenRows(1);
  });
}

/**
 * Menulis metadata identitas kelas pada database kelas.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 * @param {{classId:string, classCode:string, className:string, departmentId:string}} info
 */
function writeClassDatabaseRegistry_(spreadsheet, info) {
  const sheet = spreadsheet.getSheetByName('MasterRegistry');
  const metadata = {
    class_id: info.classId,
    class_code: info.classCode,
    class_name: info.className,
    department_id: info.departmentId,
    schema_version: CLASS_DATABASE_SCHEMA_VERSION,
    status: 'provisioning',
    initialized_at: new Date().toISOString()
  };

  const rows = Object.keys(metadata).map(function(key) {
    return [key, metadata[key]];
  });

  if (sheet.getLastRow() > 1) {
    throw new Error('MasterRegistry database kelas baru ternyata sudah berisi data.');
  }

  sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  sheet.autoResizeColumns(1, 2);
}
