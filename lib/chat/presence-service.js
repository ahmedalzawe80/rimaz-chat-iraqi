'use strict';

function requireFunction(dependencies, name) {
  if (typeof dependencies[name] !== 'function') {
    throw new TypeError(`createPresenceService requires ${name}`);
  }
}

function createPresenceService(dependencies = {}) {
  const requiredMaps = ['socketUsers', 'sessions', 'roomSockets'];
  for (const name of requiredMaps) {
    if (!(dependencies[name] instanceof Map)) {
      throw new TypeError(`createPresenceService requires ${name} Map`);
    }
  }
  for (const name of ['io']) {
    if (!dependencies[name]?.sockets?.sockets?.get) {
      throw new TypeError(`createPresenceService requires ${name}.sockets.sockets.get`);
    }
  }
  for (const name of [
    'getRooms', 'getDatabase', 'keyName', 'isOwner', 'hasPermission', 'roleOf',
    'sessionUser', 'profile', 'userLikes', 'memberNumberIdentity', 'level', 'socketBySession'
  ]) requireFunction(dependencies, name);

  const {
    socketUsers, io, sessions, getRooms, getDatabase, keyName, isOwner, hasPermission,
    roleOf, sessionUser, profile, userLikes, memberNumberIdentity, level, roomSockets,
    socketBySession
  } = dependencies;

  function buildPresenceContext() {
    const socketsBySid = new Map();
    const activeEntries = [];
    const sessionsBySid = new Map();
    const sessionsByAccount = new Map();
    const activeByRoom = new Map();
    for (const [sid, active] of socketUsers) {
      const socket = active?.socketId ? io.sockets.sockets.get(active.socketId) : null;
      const user = sessions.get(sid);
      if (!socket?.connected || socket.data?.sid !== sid || !user || socket.id !== active.socketId) continue;
      socketsBySid.set(sid, socket);
      activeEntries.push([sid, user]);
      sessionsBySid.set(sid, user);
      const roomKey = String(active.room || user.room || '');
      if (roomKey) {
        let roomEntries = activeByRoom.get(roomKey);
        if (!roomEntries) activeByRoom.set(roomKey, roomEntries = []);
        roomEntries.push([sid, user]);
      }
      const accountKey = keyName(user.name);
      let group = sessionsByAccount.get(accountKey);
      if (!group) sessionsByAccount.set(accountKey, group = []);
      group.push(user);
    }
    const ghostAccounts = new Set();
    for (const [accountKey, group] of sessionsByAccount) {
      if (group.some(user => user.ghost)) ghostAccounts.add(accountKey);
    }
    activeEntries.sort((a, b) =>
      Number(socketUsers.get(b[0])?.joinedAt || 0) - Number(socketUsers.get(a[0])?.joinedAt || 0)
    );
    return { socketsBySid, activeEntries, sessionsBySid, sessionsByAccount, activeByRoom, ghostAccounts };
  }

  function canSeePresence(viewer, target, context = null) {
    if (!target) return false;
    if (viewer && keyName(viewer.name) === keyName(target.name)) return true;
    const accountKey = keyName(target.name);
    const hasGhostSession = context
      ? context.ghostAccounts.has(accountKey)
      : [...buildPresenceContext().sessionsBySid.values()].some(user =>
        keyName(user.name) === accountKey && user.ghost
      );
    if (hasGhostSession) return false;
    if (target.ghost) return false;
    if (target.hidden) return !!viewer && (isOwner(viewer) || hasPermission(viewer, 'presence_hidden_view'));
    return true;
  }

  function canSeePresenceNotice(viewer, notice) {
    if (!notice || notice.presenceVisibility !== 'staff') return true;
    return !!viewer && (
      keyName(viewer.name) === keyName(notice.from) ||
      isOwner(viewer) ||
      hasPermission(viewer, 'presence_hidden_view')
    );
  }

  function onlineInRoom(room, viewer = null, context = null) {
    context = context || buildPresenceContext();
    const seen = new Set();
    for (const [, user] of (context.activeByRoom?.get(String(room)) || [])) {
      if (!canSeePresence(viewer, user, context)) continue;
      const account = keyName(user.name);
      if (account) seen.add(account);
    }
    return seen.size;
  }

  function visibleRooms(viewer, context = null) {
    context = context || buildPresenceContext();
    return getRooms().map(room => {
      const { passwordHash, pinnedBy, ...safe } = room;
      return { ...safe, locked: !!passwordHash, online: onlineInRoom(room.id, viewer, context) };
    }).sort((left, right) => Number(right.pinned === true) - Number(left.pinned === true));
  }

  function hasInvisibleActiveSession(name, viewer, context = null) {
    context = context || buildPresenceContext();
    const active = context.sessionsByAccount.get(keyName(name)) || [];
    return active.length > 0 && !active.some(user => canSeePresence(viewer, user, context));
  }

  function countryCodeFromSocket(socket) {
    const headers = socket?.handshake?.headers || {};
    const candidates = [
      headers['cf-ipcountry'], headers['x-country-code'], headers['x-vercel-ip-country'],
      headers['fly-client-country'], headers['cloudfront-viewer-country']
    ];
    for (const candidate of candidates) {
      const code = String(candidate || '').trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') return code;
    }
    return '';
  }

  function getOnlineUsers(viewer = null, context = null) {
    context = context || buildPresenceContext();
    const result = [], seen = new Set();
    const database = getDatabase();
    for (const [sid, user] of context.activeEntries) {
      if (!canSeePresence(viewer, user, context)) continue;
      // The context is newest-first; keep the first visible tab for each account.
      const accountKey = keyName(user.name);
      if (seen.has(accountKey)) continue;
      seen.add(accountKey);
      const role = roleOf(user);
      const socket = context.socketsBySid.get(sid);
      const active = socketUsers.get(sid);
      const userProfile = profile(user.name);
      const likes = userLikes(user);
      result.push({
        ...user,
        memberNumber: Number(user.memberNumber || database.memberNumbers?.[memberNumberIdentity(user.name, user.type)] || 0),
        role,
        owner: role === 'owner',
        admin: ['owner', 'admin'].includes(role),
        staff: ['owner', 'admin', 'banner', 'super'].includes(role),
        panelAccess: role === 'owner' || hasPermission(user, 'panel_access'),
        room: active?.room || user.room || '',
        countryCode: countryCodeFromSocket(socket),
        displayName: userProfile.displayName || String(user.name || '').trim().replace(/\s+/g, ' ').slice(0, 32),
        likes,
        level: level(likes),
        profile: userProfile
      });
    }
    return result;
  }

  function emitState() {
    const context = buildPresenceContext();
    for (const socket of context.socketsBySid.values()) {
      const viewer = sessionUser(socket.data?.sid);
      if (!viewer) continue;
      socket.emit('live-state', {
        online: getOnlineUsers(viewer, context),
        rooms: visibleRooms(viewer, context)
      });
    }
  }

  function emitPresenceToRoom(room, notice) {
    for (const sid of (roomSockets.get(room) || [])) {
      const viewer = sessionUser(sid);
      if (canSeePresenceNotice(viewer, notice)) socketBySession(sid)?.emit('message', notice);
    }
  }

  return {
    buildPresenceContext, canSeePresence, canSeePresenceNotice, visibleRooms,
    hasInvisibleActiveSession, countryCodeFromSocket, getOnlineUsers, onlineInRoom,
    emitState, emitPresenceToRoom
  };
}

module.exports = { createPresenceService };
