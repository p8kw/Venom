// Analyses the engine would return, so that the tests of the bot do not need the engine.

import { ScanError } from '../../src/utils/errors.js';

const EMPTY = Object.freeze({ confidence: 0.01, support: 0, evidence: [] });
const FINGERPRINT = { p: 'f0e1d2c3b4a59687', d: '0123456789abcdef', a: 'fedcba9876543210', regions: Array(9).fill('0000000000000000'), scales: [] };

/** targets: { name: [confidence, support] }, reasons: { CODE: [confidence, support] } */
export function analysis(name, { targets = {}, reasons = {}, ...extra } = {}) {
  const entry = ([confidence, support]) => ({ confidence, support, evidence: ['TEST'] });
  const names = ['mrbeast', 'trading', 'promotion', 'transaction', 'giveaway', 'scam'];
  return {
    sha256: name.padEnd(64, '0'), cacheKey: `${name}:advanced:111`, width: 800, height: 600, frames: 1, partial: false,
    fingerprint: FINGERPRINT, embedding: null, modelVersion: 'test/1', timings: {}, cached: false, processingTimeMs: 1,
    targets: Object.fromEntries(names.map(target => [target, targets[target] ? entry(targets[target]) : EMPTY])),
    reasons: Object.entries(reasons).map(([reason, value]) => ({ reason, ...entry(value) })).sort((a, b) => b.confidence - a.confidence),
    ...extra
  };
}

const result = (options, payload = null) => name => ({ analysis: analysis(name, options), payload, timings: {} });
const failure = (code, message = 'Simulated') => () => { throw new ScanError(code, message); };

export const SCRIPTS = {
  clean: result({}),
  scam: result({ targets: { scam: [0.99, 3], mrbeast: [0.95, 2] }, reasons: { MRBEAST_SCAM: [0.99, 3], MRBEAST_CONTENT: [0.95, 2] } }),
  chart: result({ targets: { trading: [0.97, 3] }, reasons: { TRADING_CONTENT: [0.97, 3] } }),
  promotion: result({ targets: { promotion: [0.96, 3] }, reasons: { TRADING_PROMOTION: [0.96, 3] } }),
  uncertain: result({ targets: { scam: [0.78, 2] }, reasons: { CRYPTO_SCAM: [0.78, 2] } }),
  'single-hint': result({ targets: { mrbeast: [0.97, 1] }, reasons: { MRBEAST_CONTENT: [0.97, 1] } }),
  portrait: result({ targets: { mrbeast: [0.85, 1], scam: [0.4, 1] }, reasons: { MRBEAST_CONTENT: [0.85, 1] } }),
  offer: result({ targets: { promotion: [0.85, 1], giveaway: [0.8, 1], scam: [0.45, 1] }, reasons: { CRYPTO_PROMOTION: [0.55, 1] } }),
  payout: result({ targets: { transaction: [0.88, 2] }, reasons: { FINANCIAL_SCREENSHOT: [0.5, 1] } }),
  polyglot: result({}, 'ZIP'),
  broken: failure('MALFORMED_IMAGE'),
  slow: failure('PROCESSING_TIMEOUT')
};
