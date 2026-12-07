'use strict';

function resolveMemberDirectoryIp({ canViewLiveIp = false, canViewAuditIp = false, isOwner = false, higherRank = false, liveIp = '', lastLoginIp = '' } = {}) {
  if (isOwner || higherRank) return '';
  if (canViewLiveIp && liveIp) return String(liveIp).slice(0, 80);
  if (canViewAuditIp && lastLoginIp) return String(lastLoginIp).slice(0, 80);
  return '';
}

module.exports = { resolveMemberDirectoryIp };
