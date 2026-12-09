'use strict';

const BROWSERS = Object.freeze({
  chrome: 'Chrome',
  safari: 'Safari',
  internetExplorer: 'Internet Explorer',
  androidWebview: 'Android webview',
  firefox: 'Firefox',
  opera: 'Opera',
  edge: 'Edge',
  samsungInternet: 'Samsung Internet'
});
const OPERATING_SYSTEMS = Object.freeze({
  windows: 'Windows',
  android: 'Android',
  windowsPhone: 'Windows Phone',
  linux: 'Linux',
  ios: 'iOS',
  mac: 'Mac'
});

function normalizeAllowlist(source, catalog) {
  const input = source && typeof source === 'object' && !Array.isArray(source) ? source : {};
  const allowedInput = input.allowed && typeof input.allowed === 'object' && !Array.isArray(input.allowed) ? input.allowed : {};
  const allowed = {};
  for (const key of Object.keys(catalog)) allowed[key] = Object.prototype.hasOwnProperty.call(allowedInput, key) ? allowedInput[key] === true : input.allowAll !== false;
  return { allowAll: input.allowAll !== false, allowed };
}

function normalizeClientAccess(value) {
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return {
    browsers: normalizeAllowlist(input.browsers, BROWSERS),
    operatingSystems: normalizeAllowlist(input.operatingSystems, OPERATING_SYSTEMS)
  };
}

function classifyClient(userAgent) {
  const ua = String(userAgent || '');
  let browser = 'unknown';
  if (/SamsungBrowser\//i.test(ua)) browser = 'samsungInternet';
  else if (/\b(?:Edg|EdgA|EdgiOS)\//i.test(ua)) browser = 'edge';
  else if (/\b(?:OPR|Opera)\//i.test(ua)) browser = 'opera';
  else if (/\b(?:Firefox|FxiOS)\//i.test(ua)) browser = 'firefox';
  else if (/\b(?:MSIE\s|Trident\/)/i.test(ua)) browser = 'internetExplorer';
  else if (/Android/i.test(ua) && /;\s*wv\)|\bVersion\/\d+(?:\.\d+)*\s+Chrome\//i.test(ua)) browser = 'androidWebview';
  else if (/\b(?:Chrome|CriOS)\//i.test(ua)) browser = 'chrome';
  else if (/\bSafari\//i.test(ua)) browser = 'safari';

  let operatingSystem = 'unknown';
  if (/Windows Phone|Windows Mobile/i.test(ua)) operatingSystem = 'windowsPhone';
  else if (/Android/i.test(ua)) operatingSystem = 'android';
  else if (/iPhone|iPad|iPod/i.test(ua)) operatingSystem = 'ios';
  else if (/Windows NT|Windows 1[01]|Win64|Win32/i.test(ua)) operatingSystem = 'windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) operatingSystem = 'mac';
  else if (/Linux|X11/i.test(ua)) operatingSystem = 'linux';

  return { browser, operatingSystem };
}

function evaluateClientAccess(settings, userAgent) {
  const access = normalizeClientAccess(settings);
  const client = classifyClient(userAgent);
  const browserAllowed = access.browsers.allowAll || access.browsers.allowed[client.browser] === true;
  const operatingSystemAllowed = access.operatingSystems.allowAll || access.operatingSystems.allowed[client.operatingSystem] === true;
  return {
    allowed: browserAllowed && operatingSystemAllowed,
    browser: client.browser,
    operatingSystem: client.operatingSystem,
    reason: !browserAllowed ? 'browser' : (!operatingSystemAllowed ? 'operatingSystem' : '')
  };
}

module.exports = { BROWSERS, OPERATING_SYSTEMS, normalizeClientAccess, classifyClient, evaluateClientAccess };
