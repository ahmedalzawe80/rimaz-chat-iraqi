'use strict';

function createPublicRetentionService({ db, retentionMs, save, emit, removeMedia, logger = console, now = Date.now } = {}) {
  if (!db || typeof db !== 'object') throw new TypeError('db must be an object');
  if (!Number.isFinite(retentionMs) || retentionMs < 1) throw new RangeError('retentionMs must be positive');
  if (typeof save !== 'function') throw new TypeError('save must be a function');
  if (typeof emit !== 'function') throw new TypeError('emit must be a function');
  if (typeof removeMedia !== 'function') throw new TypeError('removeMedia must be a function');
  if (!logger || typeof logger.error !== 'function' || typeof logger.log !== 'function') throw new TypeError('logger must provide error and log methods');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  async function cleanup(at = now()) {
    const cutoff = at - retentionMs;
    const expiredMessageIds = [];
    const expiredMedia = [];
    const previousMessagesValue = db.messages;
    const previousWallValue = db.wall;
    const previousWallLikesValue = db.wallLikes;
    const previousWallCommentsValue = db.wallComments;
    const previousWallLikesSnapshot = previousWallLikesValue && typeof previousWallLikesValue === 'object' && !Array.isArray(previousWallLikesValue)
      ? { ...previousWallLikesValue }
      : previousWallLikesValue;
    const previousWallCommentsSnapshot = previousWallCommentsValue && typeof previousWallCommentsValue === 'object' && !Array.isArray(previousWallCommentsValue)
      ? { ...previousWallCommentsValue }
      : previousWallCommentsValue;

    db.messages = (db.messages || []).filter(message => {
      const expired = message?.room === 'public' && Number(message.at || 0) > 0 &&
        Number(message.at) < cutoff && message.type !== 'announcement';
      if (expired) {
        expiredMessageIds.push(message.id);
        if (message.media?.url) expiredMedia.push(message.media.url);
      }
      return !expired;
    });

    const expiredWallIds = new Set();
    const keptWall = [];
    for (const post of (db.wall || [])) {
      if (Number(post?.at || 0) > 0 && Number(post.at) < cutoff) {
        expiredWallIds.add(String(post.id));
        if (post.media?.url) expiredMedia.push(post.media.url);
      } else {
        keptWall.push(post);
      }
    }
    db.wall = keptWall;

    for (const field of ['wallLikes', 'wallComments']) {
      const store = db[field];
      if (store && typeof store === 'object' && !Array.isArray(store)) {
        for (const id of expiredWallIds) delete store[id];
      }
    }

    if (!expiredMessageIds.length && !expiredWallIds.size) return;

    try {
      await save();
    } catch (error) {
      if (previousMessagesValue === undefined) delete db.messages;
      else db.messages = previousMessagesValue;
      if (previousWallValue === undefined) delete db.wall;
      else db.wall = previousWallValue;
      if (previousWallLikesValue === undefined) delete db.wallLikes;
      else db.wallLikes = previousWallLikesSnapshot;
      if (previousWallCommentsValue === undefined) delete db.wallComments;
      else db.wallComments = previousWallCommentsSnapshot;
      logger.error('12-hour public retention save failed:', error.message);
      return;
    }

    for (const id of expiredMessageIds) emit('message-deleted', { id });
    emit('wall-retention-cleaned', { ids: [...expiredWallIds] });
    for (const url of new Set(expiredMedia)) removeMedia(url);
    logger.log(`12-hour cleanup removed ${expiredMessageIds.length} public message(s), ${expiredWallIds.size} wall post(s).`);
  }

  return { cleanup };
}

module.exports = { createPublicRetentionService };
