/**
 * Central application configuration.
 *
 * Configure APP_NAME and other non-secret settings in Apps Script
 * Project Settings > Script properties. Never commit credentials here.
 */

const APP_CONFIG_KEYS = Object.freeze({
  APP_NAME: 'APP_NAME'
});

function getAppConfig_() {
  const properties = PropertiesService.getScriptProperties();

  return Object.freeze({
    appName: properties.getProperty(APP_CONFIG_KEYS.APP_NAME) || 'Absensi Digital'
  });
}
