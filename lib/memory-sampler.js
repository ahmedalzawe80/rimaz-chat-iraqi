'use strict';

const { readCgroupMetrics } = require('./cgroup-metrics');

function metric(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function createMemorySampler(options = {}) {
  const capacity = options.capacity === undefined ? 120 : options.capacity;
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 600) {
    throw new RangeError('Memory sample capacity must be an integer from 1 to 600');
  }
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const memoryUsage = typeof options.memoryUsage === 'function' ? options.memoryUsage : () => process.memoryUsage();
  const cgroupMetrics = typeof options.cgroupMetrics === 'function' ? options.cgroupMetrics : readCgroupMetrics;
  const samples = [];

  function capture() {
    const memory = memoryUsage();
    const cgroup = cgroupMetrics();
    const cm = cgroup && cgroup.memory ? cgroup.memory : {};
    const sample = {
      at: Number(now()),
      rssBytes: metric(memory.rss),
      heapUsedBytes: metric(memory.heapUsed),
      heapTotalBytes: metric(memory.heapTotal),
      externalBytes: metric(memory.external),
      arrayBuffersBytes: metric(memory.arrayBuffers),
      cgroupCurrentBytes: metric(cm.currentBytes),
      cgroupPeakBytes: metric(cm.peakBytes),
      oomEvents: metric(cm.oomEvents),
      oomKillEvents: metric(cm.oomKillEvents)
    };
    samples.push(sample);
    if (samples.length > capacity) samples.splice(0, samples.length - capacity);
    return { ...sample };
  }

  function snapshot(limit = capacity) {
    const count = Number.isSafeInteger(limit) ? Math.max(0, Math.min(capacity, limit)) : capacity;
    return count === 0 ? [] : samples.slice(-count).map(sample => ({ ...sample }));
  }

  return Object.freeze({ capacity, capture, snapshot });
}

module.exports = { createMemorySampler };
