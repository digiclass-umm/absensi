/**
 * Shared utilities for DIGICLASS.
 * Keep these helpers backward-compatible and side-effect aware.
 */

const UTILS_CONFIG = Object.freeze({
  DEFAULT_ERROR_MESSAGE: 'Terjadi kesalahan. Silakan coba kembali.',
  DEFAULT_LOCK_TIMEOUT_MS: 30000,
  AUDIT_LOG_SHEET: 'LogUtama',
  AUDIT_REQUIRED_HEADERS: [
    'log_id', 'aktor_user_id', 'aksi', 'entitas',
    'entitas_id', 'waktu', 'detail_json'
  ],
  AUDIT_OPTIONAL_HEADERS: ['correlation_id'],
  MAX_LOG_DETAIL_LENGTH: 10000,
  MAX_LOG_STRING_LENGTH: 2000,
  MAX_LOG_DEPTH: 8
});

/**
 * Creates a consistent success response for google.script.run APIs.
 * @param {*} data
 * @return {{ok:boolean,data:*}}
 */
function successResponse_(data) {
  return {
    ok: true,
    data: data === undefined ? null : data
  };
}

/**
 * Creates a public error response. Internal details must be logged separately.
 * @param {string} publicMessage
 * @return {{ok:boolean,message:string}}
 */
function errorResponse_(publicMessage) {
  return {
    ok: false,
    message: publicMessage || UTILS_CONFIG.DEFAULT_ERROR_MESSAGE
  };
}

/** Normalizes user-entered text without silently changing internal identifiers. */
function normalizeText_(value) {
  return String(value === null || value === undefined ? '' : value)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Validates required text and returns its normalized value.
 * @param {*} value
 * @param {string} fieldName
 * @param {number} minLength
 * @param {number} maxLength
 */
function validateRequiredText_(value, fieldName, minLength, maxLength) {
  const text = normalizeText_(value);
  const min = Number.isFinite(Number(minLength)) ? Number(minLength) : 1;
  const max = Number.isFinite(Number(maxLength)) ? Number(maxLength) : 2000;
  if (text.length < min || text.length > max) {
    throw new Error(String(fieldName || 'Data') + ' harus berisi ' + min + ' sampai ' + max + ' karakter.');
  }
  return text;
}

/** Validates and normalizes an email address. */
function validateEmail_(value, fieldName) {
  const email = normalizeText_(value).toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(String(fieldName || 'Email') + ' tidak valid.');
  }
  return email;
}

/** Validates a value against an explicit allow-list. */
function validateEnum_(value, allowedValues, fieldName) {
  const candidate = normalizeText_(value);
  const allowed = Array.isArray(allowedValues) ? allowedValues.map(String) : [];
  if (allowed.indexOf(candidate) === -1) {
    throw new Error(String(fieldName || 'Pilihan') + ' tidak valid.');
  }
  return candidate;
}

/**
 * Runs a callback under the script lock. If the current execution already owns
 * that lock, it reuses it and does not release a lock owned by the caller.
 */
function withScriptLock_(callback, timeoutMs) {
  if (typeof callback !== 'function') {
    throw new Error('Callback lock tidak valid.');
  }

  const lock = LockService.getScriptLock();
  const alreadyHeld = lock.hasLock();
  let acquiredHere = false;

  if (!alreadyHeld) {
    const timeout = Number(timeoutMs);
    const waitMs = Number.isFinite(timeout) && timeout > 0
      ? Math.min(timeout, 300000)
      : UTILS_CONFIG.DEFAULT_LOCK_TIMEOUT_MS;
    if (!lock.tryLock(waitMs)) {
      throw new Error('Layanan sedang sibuk. Silakan coba kembali.');
    }
    acquiredHere = true;
  }

  try {
    return callback();
  } finally {
    if (acquiredHere && lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

/** Creates a non-secret identifier for correlating related server events. */
function createCorrelationId_() {
  return Utilities.getUuid();
}

/** Identifies object keys whose values must never be written to logs. */
function isSensitiveLogKey_(key) {
  const normalized = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized === 'classcode' || normalized === 'kodekelas') return false;
  return /(password|passwd|pin|token|secret|credential|verificationcode|kodeverifikasi|verificationhash|hash|salt|authorization|authheader|cookie|privatekey|apikey|accesskey|email|manageremail)/i.test(normalized);
}

/** Masks common secrets and personal email addresses in free-form strings. */
function sanitizeLogString_(value) {
  let text = String(value === null || value === undefined ? '' : value);
  text = text
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]')
    .replace(/\b(password|passwd|pin|token|secret|api[_-]?key|verification[_-]?code|kode[_-]?verifikasi)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  if (text.length > UTILS_CONFIG.MAX_LOG_STRING_LENGTH) {
    text = text.slice(0, UTILS_CONFIG.MAX_LOG_STRING_LENGTH) + '…[TRUNCATED]';
  }
  return text;
}

/** Recursively sanitizes values before they are serialized to an audit log. */
function sanitizeLogDetails_(value, depth) {
  const level = Number(depth) || 0;
  if (level > UTILS_CONFIG.MAX_LOG_DEPTH) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) return '[REDACTED_ERROR_DETAIL]';
  if (typeof value === 'string') return sanitizeLogString_(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 100).map(function(item) {
      return sanitizeLogDetails_(item, level + 1);
    });
  }
  if (typeof value === 'object') {
    const output = {};
    Object.keys(value).slice(0, 100).forEach(function(key) {
      if (isSensitiveLogKey_(key)) {
        output[key] = '[REDACTED]';
      } else if (/^(message|error|stack|stacktrace)$/i.test(key)) {
        output[key] = '[REDACTED_ERROR_DETAIL]';
      } else {
        output[key] = sanitizeLogDetails_(value[key], level + 1);
      }
    });
    return output;
  }
  return sanitizeLogString_(value);
}

/** Serializes sanitized details, embedding correlation ID on legacy 7-column logs. */
function serializeAuditDetails_(details, correlationId, hasCorrelationColumn) {
  const safe = sanitizeLogDetails_(details);
  const payload = safe && typeof safe === 'object' && !Array.isArray(safe)
    ? safe
    : { value: safe };
  if (correlationId && !hasCorrelationColumn) {
    payload.correlation_id = correlationId;
  }
  let serialized = JSON.stringify(payload);
  if (serialized.length > UTILS_CONFIG.MAX_LOG_DETAIL_LENGTH) {
    serialized = JSON.stringify({
      truncated: true,
      preview: serialized.slice(0, UTILS_CONFIG.MAX_LOG_DETAIL_LENGTH - 100),
      correlation_id: correlationId || null
    });
  }
  return serialized;
}

/**
 * Appends an audit event to the existing LogUtama sheet.
 * It deliberately does not create sheets or alter the database schema.
 * @return {boolean}
 */
function appendAuditLog_(eventName, details, context) {
  return withScriptLock_(function() {
    const db = getMainDatabase_();
    const sheet = db.getSheetByName(UTILS_CONFIG.AUDIT_LOG_SHEET);
    if (!sheet) throw new Error('Lembar audit LogUtama tidak ditemukan.');

    const lastColumn = sheet.getLastColumn();
    if (lastColumn < UTILS_CONFIG.AUDIT_REQUIRED_HEADERS.length) {
      throw new Error('Struktur LogUtama belum sesuai.');
    }
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(function(value) {
      return String(value || '').trim();
    });
    const positions = {};
    headers.forEach(function(header, index) {
      if (!header) return;
      if (positions[header] !== undefined) {
        throw new Error('Header LogUtama duplikat: ' + header);
      }
      positions[header] = index;
    });
    UTILS_CONFIG.AUDIT_REQUIRED_HEADERS.forEach(function(header) {
      if (positions[header] === undefined) {
        throw new Error('Header wajib LogUtama tidak ditemukan: ' + header);
      }
    });

    const meta = context || {};
    const source = details && typeof details === 'object' ? details : {};
    const correlationId = normalizeText_(meta.correlationId || source.correlationId || '') || createCorrelationId_();
    const hasCorrelationColumn = positions.correlation_id !== undefined;
    const row = new Array(headers.length).fill('');
    const record = {
      log_id: Utilities.getUuid(),
      aktor_user_id: sanitizeLogString_(normalizeText_(meta.actorUserId || source.actorUserId || source.aktor_user_id || '')),
      aksi: sanitizeLogString_(eventName || 'unknown'),
      entitas: sanitizeLogString_(meta.entity || source.entity || ''),
      entitas_id: sanitizeLogString_(meta.entityId || source.entityId || ''),
      waktu: new Date(),
      detail_json: serializeAuditDetails_(details, correlationId, hasCorrelationColumn)
    };

    Object.keys(record).forEach(function(key) {
      row[positions[key]] = record[key];
    });
    if (hasCorrelationColumn) {
      row[positions.correlation_id] = correlationId;
    }
    sheet.getRange(sheet.getLastRow() + 1, 1, 1, headers.length).setValues([row]);
    return true;
  });
}

/**
 * Backward-compatible diagnostic logger. Existing callers may continue using
 * logEvent_(eventName, details); permanent logging failures fall back to
 * sanitized execution logs and never replace the original application result.
 */
function logEvent_(eventName, details) {
  try {
    appendAuditLog_(eventName, details, null);
  } catch (error) {
    console.warn(JSON.stringify({
      event: sanitizeLogString_(eventName || 'unknown'),
      details: sanitizeLogDetails_(details),
      auditLogFailure: true,
      errorType: error && error.name ? String(error.name) : 'Error',
      timestamp: new Date().toISOString()
    }));
  }
}

/** Logs an event with explicit correlation and actor/entity metadata. */
function logEventWithContext_(eventName, details, context) {
  try {
    appendAuditLog_(eventName, details, context || {});
  } catch (error) {
    console.warn(JSON.stringify({
      event: sanitizeLogString_(eventName || 'unknown'),
      details: sanitizeLogDetails_(details),
      auditLogFailure: true,
      errorType: error && error.name ? String(error.name) : 'Error',
      timestamp: new Date().toISOString()
    }));
  }
}

/** Logs a critical event and fails closed if permanent audit logging fails. */
function logCriticalEvent_(eventName, details, context) {
  const written = appendAuditLog_(eventName, details, context || {});
  if (!written) throw new Error('Audit log kritis gagal disimpan.');
  return true;
}
