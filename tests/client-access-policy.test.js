'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyClient, normalizeClientAccess, evaluateClientAccess } = require('../lib/client-access-policy');

test('classifies the browser families visible in the reference panel', () => {
  const cases = [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36', 'chrome'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', 'safari'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0', 'firefox'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0', 'edge'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36 OPR/106.0.0.0', 'opera'],
    ['Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36; wv)', 'androidWebview'],
    ['Mozilla/5.0 (Windows NT 6.1; Trident/7.0; rv:11.0) like Gecko', 'internetExplorer'],
    ['Mozilla/5.0 (Linux; Android 13; SAMSUNG SM-S918B) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 SamsungBrowser/23.0', 'samsungInternet']
  ];
  for (const [ua, expected] of cases) assert.equal(classifyClient(ua).browser, expected, ua);
});

test('classifies operating systems without treating Android as Linux or Windows Phone as Windows', () => {
  const cases = [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows'],
    ['Mozilla/5.0 (Linux; Android 13; Pixel 7)', 'android'],
    ['Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1; Microsoft; Lumia)', 'windowsPhone'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'linux'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 'ios'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0)', 'mac']
  ];
  for (const [ua, expected] of cases) assert.equal(classifyClient(ua).operatingSystem, expected, ua);
});

test('legacy and missing client-access settings preserve the allow-all behavior', () => {
  assert.equal(evaluateClientAccess(undefined, '').allowed, true);
  assert.equal(evaluateClientAccess({}, 'unknown-agent').allowed, true);
  assert.deepEqual(normalizeClientAccess({}).browsers.allowAll, true);
});

test('disabled allow-all checks enforce the explicit browser and operating-system selections', () => {
  const settings = {
    browsers: { allowAll: false, allowed: { chrome: true, safari: false } },
    operatingSystems: { allowAll: false, allowed: { windows: true, android: false } }
  };
  assert.equal(evaluateClientAccess(settings, 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36').allowed, true);
  assert.deepEqual(evaluateClientAccess(settings, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 13_0) Version/17.0 Safari/605.1.15'), {
    allowed: false, browser: 'safari', operatingSystem: 'mac', reason: 'browser'
  });
  assert.equal(evaluateClientAccess(settings, 'Mozilla/5.0 (Linux; Android 13) Chrome/120.0 Mobile Safari/537.36').reason, 'operatingSystem');
  assert.equal(evaluateClientAccess({ browsers: { allowAll: false, allowed: {} } }, '').allowed, false);
});
