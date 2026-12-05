'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const TAR_BLOCK_SIZE = 512;
const DEFAULT_LIMITS = Object.freeze({
  maxCompressedBytes: 512 * 1024 * 1024,
  maxUncompressedBytes: 1024 * 1024 * 1024,
  maxEntryBytes: 512 * 1024 * 1024,
  maxEntries: 100001
});

function readTarString(header, offset, length) {
  const field = header.subarray(offset, offset + length);
  const nul = field.indexOf(0);
  return (nul < 0 ? field : field.subarray(0, nul)).toString('utf8');
}

function readTarOctal(header, offset, length, label) {
  const raw = header.subarray(offset, offset + length).toString('ascii').replace(/\0.*$/s, '').trim();
  if (!raw) return 0;
  if (!/^[0-7]+$/.test(raw)) throw new Error('Invalid TAR ' + label);
  const value = Number.parseInt(raw, 8);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid TAR ' + label);
  return value;
}

function verifyTarChecksum(header) {
  const expected = readTarOctal(header, 148, 8, 'checksum');
  let actual = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index++) {
    actual += index >= 148 && index < 156 ? 32 : header[index];
  }
  if (actual !== expected) throw new Error('TAR header checksum mismatch');
}

function syncDirectory(directory) {
  const fd = fs.openSync(directory, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

function writeAll(fd, buffer) {
  let offset = 0;
  while (offset < buffer.length) {
    const written = fs.writeSync(fd, buffer, offset, buffer.length - offset);
    if (!written) throw new Error('Could not write extracted TAR entry');
    offset += written;
  }
}

function resolveArchiveEntry(name, destination, databaseFile, uploadsDirectory) {
  if (!name || name.includes('\\') || name.startsWith('/') || name.includes('\0')) {
    throw new Error('Unsafe TAR entry path');
  }
  const segments = name.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    throw new Error('Unsafe TAR entry path');
  }
  if (name === 'database/rimaz-database.json') {
    if (databaseFile) throw new Error('Full backup contains more than one database file');
    return path.join(destination, 'database', 'rimaz-database.json');
  }
  if (segments.length === 2 && segments[0] === 'uploads' &&
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(segments[1])) {
    return path.join(uploadsDirectory, segments[1]);
  }
  throw new Error('Unsupported file in full backup archive: ' + name.slice(0, 180));
}

async function extractFullBackupArchive(archivePath, destinationDirectory, options = {}) {
  const limits = { ...DEFAULT_LIMITS, ...options };
  for (const key of Object.keys(DEFAULT_LIMITS)) {
    if (!Number.isSafeInteger(limits[key]) || limits[key] < 1) {
      throw new TypeError(key + ' must be a positive safe integer');
    }
  }

  const archiveStat = fs.lstatSync(archivePath);
  if (!archiveStat.isFile() || archiveStat.isSymbolicLink()) throw new Error('Backup archive must be a regular file');
  if (archiveStat.size < 1 || archiveStat.size > limits.maxCompressedBytes) {
    throw new RangeError('Compressed backup archive exceeds the configured size limit');
  }

  const destination = path.resolve(destinationDirectory);
  if (fs.existsSync(destination)) throw new Error('Archive extraction directory must not already exist');
  const databaseDirectory = path.join(destination, 'database');
  const uploadsDirectory = path.join(destination, 'uploads');

  const seen = new Set();
  const mediaFiles = [];
  let databaseFile = '';
  let mediaBytes = 0;
  let uncompressedBytes = 0;
  let entryCount = 0;
  let pending = Buffer.alloc(0);
  let current = null;
  let paddingRemaining = 0;
  let zeroBlocks = 0;
  let archiveEnded = false;
  let stagingCreated = false;

  const closeCurrent = () => {
    if (!current) return;
    if (current.remaining !== 0) throw new Error('Truncated TAR entry data');
    fs.fsyncSync(current.fd);
    fs.closeSync(current.fd);
    if (current.name === 'database/rimaz-database.json') databaseFile = current.target;
    else {
      mediaFiles.push({ name: current.name.slice('uploads/'.length), size: current.size, path: current.target });
      mediaBytes += current.size;
    }
    paddingRemaining = current.padding;
    current = null;
  };

  try {
    // Include directory creation in the cleanup boundary: a failed mkdir/chmod
    // must not leave a half-created private staging tree behind.
    fs.mkdirSync(destination, { recursive: false, mode: 0o700 });
    stagingCreated = true;
    fs.chmodSync(destination, 0o700);
    fs.mkdirSync(databaseDirectory, { mode: 0o700 });
    fs.mkdirSync(uploadsDirectory, { mode: 0o700 });
    const input = fs.createReadStream(archivePath);
    const gunzip = input.pipe(zlib.createGunzip());
    for await (const chunk of gunzip) {
      uncompressedBytes += chunk.length;
      if (uncompressedBytes > limits.maxUncompressedBytes) {
        throw new RangeError('Expanded backup archive exceeds the configured size limit');
      }
      if (archiveEnded) {
        if (chunk.some(byte => byte !== 0)) throw new Error('Unexpected data after TAR end markers');
        continue;
      }
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;

      for (;;) {
        if (current) {
          if (current.remaining > 0) {
            if (!pending.length) break;
            const amount = Math.min(current.remaining, pending.length);
            writeAll(current.fd, pending.subarray(0, amount));
            current.remaining -= amount;
            pending = pending.subarray(amount);
            continue;
          }
          closeCurrent();
          continue;
        }

        if (paddingRemaining > 0) {
          if (pending.length < paddingRemaining) break;
          pending = pending.subarray(paddingRemaining);
          paddingRemaining = 0;
          continue;
        }

        if (pending.length < TAR_BLOCK_SIZE) break;
        const header = pending.subarray(0, TAR_BLOCK_SIZE);
        pending = pending.subarray(TAR_BLOCK_SIZE);
        const isZeroBlock = header.every(byte => byte === 0);
        if (isZeroBlock) {
          zeroBlocks++;
          if (zeroBlocks >= 2) {
            archiveEnded = true;
            if (pending.some(byte => byte !== 0)) throw new Error('Unexpected data after TAR end markers');
            pending = Buffer.alloc(0);
            break;
          }
          continue;
        }
        if (zeroBlocks === 1) throw new Error('TAR archive has an incomplete end marker');
        zeroBlocks = 0;

        verifyTarChecksum(header);
        const magic = header.subarray(257, 263).toString('ascii');
        if (magic !== 'ustar\0' && magic !== 'ustar ') throw new Error('Only USTAR full backup archives are supported');
        const name = readTarString(header, 0, 100);
        const prefix = readTarString(header, 345, 155);
        const archiveName = prefix ? prefix + '/' + name : name;
        const type = header[156];
        // POSIX permits both NUL and ASCII '0' for regular files. All other
        // entry types (including links and directories) remain intentionally rejected.
        if (type !== 0 && type !== 48) throw new Error('Links, directories, and special TAR entries are not allowed');
        const size = readTarOctal(header, 124, 12, 'entry size');
        if (size > limits.maxEntryBytes) throw new RangeError('TAR entry exceeds the configured size limit');
        entryCount++;
        if (entryCount > limits.maxEntries) throw new RangeError('Backup archive contains too many files');
        if (seen.has(archiveName)) throw new Error('Duplicate TAR entry: ' + archiveName);
        seen.add(archiveName);

        const target = resolveArchiveEntry(archiveName, destination, databaseFile, uploadsDirectory);
        const expectedParent = archiveName === 'database/rimaz-database.json' ? databaseDirectory : uploadsDirectory;
        if (path.dirname(target) !== expectedParent) throw new Error('TAR entry escaped its staging directory');
        const fd = fs.openSync(target, 'wx', 0o600);
        current = {
          fd, name: archiveName, target, size,
          remaining: size,
          padding: (TAR_BLOCK_SIZE - (size % TAR_BLOCK_SIZE)) % TAR_BLOCK_SIZE
        };
      }
    }

    if (current) {
      if (current.remaining === 0) closeCurrent();
      else throw new Error('Truncated TAR entry data');
    }
    if (!archiveEnded || paddingRemaining !== 0 || !databaseFile) {
      throw new Error('Full backup archive is incomplete or missing its database file');
    }
    const databaseStat = fs.lstatSync(databaseFile);
    if (!databaseStat.isFile() || databaseStat.isSymbolicLink()) throw new Error('Extracted database file is not a regular file');
    for (const entry of mediaFiles) {
      const stat = fs.lstatSync(entry.path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size !== entry.size) {
        throw new Error('Extracted media file failed integrity checks: ' + entry.name);
      }
    }
    // Persist directory entries as well as file contents before this staged tree
    // can be promoted to the live uploads/database paths.
    syncDirectory(databaseDirectory);
    syncDirectory(uploadsDirectory);
    syncDirectory(destination);
    return {
      databaseFile,
      uploadsDirectory,
      mediaFiles,
      mediaBytes,
      uncompressedBytes,
      entryCount
    };
  } catch (error) {
    if (current?.fd !== undefined) {
      try { fs.closeSync(current.fd); } catch (_) {}
    }
    // A rejected or interrupted archive must never leave a partially extracted
    // database or media tree behind on the persistent volume.
    try {
      const staged = stagingCreated ? fs.lstatSync(destination) : null;
      if (staged && staged.isDirectory() && !staged.isSymbolicLink()) {
        fs.rmSync(destination, { recursive: true, force: true });
      }
    } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        error.cleanupError = cleanupError;
      }
    }
    throw error;
  }
}

module.exports = { extractFullBackupArchive };
