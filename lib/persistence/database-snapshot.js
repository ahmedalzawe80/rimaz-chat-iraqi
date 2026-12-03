'use strict';

function cloneDatabaseSnapshot(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (Buffer.isBuffer(value)) return Buffer.from(value);
  if (value instanceof Date) return new Date(value.getTime());
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : Object.create(null);
  seen.set(value, copy);
  for (const key of Object.keys(value)) copy[key] = cloneDatabaseSnapshot(value[key], seen);
  return copy;
}

module.exports = { cloneDatabaseSnapshot };
