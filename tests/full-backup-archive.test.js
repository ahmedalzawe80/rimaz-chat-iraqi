'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { extractFullBackupArchive } = require('../lib/full-backup-archive');

function octal(value, length) {
  return Buffer.from(Math.max(0, value).toString(8).padStart(length - 1, '0') + '\0', 'ascii');
}

function tarHeader(name, size, type = '0', prefix = '') {
  const header = Buffer.alloc(512);
  header.write(name, 0, 100, 'utf8');
  octal(0o600, 8).copy(header, 100);
  octal(0, 8).copy(header, 108);
  octal(0, 8).copy(header, 116);
  octal(size, 12).copy(header, 124);
  octal(1, 12).copy(header, 136);
  header.fill(32, 148, 156);
  header[156] = type.charCodeAt(0);
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  if (prefix) header.write(prefix, 345, 155, 'utf8');
  let checksum = 0;
  for (const byte of header) checksum += byte;
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

function tarEntry(name, data, type = '0', prefix = '') {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const padding = Buffer.alloc((512 - (buffer.length % 512)) % 512);
  return Buffer.concat([tarHeader(name, buffer.length, type, prefix), buffer, padding]);
}

function archiveFile(entries) {
  return zlib.gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));
}

function setup(tarBuffer) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rimaz-full-archive-'));
  const archive = path.join(root, 'backup.tar.gz');
  fs.writeFileSync(archive, tarBuffer, { mode: 0o600 });
  return { root, archive, destination: path.join(root, 'extracted'), cleanup() { fs.rmSync(root, { recursive: true, force: true }); } };
}

test('extracts the supported full-backup database and public uploads with private staging permissions', async () => {
  const database = Buffer.from('{"format":"rimaz-full-backup","version":1}');
  const media = Buffer.from('public image bytes');
  const f = setup(archiveFile([
    tarEntry('database/rimaz-database.json', database),
    tarEntry('uploads/avatar-123.png', media)
  ]));
  try {
    const result = await extractFullBackupArchive(f.archive, f.destination);
    assert.equal(fs.readFileSync(result.databaseFile, 'utf8'), database.toString('utf8'));
    assert.equal(fs.readFileSync(path.join(result.uploadsDirectory, 'avatar-123.png'), 'utf8'), media.toString('utf8'));
    assert.deepEqual(result.mediaFiles.map(file => file.name), ['avatar-123.png']);
    assert.equal(result.mediaBytes, media.length);
    assert.equal(result.entryCount, 2);
    assert.equal(fs.statSync(f.destination).mode & 0o777, 0o700);
    assert.equal(fs.statSync(result.databaseFile).mode & 0o777, 0o600);
  } finally { f.cleanup(); }
});

test('accepts POSIX NUL regular-file flags and USTAR prefix paths', async () => {
  const database = Buffer.from('{"format":"rimaz-full-backup","version":1}');
  const f = setup(archiveFile([
    tarEntry('rimaz-database.json', database, '\\0', 'database')
  ]));
  try {
    const result = await extractFullBackupArchive(f.archive, f.destination);
    assert.equal(fs.readFileSync(result.databaseFile, 'utf8'), database.toString('utf8'));
    assert.equal(result.entryCount, 1);
  } finally { f.cleanup(); }
});

test('rejects traversal paths, unexpected files, and non-regular TAR entries', async () => {
  const database = tarEntry('database/rimaz-database.json', '{}');
  for (const bad of [
    tarEntry('uploads/../outside.png', 'x'),
    tarEntry('private-media/secret.png', 'x'),
    tarEntry('uploads/link.png', 'target', '2')
  ]) {
    const f = setup(archiveFile([database, bad]));
    try {
      await assert.rejects(extractFullBackupArchive(f.archive, f.destination), /Unsafe TAR entry path|Unsupported file|Links, directories/);
    } finally { f.cleanup(); }
  }
});

test('removes the private staging tree when extraction rejects an archive', async () => {
  const f = setup(archiveFile([
    tarEntry('database/rimaz-database.json', '{}'),
    tarEntry('uploads/../escape.png', 'unsafe')
  ]));
  try {
    await assert.rejects(extractFullBackupArchive(f.archive, f.destination), /Unsafe TAR entry path/);
    assert.equal(fs.existsSync(f.destination), false);
  } finally { f.cleanup(); }
});

test('rejects duplicate entries and duplicate database payloads', async () => {
  const f = setup(archiveFile([
    tarEntry('database/rimaz-database.json', '{}'),
    tarEntry('database/rimaz-database.json', '{}')
  ]));
  try {
    await assert.rejects(extractFullBackupArchive(f.archive, f.destination), /Duplicate TAR entry|more than one database file/);
  } finally { f.cleanup(); }
});

test('rejects truncated archives and missing database files', async () => {
  const truncated = setup(zlib.gzipSync(Buffer.concat([
    tarEntry('database/rimaz-database.json', '{"format":"rimaz-full-backup"}')
  ])));
  try {
    await assert.rejects(extractFullBackupArchive(truncated.archive, truncated.destination), /incomplete or missing its database file/);
  } finally { truncated.cleanup(); }

  const missing = setup(archiveFile([tarEntry('uploads/avatar.png', 'x')]));
  try {
    await assert.rejects(extractFullBackupArchive(missing.archive, missing.destination), /incomplete or missing its database file/);
  } finally { missing.cleanup(); }
});

test('rejects corrupt USTAR checksums before writing untrusted entry data', async () => {
  const header = tarHeader('database/rimaz-database.json', 2);
  header[0] ^= 1;
  const f = setup(zlib.gzipSync(Buffer.concat([header, Buffer.from('{}'), Buffer.alloc(510), Buffer.alloc(1024)])));
  try {
    await assert.rejects(extractFullBackupArchive(f.archive, f.destination), /checksum mismatch/);
    assert.equal(fs.existsSync(f.destination), false);
  } finally { f.cleanup(); }
});

test('enforces expanded archive and entry-count limits', async () => {
  const expanded = setup(archiveFile([
    tarEntry('database/rimaz-database.json', '{}'),
    tarEntry('uploads/a.png', '123456789')
  ]));
  try {
    await assert.rejects(extractFullBackupArchive(expanded.archive, expanded.destination, { maxUncompressedBytes: 1024 }), /Expanded backup archive/);
    assert.equal(fs.existsSync(expanded.destination), false);
  } finally { expanded.cleanup(); }

  const count = setup(archiveFile([
    tarEntry('database/rimaz-database.json', '{}'),
    tarEntry('uploads/a.png', 'a')
  ]));
  try {
    await assert.rejects(extractFullBackupArchive(count.archive, count.destination, { maxEntries: 1 }), /too many files/);
    assert.equal(fs.existsSync(count.destination), false);
  } finally { count.cleanup(); }
});

test('enforces compressed, expanded, entry, and file-count limits', async () => {
  const f = setup(archiveFile([
    tarEntry('database/rimaz-database.json', '{}'),
    tarEntry('uploads/a.png', '12345')
  ]));
  try {
    await assert.rejects(extractFullBackupArchive(f.archive, f.destination, { maxEntryBytes: 4 }), /entry exceeds/);
  } finally { f.cleanup(); }

  const g = setup(archiveFile([tarEntry('database/rimaz-database.json', '{}')]));
  try {
    await assert.rejects(extractFullBackupArchive(g.archive, g.destination, { maxCompressedBytes: 1 }), /Compressed backup archive/);
  } finally { g.cleanup(); }
});
