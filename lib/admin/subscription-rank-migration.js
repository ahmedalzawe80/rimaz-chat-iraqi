'use strict';

const VALID_SUBSCRIPTION_RANKS = new Set([
  'admin-full', 'admin-shield', 'crown-gold', 'crown-silver',
  'super-black', 'super-white', 'super-red'
]);

function migrateSubscriptionRankModel(db, now = Date.now(), keyName = value => String(value || '').trim().toLowerCase()) {
  if (!db || Number(db.subscriptionRankMigrationVersion) >= 1) return false;
  if (!db.profiles || typeof db.profiles !== 'object' || Array.isArray(db.profiles)) db.profiles = {};
  if (!Array.isArray(db.subscriptionPlans)) db.subscriptionPlans = [];
  if (!Array.isArray(db.subscriptions)) db.subscriptions = [];

  const profilesByKey = new Map(Object.entries(db.profiles).map(([name, value]) => [keyName(name), value]));
  const plansById = new Map(db.subscriptionPlans.map(plan => [String(plan?.id || ''), plan]));
  let changed = false;

  for (const plan of db.subscriptionPlans) {
    if (!plan || typeof plan !== 'object') continue;
    const rankId = String(plan.rankId || '');
    if (!VALID_SUBSCRIPTION_RANKS.has(rankId)) {
      plan.legacyType = plan.grantsVip === true ? 'vip' : 'unmapped';
      plan.enabled = false;
    }
    if (Object.prototype.hasOwnProperty.call(plan, 'grantsVip')) delete plan.grantsVip;
    changed = true;
  }

  for (const subscription of db.subscriptions) {
    if (!subscription || typeof subscription !== 'object') continue;
    const plan = plansById.get(String(subscription.planId || ''));
    const rankId = String(subscription.rankId || plan?.rankId || '');
    const validRank = VALID_SUBSCRIPTION_RANKS.has(rankId);
    const accountKey = keyName(subscription.name);
    const profileEntry = profilesByKey.get(accountKey);
    const profile = profileEntry || (subscription.grantsVip === true ? (db.profiles[subscription.name] = {}) : null);
    const expiresAt = Number(subscription.expiresAt);
    const activeNow = subscription.status === 'active' && Number.isFinite(expiresAt) && expiresAt > now;
    const vipLinked = subscription.grantsVip === true || String(profile?.vipSubscriptionId || '') === String(subscription.id || '');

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
    changed = true;
  }

  for (const [name, profile] of Object.entries(db.profiles)) {
    if (!profile || typeof profile !== 'object') continue;
    const legacyVipUntil = Number(profile.vipUntil) || 0;
    const linkedId = String(profile.vipSubscriptionId || '');
    if (!linkedId && legacyVipUntil > now) {
      profile.vipManualUntil = Math.max(Number(profile.vipManualUntil) || 0, legacyVipUntil);
    } else if (linkedId) {
      const linked = db.subscriptions.find(item => String(item?.id || '') === linkedId);
      if ((!linked || !(Number(linked.expiresAt) > now) || linked.status !== 'active') && legacyVipUntil > now) {
        profile.vipManualUntil = Math.max(Number(profile.vipManualUntil) || 0, legacyVipUntil);
      }
      delete profile.vipSubscriptionId;
    }
    if (Object.prototype.hasOwnProperty.call(profile, 'vipUntil')) delete profile.vipUntil;
  }

  db.subscriptionRankMigrationVersion = 1;
  return true;
}

module.exports = { migrateSubscriptionRankModel, VALID_SUBSCRIPTION_RANKS };
