'use strict';

function projectLatestMemberActivity(items, {
  keyName,
  normalizeIp,
  anonymizeIpAddress,
  includeHidden = false,
  limit = 500
} = {}) {
  if (typeof keyName !== 'function' || typeof normalizeIp !== 'function' ||
      typeof anonymizeIpAddress !== 'function') {
    throw new TypeError('member activity projection requires identity and IP policies');
  }
  const max = Number.isSafeInteger(limit) ? Math.max(0, Math.min(500, limit)) : 500;
  if (max === 0) return [];
  const ordered = (Array.isArray(items) ? items : [])
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .slice()
    .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  const seen = new Set();
  const result = [];
  for (const item of ordered) {
    if (item.type !== 'member' || item.status === 'failed') continue;
    if (!includeHidden && ['hidden', 'ghost'].includes(String(item.mode || ''))) continue;
    const name = String(item.name || '').trim().slice(0, 32);
    const key = name ? keyName(name) : '';
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const normalizedIp = normalizeIp(item.ip || '');
    result.push({
      name,
      at: Number.isFinite(Number(item.at)) ? Number(item.at) : 0,
      ip: normalizedIp ? anonymizeIpAddress(normalizedIp) : '',
      agent: String(item.agent || '').slice(0, 180)
    });
    if (result.length >= max) break;
  }
  return result;
}

module.exports = { projectLatestMemberActivity };
