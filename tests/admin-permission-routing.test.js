'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { permissionForAdminPath } = require('../lib/admin/permission-route-map');

const request = (method, path, body = {}) => ({ method, path, body });

test('admin data access requires at least one known capability and returns the current catalog keys', () => {
  const keys = ['users_view', 'member_nicknames_view', 'member_points_manage'];
  assert.deepEqual(permissionForAdminPath(request('GET', '/api/admin/data'), keys), keys);
});

test('rank listing and rank-definition mutation use distinct authorization boundaries', () => {
  assert.deepEqual(
    permissionForAdminPath(request('GET', '/api/admin/ranks')),
    ['rank_assign', 'rank_art_manage', 'member_decoration_manage']
  );
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/ranks/regular')), 'site_admin');
});

test('smiley integrity diagnostics accept health, site-admin or smiley-management capabilities', () => {
  assert.deepEqual(
    permissionForAdminPath(request('GET', '/api/admin/smiley-integrity')),
    ['health_view', 'site_admin', 'smileys_manage']
  );
});

test('member preference updates are mapped to the exact field permissions', () => {
  assert.equal(
    permissionForAdminPath(request('PATCH', '/api/admin/member-preferences/alice', { privateOpen: false })),
    'private_chat_manage'
  );
  assert.equal(
    permissionForAdminPath(request('PATCH', '/api/admin/member-preferences/alice', { notificationsOpen: true })),
    'member_notifications_manage'
  );
  assert.deepEqual(
    permissionForAdminPath(request('PATCH', '/api/admin/member-preferences/alice', { privateOpen: true, notificationsOpen: false })),
    ['private_chat_manage', 'member_notifications_manage']
  );
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-preferences/alice', {})), null);
});

test('member stats and member actions reject unknown operation names instead of falling back to panel access', () => {
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-stats/alice', { field: 'points' })), 'member_points_manage');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/member-nickname-reveal-log')), 'member_nicknames_log_clear');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-stats/alice', { field: 'likes' })), 'grant_likes');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-stats/alice', { field: 'role' })), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/member-action', { action: 'global-kick' })), 'global_kick');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/member-action', { action: 'unrecognized-action' })), null);
});

test('wall and room control routes fail closed for unknown operations', () => {
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/wall/control', { action: 'clear' })), 'wall_clear');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/wall/control', { action: 'unknown' })), null);
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/room/room-a')), 'room_edit');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/room/room-a/unknown')), null);
});

test('only registered site-settings endpoints inherit the site-admin capability boundary', () => {
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/site-settings/radio')), 'site_admin');
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/site-settings')), 'site_admin');
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/site-settings/not-registered')), null);
});

test('unmapped admin paths fail closed rather than inheriting panel_access', () => {
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/not-a-real-route')), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/not-a-real-route')), null);
});

test('member banner admin route requires its dedicated capability', () => {
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/member-banner/alice')), 'member_banner_manage');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/member-banner/alice')), 'member_banner_manage');
});


test('subscription, ad and control-center authorization maps only registered methods and route shapes', () => {
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/subscriptions')), 'subscriptions_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/subscriptions/plans')), 'subscriptions_manage');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/subscriptions/plans/plan-a')), 'subscriptions_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/subscriptions/assign')), 'subscriptions_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/subscriptions/cancel')), 'subscriptions_manage');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/subscriptions/not-registered')), null);
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/subscriptions/plans')), null);
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/ads')), 'ads_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/ads')), 'ads_manage');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/ads/campaign-a')), 'ads_manage');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/ads/campaign-a')), 'ads_manage');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/ads/not-registered/extra')), null);
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/control-center')), 'control_center_manage');
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/control-center')), 'control_center_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/control-center/unknown')), null);
});

test('rank definition route requires the registered mutation method and one id segment', () => {
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/ranks/regular')), 'site_admin');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/ranks/custom-rank')), 'site_admin');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/ranks/regular')), null);
  assert.equal(permissionForAdminPath(request('PUT', '/api/admin/ranks/regular/extra')), null);
});

test('member and room authorization maps only registered methods and exact route shapes', () => {
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/member-nicknames/alice')), 'member_nicknames_view');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/member-nicknames/alice')), null);
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/member-nicknames/alice/extra')), null);
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/profile/alice')), 'profile_edit');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/profile/alice')), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/profile/status')), 'member_status_manage');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/profile/status')), null);
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-account/alice')), 'member_account_lock');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/member-account/alice')), 'member_account_delete');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/member-account/alice')), null);
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-password/alice')), 'member_password_reset');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-stats/alice', { field: 'points' })), 'member_points_manage');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/member-stats/alice', { field: 'points' })), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/member-reconnect/alice')), 'member_reconnect');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/member-reconnect/alice')), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/room/room-a/pin')), 'room_pin');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/room/room-a/pin')), 'room_pin');
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/room/room-a/pin')), null);
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/room/room-a/lock')), 'room_lock');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/room/room-a/image')), 'room_image_manage');
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/room/room-a/image')), 'room_image_manage');
  assert.equal(permissionForAdminPath(request('POST', '/api/admin/room/room-a/image/delete')), 'room_image_manage');
  assert.equal(permissionForAdminPath(request('GET', '/api/admin/room/room-a/image')), null);
  assert.equal(permissionForAdminPath(request('DELETE', '/api/admin/room/room-a/extra')), null);
  assert.equal(permissionForAdminPath(request('PATCH', '/api/admin/member-banner/alice')), null);
});
