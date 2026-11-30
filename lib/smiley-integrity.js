'use strict';

const fs = require('node:fs');
const path = require('node:path');

const LEGACY_CLASSIC_PATH = /^\/classic-smileys(?:-[^/]+)?\/([^/]+)$/;
const BUILTIN_PATH = /^\/smileys\/([^/]+)$/;
const UPLOAD_PATH = /^\/uploads\/([^/]+)$/;

function imageSignature(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  if (buffer.length >= 6 && (buffer.subarray(0, 6).toString('ascii') === 'GIF87a' || buffer.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'gif';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function expectedImageType(filename) {
  const extension = path.extname(filename).toLowerCase();
  return extension === '.jpeg' ? 'jpg' : extension.slice(1);
}

function inspectFile(directory, filename) {
  if (!/^[a-zA-Z0-9._-]{1,180}$/.test(filename) || path.basename(filename) !== filename) return { status: 'invalid-path' };
  const fullPath = path.join(directory, filename);
  let stat;
  try { stat = fs.lstatSync(fullPath); }
  catch (error) { return { status: error.code === 'ENOENT' ? 'missing' : 'unreadable', errorCode: String(error.code || 'UNKNOWN') }; }
  if (!stat.isFile() || stat.isSymbolicLink()) return { status: 'not-regular-file' };
  let fd;
  try {
    fd = fs.openSync(fullPath, 'r');
    const header = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
    const actualType = imageSignature(header.subarray(0, bytesRead));
    const expectedType = expectedImageType(filename);
    if (!actualType) return { status: 'invalid-image-signature', expectedType };
    if (actualType !== expectedType) return { status: 'extension-signature-mismatch', expectedType, actualType };
    return { status: 'file-present-signature-valid', actualType, sizeBytes: stat.size };
  } catch (error) {
    return { status: 'unreadable', errorCode: String(error.code || 'UNKNOWN') };
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}

function inspectSmileyCatalog(options = {}) {
  const smileys = Array.isArray(options.smileys) ? options.smileys : [];
  const builtinDirectory = options.builtinDirectory;
  const uploadDirectory = options.uploadDirectory;
  const builtinFiles = options.builtinFiles instanceof Set ? options.builtinFiles : new Set(options.builtinFiles || []);
  const aliases = options.aliases && typeof options.aliases === 'object' ? options.aliases : {};
  const maxResults = Number.isSafeInteger(options.maxResults) ? Math.max(1, Math.min(200, options.maxResults)) : 100;
  const counts = { total: smileys.length, textEmoji: 0, externalUrl: 0, dataImage: 0, healthyBuiltin: 0, healthyUpload: 0, missing: 0, invalid: 0, unsupported: 0 };
  const issues = [];
  const imageReferences = [];
  let imageReferenceCount = 0;
  const maxImageReferences = 500;
  const safeReference = value => {
    const raw = String(value || '').trim();
    if (raw.startsWith('http://') || raw.startsWith('https://')) { try { const url = new URL(raw); return url.origin + url.pathname; } catch (_) { return '[invalid remote URL]'; } }
    if (raw.startsWith('data:image/')) return raw.slice(0, 32) + '…';
    return raw.slice(0, 240);
  };
  const record = (index, item, status, details = {}) => {
    if (status === 'missing') counts.missing++;
    else if (status === 'invalid') counts.invalid++;
    else if (status === 'unsupported') counts.unsupported++;
    if (status !== 'healthy') {
      if (issues.length < maxResults) issues.push({ index, id: String(item?.id || '').slice(0, 80), name: String(item?.name || '').slice(0, 40), status, reference: safeReference(item?.icon), ...details });
    }
  };

  for (let index = 0; index < smileys.length; index++) {
    const item = smileys[index] || {};
    const icon = typeof item.icon === 'string' ? item.icon.trim() : '';
    if (!icon) { record(index, item, 'invalid', { reason: 'empty-icon' }); continue; }
    if (/^https?:\/\//i.test(icon)) { counts.externalUrl++; continue; }
    if (/^data:image\/(?:gif|png|jpeg|webp);base64,/i.test(icon)) {
      const match = icon.match(/^data:image\/(gif|png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);
      if (!match) { record(index, item, 'invalid', { reason: 'malformed-data-image' }); continue; }
      let bytes;
      try { bytes = Buffer.from(match[2], 'base64'); } catch (_) { bytes = Buffer.alloc(0); }
      const actualType = imageSignature(bytes);
      const declaredType = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
      if (!actualType || actualType !== declaredType) record(index, item, 'invalid', { reason: 'data-image-signature-mismatch', declaredType, actualType });
      else counts.dataImage++;
      continue;
    }
    const builtinMatch = BUILTIN_PATH.exec(icon) || LEGACY_CLASSIC_PATH.exec(icon);
    if (builtinMatch) {
      imageReferenceCount++;
      if (imageReferences.length < maxImageReferences) imageReferences.push({ id: String(item?.id || '').slice(0, 80), name: String(item?.name || '').slice(0, 40), reference: icon, source: 'builtin' });
      const requested = builtinMatch[1];
      const filename = aliases[requested] || requested;
      if (!builtinFiles.has(filename)) { record(index, item, 'invalid', { reason: 'unknown-builtin-file' }); continue; }
      const result = inspectFile(builtinDirectory, filename);
      if (result.status === 'file-present-signature-valid') counts.healthyBuiltin++;
      else record(index, item, result.status === 'missing' ? 'missing' : 'invalid', { source: 'builtin', filename, ...result });
      continue;
    }
    const uploadMatch = UPLOAD_PATH.exec(icon);
    if (uploadMatch) {
      imageReferenceCount++;
      if (imageReferences.length < maxImageReferences) imageReferences.push({ id: String(item?.id || '').slice(0, 80), name: String(item?.name || '').slice(0, 40), reference: icon, source: 'upload' });
      const result = inspectFile(uploadDirectory, uploadMatch[1]);
      if (result.status === 'file-present-signature-valid') counts.healthyUpload++;
      else record(index, item, result.status === 'missing' ? 'missing' : 'invalid', { source: 'upload', filename: uploadMatch[1], ...result });
      continue;
    }
    if (/^\p{Extended_Pictographic}/u.test(icon)) { counts.textEmoji++; continue; }
    record(index, item, 'unsupported', { reason: 'unrecognized-icon-reference' });
  }

  return { counts, issues, imageReferences, imageReferencesTruncated: imageReferenceCount > imageReferences.length, truncated: counts.missing + counts.invalid + counts.unsupported > issues.length };
}

module.exports = { imageSignature, inspectSmileyCatalog };
