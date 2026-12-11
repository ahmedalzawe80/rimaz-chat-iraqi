'use strict';

const net = require('node:net');

const MAX_VIRTUAL_ACCOUNTS = 50;
const ALLOWED_STATUSES = new Set(['available', 'busy', 'away', 'offline']);
const ALLOWED_RANKS = new Set(['none', 'admin-full', 'admin-shield', 'crown-gold', 'crown-silver', 'super-black', 'super-white', 'super-red']);

function normalizeVirtualAccountName(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function isSafePublicImage(value) {
  if (value == null || value === '') return true;
  const image = String(value).trim();
  return image.length <= 500 &&
    /^\/(?:uploads|assets)\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|gif)$/i.test(image) &&
    !image.includes('..') && !image.includes('\\');
}

function validateVirtualAccountInput(input, { rooms = [], existing = [], excludeId = null, reservedNames = [], rankIds = [] } = {}) {
  const roomList = Array.isArray(rooms) ? rooms : [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'بيانات الحساب غير صالحة' };
  const name = normalizeVirtualAccountName(input.name);
  if (name.length < 2 || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name)) return { error: 'اسم الحساب يجب أن يكون بين حرفين و32 حرفاً' };
  const foldedName = name.toLocaleLowerCase('ar');
  if (existing.some(item => item.id !== excludeId && normalizeVirtualAccountName(item.name).toLocaleLowerCase('ar') === foldedName)) return { error: 'اسم الحساب مستخدم مسبقاً' };
  if (Array.isArray(reservedNames) && reservedNames.some(value => normalizeVirtualAccountName(value).toLocaleLowerCase('ar') === foldedName)) return { error: 'الاسم محجوز لعضو أو زائر حقيقي' };
  const roomId = String(input.roomId || '');
  if (!roomList.some(room => String(room.id) === roomId)) return { error: 'الغرفة المحددة غير موجودة' };
  const rankId = String(input.rankId || 'none');
  if (!ALLOWED_RANKS.has(rankId) && !(Array.isArray(rankIds) && rankIds.includes(rankId))) return { error: 'الرتبة المختارة غير صالحة' };
  const status = String(input.status || 'available');
  if (!ALLOWED_STATUSES.has(status)) return { error: 'حالة الحساب غير صالحة' };
  const statusText = String(input.statusText || '').normalize('NFKC').trim().slice(0, 100);
  const ip = String(input.ip || '').trim();
  if (ip && (ip.length > 45 || net.isIP(ip) === 0)) return { error: 'عنوان IP للحساب الوهمي غير صالح' };
  const country = String(input.country || '').trim().slice(0, 48);
  const image = String(input.image || '').trim();
  if (!isSafePublicImage(image)) return { error: 'مسار الصورة غير صالح؛ استخدم صورة عامة مرفوعة داخل الموقع' };
  const rankColor = String(input.rankColor || '#808080').trim();
  if (!/^#[0-9a-f]{6}$/i.test(rankColor)) return { error: 'اللون المحدد للرتبة غير صالح' };
  return { value: { name, roomId, rankId, status, statusText, country, ip, image, rankColor: rankColor.toLowerCase() } };
}

function virtualAccountRankLabel(rankId, rankDefinitions = []) {
  const labels = {
    none: 'بدون رتبة',
    'admin-full': 'إداري كامل',
    'admin-shield': 'إداري',
    'crown-gold': 'تاج ذهبي',
    'crown-silver': 'تاج فضي',
    'super-black': 'سوبر أسود',
    'super-white': 'سوبر أبيض',
    'super-red': 'سوبر أحمر'
  };
  const custom = (Array.isArray(rankDefinitions) ? rankDefinitions : []).find(rank => String(rank?.id || '') === String(rankId || ''));
  return 'رتبة عرض: ' + (labels[rankId] || custom?.name || 'بدون رتبة');
}

function publicVirtualAccountPresence(value, rooms = [], reservedNames = [], rankDefinitions = []) {
  const reservedKeys = new Set((Array.isArray(reservedNames) ? reservedNames : []).map(name => normalizeVirtualAccountName(name).toLocaleLowerCase('ar')).filter(Boolean));
  const roomNames = new Map((Array.isArray(rooms) ? rooms : []).map(room => [String(room.id), String(room.name || room.id)]));
  const rankIds = (Array.isArray(rankDefinitions) ? rankDefinitions : []).map(rank => String(rank?.id || ''));
  return normalizeVirtualAccounts(value, rooms, rankIds)
    .filter(account => account.enabled && account.status !== 'offline' && !reservedKeys.has(normalizeVirtualAccountName(account.name).toLocaleLowerCase('ar')))
    .map(account => ({
      id: account.id,
      name: account.name,
      displayName: account.name,
      type: 'virtual',
      virtualAccount: true,
      online: true,
      room: account.roomId,
      roomName: roomNames.get(account.roomId) || account.roomId,
      avatar: account.image,
      image: account.image,
      status: account.statusText || ({ available: 'متاح', busy: 'مشغول', away: 'بالخارج' })[account.status] || 'متاح',
      rankLabel: virtualAccountRankLabel(account.rankId, rankDefinitions),
      rankColor: account.rankColor,
      country: account.country
    }));
}

function normalizeVirtualAccounts(value, rooms = [], rankIds = []) {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set();
  const result = [];
  for (const item of value.slice(0, MAX_VIRTUAL_ACCOUNTS)) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id) || seenIds.has(item.id)) continue;
    const candidate = validateVirtualAccountInput(item, { rooms, existing: result, rankIds });
    if (candidate.error) continue;
    seenIds.add(item.id);
    result.push({
      id: item.id,
      ...candidate.value,
      enabled: item.enabled === true,
      speechMode: 'manual',
      createdAt: Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : 0,
      updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : 0
    });
  }
  return result;
}

module.exports = {
  MAX_VIRTUAL_ACCOUNTS,
  ALLOWED_STATUSES: [...ALLOWED_STATUSES],
  ALLOWED_RANKS: [...ALLOWED_RANKS],
  normalizeVirtualAccountName,
  isSafePublicImage,
  validateVirtualAccountInput,
  normalizeVirtualAccounts,
  publicVirtualAccountPresence,
  virtualAccountRankLabel
};
