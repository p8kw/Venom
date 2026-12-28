export const queue = Object.freeze({
  maxPending: 200,
  maxPendingPerGuild: 80,
  maxPendingPerUser: 30,
  // Images one member may push into the scanner per window. The rest waits, it is never skipped.
  userBurst: 12,
  userWindowMs: 10_000
});

export const adaptive = Object.freeze({
  sampleIntervalMs: 5_000,
  busyCpuRatio: 0.85,
  minimumFreeBytes: 700 * 1024 * 1024
});

// Opening a connection costs more than most scans, so a few to Discord always stay open.
export const connections = Object.freeze({
  refreshIntervalMs: 2 * 60_000,
  keepAliveMs: 5 * 60_000,
  downloads: 4,
  requests: 3
});

export const inference = Object.freeze({
  ocrThreads: 3,
  aiThreads: 2
});

export const cache = Object.freeze({
  analyses: 2_000,
  analysisTtlMs: 6 * 60 * 60 * 1000
});

export const analysis = Object.freeze({
  baseLongSide: 1_600,
  detectorLongSide: 960,
  fastDetectorLongSide: 736,
  maxTextLines: 48,
  frames: Object.freeze({ basic: 2, advanced: 4, deep: 6 }),
  regionCrops: Object.freeze({ basic: 0, advanced: 2, deep: 4 })
});

// Rows older than this are removed from the database once a day.
export const retention = Object.freeze({
  violationDays: 30,
  detectionDays: 30,
  panelDays: 7
});
