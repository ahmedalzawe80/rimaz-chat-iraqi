'use strict';

function reconcileSmileyCatalog(existing, defaults) {
  const saved = Array.isArray(existing) ? existing : [];
  const seeded = Array.isArray(defaults) ? defaults : [];
  const ids = new Set(saved.map(item => String(item?.id || '')).filter(Boolean));
  const missing = seeded.filter(item => item && item.id && !ids.has(String(item.id)));
  return { smileys: missing.length ? [...missing, ...saved] : saved, restoredCount: missing.length };
}

module.exports = { reconcileSmileyCatalog };
