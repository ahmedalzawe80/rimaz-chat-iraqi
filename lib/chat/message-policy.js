'use strict';

const WINDOW_MS = 5000;
const ROOM_WINDOW_LIMIT = 7;
const DEFAULT_REPEAT_LIMIT = 3;
const PRIVATE_WINDOW_LIMIT = 7;
const ROOM_BLOCK_MESSAGE = '🤖 بوت الحماية: تم إيقاف الرسائل المتكررة أو السريعة، انتظر قليلاً';

function configuredRepeatLimit(config) {
  const value = Number(config?.repeatLimit);
  return Number.isSafeInteger(value) && value >= 1 && value <= 10 ? value : DEFAULT_REPEAT_LIMIT;
}

function normalizeChatFilterText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('ar')
    .replace(/[\u064B-\u065F\u0670\u0640\u200B-\u200F\uFEFF]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[\s\u00A0]+/g, ' ')
    .trim();
}

function createChatMessagePolicy({
  getChatFilter,
  getAntiSpamConfig,
  now = Date.now,
  botMessageWindows = new Map(),
  privateMessageWindows = new Map()
} = {}) {
  if (typeof getChatFilter !== 'function') {
    throw new TypeError('getChatFilter must be a function');
  }
  if (typeof getAntiSpamConfig !== 'function') {
    throw new TypeError('getAntiSpamConfig must be a function');
  }
  if (typeof now !== 'function') {
    throw new TypeError('now must be a function');
  }
  if (!(botMessageWindows instanceof Map) || !(privateMessageWindows instanceof Map)) {
    throw new TypeError('message windows must be Maps');
  }

  function blockedChatTerm(text) {
    const filter = getChatFilter() || {};
    if (filter.enabled !== true) return '';

    const normalized = normalizeChatFilterText(text);
    const blockedWords = Array.isArray(filter.blockedWords) ? filter.blockedWords : (Array.isArray(filter.words) ? filter.words : []);
    const allowedWords = (Array.isArray(filter.allowedWords) ? filter.allowedWords : [])
      .map(normalizeChatFilterText).filter(Boolean);
    for (const word of blockedWords) {
      const term = normalizeChatFilterText(word);
      if (!term) continue;
      let offset = normalized.indexOf(term);
      while (offset >= 0) {
        const end = offset + term.length;
        const coveredByAllowedPhrase = allowedWords.some(allowed => {
          let allowedOffset = normalized.indexOf(allowed);
          while (allowedOffset >= 0) {
            if (allowedOffset <= offset && allowedOffset + allowed.length >= end) return true;
            allowedOffset = normalized.indexOf(allowed, allowedOffset + 1);
          }
          return false;
        });
        if (!coveredByAllowedPhrase) return word;
        offset = normalized.indexOf(term, offset + 1);
      }
    }
    return '';
  }

  function monitoredChatTerms(text) {
    const filter = getChatFilter() || {};
    if (filter.enabled !== true) return [];
    const normalized = normalizeChatFilterText(text);
    const terms = Array.isArray(filter.monitoredWords) ? filter.monitoredWords : [];
    const matches = [];
    for (const term of terms) {
      const original = String(term || '').trim();
      const normalizedTerm = normalizeChatFilterText(original);
      if (normalizedTerm && normalized.includes(normalizedTerm) && !matches.includes(original)) {
        matches.push(original);
        if (matches.length >= 10) break;
      }
    }
    return matches;
  }

  function consumeWindow(windows, sessionId, text, at, limit, repeatLimit) {
    const message = String(text || '').trim();
    if (!message) return null;

    const state = windows.get(sessionId) || {
      start: at,
      count: 0,
      lastText: '',
      repeat: 0
    };

    if (at - state.start > WINDOW_MS) {
      state.start = at;
      state.count = 0;
      state.lastText = '';
      state.repeat = 0;
    }

    state.count++;
    state.repeat = state.lastText === message ? state.repeat + 1 : 1;
    state.lastText = message;
    windows.set(sessionId, state);

    return {
      allowed: state.count <= limit && state.repeat <= repeatLimit
    };
  }

  function roomMessageRateLimitError(sessionId, text, at = now()) {
    const config = getAntiSpamConfig() || {};
    if (config.enabled !== true) return '';
    if (!sessionId) return 'تعذر التحقق من جلسة الدردشة';

    const result = consumeWindow(
      botMessageWindows,
      String(sessionId),
      text,
      at,
      ROOM_WINDOW_LIMIT,
      configuredRepeatLimit(config)
    );

    if (!result) return '';
    return result.allowed ? '' : ROOM_BLOCK_MESSAGE;
  }

  function allowPrivateMessage(sessionId, text, at = now()) {
    if (!sessionId) return false;

    const result = consumeWindow(
      privateMessageWindows,
      String(sessionId),
      text,
      at,
      PRIVATE_WINDOW_LIMIT,
      configuredRepeatLimit(getAntiSpamConfig() || {})
    );

    return !!result?.allowed;
  }

  function clearSession(sessionId) {
    if (!sessionId) return;
    const key = String(sessionId);
    botMessageWindows.delete(key);
    privateMessageWindows.delete(key);
  }

  // Expose bounded diagnostics and lifecycle operations without requiring
  // callers to know the internal Map names or own the mutable collections.
  function getWindowCounts() {
    return Object.freeze({
      bot: botMessageWindows.size,
      private: privateMessageWindows.size
    });
  }

  function clearWindows() {
    botMessageWindows.clear();
    privateMessageWindows.clear();
  }

  function pruneOrphanedSessions(sessions, socketUsers, disconnectTimers) {
    if (!(sessions instanceof Map) || !(socketUsers instanceof Map) || !(disconnectTimers instanceof Map)) {
      throw new TypeError('session, socket and disconnect state must be Maps');
    }

    for (const sessionId of botMessageWindows.keys()) {
      if (!sessions.has(sessionId) || (!socketUsers.has(sessionId) && !disconnectTimers.has(sessionId))) {
        botMessageWindows.delete(sessionId);
      }
    }

    for (const sessionId of privateMessageWindows.keys()) {
      if (!sessions.has(sessionId) || (!socketUsers.has(sessionId) && !disconnectTimers.has(sessionId))) {
        privateMessageWindows.delete(sessionId);
      }
    }
  }

  return {
    normalizeChatFilterText,
    blockedChatTerm,
    monitoredChatTerms,
    roomMessageRateLimitError,
    allowPrivateMessage,
    clearSession,
    clearWindows,
    getWindowCounts,
    pruneOrphanedSessions,
    windows: {
      bot: botMessageWindows,
      private: privateMessageWindows
    }
  };
}

module.exports = {
  createChatMessagePolicy,
  normalizeChatFilterText
};
