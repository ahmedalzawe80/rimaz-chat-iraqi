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
    hasPermission(user, permission) { return options.permissionPolicy ? options.permissionPolicy(user, permission) : user?.permissions?.includes(permission) === true; },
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

test('full restore rechecks authorization inside the persistence lock before replacing live files', async () => {
  let checks = 0;
  const f = setup({ permissionPolicy: () => ++checks <= 2 });
  try {
    const staff = { name: 'staff', permissions: ['site_admin'] };
    const preview = await f.invoke('/api/admin/restore/full/preview', { user: staff });
    assert.equal(preview.statusCode, 200);
    const confirmed = await f.invoke('/api/admin/restore/full/confirm', {
      user: staff,
      body: { token: preview.body.token, confirmation: 'استعادة ريماز' }
    });
    assert.equal(confirmed.statusCode, 403);
    assert.equal(checks, 3);
    assert.equal(f.currentDatabase.users.old.role, 'owner');
    assert.equal(f.afterRestoreCalls, 0);
    assert.equal(fs.readFileSync(f.database, 'utf8').includes('old'), true);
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

function tarHeader(name, size) {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  header.write('0000600\0', 100, 8, 'ascii');
  header.write('0000000\0', 108, 8, 'ascii');
  header.write('0000000\0', 116, 8, 'ascii');
  header.write(size.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
  header.write('00000000000\0', 136, 12, 'ascii');
  header.fill(32, 148, 156);
  header[156] = 48;
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

function createFullBackupArchive(database, media) {
  const blocks = [];
  for (const [name, value] of [
    ['database/rimaz-database.json', Buffer.from(JSON.stringify({ format: 'rimaz-full-backup', version: 1, createdAt: new Date().toISOString(), appVersion: 'test', database }))],
    ['uploads/avatar.png', Buffer.from(media)]
  ]) {
    blocks.push(tarHeader(name, value.length), value);
    const padding = (512 - value.length % 512) % 512;
    if (padding) blocks.push(Buffer.alloc(padding));
  }
  blocks.push(Buffer.alloc(1024));
  return require('node:zlib').gzipSync(Buffer.concat(blocks));
}

test('end-to-end full archive restore validates real TAR.GZ, database/media parity, and swaps isolated files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-full-restore-e2e-'));
  const data = path.join(root, 'data');
  const staging = path.join(data, '.restore-tmp');
  const uploads = path.join(data, 'uploads');
  const privateMedia = path.join(data, 'private-media');
  const databasePath = path.join(data, 'data.json');
  fs.mkdirSync(staging, { recursive: true, mode: 0o700 });
  fs.mkdirSync(uploads, { recursive: true, mode: 0o700 });
  fs.mkdirSync(privateMedia, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(privateMedia, 'private-call.bin'), 'preserve-private-media');
  fs.writeFileSync(databasePath, JSON.stringify({ backupMarker: 'old-database-state', users: { owner: { role: 'owner' } }, guests: {}, rooms: [], messages: [], profiles: {} }));
  fs.writeFileSync(path.join(uploads, 'old.png'), 'old-media');
  const archivePath = path.join(staging, 'restore-full-1-' + 'b'.repeat(32) + '.tar.gz');
  const incoming = {
    users: { owner: { role: 'owner' } }, guests: {}, rooms: [], messages: [], wall: [],
    profiles: { owner: { avatar: '/uploads/avatar.png' } }, sessions: {}, privateMessages: []
  };
  fs.writeFileSync(archivePath, createFullBackupArchive(incoming, 'new-avatar-bytes'));
  const handlers = new Map();
  const app = { post(route, ...callbacks) { handlers.set('POST ' + route, callbacks); } };
  let uploadTask = Promise.resolve();
  const upload = { single() { return (req, res, callback) => { req.file = { path: archivePath, originalname: 'rimaz-full-backup.tar.gz', size: fs.statSync(archivePath).size }; uploadTask = Promise.resolve(callback(null)); }; } };
  const defaults = () => ({ users: {}, guests: {}, rooms: [], messages: [], wall: [], profiles: {}, sessions: {}, privateMessages: [] });
  const validate = value => {
    const candidate = value?.database && typeof value.database === 'object' ? value.database : value;
    if (!candidate || typeof candidate !== 'object' || !candidate.users || !candidate.guests || !Array.isArray(candidate.rooms) || !Array.isArray(candidate.messages)) throw new Error('Invalid database fixture');
    return { clean: { ...defaults(), ...candidate, sessions: {}, privateMessages: [] }, summary: { members: Object.keys(candidate.users).length, guests: Object.keys(candidate.guests).length, rooms: candidate.rooms.length, messages: candidate.messages.length, wall: candidate.wall?.length || 0 } };
  };
  let currentDatabase = { users: { owner: { role: 'owner' } }, guests: {}, rooms: [], messages: [], profiles: {} };
  let afterRestoreCalls = 0;
  registerFullBackupRestoreRoutes(app, {
    requireAdmin(req, res, next) { next(); },
    isOwner(user) { return user?.name === 'owner'; },
    hasPermission() { return false; },
    upload, uploadGate(req, res, next) { next(); },
    stagingDirectory: staging, dataDirectory: data, databasePath, uploadsPath: uploads,
    defaults, readJsonFile(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); },
    writeJsonSync(fd, value, options) { fs.writeFileSync(fd, JSON.stringify(value, null, options?.space)); },
    validateDatabaseRestoreData: validate,
    restoreContainsOwner(candidate) { return Object.entries(candidate.users || {}).some(([name, account]) => name.toLowerCase() === 'owner' || account?.role === 'owner'); },
    normalizeName(value) { return String(value || '').trim().toLowerCase(); },
    configuredOwnerName: 'owner',
    getDatabase() { return currentDatabase; },
    setDatabase(value) { currentDatabase = value; },
    withChatPersistenceTransaction(work) { return work(); },
    afterRestore() { afterRestoreCalls++; },
    logger: { warn() {}, error() {} }
  });
  const invoke = async (route, req = {}) => {
    const callbacks = handlers.get('POST ' + route);
    const response = { statusCode: 200, body: null, headers: {}, status(code) { this.statusCode = code; return this; }, set(key, value) { this.headers[key] = value; return this; }, json(value) { this.body = value; return this; } };
    const request = { user: { name: 'owner', permissions: [] }, body: {}, ...req };
    const run = index => index >= callbacks.length ? undefined : callbacks[index](request, response, () => run(index + 1));
    await run(0);
    await uploadTask;
    return response;
  };
  try {
    const preview = await invoke('/api/admin/restore/full/preview');
    assert.equal(preview.statusCode, 200);
    assert.equal(preview.body.summary.members, 1);
    assert.equal(preview.body.summary.mediaFiles, 1);
    const confirmation = await invoke('/api/admin/restore/full/confirm', { body: { token: preview.body.token, confirmation: 'استعادة ريماز' } });
    assert.equal(confirmation.statusCode, 200);
    assert.equal(fs.readFileSync(databasePath, 'utf8').includes('/uploads/avatar.png'), true);
    assert.equal(fs.readFileSync(path.join(uploads, 'avatar.png'), 'utf8'), 'new-avatar-bytes');
    assert.equal(fs.existsSync(path.join(uploads, 'old.png')), false);
    assert.equal(fs.readFileSync(path.join(privateMedia, 'private-call.bin'), 'utf8'), 'preserve-private-media');
    assert.equal(currentDatabase.users.owner.role, 'owner');
    assert.equal(afterRestoreCalls, 1);
    const recovery = fs.readdirSync(data).filter(name => name.includes('.pre-full-restore-'));
    assert.equal(recovery.length, 2);
    assert.equal(fs.readFileSync(path.join(data, recovery.find(name => name.startsWith('data.json.pre-full-restore-'))), 'utf8').includes('old-database-state'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
