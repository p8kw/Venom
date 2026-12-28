// Limits applied to every untrusted attachment. Tightening them is safe, loosening them is not.

const MEGABYTE = 1024 * 1024;

export const network = Object.freeze({
  allowedHosts: Object.freeze([
    'cdn.discordapp.com',
    'media.discordapp.net',
    'images-ext-1.discordapp.net',
    'images-ext-2.discordapp.net'
  ]),
  connectTimeoutMs: 4_000,
  totalTimeoutMs: 15_000,
  maxSockets: 8
});

export const files = Object.freeze({
  maxBytes: 25 * MEGABYTE,
  maxDimension: 12_000,
  maxPixels: 40_000_000,
  maxFrames: 1_000,
  maxAnimationPixels: 160_000_000
});

export const sandbox = Object.freeze({
  containerName: 'Venom.Decoder',
  memoryBytes: Object.freeze({ image: 900 * MEGABYTE, ocr: 900 * MEGABYTE, ai: 1_100 * MEGABYTE }),
  heapMegabytes: 256,
  startupTimeoutMs: 20_000,
  // Generous, because the workers give way to other programs. A process that hangs is replaced afterwards.
  requestTimeoutMs: Object.freeze({ image: 20_000, ocr: 25_000, ai: 20_000 }),
  maxRestartsPerMinute: 5
});

export const antivirus = Object.freeze({
  timeoutMs: 3_000,
  // AMSI_RESULT_DETECTED: everything at or above this value is malware.
  amsiDetected: 32_768
});
