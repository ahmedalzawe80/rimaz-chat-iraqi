'use strict';

function registerPrivateTyping(socket, {
  isCurrentSessionSocket, siteModuleEnabled, canUsePrivateChat = () => true, accountKey, keyName,
  globalBanned, socketClientIp, getUser, getGuest, hasConnectedSessionForUser,
  profile, canMessageClosedPrivate, getIgnoredUsers, emitToUser,
  scheduleTimeout = setTimeout, cancelTimeout = clearTimeout
} = {}) {
  if (!socket || typeof socket.on !== 'function') throw new TypeError('socket.on is required');
  const functions = {
    isCurrentSessionSocket, siteModuleEnabled, canUsePrivateChat, accountKey, keyName,
    globalBanned, socketClientIp, getUser, getGuest, hasConnectedSessionForUser,
    profile, canMessageClosedPrivate, getIgnoredUsers, emitToUser,
    scheduleTimeout, cancelTimeout
  };
  for (const [name, value] of Object.entries(functions)) {
    if (typeof value !== 'function') throw new TypeError(`${name} must be a function`);
  }

  socket.on('private-typing', d => {
    const user = socket.data.user, sid = socket.data.sid;
    if (!user || !sid || !isCurrentSessionSocket(socket) || !siteModuleEnabled('privateChat') || !canUsePrivateChat(user)) return;
    const previous = String(socket.data.privateTypingTo || '');
    const requested = String(d?.to || '').trim();
    const typing = d?.typing === true;
    if (!typing) {
      if (socket.data.privateTypingTimer) cancelTimeout(socket.data.privateTypingTimer);
      socket.data.privateTypingTimer = null;
      socket.data.privateTypingTo = '';
      const recipient = previous || requested;
      if (recipient) emitToUser(recipient, 'private-typing', { from: user.name, typing: false });
      return;
    }

    const recipient = accountKey(requested);
    if (!recipient || keyName(requested) !== keyName(recipient)) return;
    if (globalBanned(user.name, socketClientIp(socket)) || (!getUser(recipient) && !getGuest(recipient)) || !hasConnectedSessionForUser(recipient)) return;
    if (profile(recipient).privateOpen === false && !canMessageClosedPrivate(user)) return;
    const ignored = (getIgnoredUsers(recipient) || []).some(name => keyName(name) === keyName(user.name));
    if (ignored) return;

    if (previous && keyName(previous) !== keyName(recipient)) emitToUser(previous, 'private-typing', { from: user.name, typing: false });
    if (socket.data.privateTypingTimer) cancelTimeout(socket.data.privateTypingTimer);
    socket.data.privateTypingTo = recipient;
    socket.data.privateTypingTimer = scheduleTimeout(() => {
      if (keyName(socket.data.privateTypingTo || '') !== keyName(recipient)) return;
      socket.data.privateTypingTimer = null;
      socket.data.privateTypingTo = '';
      emitToUser(recipient, 'private-typing', { from: user.name, typing: false });
    }, 3000);
    socket.data.privateTypingTimer.unref?.();
    emitToUser(recipient, 'private-typing', { from: user.name, typing: true });
  });
}

module.exports = { registerPrivateTyping };
