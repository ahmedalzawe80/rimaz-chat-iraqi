'use strict';

const MEMBER_ACTION_LABELS = Object.freeze({
  kick: 'طرد عضو',
  'global-kick': 'طرد عضو من الدردشة',
  ban: 'حظر عضو في الغرفة',
  'global-ban': 'حظر عضو من الدردشة',
  mute: 'كتم عضو في الغرفة',
  'grant-like': 'تعديل إعجابات',
  'reset-likes': 'تصفير إعجابات',
  'grant-vip': 'توثيق عضوية',
  gift: 'إرسال هدية'
});

function getAdminAuditActionLabel({ method = '', path = '', body = {} } = {}) {
  const verb = String(method).toUpperCase();
  const route = String(path).split('?')[0];
  const input = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const action = String(input.action || input.operation || '').toLowerCase();

  if (route === '/api/admin/member-action') return MEMBER_ACTION_LABELS[action] || 'إجراء على عضو';
  if (route === '/api/admin/room' && verb === 'POST') return 'إنشاء غرفة';
  if (/^\/api\/admin\/room\/[^/]+$/.test(route) && verb === 'DELETE') return 'حذف غرفة';
  if (route.startsWith('/api/admin/room') && ['PUT', 'PATCH'].includes(verb)) return 'تعديل غرفة';
  if (route.startsWith('/api/admin/message/') && verb === 'DELETE') return 'مسح رسالة عامة';
  if (route.startsWith('/api/admin/wall/') && verb === 'DELETE') return 'حذف منشور';
  if (route.startsWith('/api/admin/member-stats/') && input.field === 'likes') return 'تعديل إعجابات';
  if (route === '/api/admin/grant-like' || route === '/api/admin/reset-likes') return 'تعديل إعجابات';
  if (route === '/api/admin/permissions' || /^\/api\/admin\/ranks\/[^/]+$/.test(route) || route.includes('rank-permissions') || route === '/api/admin/rank-permission') return 'تعديل صلاحية';
  if (route === '/api/admin/subscriptions/assign') return 'منح اشتراك';
  if (route === '/api/admin/subscriptions/cancel') return 'إلغاء اشتراك';
  if (route.startsWith('/api/admin/announcement/') && verb === 'DELETE') return 'حذف إعلان';
  if (route === '/api/admin/broadcast') return 'إرسال إعلان';
  if (route === '/api/admin/chat-filter') return 'تعديل الفلتر';
  if (route === '/api/admin/virtual-accounts' && verb === 'POST') return 'إنشاء حساب وهمي';
  if (route.startsWith('/api/admin/virtual-accounts/') && verb === 'DELETE') return 'حذف حساب وهمي';
  if (route.startsWith('/api/admin/virtual-accounts/') && ['PUT', 'PATCH'].includes(verb)) return 'تعديل حساب وهمي';
  if (route === '/api/admin/site-settings') return 'تعديل إعدادات الموقع';
  if (route === '/api/admin/client-access') return 'تعديل سماح المتصفحات والأنظمة';

  const fallback = String(input.action || input.operation || input.rank || input.planId || input.title || '').trim();
  return fallback.slice(0, 80) || (route ? verb + ' ' + route : 'عملية إدارية');
}

module.exports = { getAdminAuditActionLabel, MEMBER_ACTION_LABELS };
