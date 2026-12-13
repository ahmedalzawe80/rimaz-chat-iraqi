'use strict';

function sameAccount(value, wanted, keyName) {
  return typeof value === 'string' && keyName(value) === wanted;
}

function removeNamedArrayItems(items, fields, wanted, keyName) {
  if (!Array.isArray(items)) return { value: items, removed: [] };
  const removed = [], kept = [];
  for (const item of items) {
    if (item && typeof item === 'object' && fields.some(field => sameAccount(item[field], wanted, keyName))) removed.push(item);
    else kept.push(item);
  }
  return { value: kept, removed };
}

function removeAccountReferences(db, name, type, keyName) {
  if (!db || typeof db !== 'object' || typeof keyName !== 'function') throw new TypeError('db and keyName are required');
  const canonicalName = String(name || '');
  const wanted = keyName(canonicalName);
  if (!wanted) throw new TypeError('A valid account name is required');

  const mediaUrls = new Set();
  const removedPostIds = new Set();
  const collectMedia = (value, seen = new Set()) => {
    if (typeof value === 'string') {
      if (value.startsWith('/uploads/') || value.startsWith('/api/private/media/')) mediaUrls.add(value);
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const child of Object.values(value)) collectMedia(child, seen);
  };

  const accountStore = type === 'guest' ? 'guests' : 'users';
  const account = db[accountStore]?.[canonicalName];
  if (!account) return { found: false, mediaUrls: [], removedSessions: [] };

  const accountKey = keyName(canonicalName);
  collectMedia(account);
  const originalKeys = Object.keys(db);
  for (const key of originalKeys) {
    if (key === 'users' || key === 'guests') continue;
    if (key === 'profiles' || key === 'accountPermissions' || key === 'notifications' ||
        key === 'wallReadAt' || key === 'privateHidden' || key === 'privateRead' || key === 'ignored' ||
        key === 'lastLike' || key === 'globalBans' || key === 'permissionOverrides') {
      const root = db[key];
      if (!root || typeof root !== 'object' || Array.isArray(root)) continue;
      for (const rootKey of Object.keys(root)) {
        if (keyName(rootKey) === accountKey) {
          if (key === 'profiles') {
            collectMedia(root[rootKey]);
          }
          delete root[rootKey];
          continue;
        }
        if (key === 'privateRead' && root[rootKey] && typeof root[rootKey] === 'object') {
          delete root[rootKey][accountKey];
          if (!Object.keys(root[rootKey]).length) delete root[rootKey];
        } else if (key === 'privateHidden' || key === 'ignored') {
          if (Array.isArray(root[rootKey])) root[rootKey] = root[rootKey].filter(item => !sameAccount(item, accountKey, keyName));
        } else if (key === 'notifications' && Array.isArray(root[rootKey])) {
          root[rootKey] = root[rootKey].filter(item => !sameAccount(item?.from, accountKey, keyName));
        } else if (key === 'lastLike') {
          try {
            const pair = JSON.parse(rootKey);
            if (Array.isArray(pair) && pair.some(item => sameAccount(item, accountKey, keyName))) delete root[rootKey];
          } catch (_) {}
        }
      }
    }
  }

  if (Array.isArray(db.messages)) {
    const removed = removeNamedArrayItems(db.messages, ['from'], accountKey, keyName);
    db.messages = removed.value;
    removed.removed.forEach(item => collectMedia(item));
  }

  const removedWall = [];
  if (Array.isArray(db.wall)) {
    const kept = [];
    for (const post of db.wall) {
      if (sameAccount(post?.from, accountKey, keyName)) {
        removedWall.push(post);
        removedPostIds.add(String(post?.id ?? ''));
        collectMedia(post);
      } else {
        if (Array.isArray(post?.likedBy)) post.likedBy = post.likedBy.filter(item => !sameAccount(item, accountKey, keyName));
        kept.push(post);
      }
    }
    db.wall = kept;
  }
  for (const postId of removedPostIds) {
    if (!postId) continue;
    if (db.wallLikes && typeof db.wallLikes === 'object') delete db.wallLikes[postId];
    if (db.wallComments && typeof db.wallComments === 'object') delete db.wallComments[postId];
  }
  for (const field of ['wallLikes', 'wallComments']) {
    const store = db[field];
    if (!store || typeof store !== 'object' || Array.isArray(store)) continue;
    for (const [postId, entries] of Object.entries(store)) {
      if (!Array.isArray(entries)) continue;
      const kept = [];
      for (const entry of entries) {
        const owned = typeof entry === 'string'
          ? sameAccount(entry, accountKey, keyName)
          : !!entry && ['from', 'name', 'author', 'by'].some(key => sameAccount(entry[key], accountKey, keyName));
        if (owned) {
          if (field === 'wallComments') collectMedia(entry);
        } else kept.push(entry);
      }
      store[postId] = kept;
    }
  }

  if (Array.isArray(db.privateMessages)) {
    const removed = removeNamedArrayItems(db.privateMessages, ['from', 'to'], accountKey, keyName);
    db.privateMessages = removed.value;
    removed.removed.forEach(item => collectMedia(item));
  }

  for (const field of ['loginHistory']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item => !sameAccount(item?.name, accountKey, keyName));
  }
  if (Array.isArray(db.chatFilter?.monitorLog)) db.chatFilter.monitorLog = db.chatFilter.monitorLog.filter(item => !sameAccount(item?.actor, accountKey, keyName));
  for (const field of ['rankAudit']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item =>
      !sameAccount(item?.member, accountKey, keyName) && !sameAccount(item?.by, accountKey, keyName));
  }
  if (Array.isArray(db.adminAuditLogs)) {
    const escaped = canonicalName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mention = escaped ? new RegExp('(^|[^\\p{L}\\p{N}_])' + escaped + '($|[^\\p{L}\\p{N}_])', 'iu') : null;
    db.adminAuditLogs = db.adminAuditLogs.filter(item =>
      !['actor', 'target', 'secondMember'].some(field => sameAccount(item?.[field], accountKey, keyName)) &&
      !(mention && typeof item?.details === 'string' && mention.test(item.details)));
  }
  for (const field of ['subscriptions']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item => !sameAccount(item?.name, accountKey, keyName));
  }
  for (const field of ['announcements', 'adCampaigns']) {
    if (!Array.isArray(db[field])) continue;
    const kept = [];
    for (const item of db[field]) {
      if (['from', 'name', 'createdBy', 'owner', 'by'].some(key => sameAccount(item?.[key], accountKey, keyName))) collectMedia(item);
      else kept.push(item);
    }
    db[field] = kept;
  }

  for (const field of ['roomBans', 'roomMutes', 'roomKicks']) {
    const root = db[field];
    if (!root || typeof root !== 'object' || Array.isArray(root)) continue;
    for (const [room, entries] of Object.entries(root)) {
      if (!Array.isArray(entries)) continue;
      root[room] = entries.filter(entry => {
        if (typeof entry === 'string') return !sameAccount(entry, accountKey, keyName);
        return !entry || !sameAccount(entry.name, accountKey, keyName);
      });
      if (!root[room].length) delete root[room];
    }
  }
  if (db.globalBans && typeof db.globalBans === 'object') delete db.globalBans[accountKey];
  if (db.globalIpBans && typeof db.globalIpBans === 'object') {
    for (const [ip, ban] of Object.entries(db.globalIpBans)) if (sameAccount(ban?.name, accountKey, keyName)) delete db.globalIpBans[ip];
  }

  if (db.memberNumbers && typeof db.memberNumbers === 'object') {
    delete db.memberNumbers[(type === 'guest' ? 'guest:' : 'member:') + accountKey];
    // Replace the registry object so the server rebuilds its cached serial-number counts.
    db.memberNumbers = { ...db.memberNumbers };
  }
  if (db.sessions && typeof db.sessions === 'object') {
    for (const [sid, session] of Object.entries(db.sessions)) {
      if (session?.type === type && sameAccount(session.name, accountKey, keyName)) delete db.sessions[sid];
    }
  }

  delete db[accountStore][canonicalName];
  if (type === 'member') {
    for (const [key, value] of Object.entries(db[accountStore])) {
      if (keyName(key) === accountKey) delete db[accountStore][key];
    }
  } else {
    for (const [key, value] of Object.entries(db[accountStore])) {
      if (keyName(key) === accountKey) delete db[accountStore][key];
    }
  }

  return { found: true, account, removedWallPosts: removedWall.length, mediaUrls: [...mediaUrls], removedSessions: [] };
}

module.exports = { removeAccountReferences };
'use strict';

function sameAccount(value, wanted, keyName) {
  return typeof value === 'string' && keyName(value) === wanted;
}

function removeNamedArrayItems(items, fields, wanted, keyName) {
  if (!Array.isArray(items)) return { value: items, removed: [] };
  const removed = [], kept = [];
  for (const item of items) {
    if (item && typeof item === 'object' && fields.some(field => sameAccount(item[field], wanted, keyName))) removed.push(item);
    else kept.push(item);
  }
  return { value: kept, removed };
}

function removeAccountReferences(db, name, type, keyName) {
  if (!db || typeof db !== 'object' || typeof keyName !== 'function') throw new TypeError('db and keyName are required');
  const canonicalName = String(name || '');
  const wanted = keyName(canonicalName);
  if (!wanted) throw new TypeError('A valid account name is required');

  const mediaUrls = new Set();
  const removedPostIds = new Set();
  const collectMedia = (value, seen = new Set()) => {
    if (typeof value === 'string') {
      if (value.startsWith('/uploads/') || value.startsWith('/api/private/media/')) mediaUrls.add(value);
      return;
    }
    if (!value || typeof value !== 'object' || seen.has(value)) return;
    seen.add(value);
    for (const child of Object.values(value)) collectMedia(child, seen);
  };

  const accountStore = type === 'guest' ? 'guests' : 'users';
  const account = db[accountStore]?.[canonicalName];
  if (!account) return { found: false, mediaUrls: [], removedSessions: [] };

  const accountKey = keyName(canonicalName);
  collectMedia(account);
  const originalKeys = Object.keys(db);
  for (const key of originalKeys) {
    if (key === 'users' || key === 'guests') continue;
    if (key === 'profiles' || key === 'accountPermissions' || key === 'notifications' ||
        key === 'wallReadAt' || key === 'privateHidden' || key === 'privateRead' || key === 'ignored' ||
        key === 'lastLike' || key === 'globalBans' || key === 'permissionOverrides') {
      const root = db[key];
      if (!root || typeof root !== 'object' || Array.isArray(root)) continue;
      for (const rootKey of Object.keys(root)) {
        if (keyName(rootKey) === accountKey) {
          if (key === 'profiles') {
            collectMedia(root[rootKey]);
          }
          delete root[rootKey];
          continue;
        }
        if (key === 'privateRead' && root[rootKey] && typeof root[rootKey] === 'object') {
          delete root[rootKey][accountKey];
          if (!Object.keys(root[rootKey]).length) delete root[rootKey];
        } else if (key === 'privateHidden' || key === 'ignored') {
          if (Array.isArray(root[rootKey])) root[rootKey] = root[rootKey].filter(item => !sameAccount(item, accountKey, keyName));
        } else if (key === 'notifications' && Array.isArray(root[rootKey])) {
          root[rootKey] = root[rootKey].filter(item => !sameAccount(item?.from, accountKey, keyName));
        } else if (key === 'lastLike') {
          try {
            const pair = JSON.parse(rootKey);
            if (Array.isArray(pair) && pair.some(item => sameAccount(item, accountKey, keyName))) delete root[rootKey];
          } catch (_) {}
        }
      }
    }
  }

  if (Array.isArray(db.messages)) {
    const removed = removeNamedArrayItems(db.messages, ['from'], accountKey, keyName);
    db.messages = removed.value;
    removed.removed.forEach(item => collectMedia(item));
  }

  const removedWall = [];
  if (Array.isArray(db.wall)) {
    const kept = [];
    for (const post of db.wall) {
      if (sameAccount(post?.from, accountKey, keyName)) {
        removedWall.push(post);
        removedPostIds.add(String(post?.id ?? ''));
        collectMedia(post);
      } else {
        if (Array.isArray(post?.likedBy)) post.likedBy = post.likedBy.filter(item => !sameAccount(item, accountKey, keyName));
        kept.push(post);
      }
    }
    db.wall = kept;
  }
  for (const postId of removedPostIds) {
    if (!postId) continue;
    if (db.wallLikes && typeof db.wallLikes === 'object') delete db.wallLikes[postId];
    if (db.wallComments && typeof db.wallComments === 'object') delete db.wallComments[postId];
  }
  for (const field of ['wallLikes', 'wallComments']) {
    const store = db[field];
    if (!store || typeof store !== 'object' || Array.isArray(store)) continue;
    for (const [postId, entries] of Object.entries(store)) {
      if (!Array.isArray(entries)) continue;
      const kept = [];
      for (const entry of entries) {
        const owned = typeof entry === 'string'
          ? sameAccount(entry, accountKey, keyName)
          : !!entry && ['from', 'name', 'author', 'by'].some(key => sameAccount(entry[key], accountKey, keyName));
        if (owned) {
          if (field === 'wallComments') collectMedia(entry);
        } else kept.push(entry);
      }
      store[postId] = kept;
    }
  }

  if (Array.isArray(db.privateMessages)) {
    const removed = removeNamedArrayItems(db.privateMessages, ['from', 'to'], accountKey, keyName);
    db.privateMessages = removed.value;
    removed.removed.forEach(item => collectMedia(item));
  }

  for (const field of ['loginHistory']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item => !sameAccount(item?.name, accountKey, keyName));
  }
  if (Array.isArray(db.chatFilter?.monitorLog)) db.chatFilter.monitorLog = db.chatFilter.monitorLog.filter(item => !sameAccount(item?.actor, accountKey, keyName));
  for (const field of ['rankAudit']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item =>
      !sameAccount(item?.member, accountKey, keyName) && !sameAccount(item?.by, accountKey, keyName));
  }
  if (Array.isArray(db.adminAuditLogs)) {
    const escaped = canonicalName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mention = escaped ? new RegExp('(^|[^\\p{L}\\p{N}_])' + escaped + '($|[^\\p{L}\\p{N}_])', 'iu') : null;
    db.adminAuditLogs = db.adminAuditLogs.filter(item =>
      !['actor', 'target', 'secondMember'].some(field => sameAccount(item?.[field], accountKey, keyName)) &&
      !(mention && typeof item?.details === 'string' && mention.test(item.details)));
  }
  for (const field of ['subscriptions']) {
    if (Array.isArray(db[field])) db[field] = db[field].filter(item => !sameAccount(item?.name, accountKey, keyName));
  }
  for (const field of ['announcements', 'adCampaigns']) {
    if (!Array.isArray(db[field])) continue;
    const kept = [];
    for (const item of db[field]) {
      if (['from', 'name', 'createdBy', 'owner', 'by'].some(key => sameAccount(item?.[key], accountKey, keyName))) collectMedia(item);
      else kept.push(item);
    }
    db[field] = kept;
  }

  for (const field of ['roomBans', 'roomMutes', 'roomKicks']) {
    const root = db[field];
    if (!root || typeof root !== 'object' || Array.isArray(root)) continue;
    for (const [room, entries] of Object.entries(root)) {
      if (!Array.isArray(entries)) continue;
      root[room] = entries.filter(entry => {
        if (typeof entry === 'string') return !sameAccount(entry, accountKey, keyName);
        return !entry || !sameAccount(entry.name, accountKey, keyName);
      });
      if (!root[room].length) delete root[room];
    }
  }
  // Keep shared rooms available, but remove the deleted account's ownership and pin attribution.
  if (Array.isArray(db.rooms)) {
    for (const room of db.rooms) {
      if (!room || typeof room !== 'object') continue;
      if (sameAccount(room.owner, accountKey, keyName)) room.owner = '';
      if (sameAccount(room.pinnedBy, accountKey, keyName)) {
        room.pinned = false;
        delete room.pinnedBy;
      }
    }
  }

  if (db.globalBans && typeof db.globalBans === 'object') delete db.globalBans[accountKey];
  if (db.globalIpBans && typeof db.globalIpBans === 'object') {
    for (const [ip, ban] of Object.entries(db.globalIpBans)) if (sameAccount(ban?.name, accountKey, keyName)) delete db.globalIpBans[ip];
  }

  if (db.memberNumbers && typeof db.memberNumbers === 'object') {
    delete db.memberNumbers[(type === 'guest' ? 'guest:' : 'member:') + accountKey];
    // Replace the registry object so the server rebuilds its cached serial-number counts.
    db.memberNumbers = { ...db.memberNumbers };
  }
  if (db.sessions && typeof db.sessions === 'object') {
    for (const [sid, session] of Object.entries(db.sessions)) {
      if (session?.type === type && sameAccount(session.name, accountKey, keyName)) delete db.sessions[sid];
    }
  }

  delete db[accountStore][canonicalName];
  if (type === 'member') {
    for (const [key, value] of Object.entries(db[accountStore])) {
      if (keyName(key) === accountKey) delete db[accountStore][key];
    }
  } else {
    for (const [key, value] of Object.entries(db[accountStore])) {
      if (keyName(key) === accountKey) delete db[accountStore][key];
    }
  }

  return { found: true, account, removedWallPosts: removedWall.length, mediaUrls: [...mediaUrls], removedSessions: [] };
}

module.exports = { removeAccountReferences };
