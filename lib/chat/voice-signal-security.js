'use strict';

function createVoiceSignalSecurity({
  callSignalWindows = new Map(),
  voiceSignalWindows = new Map(),
  now = Date.now
} = {}) {
  if (!(callSignalWindows instanceof Map) || !(voiceSignalWindows instanceof Map)) {
    throw new TypeError('signal windows must be Maps');
  }
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  function allowSignal(windows, sid, limit) {
    const current = now();
    const entry = windows.get(sid) || { start: current, count: 0 };
    if (current - entry.start > 10000) {
      entry.start = current;
      entry.count = 0;
    }
    entry.count++;
    windows.set(sid, entry);
    return entry.count <= limit;
  }

  return {
    callPairKey(a, b) {
      return [String(a || ''), String(b || '')].sort().join('::');
    },
    allowCallSignal(sid) {
      return allowSignal(callSignalWindows, sid, 35);
    },
    allowVoiceSignal(sid) {
      return allowSignal(voiceSignalWindows, sid, 500);
    },
    validSessionDescription(value, type) {
      return !!value && typeof value === 'object' && value.type === type &&
        typeof value.sdp === 'string' && value.sdp.length > 0 && value.sdp.length <= 100000;
    },
    validIceCandidate(value) {
      if (!value || typeof value !== 'object') return false;
      const candidate = String(value.candidate || '');
      return candidate.length > 0 && candidate.length <= 4096 &&
        (!value.sdpMid || String(value.sdpMid).length <= 128) &&
        (!value.usernameFragment || String(value.usernameFragment).length <= 256);
    }
  };
}

module.exports = { createVoiceSignalSecurity };
