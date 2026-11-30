'use strict';

function versionBuiltinSmileyUrl(value, options = {}) {
  const source = String(value ?? '');
  const match = source.match(/^\/(?:smileys|classic-smileys(?:-[^/]+)?)\/([^/?#]+)(?:[?#].*)?$/);
  if (!match) return source;

  let file;
  try { file = decodeURIComponent(match[1]); }
  catch { return source; }

  const files = options.files instanceof Set ? options.files : new Set(options.files || []);
  const aliases = options.aliases && typeof options.aliases === 'object' ? options.aliases : {};
  const target = aliases[file] || file;
  if (!files.has(target)) return source;

  const revision = String(options.revision ?? '').trim();
  if (!revision) throw new TypeError('A non-empty smiley asset revision is required.');
  return `/smileys/${encodeURIComponent(target)}?v=${encodeURIComponent(revision)}`;
}

module.exports = { versionBuiltinSmileyUrl };
