/**
 * DIGICLASS Mobile — class database initialization.
 *
 * Each class uses one Spreadsheet. The class registry is stored inside
 * that same Spreadsheet; there is no central registry.
 *
 * Legacy initializer retained for controlled editor-side maintenance only. The effective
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
function initializeClassDatabase_(options) {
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

  // Validate every existing sheet and registry before making any changes.
  // This prevents a late registry conflict from leaving a partially initialized file.
  validateDatabaseSpreadsheet_(spreadsheet, setup);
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
 * Preflight validation: no writes are performed here.
 * @param {GoogleAppsScript.Spreadsheet.Spreadsheet} spreadsheet
 * @param {{className:string, classCode:string, managerEmail:string}} setup
 */
function validateDatabaseSpreadsheet_(spreadsheet, setup) {
  Object.keys(DATABASE_SHEETS).forEach(function(sheetName) {
    const sheet = spreadsheet.getSheetByName(sheetName);
    if (!sheet || sheet.getLastRow() === 0) return;

    const expectedHeaders = DATABASE_SHEETS[sheetName];
    const actualHeaders = sheet.getRange(1, 1, 1, expectedHeaders.length)
      .getDisplayValues()[0];
    const matches = expectedHeaders.every(function(header, index) {
      return actualHeaders[index] === header;
    });

    if (!matches) {
      throw new Error(
        'Header sheet "' + sheetName +
        '" tidak sesuai. Tidak ada perubahan yang dilakukan pada Spreadsheet.'
      );
    }
  });

  const registrySheet = spreadsheet.getSheetByName('MasterRegistry');
  if (!registrySheet || registrySheet.getLastRow() <= 1) return;

  const registryRows = registrySheet.getRange(
    2, 1, registrySheet.getLastRow() - 1, 2
  ).getDisplayValues();
  const registry = {};
  registryRows.forEach(function(row) {
    if (row[0]) registry[String(row[0])] = String(row[1]);
  });

  if (registry.class_code && registry.class_code !== setup.classCode) {
    throw new Error(
      'Spreadsheet ini sudah terdaftar untuk kode kelas yang berbeda. Tidak ada perubahan.'
    );
  }
  if (registry.manager_email &&
      registry.manager_email.toLowerCase() !== setup.managerEmail.toLowerCase()) {
    throw new Error(
      'Spreadsheet ini sudah terdaftar atas nama pengelola lain. Tidak ada perubahan.'
    );
  }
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

  // Update known metadata keys in place and preserve any additional registry rows.
  const existingRows = sheet.getLastRow() > 1
    ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues()
    : [];
  const rowByKey = {};
  existingRows.forEach(function(row, index) {
    if (row[0]) rowByKey[String(row[0])] = index + 2;
  });

  rows.forEach(function(row) {
    const existingRow = rowByKey[row[0]];
    if (existingRow) {
      sheet.getRange(existingRow, 2).setValue(row[1]);
    } else {
      sheet.appendRow(row);
    }
  });
  sheet.autoResizeColumns(1, 2);
}


/**
 * Returns the Google identity under which this web-app request is executing.
 * The browser must not be allowed to choose the manager identity.
 * @return {{ok:boolean, data?:{managerEmail:string}, message?:string}}
 */
function getDatabaseSetupContext_() {
  const managerEmail = String(Session.getEffectiveUser().getEmail() || '').trim();
  if (!managerEmail) {
    return errorResponse_(
      'Email Google tidak dapat dibaca. Periksa pengaturan deployment web app.'
    );
  }
  return successResponse_({ managerEmail: managerEmail });
}

/**
 * Web UI entry point. Manager identity is derived on the server, never trusted
 * from form data. A per-user lock avoids duplicate first-use initialization.
 * @param {{className:string, classCode:string, spreadsheetId?:string}} formData
 * @return {{ok:boolean, data?:Object, message?:string}}
 */
function submitClassDatabaseSetup_(formData) {
  const managerEmail = String(Session.getEffectiveUser().getEmail() || '').trim();
  if (!managerEmail) {
    return errorResponse_(
      'Email Google tidak dapat dibaca. Pastikan deployment berjalan sebagai pengguna yang mengakses.'
    );
  }

  const lock = LockService.getUserLock();
  if (!lock.tryLock(30000)) {
    return errorResponse_(
      'Proses persiapan database lain sedang berjalan. Tunggu sebentar lalu coba kembali.'
    );
  }

  try {
    const result = initializeClassDatabase_({
      className: formData && formData.className,
      classCode: formData && formData.classCode,
      spreadsheetId: formData && formData.spreadsheetId,
      managerEmail: managerEmail
    });
    logEvent_('class_database_initialized', {
      classCode: result.classCode,
      spreadsheetId: result.spreadsheetId,
      managerEmail: managerEmail
    });
    return successResponse_(result);
  } catch (error) {
    logEvent_('class_database_initialization_failed', {
      managerEmail: managerEmail,
      message: error && error.message ? error.message : 'unknown'
    });
    return errorResponse_(
      error && error.message
        ? error.message
        : 'Database kelas belum dapat disiapkan. Periksa akses Google Drive dan coba kembali.'
    );
  } finally {
    lock.releaseLock();
  }
}
