/**
 * DIGICLASS Mobile — class database initialization.
 *
 * Each class uses one Spreadsheet. The class registry is stored inside
 * that same Spreadsheet; there is no central registry.
 *
 * Run initializeClassDatabase(options) as the class manager. The effective
 * Google account must match options.managerEmail. When deployed for managers,
 * use "Execute as: User accessing the web app" so the Spreadsheet is created
 * in that manager's Drive.
 */

const DATABASE_SCHEMA_VERSION = '1.0.0';

const DATABASE_SHEETS = Object.freeze({
  MasterRegistry: [
    'key', 'value'
  ],
  Pengaturan: [
    'kunci', 'nilai', 'diperbarui_pada'
  ],
  Pengguna: [
    'user_id', 'nama', 'email', 'nomor_induk', 'peran', 'status',
    'pin_salt', 'pin_hash', 'wajib_ganti_pin', 'dibuat_pada', 'diperbarui_pada'
  ],
  Mahasiswa: [
    'user_id', 'nim', 'nama', 'program_studi', 'angkatan', 'kelas', 'status'
  ],
  Dosen: [
    'user_id', 'nidn', 'nama', 'email', 'program_studi', 'status'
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
    'session_id', 'user_id', 'class_code', 'token_hash',
    'dibuat_pada', 'kedaluwarsa_pada', 'status'
  ],
  LogAktivitas: [
    'log_id', 'user_id', 'aksi', 'entitas', 'entitas_id',
    'waktu', 'detail_json'
  ]
});

/**
 * Initializes one class Spreadsheet or attaches an existing Spreadsheet.
 *
 * @param {{className:string, classCode:string, managerEmail:string,
 *   spreadsheetId?:(string|undefined)}} options
 * @return {{spreadsheetId:string, spreadsheetUrl:string,
 *   spreadsheetName:string, classCode:string, schemaVersion:string}}
 */
function initializeClassDatabase(options) {
  const setup = validateDatabaseSetupOptions_(options);
  const effectiveEmail = String(Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();

  if (!effectiveEmail || effectiveEmail !== setup.managerEmail.toLowerCase()) {
    throw new Error(
      'Inisialisasi harus dijalankan oleh akun Google pengelola kelas yang dicantumkan.'
    );
  }

  const userProperties = PropertiesService.getUserProperties();
  const propertyKey = 'DIGICLASS_DB_' + setup.classCode;
  const savedSpreadsheetId = userProperties.getProperty(propertyKey);

  if (savedSpreadsheetId && setup.spreadsheetId &&
      savedSpreadsheetId !== setup.spreadsheetId) {
    throw new Error(
      'Kode kelas ini sudah terhubung ke Spreadsheet lain pada akun Anda.'
    );
  }

  let spreadsheet;
  if (setup.spreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(setup.spreadsheetId);
  } else if (savedSpreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(savedSpreadsheetId);
  } else {
    spreadsheet = SpreadsheetApp.create('DIGICLASS - ' + setup.className);
  }

  ensureDatabaseSheets_(spreadsheet);
  writeMasterRegistry_(spreadsheet, setup, effectiveEmail);

  userProperties.setProperty(propertyKey, spreadsheet.getId());

  return {
    spreadsheetId: spreadsheet.getId(),
    spreadsheetUrl: spreadsheet.getUrl(),
    spreadsheetName: spreadsheet.getName(),
    classCode: setup.classCode,
    schemaVersion: DATABASE_SCHEMA_VERSION
  };
}

/**
 * Validates setup input before creating or modifying any Spreadsheet.
 * @param {*} options
 * @return {{className:string, classCode:string, managerEmail:string, spreadsheetId:string}}
 */
function validateDatabaseSetupOptions_(options) {
  if (!options || typeof options !== 'object') {
    throw new Error(
      'Data pengaturan wajib diisi: className, classCode, dan managerEmail.'
    );
  }

  const className = String(options.className || '').trim();
  const classCode = String(options.classCode || '').trim().toUpperCase();
  const managerEmail = String(options.managerEmail || '').trim();
  const spreadsheetId = String(options.spreadsheetId || '').trim();

  if (className.length < 2 || className.length > 100) {
    throw new Error('Nama kelas harus terdiri dari 2 sampai 100 karakter.');
  }
  if (!/^[A-Z0-9_-]{2,24}$/.test(classCode)) {
    throw new Error('Kode kelas hanya boleh berisi 2–24 huruf, angka, garis bawah, atau tanda hubung.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)) {
    throw new Error('Alamat email pengelola tidak valid.');
  }
  if (spreadsheetId && !/^[a-zA-Z0-9_-]{20,}$/.test(spreadsheetId)) {
    throw new Error('Spreadsheet ID tidak valid.');
  }

  return {
    className: className,
    classCode: classCode,
    managerEmail: managerEmail,
    spreadsheetId: spreadsheetId
  };
}

/**
 * Creates missing sheets and adds headers only to empty sheets.
 * Existing non-empty sheets with a different header are never overwritten.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 */
function ensureDatabaseSheets_(spreadsheet) {
  const sheetNames = Object.keys(DATABASE_SHEETS);

  sheetNames.forEach(function(sheetName, index) {
    let sheet = spreadsheet.getSheetByName(sheetName);

    if (!sheet && index === 0 && spreadsheet.getSheets().length === 1) {
      const defaultSheet = spreadsheet.getSheets()[0];
      if (defaultSheet.getLastRow() === 0 && defaultSheet.getLastColumn() === 0) {
        defaultSheet.setName(sheetName);
        sheet = defaultSheet;
      }
    }

    if (!sheet) {
      sheet = spreadsheet.insertSheet(sheetName);
    }

    const expectedHeaders = DATABASE_SHEETS[sheetName];
    const lastRow = sheet.getLastRow();

    if (lastRow === 0) {
      sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
      sheet.setFrozenRows(1);
      sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight('bold');
      return;
    }

    const actualHeaders = sheet.getRange(1, 1, 1, expectedHeaders.length)
      .getDisplayValues()[0];

    const matches = expectedHeaders.every(function(header, columnIndex) {
      return actualHeaders[columnIndex] === header;
    });

    if (!matches) {
      throw new Error(
        'Header sheet "' + sheetName +
        '" tidak sesuai. Data tidak diubah; periksa sheet tersebut terlebih dahulu.'
      );
    }

    sheet.setFrozenRows(1);
  });
}

/**
 * Creates or verifies the registry metadata stored inside this class Spreadsheet.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 * @param {{className:string, classCode:string, managerEmail:string}} setup
 * @param {string} effectiveEmail
 */
function writeMasterRegistry_(spreadsheet, setup, effectiveEmail) {
  const sheet = spreadsheet.getSheetByName('MasterRegistry');
  const values = sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues()
    : [];

  const registry = {};
  values.forEach(function(row) {
    if (row[0]) registry[String(row[0])] = String(row[1]);
  });

  if (registry.class_code && registry.class_code !== setup.classCode) {
    throw new Error('Spreadsheet ini sudah terdaftar untuk kode kelas yang berbeda.');
  }
  if (registry.manager_email &&
      registry.manager_email.toLowerCase() !== setup.managerEmail.toLowerCase()) {
    throw new Error('Spreadsheet ini sudah terdaftar atas nama pengelola lain.');
  }

  const metadata = {
    class_id: registry.class_id || Utilities.getUuid(),
    class_name: setup.className,
    class_code: setup.classCode,
    manager_email: setup.managerEmail,
    created_by: effectiveEmail,
    schema_version: DATABASE_SCHEMA_VERSION,
    initialized_at: registry.initialized_at || new Date().toISOString(),
    status: registry.status || 'active'
  };

  const rows = Object.keys(metadata).map(function(key) {
    return [key, metadata[key]];
  });

  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).clearContent();
  }
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  sheet.autoResizeColumns(1, 2);
}
