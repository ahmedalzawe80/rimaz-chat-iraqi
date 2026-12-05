'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  collectReferencedUploadNames,
  collectReferencedUploadReferences,
  auditReferencedUploads,
  createBackupMediaSnapshot
} = require('../lib/backup-media-snapshot');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-backup-media-test-'));
  const uploads = path.join(root, 'uploads');
  const data = path.join(root, 'data');
  fs.mkdirSync(uploads);
  fs.mkdirSync(data);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { uploads, data };
}

test('collects only safe local upload references from supported media fields', () => {
  const database = {
    users: { a: { profile: { avatar: '/uploads/avatar.png', banner: '/uploads/banner.webp' } } },
    messages: [{ image: '/uploads/photo.jpg' }, { url: 'https://example.test/photo.jpg' }],
    unrelated: { text: '/uploads/not-media.txt' },
    wall: [{ media: { url: '/uploads/wall.png' } }]
  };
  assert.deepEqual(collectReferencedUploadNames(database), [
    'avatar.png', 'banner.webp', 'photo.jpg', 'wall.png'
  ]);
});

test('reports reference locations and repeated uses without duplicating files', () => {
  const database = {
    users: { a: { profile: { avatar: '/uploads/a.png' } } },
    wall: [{ media: { url: '/uploads/a.png' } }]
  };
  const refs = collectReferencedUploadReferences(database);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].filename, 'a.png');
  assert.equal(refs[0].referenceCount, 2);
  assert.equal(refs[0].locations.length, 2);
});

test('integrity audit identifies missing files and symbolic links', t => {
  const { uploads } = fixture(t);
  fs.writeFileSync(path.join(uploads, 'ok.png'), 'image');
  fs.symlinkSync(path.join(uploads, 'ok.png'), path.join(uploads, 'linked.png'));
  const report = auditReferencedUploads({
    database: { users: { a: { profile: { avatar: '/uploads/ok.png', banner: '/uploads/missing.png' } } }, wall: [{ image: '/uploads/linked.png' }] },
    uploadDirectory: uploads
  });
  assert.equal(report.referencedFileCount, 3);
  assert.equal(report.healthyFileCount, 1);
  assert.equal(report.missingCount, 1);
  assert.equal(report.invalidCount, 1);
  assert.equal(report.missing[0].filename, 'missing.png');
  assert.equal(report.invalid[0].filename, 'linked.png');
});

test('creates a private hard-link snapshot and removes it on cleanup', t => {
  const { uploads, data } = fixture(t);
  const source = path.join(uploads, 'member.png');
  fs.writeFileSync(source, 'media-content');
  const snapshot = createBackupMediaSnapshot({
    database: { users: { a: { profile: { avatar: '/uploads/member.png' } } } },
    uploadDirectory: uploads,
    dataDirectory: data
  });
  assert.equal(snapshot.entries.length, 1);
  assert.equal(snapshot.entries[0].name, 'uploads/member.png');
  assert.equal(fs.readFileSync(snapshot.entries[0].disk, 'utf8'), 'media-content');
  assert.equal(fs.statSync(snapshot.entries[0].disk).ino, fs.statSync(source).ino);
  assert.equal((fs.statSync(snapshot.directory).mode & 0o777), 0o700);
  const directory = snapshot.directory;
  snapshot.cleanup();
  snapshot.cleanup();
  assert.equal(fs.existsSync(directory), false);
  assert.equal(fs.existsSync(source), true);
});

test('refuses to create a media snapshot when a referenced file is missing', t => {
  const { uploads, data } = fixture(t);
  assert.throws(() => createBackupMediaSnapshot({
    database: { wall: [{ image: '/uploads/gone.png' }] },
    uploadDirectory: uploads,
    dataDirectory: data
  }), /Backup media integrity check failed/);
  assert.deepEqual(fs.readdirSync(data), []);
});


test('includes admin-assigned member banners in referenced upload snapshots', () => {
  const database = {
    users: { a: { profile: { adminBanner: '/uploads/admin-member-banner.webp' } } }
  };
  assert.deepEqual(collectReferencedUploadNames(database), ['admin-member-banner.webp']);
});
