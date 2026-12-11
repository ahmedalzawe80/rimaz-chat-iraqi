'use strict';

const RANK_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const RANK_NAME_MAX_LENGTH = 48;
const RANK_ICON_MAX_LENGTH = 16;

function isValidRankId(value) {
  return typeof value === 'string' && RANK_ID_PATTERN.test(value);
}

function hasControlCharacters(value) {
  return Array.from(value).some(character => {
    const code = character.codePointAt(0);
    return code <= 31 || code === 127;
  });
}

function validateRankMetadata(input = {}) {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const icon = typeof input.icon === 'string' ? input.icon.trim() : '';
  const level = Number(input.level);
  if (!name || Array.from(name).length > RANK_NAME_MAX_LENGTH || hasControlCharacters(name)) {
    return { ok: false, error: 'اسم الرتبة مطلوب وبحد أقصى 48 حرفاً' };
  }
  if (!Number.isSafeInteger(level) || level < 0 || level > 9999) {
    return { ok: false, error: 'ترتيب الرتبة يجب أن يكون عدداً صحيحاً بين 0 و9999' };
  }
  if (Array.from(icon).length > RANK_ICON_MAX_LENGTH || hasControlCharacters(icon)) {
    return { ok: false, error: 'أيقونة الرتبة غير صحيحة' };
  }
  return { ok: true, value: { name, level, icon } };
}

function normalizeRankDefinitionCollection(db, {
  builtInDefinitions = [],
  normalizePermissionList = value => Array.isArray(value) ? [...new Set(value)] : [],
  defaultQuotas = {}
} = {}) {
  if (!db || typeof db !== 'object') throw new TypeError('database object is required');
  const source = Array.isArray(db.rankDefinitions) ? db.rankDefinitions : [];
  const byId = new Map();
  const issues = [];
  for (const definition of source) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
      issues.push({ reason: 'invalid-definition', definition });
      continue;
    }
    const id = String(definition.id || '');
    if (!isValidRankId(id)) {
      issues.push({ reason: 'invalid-id', definition });
      continue;
    }
    if (byId.has(id)) {
      issues.push({ reason: 'duplicate-id', definition });
      continue;
    }
    byId.set(id, definition);
  }

  for (const legacy of builtInDefinitions) {
    if (!byId.has(legacy.id)) {
      byId.set(legacy.id, {
        ...legacy,
        permissions: normalizePermissionList(legacy.permissions)
      });
    }
  }

  for (const [id, definition] of byId) {
    definition.id = id;
    definition.permissions = normalizePermissionList(definition.permissions);
    const legacyDefinition = builtInDefinitions.find(item => String(item?.id || '') === id);
    const savedLevel = Number(definition.level);
    definition.level = Number.isSafeInteger(savedLevel) && savedLevel >= 0 && savedLevel <= 9999
      ? savedLevel : (Number.isSafeInteger(Number(legacyDefinition?.level)) ? Number(legacyDefinition.level) : 0);
    const existingQuotas = definition.quotas && typeof definition.quotas === 'object' && !Array.isArray(definition.quotas)
      ? definition.quotas : {};
    definition.quotas = Object.fromEntries(Object.entries(defaultQuotas).map(([key, fallback]) => {
      const value = Number(existingQuotas[key]);
      return [key, Number.isSafeInteger(value) && value >= 0 && value <= 999999 ? value : fallback];
    }));
    delete definition.baseRole;
  }

  db.rankDefinitions = [...byId.values()];
  if (issues.length) {
    db.rankDefinitionMigrationIssues = [
      ...(Array.isArray(db.rankDefinitionMigrationIssues) ? db.rankDefinitionMigrationIssues : []),
      ...issues.map(issue => ({ ...issue, recordedAt: Date.now() }))
    ].slice(-500);
  }
  return { ranks: db.rankDefinitions, issues };
}

function createRankId(crypto, db, prefix = 'custom') {
  if (!crypto || typeof crypto.randomBytes !== 'function') throw new TypeError('crypto.randomBytes is required');
  const existing = new Set((Array.isArray(db?.rankDefinitions) ? db.rankDefinitions : []).map(item => String(item?.id || '')));
  for (let attempt = 0; attempt < 10; attempt++) {
    const id = prefix + '-' + crypto.randomBytes(8).toString('hex');
    if (isValidRankId(id) && !existing.has(id)) return id;
  }
  throw new Error('تعذر إنشاء معرّف فريد للرتبة');
}

module.exports = {
  RANK_ID_PATTERN,
  isValidRankId,
  validateRankMetadata,
  normalizeRankDefinitionCollection,
  createRankId
};
