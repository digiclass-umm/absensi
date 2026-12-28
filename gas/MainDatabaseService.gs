/**
 * DIGICLASS — Layanan pengelolaan Database Utama.
 *
 * Fungsi dalam file ini ditujukan untuk dijalankan oleh pengelola aplikasi
 * dari Apps Script Editor. Jangan expose fungsi mutasi sebagai endpoint publik
 * sebelum autentikasi dan AccessControl selesai dibuat.
 *
 * Jalankan:
 * - testMainDatabaseOverview_() untuk memeriksa ringkasan Database Utama.
 * - saveMainInstitutionProfile_(data) untuk menyimpan profil institusi.
 * - saveMainDepartment_(data) untuk menambah/memperbarui jurusan.
 */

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
 * Simpan profil institusi. Satu baris profil utama dipertahankan.
 * @param {{institutionId?:string,name:string,rector?:string,dean?:string,
 * address?:string,officialEmail?:string,status?:string}} data
 */
function saveMainInstitutionProfile_(data) {
  const input = data || {};
  const name = cleanMainText_(input.name, 2, 160, 'Nama institusi');
  const institutionId = cleanMainText_(
    input.institutionId || 'UMMALUKU',
    2, 80, 'ID institusi'
  );
  const email = String(input.officialEmail || '').trim().toLowerCase();

  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email resmi institusi tidak valid.');
  }

  const db = getMainDatabase_();
  const sheet = requireMainSheet_(db, 'Institusi');
  const record = {
    institusi_id: institutionId,
    nama_institusi: name,
    nama_rektor: String(input.rector || '').trim(),
    nama_dekan: String(input.dean || '').trim(),
    alamat: String(input.address || '').trim(),
    email_resmi: email,
    status: String(input.status || 'aktif').trim().toLowerCase(),
    diperbarui_pada: new Date()
  };

  upsertMainRecord_(sheet, 'institusi_id', institutionId, record);
  logEvent_('main_institution_profile_saved', { institutionId: institutionId });

  return { ok: true, institutionId: institutionId, name: name };
}

/**
 * Tambah atau perbarui jurusan berdasarkan ID internal.
 * Jurusan baru aktif hanya jika status secara eksplisit bernilai "aktif".
 * @param {{departmentId?:string,code:string,name:string,faculty?:string,
 * head?:string,status?:string}} data
 */
function saveMainDepartment_(data) {
  const input = data || {};
  const code = cleanMainText_(input.code, 2, 24, 'Kode jurusan').toUpperCase();
  if (!/^[A-Z0-9_-]+$/.test(code)) {
    throw new Error('Kode jurusan hanya boleh berisi huruf, angka, garis bawah, dan tanda hubung.');
  }

  const name = cleanMainText_(input.name, 2, 120, 'Nama jurusan');
  const departmentId = cleanMainText_(
    input.departmentId || Utilities.getUuid(),
    2, 80, 'ID jurusan'
  );
  const status = String(input.status || 'nonaktif').trim().toLowerCase();

  if (['aktif', 'nonaktif'].indexOf(status) === -1) {
    throw new Error('Status jurusan harus aktif atau nonaktif.');
  }

  const db = getMainDatabase_();
  const sheet = requireMainSheet_(db, 'Jurusan');
  assertUniqueDepartmentCode_(sheet, code, departmentId);

  const existing = findMainRecord_(sheet, 'jurusan_id', departmentId);
  const record = {
    jurusan_id: departmentId,
    kode_jurusan: code,
    nama_jurusan: name,
    fakultas: String(input.faculty || '').trim(),
    ketua_jurusan: String(input.head || '').trim(),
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

function cleanMainText_(value, minLength, maxLength, label) {
  const text = String(value || '').trim();
  if (text.length < minLength || text.length > maxLength) {
    throw new Error(label + ' harus terdiri dari ' + minLength + ' sampai ' + maxLength + ' karakter.');
  }
  return text;
}

function findMainRecord_(sheet, keyColumn, keyValue) {
  if (sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const keyIndex = headers.indexOf(keyColumn);
  if (keyIndex < 0) throw new Error('Kolom ' + keyColumn + ' tidak ditemukan.');

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][keyIndex]) === String(keyValue)) {
      const record = {};
      headers.forEach(function(header, index) { record[header] = values[i][index]; });
      record.__rowNumber = i + 1;
      return record;
    }
  }
  return null;
}

function upsertMainRecord_(sheet, keyColumn, keyValue, record) {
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

function assertUniqueDepartmentCode_(sheet, code, departmentId) {
  if (sheet.getLastRow() < 2) return;
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0];
  const codeIndex = headers.indexOf('kode_jurusan');
  const idIndex = headers.indexOf('jurusan_id');

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][codeIndex]).toUpperCase() === code &&
        String(values[i][idIndex]) !== departmentId) {
      throw new Error('Kode jurusan sudah digunakan oleh jurusan lain.');
    }
  }
}

function countRowsByStatus_(sheet, statusColumn, expectedStatus) {
  if (sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getDisplayValues();
  const index = values[0].indexOf(statusColumn);
  if (index < 0) return 0;

  return values.slice(1).filter(function(row) {
    return String(row[index]).toLowerCase() === expectedStatus;
  }).length;
}


/**
 * Pemeriksaan baca-saja untuk menampilkan ringkasan Database Utama di Execution log.
 * Jalankan fungsi ini dari Apps Script Editor saat verifikasi.
 */
function testMainDatabaseOverview_() {
  const overview = getMainDatabaseOverview_();
  Logger.log(JSON.stringify(overview, null, 2));
  return overview;
}


/**
 * Menyimpan profil awal Universitas Muhammadiyah Maluku.
 * Aman dijalankan ulang karena menggunakan institusi_id tetap (upsert).
 * Jalankan manual dari Apps Script Editor, bukan endpoint publik.
 */
/**
 * Pemeriksaan baca-saja untuk menampilkan daftar jurusan di Execution log.
 */
function testMainDepartments_() {
  const departments = listMainDepartments_();
  Logger.log(JSON.stringify(departments, null, 2));
  return departments;
}

function initializeMainInstitutionProfile_() {
  return saveMainInstitutionProfile_({
    institutionId: 'UMMALUKU',
    name: 'Universitas Muhammadiyah Maluku',
    status: 'aktif'
  });
}

/**
 * Menyimpan data awal Jurusan Bisnis Digital.
 * Menggunakan ID dan kode tetap agar aman dijalankan ulang (upsert).
 * Jalankan manual dari Apps Script Editor, bukan endpoint publik.
 */
function initializeMainBusinessDigitalDepartment_() {
  return saveMainDepartment_({
    departmentId: 'BISDIG',
    code: 'BISDIG',
    name: 'Bisnis Digital',
    status: 'aktif'
  });
}


/**
 * Pemeriksaan baca-saja struktur tabel RegistrasiKelas.
 * Menampilkan nama kolom dan jumlah data tanpa mengubah isi database.
 * Jalankan manual dari Apps Script Editor.
 */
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
