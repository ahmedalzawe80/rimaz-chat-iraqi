'use strict';

function getWallPostCooldown({ posts, author, intervalMinutes, now = Date.now(), keyName = value => String(value || '').trim().toLowerCase() } = {}) {
  const minutes = typeof intervalMinutes === 'string' && intervalMinutes.trim() !== ''
    ? Number(intervalMinutes)
    : intervalMinutes;
  if (!Number.isSafeInteger(minutes) || minutes <= 0 || minutes > 1440) {
    return { remainingMs: 0, lastPostAt: 0, intervalMs: 0 };
  }
  const normalizedAuthor = keyName(author);
  if (!normalizedAuthor) return { remainingMs: 0, lastPostAt: 0, intervalMs: minutes * 60000 };
  let lastPostAt = 0;
  for (const post of Array.isArray(posts) ? posts : []) {
    if (keyName(post?.from) !== normalizedAuthor) continue;
    const at = Number(post?.at);
    if (Number.isSafeInteger(at) && at > lastPostAt) lastPostAt = at;
  }
  const intervalMs = minutes * 60000;
  return { remainingMs: lastPostAt ? Math.max(0, intervalMs - (Number(now) - lastPostAt)) : 0, lastPostAt, intervalMs };
}

module.exports = { getWallPostCooldown };
