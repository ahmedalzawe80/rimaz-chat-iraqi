'use strict';

function permissionForAdminPath(req, allPermissionKeys = []) {
  const path = String(req?.path || '');
  const method = String(req?.method || 'GET').toUpperCase();

  if (path === '/api/admin/data') return allPermissionKeys;
  if (path === '/api/admin/audit-logs') return method === 'DELETE' ? 'audit_clear' : 'audit_view';
  if (path.startsWith('/api/admin/subscriptions')) return 'subscriptions_manage';
  if (path.startsWith('/api/admin/ads')) return 'ads_manage';
  if (path.startsWith('/api/admin/control-center')) return 'control_center_manage';
  if (path === '/api/admin/chat-filter' || path === '/api/admin/chat-filter/monitor-log') return 'chat_filter_manage';
  if (path === '/api/admin/profile/status') return 'member_status_manage';
  if (path === '/api/admin/chat-tools/smiley-upload') return 'smileys_manage';
  if (path === '/api/admin/chat-tools') return method === 'GET' ? 'shortcuts_manage' : ['shortcuts_manage', 'smileys_manage'];
  if (path === '/api/admin/rank') return 'rank_assign';
  if (path === '/api/admin/ranks') return ['rank_assign', 'rank_art_manage', 'member_decoration_manage'];
  if (path.startsWith('/api/admin/ranks/')) return 'site_admin';
  if (path === '/api/admin/permissions') return 'permission_manage';
  if (path === '/api/admin/smiley-integrity') return ['health_view', 'site_admin', 'smileys_manage'];
  if (path.startsWith('/api/admin/member-nicknames/')) return 'member_nicknames_view';
  if (path.startsWith('/api/admin/member-ip/')) return 'member_ip';
  if (path.startsWith('/api/admin/member-account/')) return 'member_account_lock';
  if (path.startsWith('/api/admin/member-password/')) return 'member_password_reset';
  if (path.startsWith('/api/admin/member-reconnect/')) return 'member_reconnect';
  if (path.startsWith('/api/admin/member-preferences/')) {
    const permissions = [];
    if (req?.body?.privateOpen !== undefined) permissions.push('private_chat_manage');
    if (req?.body?.notificationsOpen !== undefined) permissions.push('member_notifications_manage');
    return permissions.length ? permissions : null;
  }
  if (path === '/api/admin/reset-likes') return 'reset_likes';
  if (path === '/api/admin/unban') return 'ban_room';
  if (path === '/api/admin/unmute') return 'mute_room';
  if (path === '/api/admin/kick') return 'kick_room';
  if (path === '/api/admin/mute') return 'mute_room';
  if (path === '/api/admin/ban') return 'ban_room';
  if (path === '/api/admin/member-action') {
    return ({
      'global-kick': 'global_kick',
      'global-ban': 'global_ban',
      kick: 'kick_room',
      ban: 'ban_room',
      mute: 'mute_room',
      'grant-like': 'grant_likes',
      'reset-likes': 'reset_likes',
      'grant-vip': 'vip',
      gift: 'gifts'
    })[String(req?.body?.action || '')] || null;
  }
  if (path.startsWith('/api/admin/member-stats/')) {
    if (req?.body?.field === 'likes') return 'grant_likes';
    if (req?.body?.field === 'points') return 'member_points_manage';
    return null;
  }
  if (path === '/api/admin/grant-like') return 'grant_likes';
  if (path === '/api/admin/broadcast') return 'announcement_post';
  if (path.startsWith('/api/admin/announcement/')) return 'announcement_delete';
  if (path.startsWith('/api/admin/message/')) return 'messages_delete';
  if (path === '/api/admin/move-member') return 'room_move';
  if (path.startsWith('/api/admin/wall/control')) {
    const action = String(req?.body?.action || '');
    if (action === 'stop') return 'wall_stop';
    if (action === 'restart') return 'wall_restart';
    if (action === 'clear') return 'wall_clear';
    if (action === 'delete-user') return 'wall_delete_user';
    return null;
  }
  if (path.startsWith('/api/admin/room')) {
    if (path === '/api/admin/room' && method === 'POST') return 'room_create';
    if (/\/pin$/.test(path)) return 'room_pin';
    if (/\/lock$/.test(path)) return 'room_lock';
    if (/\/image(?:\/delete)?$/.test(path)) return 'room_image_manage';
    if (method === 'DELETE' && /^\/api\/admin\/room\/[^/]+$/.test(path)) return 'room_delete';
    if (method === 'PATCH') return 'room_edit';
    return null;
  }
  if (path.startsWith('/api/admin/profile/')) return 'profile_edit';
  if (path.startsWith('/api/admin/avatar/')) return 'avatar_delete';
  if (path === '/api/admin/welcome-messages') return 'welcome_manage';
  if (path === '/api/admin/gift-vip' || path.startsWith('/api/admin/vip/')) return 'vip';
  if (path === '/api/admin/gift' || path === '/api/admin/gift/delete') return 'gifts';
  if (path === '/api/admin/gifts/catalog' || path.startsWith('/api/admin/gifts/catalog/')) return 'gift_catalog_manage';
  if (path === '/api/admin/rank-art') return ['rank_art_manage', 'member_decoration_manage'];
  if (path.startsWith('/api/admin/rank-art/')) return 'rank_art_manage';
  if (path === '/api/admin/ranks') return ['rank_assign', 'rank_art_manage', 'member_decoration_manage'];
  if (path.startsWith('/api/admin/chat-banners')) return 'chat_banners_manage';
  if (path === '/api/admin/member-decoration') return 'member_decoration_manage';
  if (path.startsWith('/api/admin/bots')) return 'bots_manage';
  if (path.startsWith('/api/admin/virtual-accounts')) return 'virtual_accounts_manage';
  if (path.startsWith('/api/admin/account-permissions/')) return 'permission_manage';
  if (path.startsWith('/api/admin/site-assets/')) return 'site_identity_manage';
  if (path === '/api/admin/site-settings' || path === '/api/admin/login-history' || path === '/api/admin/client-access') return 'site_admin';
  if (path === '/api/admin/health' || path === '/api/admin/media-integrity') return ['health_view', 'site_admin'];
  if (path === '/api/admin/backup/snapshots' || path.startsWith('/api/admin/backup/snapshots/')) return 'backup_manage';
  if (path.startsWith('/api/admin/backup/')) return 'site_admin';
  if (path.startsWith('/api/admin/restore/full/')) return 'site_admin';
  if (path.startsWith('/api/admin/restore/database/')) return 'site_admin';
  return null;
}

module.exports = { permissionForAdminPath };
