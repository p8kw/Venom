// Every log message the bot can send: title, icon and the log channel it belongs to.

export const LOG_CATEGORY = 'PROTECTION LOGS';
export const LOG_CHANNELS = Object.freeze(['image-logs', 'punishment-logs', 'settings-logs', 'owner-logs', 'review-logs', 'security-logs']);

export const LOG_TYPES = Object.freeze({
  imageDeleted: { title: 'Image Deleted', icon: 'image-delete', channel: 'image-logs' },
  ban: { title: 'Ban', icon: 'ban', channel: 'punishment-logs' },
  kick: { title: 'Kick', icon: 'kick', channel: 'punishment-logs' },
  timeout: { title: 'Timeout', icon: 'timeout', channel: 'punishment-logs' },
  settingsUpdated: { title: 'Settings Updated', icon: 'settings', channel: 'settings-logs' },
  ownerAdded: { title: 'Owner Added', icon: 'owner-add', channel: 'owner-logs' },
  ownerRemoved: { title: 'Owner Removed', icon: 'owner-remove', channel: 'owner-logs' },
  reviewRequired: { title: 'Review Required', icon: 'review', channel: 'review-logs' },
  referenceAdded: { title: 'Reference Added', icon: 'database', channel: 'review-logs' },
  scanFailed: { title: 'Scan Failed', icon: 'error', channel: 'security-logs' },
  punishmentFailed: { title: 'Punishment Failed', icon: 'warning', channel: 'security-logs' },
  deleteFailed: { title: 'Delete Failed', icon: 'warning', channel: 'security-logs' },
  hiddenFile: { title: 'Hidden File', icon: 'security', channel: 'security-logs' },
  unprotectedChannels: { title: 'Unprotected Channels', icon: 'shield-off', channel: 'security-logs' },
  missingPermissions: { title: 'Missing Permissions', icon: 'warning', channel: 'security-logs' },
  engineUnavailable: { title: 'Protection Unavailable', icon: 'shield-off', channel: 'security-logs' }
});

const SCAN_FAILURES = {
  UNSUPPORTED_FORMAT: 'Unsupported Format',
  MALFORMED_IMAGE: 'Invalid Image Format',
  FORMAT_MISMATCH: 'Invalid Image Format',
  SIZE_LIMIT: 'File Too Large',
  DIMENSION_LIMIT: 'Image Too Large',
  PIXEL_LIMIT: 'Image Too Large',
  FRAME_LIMIT: 'Too Many Frames',
  UNTRUSTED_SOURCE: 'Untrusted Source',
  DOWNLOAD_FAILED: 'Download Failed',
  DOWNLOAD_TIMEOUT: 'Download Timeout',
  MALWARE_DETECTED: 'Malware Detected',
  PROCESSING_TIMEOUT: 'Processing Timeout',
  WORKER_CRASHED: 'Scanner Restarted',
  ENGINE_UNAVAILABLE: 'Scanner Unavailable',
  QUEUE_FULL: 'Scanner Overloaded'
};

export const describeScanFailure = error => SCAN_FAILURES[error?.code] ?? 'Processing Error';
