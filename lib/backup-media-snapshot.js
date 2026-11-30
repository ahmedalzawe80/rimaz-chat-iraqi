'use strict';
const fs = require('node:fs');
const path = require('node:path');
const UPLOAD_URL = /^\/uploads\/([a-zA-Z0-9._-]{1,180})$/;

const MEDIA_REFERENCE_FIELDS = new Set(['url', 'image', 'avatar', 'banner', 'bannerUrl', 'icon', 'cover', 'background', 'giftImage', 'artUrl', 'customDecorationImage']);
const SAFE_PATH_KEYS = new Set(['users','guests','profiles','messages','wall','announcements','adCampaigns','rankArtCatalog','rankDefinitions','giftCatalog','vipGiftCatalog','customSmileys','rooms','media','profile','decoration','rankArt',...MEDIA_REFERENCE_FIELDS]);
function collectReferencedUploadNames(database) {
  const names = new Set(), seen = new Set(), pending = [{ value: database, key: '' }];
  while (pending.length) {
    const { value, key } = pending.pop();
    if (typeof value === 'string') {
      if (!MEDIA_REFERENCE_FIELDS.has(key)) continue;
      const match = UPLOAD_URL.exec(value);
      if (match && path.basename(match[1]) === match[1]) names.add(match[1]);
      continue;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const child of value) pending.push({ value: child, key });
    } else {
      for (const [childKey, child] of Object.entries(value)) pending.push({ value: child, key: childKey });
    }
  }
  return [...names].sort();
}
function collectReferencedUploadReferences(database, options = {}) {
  const maxLocationsPerFile = Number.isSafeInteger(options.maxLocationsPerFile)
    ? Math.max(0, Math.min(32, options.maxLocationsPerFile)) : 8;
  const references = new Map(), seen = new Set();
  const pending = [{ value: database, key: '', location: '
  const { database, uploadDirectory, dataDirectory } = options;
  if (!database || typeof database !== 'object' || Array.isArray(database)) throw new TypeError('A database snapshot is required');
  if (typeof uploadDirectory !== 'string' || !uploadDirectory || typeof dataDirectory !== 'string' || !dataDirectory) throw new TypeError('Upload and data directories are required');
  const directory = fs.mkdtempSync(path.join(dataDirectory, '.rimaz-backup-media-'));
  const entries = [];
  try {
    fs.chmodSync(directory, 0o700);
    const missing = [];
    const invalid = [];
    let firstUnreadableCause = null;
    const filenames = collectReferencedUploadNames(database);
    for (const filename of filenames) {
      const source = path.join(uploadDirectory, filename);
      let sourceStat;
      try { sourceStat = fs.lstatSync(source); }
      catch (error) {
        missing.push(error.code === 'ENOENT' ? filename : filename + ' (' + error.code + ')');
        if (error.code !== 'ENOENT' && !firstUnreadableCause) firstUnreadableCause = error;
        continue;
      }
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) invalid.push(filename);
    }
    if (missing.length || invalid.length) {
      const details = [];
      if (missing.length) details.push('Referenced public upload is missing or unreadable: ' + missing.join(', '));
      if (invalid.length) details.push('Referenced public upload is not a regular file: ' + invalid.join(', '));
      const message = 'Backup media integrity check failed. ' + details.join('; ');
      throw firstUnreadableCause ? new Error(message, { cause: firstUnreadableCause }) : new Error(message);
    }
    for (const filename of filenames) {
      const source = path.join(uploadDirectory, filename);
      let sourceStat;
      try { sourceStat = fs.lstatSync(source); }
      catch (error) { throw new Error('Referenced public upload disappeared during backup snapshot: ' + filename, { cause: error }); }
      const target = path.join(directory, filename);
      try { fs.linkSync(source, target); }
      catch (error) { throw new Error('Could not snapshot referenced public upload: ' + filename, { cause: error }); }
      const snapshotStat = fs.lstatSync(target);
      if (!snapshotStat.isFile() || snapshotStat.isSymbolicLink() || snapshotStat.dev !== sourceStat.dev || snapshotStat.ino !== sourceStat.ino) {
        fs.unlinkSync(target);
        throw new Error('Referenced public upload changed while the backup snapshot was being created: ' + filename);
      }
      entries.push({ name: 'uploads/' + filename, disk: target, size: snapshotStat.size, mtime: snapshotStat.mtimeMs });
    }
    let cleaned = false;
    return {
      entries,
      directory,
      cleanup() {
        if (cleaned) return;
        cleaned = true;
        fs.rmSync(directory, { recursive: true, force: true });
      }
    };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}
module.exports = { collectReferencedUploadNames, collectReferencedUploadReferences, auditReferencedUploads, createBackupMediaSnapshot };
, depth: 0 }];
  while (pending.length) {
    const { value, key, location, depth } = pending.pop();
    if (typeof value === 'string') {
      if (!MEDIA_REFERENCE_FIELDS.has(key)) continue;
      const match = UPLOAD_URL.exec(value);
      if (!match || path.basename(match[1]) !== match[1]) continue;
      let entry = references.get(match[1]);
      if (!entry) {
        entry = { filename: match[1], referenceCount: 0, locations: [] };
        references.set(match[1], entry);
      }
      entry.referenceCount++;
      if (entry.locations.length < maxLocationsPerFile && !entry.locations.includes(location)) entry.locations.push(location);
      continue;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (const child of value) pending.push({ value: child, key, location: location + '[*]', depth: depth + 1 });
    } else {
      for (const [childKey, child] of Object.entries(value)) {
        const segment = depth === 0 || SAFE_PATH_KEYS.has(childKey) ? childKey : '*';
        pending.push({ value: child, key: childKey, location: location + '.' + segment, depth: depth + 1 });
      }
    }
  }
  return [...references.values()].sort((a, b) => a.filename.localeCompare(b.filename));
}

function auditReferencedUploads(options = {}) {
  const { database, uploadDirectory } = options;
  if (!database || typeof database !== 'object' || Array.isArray(database)) throw new TypeError('A database snapshot is required');
  if (typeof uploadDirectory !== 'string' || !uploadDirectory) throw new TypeError('An upload directory is required');
  const maxResults = Number.isSafeInteger(options.maxResults) ? Math.max(1, Math.min(500, options.maxResults)) : 100;
  const references = collectReferencedUploadReferences(database, options);
  const missing = [], invalid = [], unreadable = [];
  let healthyFileCount = 0;
  for (const reference of references) {
    try {
      const stat = fs.lstatSync(path.join(uploadDirectory, reference.filename));
      if (!stat.isFile() || stat.isSymbolicLink()) invalid.push(reference);
      else healthyFileCount++;
    } catch (error) {
      const entry = { ...reference, errorCode: String(error.code || 'UNKNOWN') };
      if (error.code === 'ENOENT') missing.push(entry);
      else unreadable.push(entry);
    }
  }
  return {
    referencedFileCount: references.length, healthyFileCount,
    missingCount: missing.length, invalidCount: invalid.length, unreadableCount: unreadable.length,
    missing: missing.slice(0, maxResults), invalid: invalid.slice(0, maxResults),
    unreadable: unreadable.slice(0, maxResults),
    truncated: missing.length > maxResults || invalid.length > maxResults || unreadable.length > maxResults
  };
}

function createBackupMediaSnapshot(options = {}) {
  const { database, uploadDirectory, dataDirectory } = options;
  if (!database || typeof database !== 'object' || Array.isArray(database)) throw new TypeError('A database snapshot is required');
  if (typeof uploadDirectory !== 'string' || !uploadDirectory || typeof dataDirectory !== 'string' || !dataDirectory) throw new TypeError('Upload and data directories are required');
  const directory = fs.mkdtempSync(path.join(dataDirectory, '.rimaz-backup-media-'));
  const entries = [];
  try {
    fs.chmodSync(directory, 0o700);
    const missing = [];
    const invalid = [];
    let firstUnreadableCause = null;
    const filenames = collectReferencedUploadNames(database);
    for (const filename of filenames) {
      const source = path.join(uploadDirectory, filename);
      let sourceStat;
      try { sourceStat = fs.lstatSync(source); }
      catch (error) {
        missing.push(error.code === 'ENOENT' ? filename : filename + ' (' + error.code + ')');
        if (error.code !== 'ENOENT' && !firstUnreadableCause) firstUnreadableCause = error;
        continue;
      }
      if (!sourceStat.isFile() || sourceStat.isSymbolicLink()) invalid.push(filename);
    }
    if (missing.length || invalid.length) {
      const details = [];
      if (missing.length) details.push('Referenced public upload is missing or unreadable: ' + missing.join(', '));
      if (invalid.length) details.push('Referenced public upload is not a regular file: ' + invalid.join(', '));
      const message = 'Backup media integrity check failed. ' + details.join('; ');
      throw firstUnreadableCause ? new Error(message, { cause: firstUnreadableCause }) : new Error(message);
    }
    for (const filename of filenames) {
      const source = path.join(uploadDirectory, filename);
      let sourceStat;
      try { sourceStat = fs.lstatSync(source); }
      catch (error) { throw new Error('Referenced public upload disappeared during backup snapshot: ' + filename, { cause: error }); }
      const target = path.join(directory, filename);
      try { fs.linkSync(source, target); }
      catch (error) { throw new Error('Could not snapshot referenced public upload: ' + filename, { cause: error }); }
      const snapshotStat = fs.lstatSync(target);
      if (!snapshotStat.isFile() || snapshotStat.isSymbolicLink() || snapshotStat.dev !== sourceStat.dev || snapshotStat.ino !== sourceStat.ino) {
        fs.unlinkSync(target);
        throw new Error('Referenced public upload changed while the backup snapshot was being created: ' + filename);
      }
      entries.push({ name: 'uploads/' + filename, disk: target, size: snapshotStat.size, mtime: snapshotStat.mtimeMs });
    }
    let cleaned = false;
    return {
      entries,
      directory,
      cleanup() {
        if (cleaned) return;
        cleaned = true;
        fs.rmSync(directory, { recursive: true, force: true });
      }
    };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}
module.exports = { collectReferencedUploadNames, createBackupMediaSnapshot };
