import { CATEGORY_TOGGLES, LAYER_TOGGLES, POLICY, PUNISHMENT, SCAN } from './protection.js';

export const environmentDefaults = Object.freeze({
  PREFIX: '!',
  DATABASE_PATH: './data/database.sqlite',
  LOCAL_ANALYSIS: 'true',
  SAVE_ORIGINAL_IMAGES: 'false',
  ENABLE_OCR: 'true',
  ENABLE_VISUAL_AI: 'true',
  ENABLE_QR_DETECTION: 'true',
  ENABLE_MULTI_IMAGE_ANALYSIS: 'true',
  ENABLE_ANTIVIRUS: 'true',
  ENABLE_GPU: 'false',
  DEFAULT_POLICY: POLICY.STRICT,
  DEFAULT_PUNISHMENT: PUNISHMENT.BAN,
  DEFAULT_LIMIT: '1',
  MAX_CONCURRENT_SCANS: '2',
  TIMEOUT_MINUTES: '60',
  LOG_LEVEL: 'info'
});

export const guildDefaults = Object.freeze({
  enabled: true,
  policy: POLICY.STRICT,
  scan: SCAN.ADVANCED,
  punishment: PUNISHMENT.BAN,
  limit: 1,
  categories: Object.freeze([...CATEGORY_TOGGLES]),
  layers: Object.freeze([...LAYER_TOGGLES]),
  // Percentages. Between review and enforce the image goes to review-logs and nobody is punished.
  enforceThreshold: 90,
  reviewThreshold: 60,
  correlationSeconds: 120
});

export const settingBounds = Object.freeze({
  limit: [1, 20],
  enforceThreshold: [80, 99],
  reviewThreshold: [40, 95],
  correlationSeconds: [10, 900]
});
