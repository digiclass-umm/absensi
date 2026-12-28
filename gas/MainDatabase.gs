/**
 * DIGICLASS — Database Utama.
 *
 * Jalankan initializeMainDatabase_() secara manual satu kali dari Apps Script
 * Editor oleh pemilik aplikasi. Fungsi ini bukan endpoint publik.
 *
 * ID Spreadsheet disimpan pada Script Properties, bukan di repository/frontend.
 */

const MAIN_DATABASE_PROPERTY_KEY = 'DIGICLASS_MAIN_DATABASE_ID';
const MAIN_DATABASE_SCHEMA_VERSION = '1.0.0';

const MAIN_DATABASE_SHEETS = Object.freeze({
  Institusi: [
    'institusi_id', 'nama_institusi', 'nama_rektor', 'nama_dekan',
    'alamat', 'email_resmi', 'status', 'diperbarui_pada'
  ],
  Jurusan: [
    'jurusan_id', 'kode_jurusan', 'nama_jurusan', 'fakultas',
    'ketua_jurusan', 'status', 'dibuat_pada', 'diperbarui_pada'
  ],
  DosenUtama: [
    'dosen_id', 'nama', 'email', 'nidn', 'jurusan_id',
    'status', 'dibuat_pada', 'diperbarui_pada'
  ],
  PenggunaUtama: [
    'user_id', 'nama', 'email', 'email_terverifikasi',
    'status', 'dibuat_pada', 'diperbarui_pada'
  ],
  RegistrasiKelas: [
    'registrasi_id', 'class_id', 'nama_kelas', 'kode_kelas',
    'jurusan_id', 'pendaftar_user_id', 'email_pendaftar',
    'status', 'tahap_provisioning', 'dibuat_pada', 'diperbarui_pada'
  ],
  DirektoriDatabase: [
    'class_id', 'kode_kelas', 'nama_kelas', 'jurusan_id',
    'spreadsheet_id', 'schema_version', 'status',
    'dibuat_pada', 'diperbarui_pada'
  ],
  PengaturanUtama: [
    'kunci', 'nilai', 'keterangan', 'diperbarui_pada'
  ],
  LogUtama: [
    'log_id', 'aktor_user_id', 'aksi', 'entitas',
    'entitas_id', 'waktu', 'detail_json'
  ]
});

/**
 * Inisialisasi manual Database Utama.
 * Aman dijalankan ulang: memakai Spreadsheet yang ID-nya sudah tersimpan.
 *
 * @return {{spreadsheetName:string, spreadsheetUrl:string, schemaVersion:string}}
 */
function initializeMainDatabase_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error('Inisialisasi Database Utama sedang berjalan. Coba kembali.');
  }

  try {
    const properties = PropertiesService.getScriptProperties();
    let spreadsheetId = properties.getProperty(MAIN_DATABASE_PROPERTY_KEY);
    let spreadsheet;

    if (spreadsheetId) {
      spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    } else {
      spreadsheet = SpreadsheetApp.create('DIGICLASS - DATABASE UTAMA');
      spreadsheetId = spreadsheet.getId();
      // Simpan segera agar proses dapat dilanjutkan jika inisialisasi sheet gagal.
      properties.setProperty(MAIN_DATABASE_PROPERTY_KEY, spreadsheetId);
    }

    validateMainDatabaseSheets_(spreadsheet);
    ensureMainDatabaseSheets_(spreadsheet);

    const settings = spreadsheet.getSheetByName('PengaturanUtama');
    upsertMainSetting_(settings, 'schema_version', MAIN_DATABASE_SCHEMA_VERSION,
      'Versi skema Database Utama');
    upsertMainSetting_(settings, 'initialized_at', new Date().toISOString(),
      'Waktu inisialisasi pertama');

    return {
      spreadsheetName: spreadsheet.getName(),
      spreadsheetUrl: spreadsheet.getUrl(),
      schemaVersion: MAIN_DATABASE_SCHEMA_VERSION
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Mengambil Database Utama berdasarkan ID yang tersimpan di Script Properties.
 * Tidak menerima Spreadsheet ID dari browser.
 *
 * @return {GoogleAppsScript.Spreadsheet.Spreadsheet}
 */
function getMainDatabase_() {
  const spreadsheetId = PropertiesService.getScriptProperties()
    .getProperty(MAIN_DATABASE_PROPERTY_KEY);

  if (!spreadsheetId) {
    throw new Error(
      'Database Utama belum diinisialisasi. Jalankan initializeMainDatabase_() dari Apps Script Editor.'
    );
  }

  return SpreadsheetApp.openById(spreadsheetId);
}

/**
 * Memeriksa header sheet yang sudah ada sebelum melakukan perubahan.
 * Sheet kosong atau belum ada boleh dibuat; header yang tidak cocok ditolak.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 */
function validateMainDatabaseSheets_(spreadsheet) {
  Object.keys(MAIN_DATABASE_SHEETS).forEach(function(sheetName) {
    const sheet = spreadsheet.getSheetByName(sheetName);
    if (!sheet || sheet.getLastRow() === 0) return;

    const expected = MAIN_DATABASE_SHEETS[sheetName];
    const actual = sheet.getRange(1, 1, 1, expected.length).getDisplayValues()[0];
    const matches = expected.every(function(header, index) {
      return actual[index] === header;
    });

    if (!matches) {
      throw new Error(
        'Header sheet Database Utama "' + sheetName +
        '" tidak sesuai. Tidak ada data yang ditimpa.'
      );
    }
  });
}

/**
 * Membuat sheet yang belum ada dan memasang header pada sheet kosong.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 */
function ensureMainDatabaseSheets_(spreadsheet) {
  const names = Object.keys(MAIN_DATABASE_SHEETS);

  names.forEach(function(sheetName, index) {
    let sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet && index === 0 && spreadsheet.getSheets().length === 1) {
      const firstSheet = spreadsheet.getSheets()[0];
      if (firstSheet.getLastRow() === 0 && firstSheet.getLastColumn() === 0) {
        firstSheet.setName(sheetName);
        sheet = firstSheet;
      }
    }

    if (!sheet) sheet = spreadsheet.insertSheet(sheetName);

    const headers = MAIN_DATABASE_SHEETS[sheetName];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    }
  });
}

/**
 * Menambah atau memperbarui satu pengaturan global tanpa menghapus baris lain.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {string} key
 * @param {string} value
 * @param {string} description
 */
function upsertMainSetting_(sheet, key, value, description) {
  const lastRow = sheet.getLastRow();

  if (lastRow > 1) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (let index = 0; index < keys.length; index++) {
      if (keys[index][0] === key) {
        // Timestamp inisialisasi pertama tidak boleh berubah saat fungsi diulang.
        if (key !== 'initialized_at') {
          sheet.getRange(index + 2, 2, 1, 3)
            .setValues([[value, description, new Date()]]);
        }
        return;
      }
    }
  }

  sheet.appendRow([key, value, description, new Date()]);
}
