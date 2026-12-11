'use strict';

function permissionForAdminPath(req,ALL_PERMISSION_KEYS=[]){
  const p=req.path;
  if(p==='/api/admin/data')return ALL_PERMISSION_KEYS;
  if(p==='/api/admin/audit-logs')return req.method==='DELETE'?'audit_clear':'audit_view';
  if(p==='/api/admin/subscriptions'&&req.method==='GET')return 'subscriptions_manage';
  if(p==='/api/admin/subscriptions/plans'&&req.method==='POST')return 'subscriptions_manage';
  if(/^\/api\/admin\/subscriptions\/plans\/[^/]+$/.test(p)&&req.method==='DELETE')return 'subscriptions_manage';
  if((p==='/api/admin/subscriptions/assign'||p==='/api/admin/subscriptions/cancel')&&req.method==='POST')return 'subscriptions_manage';
  if(p==='/api/admin/ads'&&['GET','POST'].includes(req.method))return 'ads_manage';
  if(/^\/api\/admin\/ads\/[^/]+$/.test(p)&&['PATCH','DELETE'].includes(req.method))return 'ads_manage';
  if(p==='/api/admin/control-center'&&['GET','PUT'].includes(req.method))return 'control_center_manage';
  if(p==='/api/admin/chat-filter'||p==='/api/admin/chat-filter/monitor-log')return 'chat_filter_manage';
  if(p==='/api/admin/profile/status')return 'member_status_manage';
  if(p==='/api/admin/chat-tools/smiley-upload')return 'smileys_manage';
  if(p==='/api/admin/chat-tools')return req.method==='GET'?'shortcuts_manage':['shortcuts_manage','smileys_manage'];
  if(p==='/api/admin/rank')return 'rank_assign';
  if(p==='/api/admin/ranks')return ['rank_assign','rank_art_manage','member_decoration_manage'];
  if(/^\/api\/admin\/ranks\/[^/]+$/.test(p)&&['PUT','DELETE'].includes(req.method))return 'site_admin';
  if(p==='/api/admin/permissions')return 'permission_manage';
  if(p==='/api/admin/smiley-integrity')return ['health_view','site_admin','smileys_manage'];
  if(p.startsWith('/api/admin/member-nicknames/'))return 'member_nicknames_view';
  if(p==='/api/admin/member-nickname-reveal-log'&&req.method==='DELETE')return 'member_nicknames_log_clear';
  if(p.startsWith('/api/admin/member-ip/'))return 'member_ip';
  if(p.startsWith('/api/admin/member-account/'))return 'member_account_lock';
  if(p.startsWith('/api/admin/member-password/'))return 'member_password_reset';
  if(p==='/api/admin/reconnect-all')return 'member_reconnect';
  if(p.startsWith('/api/admin/member-reconnect/'))return 'member_reconnect';
  if(p.startsWith('/api/admin/member-preferences/')){
    const required=[];
    if(req.body?.privateOpen!==undefined)required.push('private_chat_manage');
    if(req.body?.notificationsOpen!==undefined)required.push('member_notifications_manage');
    return required.length===1?required[0]:(required.length?required:null);
  }
  if(p==='/api/admin/reset-likes')return 'reset_likes';
  if(p==='/api/admin/unban')return 'ban_room';
  if(p==='/api/admin/unmute')return 'mute_room';
  if(p==='/api/admin/kick')return 'kick_room';
  if(p==='/api/admin/mute')return 'mute_room';
  if(p==='/api/admin/ban')return 'ban_room';
  if(p==='/api/admin/member-action')return ({'global-kick':'global_kick','global-ban':'global_ban',kick:'kick_room',ban:'ban_room',mute:'mute_room','grant-like':'grant_likes','reset-likes':'reset_likes','grant-vip':'vip',gift:'gifts'})[String(req.body?.action||'')]||null;
  if(p.startsWith('/api/admin/member-stats/'))return req.body?.field==='likes'?'grant_likes':(req.body?.field==='points'?'member_points_manage':null);
  if(p==='/api/admin/grant-like')return 'grant_likes';
  if(p==='/api/admin/broadcast')return 'announcement_post';
  if(p.startsWith('/api/admin/announcement/'))return 'announcement_delete';
  if(p.startsWith('/api/admin/message/'))return 'messages_delete';
  if(p==='/api/admin/move-member')return 'room_move';
  if(p.startsWith('/api/admin/wall/control'))return ({stop:'wall_stop',restart:'wall_restart',clear:'wall_clear','delete-user':'wall_delete_user'})[String(req.body?.action||'')]||null;
  if(p.startsWith('/api/admin/room')){
    if(p==='/api/admin/room'&&req.method==='POST')return 'room_create';
    if(/\/pin$/.test(p))return 'room_pin';
    if(/\/lock$/.test(p))return 'room_lock';
    if(/\/image(?:\/delete)?$/.test(p))return 'room_image_manage';
    if(req.method==='DELETE'&&/^\/api\/admin\/room\/[^/]+$/.test(p))return 'room_delete';
    if(req.method==='PATCH')return 'room_edit';
    return null;
  }
  if(p.startsWith('/api/admin/member-banner/'))return 'member_banner_manage';
  if(p.startsWith('/api/admin/profile/'))return 'profile_edit';
  if(p.startsWith('/api/admin/avatar/'))return 'avatar_delete';
  if(p==='/api/admin/welcome-messages')return 'welcome_manage';
  if(p==='/api/admin/gift-vip'||p.startsWith('/api/admin/vip/'))return 'vip';
  if(p==='/api/admin/gift')return 'gifts';
  if(p==='/api/admin/gift/delete')return 'gifts';
  if(p==='/api/admin/gifts/catalog')return 'gift_catalog_manage';
  if(p.startsWith('/api/admin/gifts/catalog/'))return 'gift_catalog_manage';
  if(p==='/api/admin/rank-art')return ['rank_art_manage','member_decoration_manage'];
  if(p.startsWith('/api/admin/rank-art/'))return 'rank_art_manage';
  if(p.startsWith('/api/admin/chat-banners'))return 'chat_banners_manage';
  if(p==='/api/admin/member-decoration')return 'member_decoration_manage';
  if(p.startsWith('/api/admin/bots'))return 'bots_manage';
  if(p.startsWith('/api/admin/virtual-accounts'))return 'virtual_accounts_manage';
  if(p.startsWith('/api/admin/account-permissions/'))return 'permission_manage';
  if(p.startsWith('/api/admin/site-assets/'))return 'site_identity_manage';
  if(p==='/api/admin/site-settings'||p==='/api/admin/site-settings/radio'||p==='/api/admin/login-history'||p==='/api/admin/client-access')return 'site_admin';
  if(p==='/api/admin/health'||p==='/api/admin/media-integrity')return ['health_view','site_admin'];
  if(p==='/api/admin/backup/snapshots'||p.startsWith('/api/admin/backup/snapshots/'))return 'backup_manage';
  if(p.startsWith('/api/admin/backup/'))return 'site_admin';
  if(p.startsWith('/api/admin/restore/full/'))return 'site_admin';
  if(p.startsWith('/api/admin/restore/database/'))return 'site_admin';
  return null;
}

module.exports={permissionForAdminPath};
