/**
 * DIGICLASS — Pendaftaran kelas terbuka.
 *
 * Alur:
 * 1. submitClassRegistration() menyimpan permohonan pending dan mengirim kode email.
 * 2. verifyClassRegistration() memverifikasi kode, membuat Database Kelas,
 *    mencatat direktori pusat, lalu membuat Admin awal berstatus perlu_atur_pin.
 *
 * Catatan keamanan:
 * - Fungsi ini tidak menerima Spreadsheet ID atau role dari browser.
 * - Database kelas hanya dibuat setelah verifikasi email berhasil.
 * - Pendaftaran harus berasal dari jurusan aktif di Database Utama.
 * - Kredensial login dibuat pada tahap Auth, bukan melalui email pendaftaran.
 */

const REGISTRATION_CONFIG = Object.freeze({
  CODE_TTL_MINUTES: 15,
  MAX_VERIFICATION_ATTEMPTS: 5,
  RESEND_COOLDOWN_SECONDS: 60,
  MAX_EMAIL_SENDS_PER_HOUR: 3,
  PROVISIONING_RETRY_COOLDOWN_MINUTES: 15,
  PROVISIONING_RECOVERY_TTL_HOURS: 24,
  REGISTRATION_STATUS_PENDING: 'pending_verification',
  REGISTRATION_STATUS_PROVISIONING: 'provisioning',
  REGISTRATION_STATUS_RECOVERY_REQUIRED: 'recovery_required',
  REGISTRATION_STATUS_ACTIVE: 'active',
  REGISTRATION_STATUS_FAILED: 'failed'
});

const REGISTRATION_EXTRA_COLUMNS = Object.freeze([
  'nama_pendaftar',
  'kode_verifikasi_salt',
  'kode_verifikasi_hash',
  'verifikasi_kedaluwarsa',
  'percobaan_verifikasi',
  'terverifikasi_pada',
  'spreadsheet_id',
  'kode_verifikasi_versi_hash',
  'percobaan_diblokir_sampai',
  'batas_pemulihan_provisioning'
]);

/**
 * Membuat permohonan pendaftaran kelas dan mengirim kode verifikasi email.
 * Dipanggil dari UI melalui google.script.run.
 *
 * @param {{className:string, classCode:string, departmentId:string,
 *   registrantName:string, email:string}} formData
 * @return {{ok:boolean, data?:Object, message?:string}}
 */
function submitClassRegistration(formData) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    return errorResponse_('Pendaftaran sedang diproses. Silakan coba kembali.');
  }

  let registrationId = '';
  let cooldownKey = '';

  try {
    const input = validateClassRegistrationInput_(formData);
    const mainDb = getMainDatabase_();
    assertRegistrationColumns_(mainDb);

    const department = findActiveDepartment_(mainDb, input.departmentId);
    if (!department) {
      return errorResponse_('Jurusan belum terdaftar atau sedang tidak aktif. Hubungi pengelola DIGICLASS.');
    }

    const registrationSheet = mainDb.getSheetByName('RegistrasiKelas');
    const directorySheet = mainDb.getSheetByName('DirektoriDatabase');

    if (classCodeExists_(registrationSheet, directorySheet, input.classCode)) {
      return errorResponse_('Kode kelas sudah digunakan. Silakan pilih kode kelas lain.');
    }

    cooldownKey = 'DIGICLASS_REG_' + digestRegistrationValue_(input.email);
    const cache = CacheService.getScriptCache();
    const hourlyKey = 'DIGICLASS_REG_HOURLY_' + digestRegistrationValue_(input.email);
    if (cache.get(cooldownKey)) {
      return errorResponse_('Permintaan verifikasi untuk email ini baru saja dikirim. Tunggu satu menit sebelum mencoba lagi.');
    }
    const hourlySends = Number(cache.get(hourlyKey) || 0);
    if (hourlySends >= REGISTRATION_CONFIG.MAX_EMAIL_SENDS_PER_HOUR) {
      return errorResponse_('Batas pengiriman kode untuk email ini telah tercapai. Coba kembali setelah satu jam.');
    }

    registrationId = Utilities.getUuid();
    const verificationCode = createRegistrationVerificationCode_();
    const verificationSalt = Utilities.getUuid();
    const verificationHash = hashRegistrationCode_(verificationCode, verificationSalt, 2);
    const now = new Date();
    const expiresAt = new Date(now.getTime() +
      REGISTRATION_CONFIG.CODE_TTL_MINUTES * 60 * 1000);

    const row = {
      registrasi_id: registrationId,
      class_id: '',
      nama_kelas: input.className,
      kode_kelas: input.classCode,
      jurusan_id: input.departmentId,
      pendaftar_user_id: '',
      email_pendaftar: input.email,
      status: REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING,
      tahap_provisioning: 'menunggu_verifikasi_email',
      dibuat_pada: now,
      diperbarui_pada: now,
      nama_pendaftar: input.registrantName,
      kode_verifikasi_salt: verificationSalt,
      kode_verifikasi_hash: verificationHash,
      verifikasi_kedaluwarsa: expiresAt,
      percobaan_verifikasi: 0,
      terverifikasi_pada: '',
      spreadsheet_id: '',
      kode_verifikasi_versi_hash: 2,
      percobaan_diblokir_sampai: ''
    };

    appendObjectRow_(registrationSheet, row);

    try {
      sendClassRegistrationVerificationEmail_(input, verificationCode);
      cache.put(cooldownKey, '1', REGISTRATION_CONFIG.RESEND_COOLDOWN_SECONDS);
      cache.put(hourlyKey, String(hourlySends + 1), 3600);
    } catch (mailError) {
      updateRegistrationRow_(registrationSheet, registrationId, {
        status: REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED,
        tahap_provisioning: 'gagal_mengirim_email',
        diperbarui_pada: new Date()
      });
      cache.remove(cooldownKey);
      logEvent_('class_registration_email_failed', {
        registrationId: registrationId,
        message: mailError && mailError.message ? mailError.message : 'unknown'
      });
      return errorResponse_('Email verifikasi belum dapat dikirim. Periksa konfigurasi izin pengiriman email dan coba kembali.');
    }

    logEvent_('class_registration_submitted', {
      registrationId: registrationId,
      classCode: input.classCode,
      departmentId: input.departmentId
    });

    return successResponse_({
      registrationId: registrationId,
      email: maskRegistrationEmail_(input.email),
      expiresInMinutes: REGISTRATION_CONFIG.CODE_TTL_MINUTES
    });
  } catch (error) {
    logEvent_('class_registration_submit_error', {
      registrationId: registrationId,
      message: error && error.message ? error.message : 'unknown'
    });
    return errorResponse_(error && error.publicMessage
      ? error.publicMessage
      : 'Pendaftaran belum dapat diproses. Periksa data dan coba kembali.');
  } finally {
    lock.releaseLock();
  }
}

/**
 * Memverifikasi kode email dan melakukan provisioning database kelas.
 * Fungsi ini satu-satunya jalur pendaftaran yang membuat Database Kelas.
 *
 * @param {{registrationId:string, verificationCode:string}} verificationData
 * @return {{ok:boolean, data?:Object, message?:string}}
 */
function verifyClassRegistration(verificationData) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return errorResponse_('Proses verifikasi lain sedang berjalan. Silakan coba kembali.');
  let registrationId = '';
  try {
    registrationId = normalizeText_(verificationData && verificationData.registrationId || '');
    const code = normalizeText_(verificationData && verificationData.verificationCode || '');
    if (!/^[A-Za-z0-9-]{20,80}$/.test(registrationId)) return errorResponse_('Permohonan pendaftaran tidak valid.');

    const mainDb = getMainDatabase_();
    assertRegistrationColumns_(mainDb);
    const registrationSheet = mainDb.getSheetByName('RegistrasiKelas');
    const registration = findRegistrationById_(registrationSheet, registrationId);
    if (!registration) return errorResponse_('Permohonan pendaftaran tidak ditemukan.');

    if (registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_ACTIVE) {
      return successResponse_({ status: 'active', classCode: registration.kode_kelas,
        message: 'Pendaftaran kelas ini sudah berhasil diverifikasi.' });
    }
    if (registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_RECOVERY_REQUIRED) {
      return errorResponse_('Pemulihan registrasi memerlukan pemeriksaan manual oleh pengelola DIGICLASS.');
    }
    const allowedStatuses = [REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING, REGISTRATION_CONFIG.REGISTRATION_STATUS_PROVISIONING];
    if (allowedStatuses.indexOf(String(registration.status)) === -1) {
      return errorResponse_('Permohonan ini tidak dapat diverifikasi. Silakan hubungi pengelola DIGICLASS.');
    }
    if (!/^\d{6}$/.test(code)) return errorResponse_('Masukkan kode verifikasi enam digit.');

    if (registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING) {
      const expiry = registration.verifikasi_kedaluwarsa instanceof Date
        ? registration.verifikasi_kedaluwarsa : new Date(registration.verifikasi_kedaluwarsa);
      if (!registration.verifikasi_kedaluwarsa || isNaN(expiry.getTime()) || expiry.getTime() < Date.now()) {
        updateRegistrationRow_(registrationSheet, registrationId, {
          status: REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED,
          tahap_provisioning: 'kode_verifikasi_kedaluwarsa', diperbarui_pada: new Date()
        });
        return errorResponse_('Kode verifikasi sudah kedaluwarsa. Silakan ajukan pendaftaran baru.');
      }
    } else {
      const deadline = registration.batas_pemulihan_provisioning instanceof Date
        ? registration.batas_pemulihan_provisioning : new Date(registration.batas_pemulihan_provisioning);
      if (!registration.batas_pemulihan_provisioning || isNaN(deadline.getTime()) || deadline.getTime() < Date.now()) {
        updateRegistrationRow_(registrationSheet, registrationId, {
          status: REGISTRATION_CONFIG.REGISTRATION_STATUS_RECOVERY_REQUIRED,
          tahap_provisioning: 'batas_pemulihan_terlewati_atau_tidak_tersedia', diperbarui_pada: new Date()
        });
        return errorResponse_('Batas pemulihan provisioning telah berakhir atau belum tersedia. Diperlukan pemeriksaan manual.');
      }
    }

    let attempts = Number(registration.percobaan_verifikasi || 0);
    if (attempts >= REGISTRATION_CONFIG.MAX_VERIFICATION_ATTEMPTS) {
      const blockedUntil = registration.percobaan_diblokir_sampai ? new Date(registration.percobaan_diblokir_sampai) : null;
      if (blockedUntil && !isNaN(blockedUntil.getTime()) && blockedUntil.getTime() > Date.now()) {
        return errorResponse_('Percobaan verifikasi sementara dibatasi. Silakan coba kembali setelah jeda keamanan berakhir.');
      }
      if (registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING) {
        updateRegistrationRow_(registrationSheet, registrationId, {
          status: REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED,
          tahap_provisioning: 'batas_percobaan_verifikasi', diperbarui_pada: new Date()
        });
        return errorResponse_('Batas lima percobaan kode verifikasi telah tercapai. Ajukan pendaftaran baru.');
      }
      attempts = 0;
      updateRegistrationRow_(registrationSheet, registrationId, {
        percobaan_verifikasi: 0, percobaan_diblokir_sampai: '', diperbarui_pada: new Date()
      });
    }

    const hashVersion = Number(registration.kode_verifikasi_versi_hash || 1);
    const expectedHash = String(registration.kode_verifikasi_hash || '');
    const actualHash = hashRegistrationCode_(code, registration.kode_verifikasi_salt, hashVersion);
    if (!expectedHash || !constantTimeStringEquals_(expectedHash, actualHash)) {
      const nextAttempts = attempts + 1;
      const isPending = registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING;
      const blockUntil = !isPending && nextAttempts >= REGISTRATION_CONFIG.MAX_VERIFICATION_ATTEMPTS
        ? new Date(Date.now() + REGISTRATION_CONFIG.PROVISIONING_RETRY_COOLDOWN_MINUTES * 60 * 1000)
        : registration.percobaan_diblokir_sampai;
      updateRegistrationRow_(registrationSheet, registrationId, {
        percobaan_verifikasi: nextAttempts,
        status: isPending && nextAttempts >= REGISTRATION_CONFIG.MAX_VERIFICATION_ATTEMPTS
          ? REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED : registration.status,
        tahap_provisioning: isPending && nextAttempts >= REGISTRATION_CONFIG.MAX_VERIFICATION_ATTEMPTS
          ? 'batas_percobaan_verifikasi' : registration.tahap_provisioning,
        percobaan_diblokir_sampai: blockUntil, diperbarui_pada: new Date()
      });
      if (nextAttempts >= REGISTRATION_CONFIG.MAX_VERIFICATION_ATTEMPTS) {
        return errorResponse_(isPending
          ? 'Batas lima percobaan kode verifikasi telah tercapai. Ajukan pendaftaran baru.'
          : 'Batas lima percobaan pemulihan tercapai. Silakan coba kembali setelah 15 menit.');
      }
      return errorResponse_('Kode verifikasi tidak sesuai.');
    }

    if (hashVersion < 2) {
      updateRegistrationRow_(registrationSheet, registrationId, {
        kode_verifikasi_hash: hashRegistrationCode_(code, registration.kode_verifikasi_salt, 2),
        kode_verifikasi_versi_hash: 2, diperbarui_pada: new Date()
      });
    }

    let classId = String(registration.class_id || '').trim();
    if (registration.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING) {
      const department = findActiveDepartment_(mainDb, String(registration.jurusan_id || '').trim());
      if (!department) return errorResponse_('Jurusan tidak aktif atau tidak ditemukan. Registrasi belum dapat diproses.');
      if (!classId) classId = Utilities.getUuid();
      const deadline = new Date(Date.now() + REGISTRATION_CONFIG.PROVISIONING_RECOVERY_TTL_HOURS * 60 * 60 * 1000);
      updateRegistrationRow_(registrationSheet, registrationId, {
        class_id: classId, status: REGISTRATION_CONFIG.REGISTRATION_STATUS_PROVISIONING,
        tahap_provisioning: 'membuat_database_kelas', terverifikasi_pada: new Date(),
        batas_pemulihan_provisioning: deadline, diperbarui_pada: new Date()
      });
    } else if (!/^[A-Za-z0-9-]{20,80}$/.test(classId)) {
      throw new Error('Permohonan berstatus provisioning tetapi class_id tidak valid. Perlu pemeriksaan manual.');
    }

    const departmentBeforeProvisioning = findActiveDepartment_(mainDb, String(registration.jurusan_id || '').trim());
    if (!departmentBeforeProvisioning) {
      updateRegistrationRow_(registrationSheet, registrationId, {
        status: REGISTRATION_CONFIG.REGISTRATION_STATUS_RECOVERY_REQUIRED,
        tahap_provisioning: 'jurusan_tidak_aktif_saat_provisioning', diperbarui_pada: new Date()
      });
      return errorResponse_('Jurusan tidak lagi aktif. Provisioning dihentikan dan memerlukan pemeriksaan pengelola.');
    }

    const classInfo = { classId: classId, classCode: String(registration.kode_kelas),
      className: String(registration.nama_kelas), departmentId: String(registration.jurusan_id) };
    const database = createClassDatabase_(classInfo);
    updateRegistrationRow_(registrationSheet, registrationId, {
      spreadsheet_id: database.spreadsheetId, tahap_provisioning: 'menyiapkan_admin_awal', diperbarui_pada: new Date()
    });

    const userId = createGlobalUserIfMissing_(mainDb, String(registration.nama_pendaftar), String(registration.email_pendaftar));
    createInitialClassAdmin_(database.spreadsheetId, {
      userId: userId, name: String(registration.nama_pendaftar), email: String(registration.email_pendaftar)
    });

    upsertClassDirectoryEntry_(mainDb.getSheetByName('DirektoriDatabase'), {
      class_id: classId, kode_kelas: classInfo.classCode, nama_kelas: classInfo.className,
      jurusan_id: classInfo.departmentId, spreadsheet_id: database.spreadsheetId,
      schema_version: database.schemaVersion, status: 'provisioning',
      dibuat_pada: new Date(), diperbarui_pada: new Date()
    });

    setClassDatabaseStatus_(database.spreadsheetId, 'active');
    upsertClassDirectoryEntry_(mainDb.getSheetByName('DirektoriDatabase'), {
      class_id: classId, kode_kelas: classInfo.classCode, nama_kelas: classInfo.className,
      jurusan_id: classInfo.departmentId, spreadsheet_id: database.spreadsheetId,
      schema_version: database.schemaVersion, status: 'active',
      dibuat_pada: new Date(), diperbarui_pada: new Date()
    });

    updateRegistrationRow_(registrationSheet, registrationId, {
      pendaftar_user_id: userId, status: REGISTRATION_CONFIG.REGISTRATION_STATUS_ACTIVE,
      tahap_provisioning: 'selesai', kode_verifikasi_salt: '', kode_verifikasi_hash: '',
      verifikasi_kedaluwarsa: '', batas_pemulihan_provisioning: '', diperbarui_pada: new Date()
    });
    logEvent_('class_registration_activated', {
      registrationId: registrationId, classId: classId, classCode: classInfo.classCode,
      spreadsheetId: database.spreadsheetId
    });
    return successResponse_({
      status: 'active', classCode: classInfo.classCode, className: classInfo.className,
      message: 'Email berhasil diverifikasi dan database kelas telah dibuat. Admin awal perlu mengatur PIN sebelum login.'
    });
  } catch (error) {
    logEvent_('class_registration_verification_error', {
      registrationId: registrationId, message: error && error.message ? error.message : 'unknown'
    });
    try {
      if (registrationId) {
        const db = getMainDatabase_();
        const sheet = db.getSheetByName('RegistrasiKelas');
        const row = findRegistrationById_(sheet, registrationId);
        if (row && row.status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING) {
          updateRegistrationRow_(sheet, registrationId, {
            status: REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED,
            tahap_provisioning: 'gagal', diperbarui_pada: new Date()
          });
        }
      }
    } catch (ignored) {
      logEvent_('class_registration_recovery_marker_failed', { registrationId: registrationId });
    }
    return errorResponse_('Verifikasi diterima, tetapi persiapan kelas belum selesai. Jika status masih provisioning, proses dapat dilanjutkan dalam 24 jam. ID permohonan: ' + registrationId);
  } finally {
    lock.releaseLock();
  }
}
/** Validasi dan normalisasi formulir pendaftaran. */
function validateClassRegistrationInput_(formData) {
  if (!formData || typeof formData !== 'object') throw new Error('Data pendaftaran tidak tersedia.');
  const input = {
    className: validateRequiredText_(formData.className, 'Nama kelas', 2, 100),
    classCode: normalizeText_(formData.classCode).toUpperCase(),
    departmentId: validateRequiredText_(formData.departmentId, 'ID jurusan', 1, 80),
    registrantName: validateRequiredText_(formData.registrantName, 'Nama pendaftar', 2, 100),
    email: validateEmail_(formData.email, 'Alamat email')
  };
  if (!/^[A-Z0-9_-]{2,24}$/.test(input.classCode)) {
    throw new Error('Kode kelas hanya boleh berisi 2–24 huruf, angka, garis bawah, atau tanda hubung.');
  }
  return input;
}

/**
 * Endpoint hanya memeriksa skema; endpoint tidak boleh mengubah struktur DB.
 */
function assertRegistrationColumns_(mainDb) {
  const sheet = mainDb.getSheetByName('RegistrasiKelas');
  if (!sheet) throw new Error('Sheet RegistrasiKelas tidak ditemukan.');
  const lastColumn = sheet.getLastColumn();
  if (lastColumn < 1) throw new Error('Header RegistrasiKelas belum tersedia.');

  const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
  const seen = {};
  headers.forEach(function(header) {
    const key = String(header || '').trim();
    if (!key) return;
    if (seen[key]) throw new Error('Header RegistrasiKelas duplikat: ' + key);
    seen[key] = true;
  });
  const missing = REGISTRATION_EXTRA_COLUMNS.filter(function(column) {
    return headers.indexOf(column) === -1;
  });
  if (missing.length) {
    throw new Error('Skema RegistrasiKelas belum dimigrasikan. Kolom yang diperlukan: ' + missing.join(', '));
  }
}

/**
 * Migrasi manual skema registrasi. Jalankan hanya setelah backup Database Utama.
 * Fungsi ini tidak dipanggil oleh endpoint pendaftaran/verifikasi.
 */
function migrateRegistrationSchema_() {
  return withScriptLock_(function() {
    const mainDb = getMainDatabase_();
    const sheet = mainDb.getSheetByName('RegistrasiKelas');
    if (!sheet) throw new Error('Sheet RegistrasiKelas tidak ditemukan.');
    const lastColumn = Math.max(sheet.getLastColumn(), 1);
    const headers = sheet.getRange(1, 1, 1, lastColumn).getDisplayValues()[0];
    const seen = {};
    headers.forEach(function(header) {
      const key = String(header || '').trim();
      if (!key) return;
      if (seen[key]) throw new Error('Header RegistrasiKelas duplikat: ' + key);
      seen[key] = true;
    });
    const missing = REGISTRATION_EXTRA_COLUMNS.filter(function(column) {
      return headers.indexOf(column) === -1;
    });
    if (missing.length) {
      sheet.getRange(1, lastColumn + 1, 1, missing.length).setValues([missing]);
      sheet.getRange(1, lastColumn + 1, 1, missing.length).setFontWeight('bold');
    }
    return { addedColumns: missing, totalRequiredColumns: REGISTRATION_EXTRA_COLUMNS.length };
  });
}

/** Mencari jurusan aktif berdasarkan ID internal, bukan nama dari browser. */
function findActiveDepartment_(mainDb, departmentId) {
  const sheet = mainDb.getSheetByName('Jurusan');
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getDisplayValues();
  const headers = values[0];
  const idIndex = headers.indexOf('jurusan_id');
  const statusIndex = headers.indexOf('status');
  const nameIndex = headers.indexOf('nama_jurusan');
  if (idIndex < 0 || statusIndex < 0) throw new Error('Struktur sheet Jurusan tidak sesuai.');

  let match = null;
  let idCount = 0;
  for (let i = 1; i < values.length; i++) {
    if (normalizeText_(values[i][idIndex]) !== departmentId) continue;
    idCount++;
    if (String(values[i][statusIndex] || '').trim().toLowerCase() !== 'aktif') {
      throw new Error('ID jurusan ditemukan tetapi statusnya tidak aktif atau tidak konsisten.');
    }
    match = {
      departmentId: departmentId,
      departmentName: nameIndex >= 0 ? normalizeText_(values[i][nameIndex]) : ''
    };
  }
  if (idCount > 1) throw new Error('ID jurusan ditemukan lebih dari satu kali. Perbaiki duplikasi sebelum registrasi.');
  return match;
}

/** Cek kode kelas terhadap permohonan yang masih berlaku dan direktori kelas. */
function classCodeExists_(registrationSheet, directorySheet, classCode) {
  if (!registrationSheet || !directorySheet) throw new Error('Sheet registrasi atau direktori tidak ditemukan.');
  const normalizedCode = normalizeText_(classCode).toUpperCase();
  const registrationRows = registrationSheet.getDataRange().getValues();
  if (registrationRows.length > 0) {
    const headers = registrationRows[0];
    const codeIndex = headers.indexOf('kode_kelas');
    const statusIndex = headers.indexOf('status');
    const expiryIndex = headers.indexOf('verifikasi_kedaluwarsa');
    if (codeIndex < 0 || statusIndex < 0) throw new Error('Kolom kode_kelas/status RegistrasiKelas tidak ditemukan.');
    for (let i = 1; i < registrationRows.length; i++) {
      const rowCode = normalizeText_(registrationRows[i][codeIndex]).toUpperCase();
      const status = normalizeText_(registrationRows[i][statusIndex]).toLowerCase();
      if (rowCode !== normalizedCode || status === REGISTRATION_CONFIG.REGISTRATION_STATUS_FAILED) continue;
      if (status === REGISTRATION_CONFIG.REGISTRATION_STATUS_PENDING && expiryIndex >= 0) {
        const rawExpiry = registrationRows[i][expiryIndex];
        const expiry = rawExpiry instanceof Date ? rawExpiry : new Date(rawExpiry);
        if (!rawExpiry || isNaN(expiry.getTime()) || expiry.getTime() < Date.now()) continue;
      }
      return true;
    }
  }

  const directoryRows = directorySheet.getDataRange().getDisplayValues();
  if (directoryRows.length > 0) {
    const headers = directoryRows[0];
    const codeIndex = headers.indexOf('kode_kelas');
    const statusIndex = headers.indexOf('status');
    if (codeIndex < 0 || statusIndex < 0) throw new Error('Kolom kode_kelas/status DirektoriDatabase tidak ditemukan.');
    for (let i = 1; i < directoryRows.length; i++) {
      const rowCode = normalizeText_(directoryRows[i][codeIndex]).toUpperCase();
      const status = normalizeText_(directoryRows[i][statusIndex]).toLowerCase();
      if (rowCode === normalizedCode && status !== 'nonaktif') return true;
    }
  }
  return false;
}

/**
 * Upsert direktori berdasarkan class_id. Aman dipanggil ulang saat provisioning
 * dilanjutkan dan menolak benturan kode kelas atau identitas database.
 */
function upsertClassDirectoryEntry_(sheet, entry) {
  if (!sheet) throw new Error('Sheet DirektoriDatabase tidak ditemukan.');

  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const required = [
    'class_id', 'kode_kelas', 'nama_kelas', 'jurusan_id',
    'spreadsheet_id', 'schema_version', 'status', 'dibuat_pada', 'diperbarui_pada'
  ];
  required.forEach(function(column) {
    if (headers.indexOf(column) < 0) {
      throw new Error('Kolom ' + column + ' tidak ditemukan pada DirektoriDatabase.');
    }
  });

  const values = sheet.getDataRange().getValues();
  const classIdIndex = headers.indexOf('class_id');
  const classCodeIndex = headers.indexOf('kode_kelas');
  const statusIndex = headers.indexOf('status');
  const immutableFields = [
    ['kode_kelas', entry.kode_kelas],
    ['nama_kelas', entry.nama_kelas],
    ['jurusan_id', entry.jurusan_id],
    ['spreadsheet_id', entry.spreadsheet_id]
  ];
  let matchedRow = 0;

  for (let i = 1; i < values.length; i++) {
    const rowClassId = String(values[i][classIdIndex] || '').trim();
    const rowClassCode = String(values[i][classCodeIndex] || '').trim().toUpperCase();
    const rowStatus = String(values[i][statusIndex] || '').toLowerCase();

    if (rowClassId === entry.class_id) {
      if (matchedRow) throw new Error('class_id ditemukan lebih dari satu kali di DirektoriDatabase.');
      matchedRow = i + 1;

      immutableFields.forEach(function(field) {
        const columnIndex = headers.indexOf(field[0]);
        const existingValue = String(values[i][columnIndex] || '').trim();
        const expectedValue = String(field[1] || '').trim();
        if (!existingValue || existingValue !== expectedValue) {
          throw new Error(
            'Identitas ' + field[0] + ' pada direktori tidak cocok dengan class_id. ' +
            'Proses provisioning dihentikan demi keamanan.'
          );
        }
      });
    } else if (rowClassCode === String(entry.kode_kelas).toUpperCase() &&
               rowStatus !== 'nonaktif') {
      throw new Error('Kode kelas sudah terhubung dengan database lain.');
    }
  }

  if (!matchedRow) {
    appendObjectRow_(sheet, entry);
    return;
  }

  const createdIndex = headers.indexOf('dibuat_pada');
  const existingCreatedAt = createdIndex >= 0 ? values[matchedRow - 1][createdIndex] : '';
  const updates = Object.assign({}, entry, {
    dibuat_pada: existingCreatedAt || entry.dibuat_pada,
    diperbarui_pada: new Date()
  });

  Object.keys(updates).forEach(function(key) {
    const columnIndex = headers.indexOf(key);
    if (columnIndex >= 0) sheet.getRange(matchedRow, columnIndex + 1).setValue(updates[key]);
  });
}

/** Mengirim kode sekali pakai ke alamat email yang didaftarkan. */
function sendClassRegistrationVerificationEmail_(input, code) {
  const subject = 'Kode Verifikasi Pendaftaran Kelas DIGICLASS';
  const body = [
    'Halo ' + input.registrantName + ',',
    '',
    'Gunakan kode berikut untuk memverifikasi alamat email dan melanjutkan pendaftaran kelas DIGICLASS:',
    '',
    code,
    '',
    'Kode berlaku selama ' + REGISTRATION_CONFIG.CODE_TTL_MINUTES + ' menit dan hanya dapat digunakan sekali.',
    'Jika Anda tidak merasa mengajukan pendaftaran, abaikan email ini.',
    '',
    'DIGICLASS'
  ].join('\n');

  MailApp.sendEmail({
    to: input.email,
    subject: subject,
    body: body,
    name: 'DIGICLASS'
  });
}

/** Kode numerik enam digit yang diturunkan dari UUID. */
function createRegistrationVerificationCode_() {
  const digits = Utilities.getUuid().replace(/[^0-9]/g, '');
  if (digits.length < 6) throw new Error('Tidak dapat membuat kode verifikasi.');
  return digits.substring(0, 6);
}

/** Hash versi 1 untuk kompatibilitas; versi 2 memakai secret server-side. */
function hashRegistrationCode_(code, salt, version) {
  if (Number(version || 1) < 2) {
    const legacyBytes = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      String(salt) + ':' + String(code),
      Utilities.Charset.UTF_8
    );
    return Utilities.base64Encode(legacyBytes);
  }

  const secret = getRegistrationHashSecret_();
  const signature = Utilities.computeHmacSha256Signature(
    String(salt) + ':' + String(code),
    secret,
    Utilities.Charset.UTF_8
  );
  return Utilities.base64Encode(signature);
}

/** Secret HMAC disimpan hanya di Script Properties, tidak di Spreadsheet. */
function getRegistrationHashSecret_() {
  const properties = PropertiesService.getScriptProperties();
  const key = 'DIGICLASS_REGISTRATION_HASH_SECRET_V2';
  let secret = properties.getProperty(key);
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
    properties.setProperty(key, secret);
  }
  return secret;
}

function digestRegistrationValue_(value) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(value).toLowerCase(),
    Utilities.Charset.UTF_8
  );
  return Utilities.base64EncodeWebSafe(bytes).replace(/[^A-Za-z0-9]/g, '');
}

/** Perbandingan string tanpa berhenti pada karakter pertama yang berbeda. */
function constantTimeStringEquals_(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Tambahkan satu objek ke sheet berdasarkan nama header. */
function appendObjectRow_(sheet, object) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  const row = headers.map(function(header) {
    return Object.prototype.hasOwnProperty.call(object, header) ? object[header] : '';
  });
  sheet.appendRow(row);
}

/** Ambil satu baris registrasi sebagai objek berdasarkan header. */
function findRegistrationById_(sheet, registrationId) {
  if (!sheet || sheet.getLastRow() < 2) return null;
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idIndex = headers.indexOf('registrasi_id');
  if (idIndex < 0) throw new Error('Kolom registrasi_id tidak ditemukan.');
  let match = null;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIndex] || '').trim() !== registrationId) continue;
    if (match) throw new Error('ID registrasi ditemukan lebih dari satu kali. Proses dihentikan demi keamanan.');
    match = {};
    headers.forEach(function(header, index) { match[header] = values[i][index]; });
    match.__rowNumber = i + 1;
  }
  return match;
}

/** Perbarui kolom tertentu pada permohonan tanpa menulis ulang seluruh baris. */
function updateRegistrationRow_(sheet, registrationId, updates) {
  if (!sheet || sheet.getLastRow() < 2) throw new Error('Permohonan pendaftaran tidak ditemukan.');
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  const idIndex = headers.indexOf('registrasi_id');
  if (idIndex < 0) throw new Error('Kolom registrasi_id tidak ditemukan.');
  let rowNumber = 0;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idIndex] || '').trim() !== registrationId) continue;
    if (rowNumber) throw new Error('ID registrasi duplikat. Pembaruan dibatalkan.');
    rowNumber = i + 1;
  }
  if (!rowNumber) throw new Error('Permohonan pendaftaran tidak ditemukan.');
  const row = values[rowNumber - 1].slice();
  Object.keys(updates).forEach(function(key) {
    const columnIndex = headers.indexOf(key);
    if (columnIndex < 0) throw new Error('Kolom ' + key + ' tidak ditemukan.');
    row[columnIndex] = updates[key];
  });
  sheet.getRange(rowNumber, 1, 1, headers.length).setValues([row]);
}

/** Membuat atau mengambil identitas pengguna global berdasarkan email. */
function createGlobalUserIfMissing_(mainDb, name, email) {
  const sheet = mainDb.getSheetByName('PenggunaUtama');
  if (!sheet) throw new Error('Sheet PenggunaUtama tidak ditemukan.');

  const values = sheet.getDataRange().getValues();
  const headers = values[0] || [];
  const emailIndex = headers.indexOf('email');
  const userIdIndex = headers.indexOf('user_id');
  const statusIndex = headers.indexOf('status');
  const verifiedIndex = headers.indexOf('email_terverifikasi');
  if (emailIndex < 0 || userIdIndex < 0 || statusIndex < 0) {
    throw new Error('Struktur sheet PenggunaUtama tidak sesuai.');
  }

  let matchedRow = 0;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][emailIndex]).trim().toLowerCase() === email.toLowerCase()) {
      if (matchedRow) throw new Error('Email ditemukan lebih dari satu kali di PenggunaUtama.');
      matchedRow = i + 1;

      const existingStatus = String(values[i][statusIndex] || '').trim().toLowerCase();
      // Hanya akun global yang secara eksplisit berstatus aktif yang dapat
      // dipakai kembali. Status kosong/tidak dikenal ditolak secara default.
      if (existingStatus !== 'aktif') {
        throw new Error('Akun email ini tidak berstatus aktif dan tidak diizinkan mendaftar. Hubungi pengelola DIGICLASS.');
      }
    }
  }

  if (matchedRow) {
    const rowValues = sheet.getRange(matchedRow, 1, 1, headers.length).getValues()[0];
    const existingUserId = String(rowValues[userIdIndex] || '').trim();
    if (!existingUserId) throw new Error('Akun global memiliki user_id kosong.');

    // Kode email yang benar membuktikan kepemilikan alamat email ini.
    if (verifiedIndex >= 0 && rowValues[verifiedIndex] !== true) {
      sheet.getRange(matchedRow, verifiedIndex + 1).setValue(true);
    }
    const updatedIndex = headers.indexOf('diperbarui_pada');
    if (updatedIndex >= 0) sheet.getRange(matchedRow, updatedIndex + 1).setValue(new Date());
    return existingUserId;
  }

  const userId = Utilities.getUuid();
  appendObjectRow_(sheet, {
    user_id: userId,
    nama: name,
    email: email,
    email_terverifikasi: true,
    status: 'aktif',
    dibuat_pada: new Date(),
    diperbarui_pada: new Date()
  });
  return userId;
}

/** Buat keanggotaan Admin awal dengan status belum dapat login sampai PIN diatur. */
function createInitialClassAdmin_(spreadsheetId, admin) {
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const sheet = spreadsheet.getSheetByName('Pengguna');
  if (!sheet) throw new Error('Sheet Pengguna tidak ditemukan pada database kelas.');

  const values = sheet.getDataRange().getValues();
  const headers = values[0] || [];
  const required = ['user_id', 'nama', 'email', 'peran', 'status'];
  required.forEach(function(column) {
    if (headers.indexOf(column) < 0) {
      throw new Error('Kolom ' + column + ' tidak ditemukan pada sheet Pengguna.');
    }
  });

  const userIdIndex = headers.indexOf('user_id');
  const emailIndex = headers.indexOf('email');
  const roleIndex = headers.indexOf('peran');
  let matchedRow = 0;

  for (let i = 1; i < values.length; i++) {
    const existingUserId = String(values[i][userIdIndex] || '').trim();
    const existingEmail = String(values[i][emailIndex] || '').trim().toLowerCase();
    const sameUser = existingUserId === admin.userId;
    const sameEmail = existingEmail === admin.email.toLowerCase();

    if (!sameUser && !sameEmail) continue;
    if (!sameUser || !sameEmail ||
        String(values[i][roleIndex]).toLowerCase() !== 'admin') {
      throw new Error('User ID atau email Admin awal sudah terhubung dengan keanggotaan yang berbeda.');
    }
    if (matchedRow) throw new Error('Keanggotaan Admin awal ditemukan lebih dari satu kali.');
    matchedRow = i + 1;
  }

  if (matchedRow) {
    // Sudah dibuat pada eksekusi sebelumnya: jangan menimpa PIN atau status.
    return;
  }

  appendObjectRow_(sheet, {
    user_id: admin.userId,
    nama: admin.name,
    email: admin.email,
    nomor_induk: '',
    peran: 'admin',
    status: 'perlu_atur_pin',
    pin_salt: '',
    pin_hash: '',
    wajib_ganti_pin: true,
    dibuat_pada: new Date(),
    diperbarui_pada: new Date()
  });
}

/** Ubah status MasterRegistry setelah seluruh langkah provisioning berhasil. */
function setClassDatabaseStatus_(spreadsheetId, status) {
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  const sheet = spreadsheet.getSheetByName('MasterRegistry');
  if (!sheet || sheet.getLastRow() < 2) throw new Error('MasterRegistry belum tersedia.');

  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues();
  for (let i = 0; i < values.length; i++) {
    if (values[i][0] === 'status') {
      sheet.getRange(i + 2, 2).setValue(status);
      return;
    }
  }
  throw new Error('Status database kelas tidak ditemukan.');
}

/** Samarkan email pada respons UI. */
function maskRegistrationEmail_(email) {
  const parts = String(email).split('@');
  if (parts.length !== 2) return 'alamat email terdaftar';
  const local = parts[0];
  const visible = local.length <= 2 ? local.charAt(0) : local.substring(0, 2);
  return visible + '***@' + parts[1];
}
