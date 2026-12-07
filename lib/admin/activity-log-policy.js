'use strict';

const MEMBER_ACTION_LABELS = Object.freeze({
  'global-kick': 'طرد من الدردشة',
  'global-ban': 'حظر من الدردشة',
  kick: 'طرد من الغرفة',
  ban: 'حظر من الغرفة',
  mute: 'إسكات العضو',
  'grant-like': 'تعديل إعجابات العضو',
  'reset-likes': 'تصفير إعجابات العضو',
  'grant-vip': 'منح عضوية',
  gift: 'إرسال هدية'
});

function resolveAdminActivityLabel(method, path, body = {}) {
  const verb = String(method || '').toUpperCase();
  const route = String(path || '');
  if (route === '/api/admin/member-action') return MEMBER_ACTION_LABELS[String(body.action || '')] || 'إجراء على عضو';
  if (route === '/api/admin/room') return verb === 'POST' ? 'إنشاء غرفة' : 'إدارة غرفة';
  if (/^\/api\/admin\/room\/[^/]+\/lock$/.test(route)) return verb === 'DELETE' ? 'إلغاء قفل غرفة' : 'قفل غرفة';
  if (/^\/api\/admin\/room\/[^/]+\/image\/delete$/.test(route)) return 'حذف صورة غرفة';
  if (/^\/api\/admin\/room\/[^/]+\/image$/.test(route)) return 'تغيير صورة غرفة';
  if (/^\/api\/admin\/room\/[^/]+\/pin$/.test(route)) return verb === 'DELETE' ? 'إلغاء تثبيت غرفة' : 'تثبيت غرفة';
  if (/^\/api\/admin\/room\/[^/]+$/.test(route)) return verb === 'DELETE' ? 'حذف غرفة' : 'تعديل غرفة';
  if (/^\/api\/admin\/message\/[^/]+$/.test(route) && verb === 'DELETE') return 'مسح رسالة عامة';
  if (route === '/api/admin/profile/status') return 'تعديل حالة العضو';
  if (/^\/api\/admin\/subscriptions\/assign$/.test(route)) return 'توثيق عضوية';
  if (/^\/api\/admin\/subscriptions\/cancel$/.test(route)) return 'إلغاء عضوية';
  if (/^\/api\/admin\/announcement\/[^/]+$/.test(route)) return 'حذف إعلان';
  if (route === '/api/admin/chat-filter') return 'تعديل فلتر الكلمات';
  if (route === '/api/admin/kick') return 'طرد عضو';
  if (route === '/api/admin/mute') return 'إسكات عضو';
  if (route === '/api/admin/ban') return 'حظر عضو';
  if (route === '/api/admin/unban') return 'إلغاء حظر عضو';
  if (route === '/api/admin/unmute') return 'إلغاء إسكات عضو';
  const explicit = body.action || body.operation || body.title;
  if (explicit) return String(explicit).slice(0, 80);
  return (verb + ' ' + route).trim().slice(0, 100) || 'عملية إدارية';
}

function resolveRoomName(body = {}, roomRecord = null, rooms = [], targetRecord = null) {
  const candidate = String(body.roomName || body.room || body.roomId || body.roomID || '').trim();
  if (candidate) {
    const match = rooms.find(room => String(room.id) === candidate);
    return String(match?.name || candidate).slice(0, 80);
  }
  if (roomRecord?.name) return String(roomRecord.name).slice(0, 80);
  if (targetRecord?.room) {
    const match = rooms.find(room => String(room.id) === String(targetRecord.room));
    return String(match?.name || targetRecord.room).slice(0, 80);
  }
  return '';
}

function resolveSecondMember(path, body = {}, params = {}, roomRecord = null, actor = '', targetRecord = null) {
  const route = String(path || '');
  if (route === '/api/admin/member-action' || ['/api/admin/kick','/api/admin/mute','/api/admin/ban','/api/admin/unban','/api/admin/unmute'].includes(route)) return String(body.name || '').slice(0, 40);
  if (/^\/api\/admin\/message\/[^/]+$/.test(route)) return String(targetRecord?.from || '').slice(0, 40);
  if (route === '/api/admin/room' || route.startsWith('/api/admin/room/')) return String(roomRecord?.owner || (route === '/api/admin/room' ? actor : '') || '').slice(0, 40);
  if (route.includes('/member-') || route.includes('/profile') || route.includes('/subscriptions/')) {
    return String(params.name || body.name || body.member || body.target || '').slice(0, 40);
  }
  return String(body.member || body.target || '').slice(0, 40);
}

function buildAdminActivityFields({ method, path, body, actor, roomRecord, rooms, ip, params, targetRecord } = {}) {
  const safeBody = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const route = String(path || '');
  const roomName = route === '/api/admin/room'
    ? String(safeBody.name || '').slice(0, 80)
    : resolveRoomName(safeBody, roomRecord, Array.isArray(rooms) ? rooms : [], targetRecord);
  return {
    eventLabel: resolveAdminActivityLabel(method, route, safeBody),
    member: String(actor || '').slice(0, 40),
    secondMember: resolveSecondMember(route, safeBody, params, roomRecord, actor, targetRecord),
    room: roomName,
    ip: String(ip || '').slice(0, 80)
  };
}

module.exports = { resolveAdminActivityLabel, resolveRoomName, resolveSecondMember, buildAdminActivityFields };
