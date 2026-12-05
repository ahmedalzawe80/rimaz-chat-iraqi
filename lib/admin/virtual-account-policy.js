'use strict';

const MAX_VIRTUAL_ACCOUNTS = 50;
const ALLOWED_STATUSES = new Set(['available', 'busy', 'away', 'offline']);
const ALLOWED_RANKS = new Set(['none', 'admin-full', 'admin-shield', 'crown-gold', 'crown-silver', 'super-black', 'super-white', 'super-red']);

function normalizeVirtualAccountName(value) {
  return String(value || '').normalize('NFKC').trim().replace(/\\s+/g, ' ');
}

function isSafePublicImage(value) {
  if (value == null || value === '') return true;
  const image = String(value).trim();
  return image.length <= 500 &&
    /^\/(?:uploads|assets)\/[a-zA-Z0-9_./-]+\.(?:png|jpe?g|webp|gif)$/i.test(image) &&
    !image.includes('..') && !image.includes('\\');
}

function validateVirtualAccountInput(input, { rooms = [], existing = [], excludeId = null } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'بيانات الحساب غير صالحة' };
  const name = normalizeVirtualAccountName(input.name);
  if (name.length < 2 || name.length > 32 || /[\\u0000-\\u001f\\u007f]/.test(name)) return { error: 'اسم الحساب يجب أن يكون بين حرفين و32 حرفاً' };
  const foldedName = name.toLocaleLowerCase('ar');
  if (existing.some(item => item.id !== excludeId && normalizeVirtualAccountName(item.name).toLocaleLowerCase('ar') === foldedName)) return { error: 'اسم الحساب مستخدم مسبقاً' };
  const roomId = String(input.roomId || '');
  if (!rooms.some(room => String(room.id) === roomId)) return { error: 'الغرفة المحددة غير موجودة' };
  const rankId = String(input.rankId || 'none');
  if (!ALLOWED_RANKS.has(rankId)) return { error: 'الرتبة المختارة غير صالحة' };
  const status = String(input.status || 'available');
  if (!ALLOWED_STATUSES.has(status)) return { error: 'حالة الحساب غير صالحة' };
  const country = String(input.country || '').trim().slice(0, 48);
  const image = String(input.image || '').trim();
  if (!isSafePublicImage(image)) return { error: 'مسار الصورة غير صالح؛ استخدم صورة عامة مرفوعة داخل الموقع' };
  const rankColor = String(input.rankColor || '#808080').trim();
  if (!/^#[0-9a-f]{6}$/i.test(rankColor)) return { error: 'لون الرتبة غير صالح' };
  return { value: { name, roomId, rankId, status, country, image, rankColor: rankColor.toLowerCase() } };
}

function normalizeVirtualAccounts(value, rooms = []) {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set();
  const seenNames = new Set();
  const result = [];
  for (const item of value.slice(0, MAX_VIRTUAL_ACCOUNTS)) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || seenIds.has(item.id)) continue;
    const candidate = validateVirtualAccountInput(item, { rooms, existing: result });
    if (candidate.error) continue;
    seenIds.add(item.id);
    seenNames.add(candidate.value.name.toLocaleLowerCase('ar'));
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
  normalizeVirtualAccounts
};
