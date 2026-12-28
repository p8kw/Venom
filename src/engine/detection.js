// Applies the policy of a server to a policy independent analysis.

import { POLICY, REASONS } from '../../config/protection.js';

const REQUIRED_SUPPORT = 2;

const isAllowedReason = (settings, reason) => {
  const { kind, toggle } = REASONS[reason];
  return kind === 'scam' || (settings.policy === POLICY.STRICT && settings.categories.includes(toggle));
};

/** Categories after which the rest of a picture does not matter for this server any more. */
export const decisiveTargets = ({ policy, categories }) => (policy === POLICY.STRICT && categories.includes('trading') ? ['scam', 'trading'] : ['scam']);

/**
 * Returns the structured verdict. policyViolation is only true when automatic enforcement is
 * justified; everything uncertain is marked with requiresReview and never punished.
 */
export function decide(settings, analysis) {
  const verdict = {
    category: null, confidence: null, policyViolation: false, scamDetected: false, requiresReview: false,
    evidence: [], processingTimeMs: analysis.processingTimeMs
  };
  if (analysis.trusted) return verdict;

  const candidates = analysis.reasons.filter(({ reason }) => isAllowedReason(settings, reason));
  const enforceable = candidates.filter(({ confidence, support }) =>
    confidence * 100 >= settings.enforceThreshold && support >= REQUIRED_SUPPORT);
  // Fraud is the more specific statement, so it is reported before a mere category violation.
  const chosen = enforceable.find(({ reason }) => REASONS[reason].kind === 'scam') ?? enforceable[0] ??
    candidates.find(({ confidence }) => confidence * 100 >= settings.reviewThreshold);
  if (!chosen) return verdict;

  const violation = enforceable.includes(chosen);
  return {
    ...verdict,
    category: chosen.reason,
    confidence: Number(chosen.confidence.toFixed(4)),
    policyViolation: violation,
    scamDetected: violation && REASONS[chosen.reason].kind === 'scam',
    requiresReview: !violation,
    evidence: chosen.evidence
  };
}
