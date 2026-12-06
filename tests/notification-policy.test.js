'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MEMBER_NOTIFICATION_EVENTS,
  isMemberNotificationsEnabled,
  shouldDeliverMemberEvent
} = require('../lib/profile/notification-policy');

test('member notifications default to enabled and only explicit false disables them', () => {
  assert.equal(isMemberNotificationsEnabled(undefined), true);
  assert.equal(isMemberNotificationsEnabled({}), true);
  assert.equal(isMemberNotificationsEnabled({ notificationsOpen: true }), true);
  assert.equal(isMemberNotificationsEnabled({ notificationsOpen: false }), false);
});

test('all user-facing notification events share the member preference', () => {
  for (const event of MEMBER_NOTIFICATION_EVENTS) {
    assert.equal(shouldDeliverMemberEvent({ notificationsOpen: true }, event), true, event);
    assert.equal(shouldDeliverMemberEvent({ notificationsOpen: false }, event), false, event);
  }
});

test('security/owner override is explicit and does not change the stored preference', () => {
  const closedProfile = { notificationsOpen: false };
  assert.equal(isMemberNotificationsEnabled(closedProfile, { force: true }), true);
  assert.equal(closedProfile.notificationsOpen, false);
  assert.equal(shouldDeliverMemberEvent(closedProfile, 'admin-action-notice', { force: true }), true);
});

test('state synchronization and enforcement events are not treated as notifications', () => {
  for (const event of ['profile-changed', 'likes-changed', 'vip-changed', 'kicked', 'error-msg', 'admin-moved-room', 'private-message']) {
    assert.equal(shouldDeliverMemberEvent({ notificationsOpen: false }, event), true, event);
  }
});
