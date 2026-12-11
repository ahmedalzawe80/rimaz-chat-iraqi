'use strict';

const VALID_SUBSCRIPTION_RANKS = new Set([
  'crown-gold', 'crown-silver', 'super-black', 'super-white', 'super-red'
]);

function hasSubscriptionRank(db, rankId) {
  const id = String(rankId || '');
  if (VALID_SUBSCRIPTION_RANKS.has(id)) return true;
  if (id === 'admin-full' || id === 'admin-shield') return false;
  return Array.isArray(db?.rankDefinitions) && db.rankDefinitions.some(rank => String(rank?.id || '') === id);
}

function migrateSubscriptionRankModel(db, now = Date.now(), keyName = value => String(value || '').trim().toLowerCase()) {
  if (!db || Number(db.subscriptionRankMigrationVersion) >= 1) return false;
  if (db.profiles === undefined) db.profiles = {};
  else if (!db.profiles || typeof db.profiles !== 'object' || Array.isArray(db.profiles)) {
    throw new TypeError('db.profiles must be an object; refusing to discard malformed profile data');
  }
  if (db.subscriptionPlans === undefined) db.subscriptionPlans = [];
  else if (!Array.isArray(db.subscriptionPlans)) {
    throw new TypeError('db.subscriptionPlans must be an array; refusing to discard malformed subscription plan data');
  }
  if (db.subscriptions === undefined) db.subscriptions = [];
  else if (!Array.isArray(db.subscriptions)) {
    throw new TypeError('db.subscriptions must be an array; refusing to discard malformed subscription data');
  }

  const profilesByKey = new Map(Object.entries(db.profiles).map(([name, value]) => [keyName(name), value]));
  const plansById = new Map(db.subscriptionPlans.map(plan => [String(plan?.id || ''), plan]));
  for (const plan of db.subscriptionPlans) {
    if (!plan || typeof plan !== 'object') continue;
    const rankId = String(plan.rankId || '');
    if (!hasSubscriptionRank(db, rankId)) {
      plan.legacyType = plan.grantsVip === true ? 'vip' : 'unmapped';
      plan.enabled = false;
    }
    if (Object.prototype.hasOwnProperty.call(plan, 'grantsVip')) delete plan.grantsVip;
  }

  for (const subscription of db.subscriptions) {
    if (!subscription || typeof subscription !== 'object') continue;
    const plan = plansById.get(String(subscription.planId || ''));
    const rankId = String(subscription.rankId || plan?.rankId || '');
    const validRank = hasSubscriptionRank(db, rankId);
    const accountKey = keyName(subscription.name);
    const expiresAt = Number(subscription.expiresAt);
    const activeNow = subscription.status === 'active' && Number.isFinite(expiresAt) && expiresAt > now;
    let profile = profilesByKey.get(accountKey) || null;
    if (!profile && subscription.grantsVip === true && activeNow && accountKey) {
      profile = db.profiles[subscription.name] = {};
      profilesByKey.set(accountKey, profile);
    }
    const vipLinked = subscription.grantsVip === true || (subscription.grantsVip !== false && String(profile?.vipSubscriptionId || '') === String(subscription.id || ''));

    if (vipLinked && activeNow && profile) {
      profile.vipManualUntil = Math.max(Number(profile.vipManualUntil) || 0, expiresAt);
      profile.vipGrantedAt = Number(profile.vipGrantedAt) || Number(subscription.createdAt) || now;
      profile.vipGrantedBy = String(profile.vipGrantedBy || subscription.updatedBy || 'ترحيل عضوية قديمة').slice(0, 32);
    }
    if (profile && String(profile.vipSubscriptionId || '') === String(subscription.id || '')) {
      delete profile.vipSubscriptionId;
      delete profile.vipUntil;
    }
    if (!validRank && subscription.status === 'active') {
      subscription.legacyStatus = activeNow ? 'active' : 'expired';
      subscription.status = vipLinked ? 'legacy-vip' : 'legacy-unmapped';
      subscription.legacyMigratedAt = now;
    }
    if (Object.prototype.hasOwnProperty.call(subscription, 'grantsVip')) delete subscription.grantsVip;
  }

  for (const [name, profile] of Object.entries(db.profiles)) {
    if (!profile || typeof profile !== 'object') continue;
    const legacyVipUntil = Number(profile.vipUntil) || 0;
    const linkedId = String(profile.vipSubscriptionId || '');
    if (!linkedId && legacyVipUntil > now) {
      profile.vipManualUntil = Math.max(Number(profile.vipManualUntil) || 0, legacyVipUntil);
    } else if (linkedId) {
      delete profile.vipSubscriptionId;
    }
    if (Object.prototype.hasOwnProperty.call(profile, 'vipUntil')) delete profile.vipUntil;
  }

  db.subscriptionRankMigrationVersion = 1;
  return true;
}

module.exports = { migrateSubscriptionRankModel, VALID_SUBSCRIPTION_RANKS, hasSubscriptionRank };
