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
const MAIN_DATABASE_INSTITUTION_ID = 'UMMALUKU';
const MAIN_DATABASE_REQUIRED_SETTINGS = ['schema_version', 'institution_id'];
const MAIN_DATABASE_OPTIONAL_HEADERS = Object.freeze({
  RegistrasiKelas: [
    'nama_pendaftar', 'kode_verifikasi_salt', 'kode_verifikasi_hash',
    'verifikasi_kedaluwarsa', 'percobaan_verifikasi', 'terverifikasi_pada',
    'spreadsheet_id', 'kode_verifikasi_versi_hash', 'percobaan_diblokir_sampai',
    'batas_pemulihan_provisioning'
  ],
  LogUtama: ['correlation_id']
});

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
    let createdNow = false;

    if (spreadsheetId) {
      spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    } else {
      spreadsheet = SpreadsheetApp.create('DIGICLASS - DATABASE UTAMA');
      createdNow = true;
      spreadsheetId = spreadsheet.getId();
      // Simpan segera agar proses dapat dilanjutkan jika inisialisasi sheet gagal.
      properties.setProperty(MAIN_DATABASE_PROPERTY_KEY, spreadsheetId);
    }

    if (createdNow) {
      ensureMainDatabaseSheets_(spreadsheet);
    } else {
      validateMainDatabaseSheets_(spreadsheet, false);
    }

    const settings = spreadsheet.getSheetByName('PengaturanUtama');
    upsertMainSetting_(settings, 'schema_version', MAIN_DATABASE_SCHEMA_VERSION,
      'Versi skema Database Utama');
    upsertMainSetting_(settings, 'institution_id', MAIN_DATABASE_INSTITUTION_ID,
      'Identitas institusi pemilik Database Utama');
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
  const spreadsheetId = String(PropertiesService.getScriptProperties()
    .getProperty(MAIN_DATABASE_PROPERTY_KEY) || '').trim();

  if (!/^[A-Za-z0-9_-]{20,100}$/.test(spreadsheetId)) {
    throw new Error(
      'ID Database Utama belum tersedia atau tidak valid. Periksa Script Properties.'
    );
  }

  let spreadsheet;
  try {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } catch (error) {
    throw new Error('Database Utama tidak dapat dibuka. Periksa ID dan akses Spreadsheet.');
  }

  validateMainDatabaseSheets_(spreadsheet, false);
  validateMainDatabaseIdentity_(spreadsheet);
  return spreadsheet;
}

/**
 * Memeriksa header sheet yang sudah ada sebelum melakukan perubahan.
 * Sheet kosong atau belum ada boleh dibuat; header yang tidak cocok ditolak.
 *
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 */
function validateMainDatabaseSheets_(spreadsheet, allowMissing) {
  Object.keys(MAIN_DATABASE_SHEETS).forEach(function(sheetName) {
    const sheet = spreadsheet.getSheetByName(sheetName);
    if (!sheet) {
      if (allowMissing === true) return;
      throw new Error('Sheet wajib Database Utama "' + sheetName + '" tidak ditemukan.');
    }
    if (sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) {
      throw new Error('Sheet Database Utama "' + sheetName + '" kosong atau belum memiliki header.');
    }

    const expected = MAIN_DATABASE_SHEETS[sheetName];
    const actual = sheet.getRange(1, 1, 1, sheet.getLastColumn())
      .getDisplayValues()[0].map(function(value) { return String(value || '').trim(); });
    const nonEmpty = actual.filter(function(value) { return value !== ''; });
    const duplicates = nonEmpty.filter(function(value, index) {
      return nonEmpty.indexOf(value) !== index;
    });
    const optional = MAIN_DATABASE_OPTIONAL_HEADERS[sheetName] || [];
    const requiredPrefixMatches = expected.every(function(header, index) {
      return actual[index] === header;
    });
    const extraHeaders = actual.slice(expected.length);
    const extrasAllowed = extraHeaders.every(function(header) {
      return optional.indexOf(header) !== -1;
    });
    const matches = requiredPrefixMatches &&
      actual.length >= expected.length &&
      (extraHeaders.length === 0 || extrasAllowed);

    if (duplicates.length || !matches) {
      throw new Error(
        'Struktur header sheet Database Utama "' + sheetName +
        '" tidak sesuai atau memiliki header duplikat. Tidak ada data yang diubah.'
      );
    }
  });
}

/**
 * Memastikan database memiliki penanda identitas institusi dan versi skema.
 * Marker ditulis saat inisialisasi resmi, bukan ditebak dari nama file.
 */
function validateMainDatabaseIdentity_(spreadsheet) {
  const sheet = spreadsheet.getSheetByName('PengaturanUtama');
  if (!sheet || sheet.getLastRow() < 2) {
    throw new Error('Identitas Database Utama belum tercatat. Jalankan inisialisasi resmi setelah pemeriksaan.');
  }

  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues();
  const settings = {};
  rows.forEach(function(row) {
    const key = String(row[0] || '').trim();
    if (!key) return;
    if (Object.prototype.hasOwnProperty.call(settings, key)) {
      throw new Error('Pengaturan Database Utama memiliki kunci duplikat: ' + key);
    }
    settings[key] = String(row[1] || '').trim();
  });

  MAIN_DATABASE_REQUIRED_SETTINGS.forEach(function(key) {
    if (!settings[key]) {
      throw new Error('Penanda identitas Database Utama tidak lengkap: ' + key);
    }
  });
  if (settings.institution_id !== MAIN_DATABASE_INSTITUTION_ID) {
    throw new Error('Database Utama bukan milik institusi DIGICLASS yang diharapkan.');
  }
  if (settings.schema_version !== MAIN_DATABASE_SCHEMA_VERSION) {
    throw new Error('Versi skema Database Utama tidak didukung. Diperlukan pemeriksaan migrasi.');
  }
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
  if (!sheet || sheet.getLastColumn() !== 4 || sheet.getLastRow() < 1) {
    throw new Error('Struktur PengaturanUtama tidak valid.');
  }

  const headers = sheet.getRange(1, 1, 1, 4).getDisplayValues()[0];
  const expected = MAIN_DATABASE_SHEETS.PengaturanUtama;
  if (expected.some(function(header, index) { return headers[index] !== header; })) {
    throw new Error('Header PengaturanUtama tidak sesuai.');
  }

  const normalizedKey = String(key || '').trim();
  if (!normalizedKey) throw new Error('Kunci pengaturan tidak boleh kosong.');

  const lastRow = sheet.getLastRow();
  const matches = [];
  if (lastRow > 1) {
    const keys = sheet.getRange(2, 1, lastRow - 1, 1).getDisplayValues();
    for (let index = 0; index < keys.length; index++) {
      if (String(keys[index][0] || '').trim() === normalizedKey) {
        matches.push(index + 2);
      }
    }
  }
  if (matches.length > 1) {
    throw new Error('Kunci PengaturanUtama duplikat: ' + normalizedKey + '. Perlu rekonsiliasi manual.');
  }
  if (matches.length === 1) {
    // initialized_at adalah timestamp pertama dan tidak boleh berubah.
    if (normalizedKey !== 'initialized_at') {
      sheet.getRange(matches[0], 2, 1, 3)
        .setValues([[value, description, new Date()]]);
    }
    return;
  }
  sheet.appendRow([normalizedKey, value, description, new Date()]);
}
