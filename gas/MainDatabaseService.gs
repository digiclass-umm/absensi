/**
 * DIGICLASS — Layanan pengelolaan Database Utama.
 *
 * Fungsi dalam file ini ditujukan untuk dijalankan oleh pengelola aplikasi
 * dari Apps Script Editor. Jangan expose fungsi mutasi sebagai endpoint publik
 * sebelum autentikasi dan AccessControl selesai dibuat.
 *
 * Semua operasi mutasi memakai withScriptLock_ agar pemeriksaan keunikan dan
 * penulisan berjalan sebagai satu transaksi logis. Helper lock mendukung
 * pemanggilan ketika ScriptLock sudah dimiliki pemanggil.
 */

const MAIN_SERVICE_INSTITUTION_ID = 'UMMALUKU';
const MAIN_SERVICE_VALID_STATUSES = ['aktif', 'nonaktif'];

function getMainDatabaseOverview_() {
  const db = getMainDatabase_();
  const institutionSheet = requireMainSheet_(db, 'Institusi');
  const departmentSheet = requireMainSheet_(db, 'Jurusan');

  return {
    spreadsheetName: db.getName(),
    spreadsheetUrl: db.getUrl(),
    institutionCount: Math.max(0, institutionSheet.getLastRow() - 1),
    departmentCount: Math.max(0, departmentSheet.getLastRow() - 1),
    activeDepartments: countRowsByStatus_(departmentSheet, 'status', 'aktif')
  };
}

/**
 * Simpan profil institusi dengan ID institusi yang dikunci.
 * @param {{institutionId?:string,name:string,rector?:string,dean?:string,
 * address?:string,officialEmail?:string,status?:string}} data
 */
function saveMainInstitutionProfile_(data) {
  const input = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const institutionId = input.institutionId === undefined ||
    input.institutionId === null || normalizeText_(input.institutionId) === ''
      ? MAIN_SERVICE_INSTITUTION_ID
      : normalizeText_(input.institutionId);

  if (institutionId !== MAIN_SERVICE_INSTITUTION_ID) {
    throw new Error('ID institusi Database Utama tidak boleh diubah.');
  }

  const name = cleanMainText_(input.name, 2, 160, 'Nama institusi');
  const emailText = normalizeText_(input.officialEmail).toLowerCase();
  const email = emailText ? validateEmail_(emailText, 'Email resmi institusi') : '';
  const status = validateEnum_(
    input.status === undefined || input.status === null || normalizeText_(input.status) === ''
      ? 'aktif'
      : normalizeText_(input.status).toLowerCase(),
    MAIN_SERVICE_VALID_STATUSES,
    'Status institusi'
  );

  return withScriptLock_(function() {
    const db = getMainDatabase_();
    const sheet = requireMainSheet_(db, 'Institusi');
    assertSingleInstitutionIdentity_(sheet);

    const record = {
      institusi_id: MAIN_SERVICE_INSTITUTION_ID,
      nama_institusi: name,
      nama_rektor: normalizeText_(input.rector),
      nama_dekan: normalizeText_(input.dean),
      alamat: normalizeText_(input.address),
      email_resmi: email,
      status: status,
      diperbarui_pada: new Date()
    };

    upsertMainRecord_(sheet, 'institusi_id', MAIN_SERVICE_INSTITUTION_ID, record);
    logEvent_('main_institution_profile_saved', {
      institutionId: MAIN_SERVICE_INSTITUTION_ID
    });

    return {
      ok: true,
      institutionId: MAIN_SERVICE_INSTITUTION_ID,
      name: name
    };
  });
}

/**
 * Tambah atau perbarui jurusan berdasarkan ID internal.
 * Jurusan baru aktif hanya jika status secara eksplisit bernilai "aktif".
 * @param {{departmentId?:string,code:string,name:string,faculty?:string,
 * head?:string,status?:string}} data
 */
function saveMainDepartment_(data) {
  const input = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const code = cleanMainText_(input.code, 2, 24, 'Kode jurusan').toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(code)) {
    throw new Error('Kode jurusan hanya boleh berisi huruf, angka, garis bawah, dan tanda hubung.');
  }

  const name = cleanMainText_(input.name, 2, 120, 'Nama jurusan');
  const departmentId = cleanMainText_(
    input.departmentId || Utilities.getUuid(),
    2, 80, 'ID jurusan'
  );
  const status = validateEnum_(
    input.status === undefined || input.status === null || normalizeText_(input.status) === ''
      ? 'nonaktif'
      : normalizeText_(input.status).toLowerCase(),
    MAIN_SERVICE_VALID_STATUSES,
    'Status jurusan'
  );

  return withScriptLock_(function() {
    const db = getMainDatabase_();
    const sheet = requireMainSheet_(db, 'Jurusan');
    assertUniqueDepartmentIdentity_(sheet, code, departmentId);

    const existing = findMainRecord_(sheet, 'jurusan_id', departmentId);
    const record = {
      jurusan_id: departmentId,
      kode_jurusan: code,
      nama_jurusan: name,
      fakultas: normalizeText_(input.faculty),
      ketua_jurusan: normalizeText_(input.head),
      status: status,
      dibuat_pada: existing ? existing.dibuat_pada : new Date(),
      diperbarui_pada: new Date()
    };

    upsertMainRecord_(sheet, 'jurusan_id', departmentId, record);
    logEvent_('main_department_saved', {
      departmentId: departmentId,
      departmentCode: code,
      status: status
    });

    return {
      ok: true,
      departmentId: departmentId,
      code: code,
      name: name,
      status: status
    };
  });
}

function listMainDepartments_() {
  const db = getMainDatabase_();
  const sheet = requireMainSheet_(db, 'Jurusan');
  if (sheet.getLastRow() < 2) return [];

  const values = sheet.getDataRange().getValues();
  const headers = values[0];

  return values.slice(1).filter(function(row) {
    return row.some(function(value) { return value !== ''; });
  }).map(function(row) {
    const item = {};
    headers.forEach(function(header, index) { item[header] = row[index]; });
    return item;
  });
}

function requireMainSheet_(spreadsheet, sheetName) {
  const sheet = spreadsheet.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet ' + sheetName + ' tidak ditemukan pada Database Utama.');
  return sheet;
}

/** Normalisasi teks masukan dan validasi panjangnya. */
function cleanMainText_(value, minLength, maxLength, label) {
  const text = normalizeText_(value);
  if (text.length < minLength || text.length > maxLength) {
    throw new Error(label + ' harus terdiri dari ' + minLength + ' sampai ' + maxLength + ' karakter.');
  }
  return text;
}

/**
 * Pastikan sheet Institusi tidak berisi identitas institusi lain.
 * Duplikasi ID maupun baris institusi tambahan harus diperbaiki secara manual,
 * bukan dipilih secara otomatis oleh fungsi upsert.
 */
function assertSingleInstitutionIdentity_(sheet) {
  if (sheet.getLastRow() < 2) return;

  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idIndex = headers.indexOf('institusi_id');
  if (idIndex < 0) throw new Error('Kolom institusi_id tidak ditemukan.');

  let institutionRows = 0;
  for (let i = 1; i < values.length; i++) {
    const hasData = values[i].some(function(value) {
      return value !== '' && value !== null && value !== undefined;
    });
    if (!hasData) continue;

    const id = normalizeText_(values[i][idIndex]);
    if (!id) {
      throw new Error('Baris institusi berisi data tetapi institusi_id kosong. Perbaiki data secara manual sebelum melanjutkan.');
    }
    institutionRows++;
    if (id !== MAIN_SERVICE_INSTITUTION_ID) {
      throw new Error('Database Utama berisi ID institusi yang tidak sesuai. Perbaiki data secara manual sebelum melanjutkan.');
    }
  }
  if (institutionRows > 1) {
    throw new Error('Data institusi memiliki lebih dari satu baris. Perbaiki duplikasi secara manual sebelum melanjutkan.');
  }
}

/**
 * Mengambil satu record berdasarkan kunci. Jika kunci duplikat, hentikan proses
 * agar data tidak diperbarui pada baris yang salah.
 */
function findMainRecord_(sheet, keyColumn, keyValue) {
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const keyIndex = headers.indexOf(keyColumn);
  if (keyIndex < 0) throw new Error('Kolom ' + keyColumn + ' tidak ditemukan.');

  let matchedRecord = null;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][keyIndex]) !== String(keyValue)) continue;
    if (matchedRecord) {
      throw new Error('Kunci ' + keyColumn + ' ditemukan lebih dari satu kali. Perbaiki duplikasi secara manual.');
    }
    const record = {};
    headers.forEach(function(header, index) { record[header] = values[i][index]; });
    record.__rowNumber = i + 1;
    matchedRecord = record;
  }
  return matchedRecord;
}

/** Upsert internal; pemanggil mutasi wajib memegang ScriptLock. */
function upsertMainRecord_(sheet, keyColumn, keyValue, record) {
  if (!sheet || sheet.getLastColumn() < 1) {
    throw new Error('Sheet tujuan belum memiliki header.');
  }
  if (keyValue === null || keyValue === undefined || normalizeText_(keyValue) === '') {
    throw new Error('Nilai kunci record wajib diisi.');
  }

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const keyIndex = headers.indexOf(keyColumn);
  if (keyIndex < 0) throw new Error('Kolom kunci ' + keyColumn + ' tidak ditemukan.');

  const existing = findMainRecord_(sheet, keyColumn, keyValue);
  const row = headers.map(function(header) {
    return Object.prototype.hasOwnProperty.call(record, header) ? record[header] :
      (existing ? existing[header] : '');
  });

  if (existing) {
    sheet.getRange(existing.__rowNumber, 1, 1, headers.length).setValues([row]);
  } else {
    sheet.appendRow(row);
  }
}

/**
 * Validasi keunikan ID dan kode jurusan sekaligus mendeteksi duplikasi lama.
 * Update dengan ID yang sama diizinkan selama kode tidak dipakai baris lain.
 */
function assertUniqueDepartmentIdentity_(sheet, code, departmentId) {
  if (sheet.getLastRow() < 2) return;

  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0];
  const codeIndex = headers.indexOf('kode_jurusan');
  const idIndex = headers.indexOf('jurusan_id');
  if (codeIndex < 0 || idIndex < 0) {
    throw new Error('Kolom identitas jurusan tidak ditemukan.');
  }

  let matchingIdCount = 0;
  let matchingCodeCount = 0;
  for (let i = 1; i < values.length; i++) {
    const rowId = normalizeText_(values[i][idIndex]);
    const rowCode = normalizeText_(values[i][codeIndex]).toUpperCase();

    if (rowId && rowId === departmentId) matchingIdCount++;
    if (rowCode && rowCode === code) {
      matchingCodeCount++;
      if (rowId !== departmentId) {
        throw new Error('Kode jurusan sudah digunakan oleh jurusan lain.');
      }
    }
  }

  if (matchingIdCount > 1) {
    throw new Error('ID jurusan ditemukan lebih dari satu kali. Perbaiki duplikasi secara manual.');
  }
  if (matchingCodeCount > 1) {
    throw new Error('Kode jurusan ditemukan lebih dari satu kali. Perbaiki duplikasi secara manual.');
  }
}

function countRowsByStatus_(sheet, statusColumn, expectedStatus) {
  if (sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getDisplayValues();
  const index = values[0].indexOf(statusColumn);
  if (index < 0) throw new Error('Kolom status ' + statusColumn + ' tidak ditemukan.');

  return values.slice(1).filter(function(row) {
    return String(row[index]).trim().toLowerCase() === expectedStatus;
  }).length;
}

/** Pemeriksaan baca-saja; tidak dijalankan dalam audit ini. */
function testMainDatabaseOverview_() {
  const overview = getMainDatabaseOverview_();
  Logger.log(JSON.stringify(overview, null, 2));
  return overview;
}

/** Pemeriksaan baca-saja; tidak dijalankan dalam audit ini. */
function testMainDepartments_() {
  const departments = listMainDepartments_();
  Logger.log(JSON.stringify(departments, null, 2));
  return departments;
}

/** Menyimpan profil awal Universitas Muhammadiyah Maluku. */
function initializeMainInstitutionProfile_() {
  return saveMainInstitutionProfile_({
    institutionId: MAIN_SERVICE_INSTITUTION_ID,
    name: 'Universitas Muhammadiyah Maluku',
    status: 'aktif'
  });
}

/** Menyimpan data awal Jurusan Bisnis Digital. */
function initializeMainBusinessDigitalDepartment_() {
  return saveMainDepartment_({
    departmentId: 'BISDIG',
    code: 'BISDIG',
    name: 'Bisnis Digital',
    status: 'aktif'
  });
}

/** Pemeriksaan baca-saja struktur tabel RegistrasiKelas; tidak dijalankan. */
function testMainClassRegistrations_() {
  const db = getMainDatabase_();
  const sheet = requireMainSheet_(db, 'RegistrasiKelas');
  const lastRow = sheet.getLastRow();
  const lastColumn = sheet.getLastColumn();

  if (lastColumn < 1) {
    throw new Error('Tabel RegistrasiKelas belum memiliki header.');
  }

  const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
  const result = {
    spreadsheetName: db.getName(),
    sheetName: sheet.getName(),
    headers: headers,
    recordCount: Math.max(0, lastRow - 1),
    lastRow: lastRow,
    lastColumn: lastColumn
  };

  Logger.log(JSON.stringify(result, null, 2));
  return result;
}
