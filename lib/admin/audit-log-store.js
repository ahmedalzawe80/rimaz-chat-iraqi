'use strict';

function prependAdminAuditLog(existing, entry, limit = 500) {
  const previous = Array.isArray(existing) ? existing : [];
  const maximum = Number.isSafeInteger(limit) && limit > 0 ? limit : 500;
  return [entry, ...previous].slice(0, maximum);
}

module.exports = { prependAdminAuditLog };
