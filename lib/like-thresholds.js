'use strict';

const DEFAULT_LIKE_THRESHOLDS = Object.freeze({
  profile: 100,
  privateChat: 2000,
  avatar: 10,
  roomMic: 5000,
  notice: 7000,
  privateMedia: 90000,
  roomMessage: 8,
  wallPost: 10,
  wallMedia: 500
});

function getLikeThresholds(siteSettings) {
  const configured = siteSettings?.likeThresholds;
  return Object.fromEntries(Object.entries(DEFAULT_LIKE_THRESHOLDS).map(([key, fallback]) => {
    const raw = configured?.[key];
    const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    return [key, Number.isSafeInteger(value) && value >= 0 && value <= 1000000 ? value : fallback];
  }));
}

module.exports = { DEFAULT_LIKE_THRESHOLDS, getLikeThresholds };
