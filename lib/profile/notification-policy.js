'use strict';

const MEMBER_NOTIFICATION_EVENTS = new Set([
  'notification',
  'like-received',
  'admin-action-notice',
  'gift',
  'rank-granted'
]);

function isMemberNotificationsEnabled(profile, options = {}) {
  return options.force === true || profile?.notificationsOpen !== false;
}

function shouldDeliverMemberEvent(profile, event, options = {}) {
  if (!MEMBER_NOTIFICATION_EVENTS.has(String(event || ''))) return true;
  return isMemberNotificationsEnabled(profile, options);
}

module.exports = {
  MEMBER_NOTIFICATION_EVENTS,
  isMemberNotificationsEnabled,
  shouldDeliverMemberEvent
};
