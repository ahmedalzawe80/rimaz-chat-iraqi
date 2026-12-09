'use strict';

const MAX_NICKNAME_HISTORY = 100;

function normalizeNicknameHistory(value) {
  if (!Array.isArray(value)) return [];
  return value.map(item => {
    if (typeof item === 'string') {
      const name = item.trim();
      return name ? { name, recordedAt: 0 } : null;
    }
    if (!item || typeof item !== 'object') return null;
    const name = String(item.name || '').trim();
    if (!name) return null;
    const recordedAt = Number(item.recordedAt);
    return {
      name,
      recordedAt: Number.isFinite(recordedAt) && recordedAt > 0 ? recordedAt : 0
    };
  }).filter(Boolean).slice(-MAX_NICKNAME_HISTORY);
}

function recordNicknameChange(profile, previousName, nextName, recordedAt = Date.now()) {
  if (!profile || typeof profile !== 'object') return false;
  const previous = String(previousName || '').trim();
  const next = String(nextName || '').trim();
  if (!next || previous === next) return false;

  const history = normalizeNicknameHistory(profile.nicknameHistory);
  const at = Number.isFinite(Number(recordedAt)) && Number(recordedAt) > 0
    ? Number(recordedAt)
    : Date.now();

  if (!history.length && previous) history.push({ name: previous, recordedAt: at });
  if (history[history.length - 1]?.name !== next) {
    history.push({ name: next, recordedAt: at });
  }
  profile.nicknameHistory = history.slice(-MAX_NICKNAME_HISTORY);
  return true;
}

module.exports = { MAX_NICKNAME_HISTORY, normalizeNicknameHistory, recordNicknameChange };
