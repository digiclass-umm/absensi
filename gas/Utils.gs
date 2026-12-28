/**
 * Shared utilities. Keep these functions small and side-effect aware.
 */

/**
 * Creates a consistent success response for future google.script.run APIs.
 * @param {*} data
 * @return {{ok: boolean, data: *}}
 */
function successResponse_(data) {
  return {
    ok: true,
    data: data === undefined ? null : data
  };
}

/**
 * Creates a consistent error response without exposing internal details.
 * Log the original error on the server before returning this response.
 * @param {string} publicMessage
 * @return {{ok: boolean, message: string}}
 */
function errorResponse_(publicMessage) {
  return {
    ok: false,
    message: publicMessage || 'Terjadi kesalahan. Silakan coba kembali.'
  };
}

/**
 * Writes diagnostic information to the Apps Script execution log.
 * Do not pass PINs, passwords, tokens, or other secrets.
 * @param {string} eventName
 * @param {*} details
 */
function logEvent_(eventName, details) {
  console.log(JSON.stringify({
    event: String(eventName || 'unknown'),
    details: details === undefined ? null : details,
    timestamp: new Date().toISOString()
  }));
}
