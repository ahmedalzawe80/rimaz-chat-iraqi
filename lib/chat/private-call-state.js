'use strict';

function createPrivateCallState({ activeCallPairs, socketBySession, clearTimeoutFn = clearTimeout } = {}) {
  if (!(activeCallPairs instanceof Map)) throw new TypeError('activeCallPairs must be a Map');
  if (typeof socketBySession !== 'function') throw new TypeError('socketBySession must be a function');
  if (typeof clearTimeoutFn !== 'function') throw new TypeError('clearTimeoutFn must be a function');

  function clearPair(pair) {
    const state = activeCallPairs.get(pair);
    if (!state) return false;
    if (state.timeout) {
      clearTimeoutFn(state.timeout);
      state.timeout = null;
    }
    return activeCallPairs.delete(pair);
  }

  function clearForSession(sessionId, name = '') {
    if (!sessionId) return 0;
    let cleared = 0;
    for (const [pair, state] of [...activeCallPairs]) {
      if (state?.caller !== sessionId && state?.callee !== sessionId) continue;
      const other = state.caller === sessionId ? state.callee : state.caller;
      clearPair(pair);
      socketBySession(other)?.emit('call-ended', { from: String(name || '') });
      cleared++;
    }
    return cleared;
  }

  return { clearPair, clearForSession };
}

module.exports = { createPrivateCallState };
