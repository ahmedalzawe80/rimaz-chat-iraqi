'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerFullBackupRestoreRoutes } = require('../lib/admin/full-backup-restore-routes');

function setup(options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-full-restore-routes-'));
  const data = path.join(root, 'data');
  const staging = path.join(data, '.restore-tmp');
  const uploads = path.join(data, 'uploads');
  const database = path.join(data, 'data.json');
  fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
  fs.mkdirSync(uploads, { recursive: true, mode: 0o700 });
  fs.writeFileSync(database, JSON.stringify({ users: { old: { role: 'owner' } }, guests: {}, rooms: [], messages: [] }));
  const archivePath = path.join(staging, 'restore-full-1-' + 'a'.repeat(32) + '.tar.gz');
  fs.writeFileSync(archivePath, Buffer.from([0x1f, 0x8b, 0x08, 0x00]));
  const handlers = new Map();
  const app = { post(route, ...callbacks) { handlers.set('POST ' + route, callbacks); } };
  let uploadTask = Promise.resolve();
  const upload = { single() { return (req, res, callback) => { req.file = { path: archivePath, originalname: 'rimaz.tar.gz', size: 4 }; uploadTask = Promise.resolve(callback(null)); }; } };
  const incomingDatabase = {
    users: { owner: { role: 'owner' } }, guests: {}, rooms: [], messages: [],
    profiles: { owner: { avatar: '/uploads/avatar.png' } }, sessions: {}, privateMessages: []
  };
  let currentDatabase = { users: { old: { role: 'owner' } }, guests: {}, rooms: [], messages: [] };
  let afterRestoreCalls = 0;
  const extractArchive = async (file, destination) => {
    fs.mkdirSync(path.join(destination, 'database'), { recursive: true, mode: 0o700 });
    const mediaDirectory = path.join(destination, 'uploads');
    fs.mkdirSync(mediaDirectory, { mode: 0o700 });
    const databaseFile = path.join(destination, 'database', 'rimaz-database.json');
    fs.writeFileSync(databaseFile, JSON.stringify({ format: 'rimaz-full-backup', version: 1, database: incomingDatabase }));
    const mediaPath = path.join(mediaDirectory, 'avatar.png');
    fs.writeFileSync(mediaPath, 'avatar-image');
    return { databaseFile, uploadsDirectory: mediaDirectory, mediaFiles: [{ name: 'avatar.png', size: 12, path: mediaPath }], mediaBytes: 12 };
  };
  const validateDatabaseRestoreData = value => {
    const candidate = value?.database && typeof value.database === 'object' ? value.database : value;
    return { clean: { ...candidate, sessions: {}, privateMessages: [] }, summary: { members: Object.keys(candidate.users || {}).length, guests: 0, rooms: 0, messages: 0, wall: 0 } };
  };
  const invoke = async (route, req = {}) => {
    const callbacks = handlers.get('POST ' + route);
    assert.ok(callbacks, 'route registered: ' + route);
    const response = {
      statusCode: 200, body: null, headers: {},
      status(code) { this.statusCode = code; return this; },
      set(key, value) { this.headers[key] = value; return this; },
      json(value) { this.body = value; return this; }
    };
    const request = { user: { name: 'owner', permissions: ['site_admin'] }, body: {}, ...req };
    const run = (index) => index >= callbacks.length ? undefined : callbacks[index](request, response, () => run(index + 1));
    await run(0);
    await uploadTask;
    return response;
  };
  registerFullBackupRestoreRoutes(app, {
    requireAdmin(req, res, next) { next(); },
    isOwner(user) { return user?.name === 'owner'; },
    hasPermission(user, permission) { return user?.permissions?.includes(permission) === true; },
    upload, uploadGate(req, res, next) { next(); },
    stagingDirectory: staging, dataDirectory: data, databasePath: database, uploadsPath: uploads,
    defaults: () => ({ users: {}, guests: {}, rooms: [], messages: [] }),
    readJsonFile(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); },
    writeJsonSync(fd, value, options) { fs.writeFileSync(fd, JSON.stringify(value, null, options?.space)); },
    validateDatabaseRestoreData,
    restoreContainsOwner(candidate) { return !!candidate.users?.owner; },
    normalizeName(value) { return String(value || '').trim().toLowerCase(); },
    configuredOwnerName: 'owner',
    getDatabase() { return currentDatabase; },
    setDatabase(value) { currentDatabase = value; },
    withChatPersistenceTransaction(work) { return work(); },
    afterRestore() { afterRestoreCalls++; },
    extractArchive,
    inspectDatabase() { return { members: 1, guests: 0, rooms: 0, messages: 0, wall: 0, appVersion: 'test' }; },
    auditUploads: options.auditUploads || (() => ({ missingCount: 0, invalidCount: 0, unreadableCount: 0, truncated: false })),
    collectUploads() { return ['avatar.png']; },
    commitRestore({ databaseFile, uploadsDirectory, databasePath, uploadsPath }) {
      fs.rmSync(uploadsPath, { recursive: true, force: true });
      fs.renameSync(uploadsDirectory, uploadsPath);
      fs.renameSync(databaseFile, databasePath);
      return { databaseInstalled: databasePath, uploadsInstalled: uploadsPath };
    },
    logger: { warn() {}, error() {} }
  });
  return {
    root, data, staging, uploads, database, archivePath, invoke,
    get currentDatabase() { return currentDatabase; },
    get afterRestoreCalls() { return afterRestoreCalls; },
    cleanup() { fs.rmSync(root, { recursive: true, force: true }); }
  };
}

test('full restore preview requires owner or site_admin authorization', async () => {
  const f = setup();
  try {
    const response = await f.invoke('/api/admin/restore/full/preview', { user: { name: 'staff', permissions: [] } });
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.error, 'ما عندك صلاحية استعادة النسخة الكاملة');
  } finally { f.cleanup(); }
});

test('full restore preview checks archive and media then confirm swaps database and uploads', async () => {
  const f = setup();
  try {
    const preview = await f.invoke('/api/admin/restore/full/preview');
    assert.equal(preview.statusCode, 200);
    assert.equal(preview.body.ok, true);
    assert.equal(preview.body.summary.mediaFiles, 1);
    assert.match(preview.body.warning, /الوسائط الخاصة/);

    const deniedPhrase = await f.invoke('/api/admin/restore/full/confirm', {
      body: { token: preview.body.token, confirmation: 'نعم' }
    });
    assert.equal(deniedPhrase.statusCode, 400);

    const confirmed = await f.invoke('/api/admin/restore/full/confirm', {
      body: { token: preview.body.token, confirmation: 'استعادة ريماز' }
    });
    assert.equal(confirmed.statusCode, 200);
    assert.equal(confirmed.body.ok, true);
    assert.equal(f.currentDatabase.users.owner.role, 'owner');
    assert.equal(f.afterRestoreCalls, 1);
    assert.equal(fs.existsSync(path.join(f.uploads, 'avatar.png')), true);

    const reused = await f.invoke('/api/admin/restore/full/confirm', {
      body: { token: preview.body.token, confirmation: 'استعادة ريماز' }
    });
    assert.equal(reused.statusCode, 400);
  } finally { f.cleanup(); }
});

test('full restore preview rejects an archive whose referenced media audit fails', async () => {
  const f = setup({ auditUploads: () => ({ missingCount: 1, invalidCount: 0, unreadableCount: 0, truncated: false }) });
  try {
    const response = await f.invoke('/api/admin/restore/full/preview');
    assert.equal(response.statusCode, 400);
    assert.match(response.body.error, /سلامة الصور والوسائط/);
    assert.equal(fs.existsSync(path.join(f.staging, 'full-preview-1-' + 'a'.repeat(64))), false);
  } finally { f.cleanup(); }
});
