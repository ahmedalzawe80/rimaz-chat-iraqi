'use strict';

const DEFAULT_RANK_QUOTAS = Object.freeze({
  kickDaily: 1000,
  announcementsDaily: 1000,
  fixedRooms: 1000,
  giftsDaily: 1000
});

function baghdadDayKey(timestamp) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Baghdad',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(timestamp));
}

function createRankQuotaPolicy({ db, accountKey, keyName, profile, rankDefinition, isOwner, now = Date.now }) {
  if (!db || typeof accountKey !== 'function' || typeof keyName !== 'function' ||
      typeof profile !== 'function' || typeof rankDefinition !== 'function' || typeof isOwner !== 'function') {
    throw new TypeError('rank quota policy dependencies are required');
  }

  function actorRank(actor) {
    if (!actor || isOwner(actor)) return null;
    const name = accountKey(actor.name);
    if (!name) return null;
    const memberProfile = profile(name);
    const rank = String(memberProfile?.rank || '');
    if (!rank || rank === 'none' || (memberProfile.rankUntil && Number(memberProfile.rankUntil) <= now())) return null;
    return rankDefinition(rank);
  }

  function quotaLimit(actor, field) {
    const definition = actorRank(actor);
    if (!definition) return null;
    const quotas = definition.quotas && typeof definition.quotas === 'object' ? definition.quotas : {};
    if (!Object.prototype.hasOwnProperty.call(quotas, field) || quotas[field] === null) return null;
    const value = Number(quotas[field]);
    return Number.isSafeInteger(value) && value >= 0 && value <= 999999 ? value : 0;
  }

  function consumeDaily(actor, field) {
    const limit = quotaLimit(actor, field);
    if (limit === null) return { ok: true, unlimited: true, rollback() {} };
    const name = accountKey(actor?.name);
    if (!name) return { ok: false, invalidActor: true };
    const day = baghdadDayKey(now());
    const hadUsageCollection = Object.prototype.hasOwnProperty.call(db, 'rankQuotaUsage');
    const previousValue = db.rankQuotaUsage;
    const previousCollection = previousValue && typeof previousValue === 'object' && !Array.isArray(previousValue)
      ? previousValue : {};
    const previousEntry = previousCollection[name];
    const currentCounts = previousEntry?.day === day && previousEntry.counts && typeof previousEntry.counts === 'object'
      ? previousEntry.counts : {};
    const used = Number.isSafeInteger(Number(currentCounts[field])) && Number(currentCounts[field]) >= 0
      ? Number(currentCounts[field]) : 0;
    if (used >= limit) return { ok: false, quotaExceeded: true, field, limit, used, remaining: 0 };
    db.rankQuotaUsage = {
      ...previousCollection,
      [name]: { day, counts: { ...currentCounts, [field]: used + 1 } }
    };
    let rolledBack = false;
    return {
      ok: true,
      field,
      limit,
      used: used + 1,
      remaining: Math.max(0, limit - used - 1),
      rollback() {
        if (rolledBack) return;
        rolledBack = true;
        if (hadUsageCollection) db.rankQuotaUsage = previousValue;
        else delete db.rankQuotaUsage;
      }
    };
  }

  function canPinFixedRoom(actor, room) {
    if (!actor || isOwner(actor)) return { ok: true, unlimited: true };
    if (room?.pinned === true) return { ok: true, alreadyPinned: true };
    const limit = quotaLimit(actor, 'fixedRooms');
    if (limit === null) return { ok: true, unlimited: true };
    const name = accountKey(actor.name);
    const used = (Array.isArray(db.rooms) ? db.rooms : []).filter(item =>
      item?.pinned === true && keyName(item.pinnedBy || item.owner || '') === keyName(name)
    ).length;
    if (used >= limit) return { ok: false, quotaExceeded: true, field: 'fixedRooms', limit, used, remaining: 0 };
    return { ok: true, field: 'fixedRooms', limit, used, remaining: Math.max(0, limit - used - 1) };
  }

  return { consumeDaily, canPinFixedRoom, quotaLimit };
}

module.exports = { DEFAULT_RANK_QUOTAS, baghdadDayKey, createRankQuotaPolicy };
