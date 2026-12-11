'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { registerSiteSettingsRoutes } = require('../lib/admin/site-settings-routes');

const DEFAULT_SITE_MODULES = {
  wall: true, privateChat: true, voiceRooms: true,
  videoCalls: true, gifts: true
};

function harness(overrides = {}) {
  const routes = new Map();
  const state = { allowed: true, revokeOnTransaction: false, saves: 0, transactions: 0, events: [], logs: [], removedFiles: [], removedUploads: [] };
  const db = {
    siteSettings: { siteName: 'ريماز', dailyMessageIntervalMinutes: 45, wallPostIntervalMinutes: 0, modules: { wall: true, privateChat: true }, logoUrl: '/uploads/logo.png', loginBannerUrl: '/uploads/banner.png', defaultAvatarUrl: '/uploads/avatar.png', defaultRoomImageUrl: '/uploads/room-default.png', metaTitle: 'عنوان قديم', metaDescription: 'وصف قديم', metaKeywords: 'كلمات قديمة' },
    adminAuditLogs: [{ id: 'old-audit' }]
  };
  const app = {
    get(path, ...handlers) { routes.set('GET ' + path, handlers); },
    put(path, ...handlers) { routes.set('PUT ' + path, handlers); },
    post(path, ...handlers) { routes.set('POST ' + path, handlers); },
    delete(path, ...handlers) { routes.set('DELETE ' + path, handlers); }
  };
  registerSiteSettingsRoutes(app, {
    requireAdmin: (_req, _res, next) => next(),
    isOwner: user => user?.owner === true,
    hasPermission: (_user, permission) => ['site_admin', 'site_identity_manage'].includes(permission) && state.allowed,
    db,
    DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction: async callback => { state.transactions++; if (state.revokeOnTransaction) state.allowed = false; return callback(); },
    crypto: { randomUUID },
    saveAsync: async () => { state.saves++; if (state.failSave) throw new Error('disk unavailable'); },
    io: { emit: (...args) => state.events.push(args) },
    uploadImage: { single: () => (_req, _res, next) => { state.uploadParses = (state.uploadParses || 0) + 1; return next(); } },
    validateUploadedContent: () => (_req, _res, next) => next(),
    removeUploadedFile: file => { if (file) state.removedFiles.push(file.filename); },
    removePublicUploadIfUnreferenced: url => state.removedUploads.push(url),
    logger: { error: (...args) => state.logs.push(args) },
    ...overrides
  });

  async function invoke(method, path, { user = {}, body = {}, params = {}, file = null } = {}) {
    const handlers = routes.get(method + ' ' + path);
    assert.ok(handlers, 'route should be registered');
    const req = { user, body, params, file };
    const result = { statusCode: 200, headers: {}, body: null };
    const res = {
      set(name, value) { result.headers[name] = value; return this; },
      status(code) { result.statusCode = code; return this; },
      json(value) { result.body = value; return this; }
    };
    async function run(index) {
      if (index >= handlers.length) return;
      let called = false;
      let nextPromise;
      const next = error => {
        if (error) throw error;
        called = true;
        nextPromise = run(index + 1);
        return nextPromise;
      };
      await handlers[index](req, res, next);
      if (called) await nextPromise;
    }
    await run(0);
    return result;
  }
  return { invoke, state, db };
}

test('public site settings retain defaults and no-store cache policy', async () => {
  const h = harness();
  const result = await h.invoke('GET', '/api/public/settings');
  assert.equal(result.statusCode, 200);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.equal(result.body.siteName, 'ريماز');
  assert.equal(result.body.allowRegistration, true);
  assert.deepEqual(result.body.likeThresholds, { profile: 100, privateChat: 2000, avatar: 10, roomMic: 5000, notice: 7000, privateMedia: 90000, roomMessage: 8, wallPost: 10, wallMedia: 500 });
  assert.deepEqual(result.body.modules, { wall: true, privateChat: true });
});

test('public settings expose only the configured site identity asset URLs and banner state', async () => {
  const h = harness();
  const result = await h.invoke('GET', '/api/public/settings');
  assert.equal(result.body.logoUrl, '/uploads/logo.png');
  assert.equal(result.body.loginBannerUrl, '/uploads/banner.png');
  assert.equal(result.body.defaultAvatarUrl, '/uploads/avatar.png');
  assert.equal(result.body.defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal(result.body.loginBannerEnabled, true);
  assert.equal(result.body.metaTitle, 'عنوان قديم');
  assert.equal(result.body.metaDescription, 'وصف قديم');
  assert.equal(result.body.metaKeywords, 'كلمات قديمة');
  assert.equal(result.body.themeColor, '#101010');
  assert.equal(result.body.contentColor, '#faf8fa');
  assert.equal(result.body.buttonColor, '#58bf61');
});

test('custom JavaScript is public to visitors only as the configured bounded script', async () => {
  const h = harness();
  h.db.siteSettings.customJavaScript = 'window.rimazCustomFlag = true;';
  const result = await h.invoke('GET', '/api/public/settings');
  assert.equal(result.body.customJavaScript, 'window.rimazCustomFlag = true;');
});

test('custom JavaScript can only be changed by the owner and is preserved by unrelated site updates', async () => {
  const h = harness();
  h.db.siteSettings.customJavaScript = 'window.originalCustomFlag = true;';
  const denied = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'manager' }, body: { siteName: 'ريماز', customJavaScript: 'window.evil = true;' }
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(h.db.siteSettings.customJavaScript, 'window.originalCustomFlag = true;');
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true }, body: { siteName: 'ريماز', customJavaScript: 'window.rimazCustomFlag = true;' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.customJavaScript, 'window.rimazCustomFlag = true;');
  assert.equal(h.state.events.at(-1)[1].customJavaScript, 'window.rimazCustomFlag = true;');
  const preserved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true }, body: { siteName: 'ريماز بعد تعديل الاسم' }
  });
  assert.equal(preserved.body.settings.customJavaScript, 'window.rimazCustomFlag = true;');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.customJavaScript, 'window.rimazCustomFlag = true;');
});

test('custom JavaScript rejects non-text and oversized scripts before persistence', async () => {
  const h = harness();
  for (const customJavaScript of [null, 123, 'x'.repeat(12001)]) {
    const result = await h.invoke('PUT', '/api/admin/site-settings', {
      user: { name: 'owner', owner: true }, body: { siteName: 'ريماز', customJavaScript }
    });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(h.state.saves, 0);
});

test('site settings reads and writes require owner or exact site_admin permission', async () => {
  const h = harness();
  assert.equal((await h.invoke('GET', '/api/admin/site-settings')).statusCode, 200);
  h.state.allowed = false;
  assert.equal((await h.invoke('GET', '/api/admin/site-settings')).statusCode, 403);
  assert.equal((await h.invoke('PUT', '/api/admin/site-settings', { body: { siteName: 'غير مسموح' } })).statusCode, 403);
  const owner = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { owner: true, name: 'owner' },
    body: { siteName: 'الموقع' }
  });
  assert.equal(owner.statusCode, 200);
});

test('site settings normalize bounded text and only known module switches', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'manager' },
    body: {
      siteName: '  موقع جديد  '.padEnd(70, 'x'),
      tagline: '  وصف  ',
      metaTitle: ' عنوان الصفحة '.padEnd(120, 'x'),
      metaDescription: ' وصف ميتا ',
      metaKeywords: ' كلمة، ثانية ',
      themeColor: '#123ABC',
      contentColor: 'red; background:url(javascript:alert(1))',
      buttonColor: '#ABCDEF',
      notice: ' تنبيه ',
      allowRegistration: false,
      allowGuests: true,
      modules: { wall: false, gifts: 'true', unknownFeature: false }
    }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.settings.siteName.length, 60);
  assert.equal(result.body.settings.tagline, 'وصف');
  assert.equal(result.body.settings.metaTitle.length, 100);
  assert.equal(result.body.settings.metaDescription, 'وصف ميتا');
  assert.equal(result.body.settings.metaKeywords, 'كلمة، ثانية');
  assert.equal(result.body.settings.dailyMessageIntervalMinutes, 45);

  assert.equal(result.body.settings.themeColor, '#123abc');
  assert.equal(result.body.settings.contentColor, '#faf8fa');
  assert.equal(result.body.settings.buttonColor, '#abcdef');
  assert.equal(result.body.settings.notice, 'تنبيه');
  assert.equal(result.body.settings.allowRegistration, false);
  assert.equal(result.body.settings.modules.wall, false);
  assert.equal(result.body.settings.modules.gifts, false);
  assert.equal(Object.hasOwn(result.body.settings.modules, 'unknownFeature'), false);
  assert.equal(h.state.saves, 1);
  assert.equal(h.state.transactions, 1);
  assert.equal(h.state.events[0][0], 'site-settings-changed');
  assert.equal(h.db.adminAuditLogs[0].actor, 'manager');
});

test('site settings and identity writes reject permissions revoked while queued', async () => {
  const h = harness();
  const originalSettings = h.db.siteSettings;
  const originalAudit = h.db.adminAuditLogs;
  h.state.revokeOnTransaction = true;
  const settings = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'manager' }, body: { siteName: 'تغيير غير مسموح' }
  });
  assert.equal(settings.statusCode, 403);
  assert.equal(h.db.siteSettings, originalSettings);
  assert.equal(h.db.adminAuditLogs, originalAudit);
  assert.deepEqual(h.state.events, []);

  h.state.allowed = true;
  const banner = await h.invoke('PUT', '/api/admin/site-assets/banner-state', {
    user: { name: 'identity-manager' }, body: { enabled: false }
  });
  assert.equal(banner.statusCode, 403);
  assert.equal(h.db.siteSettings, originalSettings);

  h.state.allowed = true;
  const upload = await h.invoke('POST', '/api/admin/site-assets/:asset', {
    user: { name: 'identity-manager' }, params: { asset: 'logo' },
    file: { filename: 'revoked-logo.png', mimetype: 'image/png' }
  });
  assert.equal(upload.statusCode, 403);
  assert.deepEqual(h.state.removedFiles, ['revoked-logo.png']);
  assert.equal(h.db.siteSettings, originalSettings);

  h.state.allowed = true;
  const deletion = await h.invoke('DELETE', '/api/admin/site-assets/:asset', {
    user: { name: 'identity-manager' }, params: { asset: 'logo' }
  });
  assert.equal(deletion.statusCode, 403);
  assert.equal(h.db.siteSettings, originalSettings);
  assert.deepEqual(h.state.events, []);
});

test('radio station URL is validated, persisted and exposed to chat clients', async () => {
  const h = harness();
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true },
    body: { siteName: 'ريماز', radioStationUrl: 'https://radio.example/live.mp3' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.radioStationUrl, 'https://radio.example/live.mp3');
  assert.equal(h.state.events.at(-1)[1].radioStationUrl, 'https://radio.example/live.mp3');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.radioStationUrl, 'https://radio.example/live.mp3');
});

test('radio station URL rejects unsafe schemes, credentials and malformed values without persistence', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  for (const radioStationUrl of ['javascript:alert(1)', 'data:audio/mpeg;base64,AAAA', 'https://user:pass@radio.example/live', 'not a URL', 'https://radio.example/' + 'x'.repeat(2050)]) {
    const result = await h.invoke('PUT', '/api/admin/site-settings', {
      user: { name: 'owner', owner: true },
      body: { siteName: 'ريماز', radioStationUrl }
    });
    assert.equal(result.statusCode, 400);
    assert.equal(h.db.siteSettings, previous);
  }
  assert.equal(h.state.saves, 0);
});

test('radio station URL can be cleared explicitly and is preserved when omitted', async () => {
  const h = harness();
  h.db.siteSettings.radioStationUrl = 'https://radio.example/live';
  const preserved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true }, body: { siteName: 'ريماز' }
  });
  assert.equal(preserved.body.settings.radioStationUrl, 'https://radio.example/live');
  const cleared = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true }, body: { siteName: 'ريماز', radioStationUrl: '' }
  });
  assert.equal(cleared.body.settings.radioStationUrl, '');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.radioStationUrl, '');
});

test('empty site name is rejected before persistence', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', { body: { siteName: '   ' } });
  assert.equal(result.statusCode, 400);
  assert.equal(h.state.saves, 0);
});

test('failed site settings persistence restores both settings and audit history', async () => {
  const h = harness();
  const oldSettings = h.db.siteSettings;
  const oldAudit = h.db.adminAuditLogs;
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    body: { siteName: 'موقع جديد' }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.siteSettings, oldSettings);
  assert.equal(h.db.adminAuditLogs, oldAudit);
  assert.equal(h.state.events.length, 0);
  assert.equal(h.state.logs.length, 1);
});



test('site identity asset upload persists only allowlisted site-level assets and emits the new URLs', async () => {
  const h = harness();
  const result = await h.invoke('POST', '/api/admin/site-assets/:asset', {
    user: { name: 'manager' }, params: { asset: 'logo' },
    file: { filename: 'logo-1.png', mimetype: 'image/png' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.url, '/uploads/logo-1.png');
  assert.equal(h.db.siteSettings.logoUrl, '/uploads/logo-1.png');
  assert.equal(h.state.events.at(-1)[0], 'site-settings-changed');
  assert.equal(h.state.events.at(-1)[1].logoUrl, '/uploads/logo-1.png');
});

test('default room image is an allowlisted site asset and is exposed to room clients', async () => {
  const h = harness();
  const uploaded = await h.invoke('POST', '/api/admin/site-assets/:asset', {
    user: { name: 'manager' }, params: { asset: 'defaultRoomImage' },
    file: { filename: 'room-default.png', mimetype: 'image/png' }
  });
  assert.equal(uploaded.statusCode, 200);
  assert.equal(uploaded.body.url, '/uploads/room-default.png');
  assert.equal(h.db.siteSettings.defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal(h.state.events.at(-1)[1].defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.defaultRoomImageUrl, '/uploads/room-default.png');
});

test('site identity asset upload removes the staged file and rolls back on persistence failure', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  h.state.failSave = true;
  const result = await h.invoke('POST', '/api/admin/site-assets/:asset', {
    params: { asset: 'loginBanner' },
    file: { filename: 'banner-1.png', mimetype: 'image/png' }
  });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.siteSettings, previous);
  assert.deepEqual(h.state.removedFiles, ['banner-1.png']);
  assert.equal(h.state.events.length, 0);
});

test('site identity assets reject unknown fields, unsafe mime types, and missing permissions', async () => {
  const h = harness();
  assert.equal((await h.invoke('POST', '/api/admin/site-assets/:asset', {
    params: { asset: 'memberBanner' }, file: { filename: 'x.png', mimetype: 'image/png' }
  })).statusCode, 404);
  assert.equal((await h.invoke('POST', '/api/admin/site-assets/:asset', {
    params: { asset: 'logo' }, file: { filename: 'x.svg', mimetype: 'image/svg+xml' }
  })).statusCode, 400);
  h.state.allowed = false;
  assert.equal((await h.invoke('POST', '/api/admin/site-assets/:asset', {
    params: { asset: 'logo' }, file: { filename: 'x.png', mimetype: 'image/png' }
  })).statusCode, 403);
  assert.deepEqual(h.state.removedFiles, ['x.svg']);
  assert.equal(h.state.uploadParses, 1);
});

test('site banner activation requires a boolean and persists the switch', async () => {
  const h = harness();
  h.state.allowed = false;
  const denied = await h.invoke('PUT', '/api/admin/site-assets/banner-state', { body: { enabled: false } });
  assert.equal(denied.statusCode, 403);
  assert.equal(h.state.saves, 0);
  h.state.allowed = true;
  const invalid = await h.invoke('PUT', '/api/admin/site-assets/banner-state', { body: { enabled: 'false' } });
  assert.equal(invalid.statusCode, 400);
  assert.equal(h.state.saves, 0);
  const result = await h.invoke('PUT', '/api/admin/site-assets/banner-state', { body: { enabled: false } });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.enabled, false);
  assert.equal(h.db.siteSettings.loginBannerEnabled, false);
  assert.equal(h.state.events.at(-1)[1].loginBannerEnabled, false);
});

test('site banner activation rolls back when persistence fails', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  h.state.failSave = true;
  const result = await h.invoke('PUT', '/api/admin/site-assets/banner-state', { body: { enabled: false } });
  assert.equal(result.statusCode, 500);
  assert.equal(h.db.siteSettings, previous);
  assert.equal(h.state.events.length, 0);
});


test('saving unrelated site settings preserves the configured default room image and broadcasts it', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true },
    body: { siteName: 'ريماز بعد التحديث' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.settings.defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal(h.db.siteSettings.defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal(h.state.events.at(-1)[1].defaultRoomImageUrl, '/uploads/room-default.png');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.defaultRoomImageUrl, '/uploads/room-default.png');
});

test('site identity asset deletion is transactional and removes only the replaced public reference', async () => {
  const h = harness();
  h.db.siteSettings.logoUrl = '/uploads/old-logo.png';
  const result = await h.invoke('DELETE', '/api/admin/site-assets/:asset', {
    params: { asset: 'logo' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(h.db.siteSettings.logoUrl, '');
  assert.deepEqual(h.state.removedUploads, ['/uploads/old-logo.png']);
  assert.equal(h.state.events.at(-1)[1].logoUrl, '');
});


test('default room image deletion clears the public setting, broadcasts the change, and cleans the old upload', async () => {
  const h = harness();
  const result = await h.invoke('DELETE', '/api/admin/site-assets/:asset', {
    params: { asset: 'defaultRoomImage' }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.asset, 'defaultRoomImage');
  assert.equal(h.db.siteSettings.defaultRoomImageUrl, '');
  assert.deepEqual(h.state.removedUploads, ['/uploads/room-default.png']);
  assert.equal(h.state.events.at(-1)[1].defaultRoomImageUrl, '');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.defaultRoomImageUrl, '');
});

test('site settings route rejects incomplete authorization dependencies at registration', () => {
  const app = { get() {}, put() {} };
  assert.throws(() => registerSiteSettingsRoutes(app, {
    requireAdmin() {}, isOwner() {}, db: {}, DEFAULT_SITE_MODULES,
    withChatPersistenceTransaction() {}, crypto: { randomUUID }, saveAsync() {}, io: { emit() {} }
  }), /authorization, persistence, and event dependencies/);
});


test('site settings save the daily message interval supplied by the admin', async () => {
  const h = harness();
  const result = await h.invoke('PUT', '/api/admin/site-settings', {
    body: { siteName: 'ريماز', dailyMessageIntervalMinutes: 5 }
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.settings.dailyMessageIntervalMinutes, 5);
  assert.equal(h.db.siteSettings.dailyMessageIntervalMinutes, 5);
  assert.equal(h.state.saves, 1);
});

test('daily message interval accepts only integer minutes from 1 to 1440', async () => {
  const h = harness();
  for (const value of [0, -1, 1441, 1.5, 'invalid']) {
    const result = await h.invoke('PUT', '/api/admin/site-settings', {
      body: { siteName: 'ريماز', dailyMessageIntervalMinutes: value }
    });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(h.db.siteSettings.dailyMessageIntervalMinutes, 45);
  assert.equal(h.state.saves, 0);
});

test('site settings expose default like thresholds and allow bounded threshold updates', async () => {
  const h = harness();
  const publicSettings = await h.invoke('GET', '/api/public/settings');
  assert.deepEqual(publicSettings.body.likeThresholds, { profile: 100, privateChat: 2000, avatar: 10, roomMic: 5000, notice: 7000, privateMedia: 90000, roomMessage: 8, wallPost: 10, wallMedia: 500 });

  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    body: { siteName: 'ريماز', likeThresholds: { profile: 12, privateChat: 20, avatar: 15, roomMic: 0, notice: 250, privateMedia: 750, roomMessage: 6, wallPost: 9, wallMedia: 450, unknown: 999 } }
  });
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(saved.body.settings.likeThresholds, { profile: 12, privateChat: 20, avatar: 15, roomMic: 0, notice: 250, privateMedia: 750, roomMessage: 6, wallPost: 9, wallMedia: 450 });
  assert.deepEqual(h.state.events.at(-1)[1].likeThresholds, saved.body.settings.likeThresholds);
  assert.deepEqual((await h.invoke('GET', '/api/public/settings')).body.likeThresholds, saved.body.settings.likeThresholds);
});

test('invalid like thresholds are rejected before persistence and existing values are preserved', async () => {
  const h = harness();
  const previous = h.db.siteSettings;
  for (const value of [-1, 1000001, 1.5, ' ', null]) {
    const result = await h.invoke('PUT', '/api/admin/site-settings', {
      body: { siteName: 'ريماز', likeThresholds: { avatar: value } }
    });
    assert.equal(result.statusCode, 400);
    assert.equal(h.db.siteSettings, previous);
  }
  assert.equal(h.state.saves, 0);
});


test('wall post interval is validated, persisted and defaults to disabled without changing likes thresholds', async () => {
  const h = harness();
  const invalidValues = [-1, 1441, 1.5, 'abc'];
  for (const wallPostIntervalMinutes of invalidValues) {
    const result = await h.invoke('PUT', '/api/admin/site-settings', {
      user: { name: 'owner', owner: true },
      body: { siteName: 'ريماز', wallPostIntervalMinutes }
    });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(h.state.saves, 0);
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true },
    body: { siteName: 'ريماز', wallPostIntervalMinutes: '15' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.wallPostIntervalMinutes, 15);
  assert.equal(h.db.siteSettings.wallPostIntervalMinutes, 15);
  assert.equal(saved.body.settings.likeThresholds.wallPost, 10);
});

test('legacy site settings without wall post interval retain the safe zero-minute default', async () => {
  const h = harness();
  delete h.db.siteSettings.wallPostIntervalMinutes;
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true }, body: { siteName: 'ريماز' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.wallPostIntervalMinutes, 0);
});

test('display-only domain is validated, persisted and exposed without becoming a URL', async () => {
  const h = harness();
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true },
    body: { siteName: 'ريماز', displayDomain: ' Sahr.GQ ' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.displayDomain, 'sahr.gq');
  assert.equal(h.db.siteSettings.displayDomain, 'sahr.gq');
  assert.equal(h.state.events.at(-1)[1].displayDomain, 'sahr.gq');
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.displayDomain, 'sahr.gq');

  const preserved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'owner', owner: true },
    body: { siteName: 'ريماز بعد التعديل' }
  });
  assert.equal(preserved.body.settings.displayDomain, 'sahr.gq');

  const previous = h.db.siteSettings;
  for (const displayDomain of ['https://sahr.gq', 'sahr.gq/path', 'sahr.gq:443', 'bad domain', '-bad.example', 'bad-.example', 'x'.repeat(254)]) {
    const rejected = await h.invoke('PUT', '/api/admin/site-settings', {
      user: { name: 'owner', owner: true },
      body: { siteName: 'ريماز', displayDomain }
    });
    assert.equal(rejected.statusCode, 400, displayDomain);
    assert.equal(h.db.siteSettings, previous);
  }
});


test('maintenance radio URL update is scoped, validated, audited and preserves unrelated settings', async () => {
  const h = harness();
  const saved = await h.invoke('PUT', '/api/admin/site-settings/radio', {
    user: { name: 'manager' },
    body: { radioStationUrl: ' https://radio.example/live.mp3 ' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.radioStationUrl, 'https://radio.example/live.mp3');
  assert.equal(h.db.siteSettings.radioStationUrl, 'https://radio.example/live.mp3');
  assert.equal(h.db.siteSettings.siteName, 'ريماز');
  assert.equal(h.db.siteSettings.logoUrl, '/uploads/logo.png');
  assert.equal(h.db.adminAuditLogs[0].path, '/api/admin/site-settings/radio');
  assert.deepEqual(h.state.events.at(-1), ['site-settings-changed', { radioStationUrl: 'https://radio.example/live.mp3' }]);
  assert.equal((await h.invoke('GET', '/api/public/settings')).body.radioStationUrl, 'https://radio.example/live.mp3');
});

test('maintenance radio URL update rejects malformed URLs and non-string payloads before persistence', async () => {
  const h = harness();
  const previousSettings = h.db.siteSettings;
  const previousAudit = h.db.adminAuditLogs;
  for (const radioStationUrl of [null, 123, 'javascript:alert(1)', 'ftp://radio.example/live', 'https://user:pass@radio.example/live', 'x'.repeat(2049)]) {
    const rejected = await h.invoke('PUT', '/api/admin/site-settings/radio', {
      user: { name: 'manager' },
      body: { radioStationUrl }
    });
    assert.equal(rejected.statusCode, 400);
    assert.equal(h.db.siteSettings, previousSettings);
    assert.equal(h.db.adminAuditLogs, previousAudit);
  }
  assert.equal(h.state.saves, 0);
  assert.equal(h.state.events.length, 0);
});

test('maintenance radio URL update rechecks permission and rolls back failed persistence', async () => {
  const h = harness();
  h.state.allowed = false;
  assert.equal((await h.invoke('PUT', '/api/admin/site-settings/radio', {
    user: { name: 'manager' }, body: { radioStationUrl: 'https://radio.example/live' }
  })).statusCode, 403);

  h.state.allowed = true;
  h.state.revokeOnTransaction = true;
  assert.equal((await h.invoke('PUT', '/api/admin/site-settings/radio', {
    user: { name: 'manager' }, body: { radioStationUrl: 'https://radio.example/live' }
  })).statusCode, 403);
  assert.equal(h.state.saves, 0);

  h.state.revokeOnTransaction = false;
  h.state.allowed = true;
  h.state.failSave = true;
  const previousSettings = h.db.siteSettings;
  const previousAudit = h.db.adminAuditLogs;
  const failed = await h.invoke('PUT', '/api/admin/site-settings/radio', {
    user: { name: 'manager' }, body: { radioStationUrl: 'https://radio.example/live' }
  });
  assert.equal(failed.statusCode, 500);
  assert.equal(h.db.siteSettings, previousSettings);
  assert.equal(h.db.adminAuditLogs, previousAudit);
  assert.equal(h.state.events.length, 0);
});


test('general site settings updates preserve the radio URL managed in Maintenance when the field is omitted', async () => {
  const h = harness();
  h.db.siteSettings.radioStationUrl = 'https://radio.example/live.mp3';
  const saved = await h.invoke('PUT', '/api/admin/site-settings', {
    user: { name: 'manager' },
    body: { siteName: 'ريماز بعد تعديل الإعدادات العامة' }
  });
  assert.equal(saved.statusCode, 200);
  assert.equal(saved.body.settings.radioStationUrl, 'https://radio.example/live.mp3');
  assert.equal(h.db.siteSettings.radioStationUrl, 'https://radio.example/live.mp3');
});
