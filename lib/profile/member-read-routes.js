'use strict';

const { publicVirtualAccountPresence } = require('../admin/virtual-account-policy');

function registerMemberReadRoutes(app, dependencies) {
  if (!app || typeof app.get !== 'function') throw new TypeError('app.get is required');
  if (!dependencies || typeof dependencies.requireAuth !== 'function' || !dependencies.db || typeof dependencies.withChatPersistenceTransaction !== 'function' || typeof dependencies.saveAsync !== 'function' || typeof dependencies.profile !== 'function' || typeof dependencies.userLikes !== 'function' || typeof dependencies.visibleRooms !== 'function' || typeof dependencies.level !== 'function' || typeof dependencies.isAdmin !== 'function' || typeof dependencies.isOwner !== 'function' || typeof dependencies.isStaff !== 'function' || typeof dependencies.roleOf !== 'function' || typeof dependencies.vipActive !== 'function' || typeof dependencies.canNotice !== 'function' || typeof dependencies.canMedia !== 'function' || typeof dependencies.getOnlineUsers !== 'function' || typeof dependencies.buildPresenceContext !== 'function' || typeof dependencies.hasInvisibleActiveSession !== 'function' || typeof dependencies.keyName !== 'function' || typeof dependencies.getMemberNumber !== 'function' || typeof dependencies.isOwnerName !== 'function') {
    throw new TypeError('member read route dependencies are required');
  }
  const {
    requireAuth,
    db,
    withChatPersistenceTransaction,
    saveAsync,
    profile,
    userLikes,
    visibleRooms,
    level,
    isAdmin,
    isOwner,
    isStaff,
    roleOf,
    vipActive,
    canNotice,
    canMedia,
    getOnlineUsers,
    buildPresenceContext,
    hasInvisibleActiveSession,
    keyName,
    getMemberNumber,
    isOwnerName,
    logger = console
  } = dependencies;

  app.get('/api/state', requireAuth, async (req, res) => {
    const user = req.user;
    // A guest starts each fresh app entry with the default status; registered members keep their saved status.
    if (user.type === 'guest' && req.query.entry === '1') {
      await withChatPersistenceTransaction(async () => {
        const hadProfile = Object.prototype.hasOwnProperty.call(db.profiles, user.name);
        const current = profile(user.name);
        const previous = current.status;
        current.status = '(غير مسجل)';
        try {
          await saveAsync();
          return { ok: true };
        } catch (error) {
          if (hadProfile) current.status = previous;
          else delete db.profiles[user.name];
          logger.error('Guest entry status save failed:', error.message);
          return { error };
        }
      });
    }

    const likes = userLikes(user);
    const rooms = visibleRooms(user);
    res.json({
      user: {
        ...user,
        likes,
        level: level(likes),
        admin: isAdmin(user),
        owner: isOwner(user),
        staff: isStaff(user),
        role: roleOf(user),
        vip: vipActive(user.name),
        profile: profile(user.name),
        notice: canNotice(user),
        media: canMedia(user)
      },
      rooms,
      online: getOnlineUsers(user).map(member => ({
        name: member.name,
        type: member.type,
        likes: member.likes,
        level: member.level,
        profile: member.profile,
        online: true,
        role: member.role || roleOf(member),
        admin: isAdmin(member),
        vip: vipActive(member.name)
      }))
    });
  });

  app.get('/api/members', requireAuth, (req, res) => {
    const presence = buildPresenceContext();
    const online = new Map(getOnlineUsers(req.user, presence).map(member => [keyName(member.name), member]));
    const rows = [];
    const registeredKeys = new Set(Object.keys(db.users).map(keyName));
    const seenMemberKeys = new Set();

    for (const [name, user] of Object.entries(db.users)) {
      const normalized = keyName(name);
      if (hasInvisibleActiveSession(name, req.user, presence)) continue;
      if (seenMemberKeys.has(normalized)) continue;
      seenMemberKeys.add(normalized);
      const current = online.get(normalized);
      rows.push({
        name,
        type: 'member',
        memberNumber: getMemberNumber(name, 'member'),
        likes: Number(user.likes) || 0,
        points: Number(user.points) || 0,
        level: level(Number(user.likes) || 0),
        profile: profile(name),
        online: !!current,
        room: current?.room || '',
        countryCode: current?.countryCode || '',
        role: isOwnerName(name) ? 'owner' : 'member',
        vip: vipActive(name)
      });
    }

    for (const [name, guest] of Object.entries(db.guests)) {
      const normalized = keyName(name);
      if (registeredKeys.has(normalized) || seenMemberKeys.has(normalized) || hasInvisibleActiveSession(name, req.user, presence)) continue;
      const current = online.get(normalized);
      if (current) {
        seenMemberKeys.add(normalized);
        rows.push({
          name,
          type: 'guest',
          memberNumber: getMemberNumber(name, 'guest'),
          likes: Number(guest.likes) || 0,
          points: Number(guest.points) || 0,
          level: level(Number(guest.likes) || 0),
          profile: profile(name),
          online: true,
          room: current.room || '',
          countryCode: current.countryCode || '',
          ignoredByMe: (db.ignored?.[keyName(req.user.name)] || []).some(item => keyName(item) === normalized),
          role: isOwnerName(name) ? 'owner' : 'member',
          vip: false
        });
      }
    }

    const rank = member => {
      if (member.role === 'owner') return 0;
      const memberRank = member.profile?.rank || '';
      const rankOrder = {
        'admin-full': 1,
        'admin-shield': 2,
        'crown-gold': 3,
        'crown-silver': 4,
        'super-black': 5,
        'super-white': 6,
        'super-red': 7
      };
      if (rankOrder[memberRank] !== undefined) return rankOrder[memberRank];
      if (member.vip) return 8;
      if ((member.profile?.gifts || []).length) return 9;
      if (member.type === 'guest') return 11;
      return 10;
    };

    // Virtual accounts are a separate, explicitly labelled projection. They never
    // enter sessions, member/guest stores, room occupancy, or human online counts.
    for (const account of publicVirtualAccountPresence(db.virtualAccounts, db.rooms, [...Object.keys(db.users || {}), ...Object.keys(db.guests || {})], db.rankDefinitions)) {
      rows.push({
        name: account.name,
        displayName: account.displayName,
        type: 'virtual',
        virtualAccount: true,
        online: true,
        room: account.room,
        roomName: account.roomName,
        country: account.country,
        role: 'virtual',
        likes: 0,
        profile: {
          avatar: account.avatar,
          rank: account.rankLabel,
          status: account.status,
          rankColor: account.rankColor
        }
      });
    }

    rows.sort((a, b) => Number(!!a.virtualAccount) - Number(!!b.virtualAccount) ||
      (a.virtualAccount ? a.name.localeCompare(b.name, 'ar') : rank(a) - rank(b) || b.likes - a.likes || a.name.localeCompare(b.name, 'ar')));
    res.json(rows);
  });
}

module.exports = { registerMemberReadRoutes };
