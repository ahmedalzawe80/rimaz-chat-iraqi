'use strict';

function createDailyMessageScheduler(dependencies = {}) {
  const {
    getMessages,
    getIntervalMinutes,
    publish,
    createId,
    now = Date.now,
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval,
    logger = console
  } = dependencies;
  for (const [name, fn] of Object.entries({ getMessages, getIntervalMinutes, publish, createId, now, setIntervalFn, clearIntervalFn })) {
    if (typeof fn !== 'function') throw new TypeError(name + ' must be a function');
  }

  let timer = null;
  let lastSentAt = now();
  let nextIndex = 0;
  let sending = false;

  async function tick() {
    if (sending) return false;
    const interval = Number(getIntervalMinutes());
    const intervalMinutes = Number.isInteger(interval) && interval >= 1 && interval <= 1440 ? interval : 60;
    if (now() - lastSentAt < intervalMinutes * 60 * 1000) return false;

    const configured = getMessages();
    const active = (Array.isArray(configured) ? configured : [])
      .filter(item => item && item.enabled !== false && String(item.text || '').trim());
    if (!active.length) return false;

    sending = true;
    const selected = active[nextIndex % active.length];
    const message = {
      id: 'daily-' + createId(),
      room: 'public',
      from: 'إدارة ريماز',
      displayName: '📢 رسالة يومية',
      type: 'welcome',
      text: String(selected.text).trim().slice(0, 1200),
      at: now(),
      profile: { nameColor: '#2877b9', bgColor: '#eaf5ff' }
    };
    try {
      await publish(message);
      lastSentAt = now();
      nextIndex = (nextIndex + 1) % active.length;
      return true;
    } catch (error) {
      logger.error('Daily message publication failed; it will retry:', error?.message || error);
      return false;
    } finally {
      sending = false;
    }
  }

  function start() {
    if (timer) return false;
    timer = setIntervalFn(() => { tick().catch(error => logger.error('Daily message scheduler tick failed:', error)); }, 15000);
    timer?.unref?.();
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearIntervalFn(timer);
    timer = null;
    return true;
  }

  return { start, stop, tick };
}

module.exports = { createDailyMessageScheduler };
