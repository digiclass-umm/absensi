/**
 * DIGICLASS Mobile — application entry point.
 * Keep routing and page delivery here; business logic belongs in service files.
 */

function doGet() {
  const config = getAppConfig_();
  const template = HtmlService.createTemplateFromFile('Index');

  template.appName = config.appName;

  return template.evaluate()
    .setTitle(config.appName)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/**
 * Includes an HTML partial in an Apps Script HTML template.
 * @param {string} filename HTML file name without extension.
 * @return {string}
 */
function include_(filename) {
  if (typeof filename !== 'string' || !/^[A-Za-z0-9_-]+$/.test(filename)) {
    throw new Error('Nama file HTML tidak valid.');
  }

  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}
