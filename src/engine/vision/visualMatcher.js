// Compares fingerprints and embeddings with approved references that are kept in memory.

import { hammingDistance } from '../hashing/perceptual.js';

// Random unrelated 64-bit hashes differ in 32 bits on average. The limits below are verified by
// the calibration run (see tests/simulation), which reports the closest unrelated pair.
const PERCEPTUAL_LIMIT = 8;
const SUPPORT_LIMIT = 14;
const REGION_LIMIT = 6;
const REGION_MATCHES = 4;
const EMBEDDING_LIMIT = 0.955;

const isInformative = hash => {
  const weight = hammingDistance(hash, '0000000000000000');
  return weight >= 12 && weight <= 52;
};

/** Similarity between 0 and 1, or 0 when the two fingerprints do not describe the same picture. */
export function compareFingerprints(left, right) {
  const p = hammingDistance(left.p, right.p);
  const support = Math.min(hammingDistance(left.d, right.d), hammingDistance(left.a, right.a));
  if (p <= PERCEPTUAL_LIMIT && support <= SUPPORT_LIMIT && isInformative(left.p)) return 1 - p / 64;

  const regions = left.regions.filter((hash, index) =>
    isInformative(hash) && hammingDistance(hash, right.regions[index]) <= REGION_LIMIT).length;
  if (regions >= REGION_MATCHES) return 0.8 + 0.02 * regions;

  if (!isInformative(left.p) || !isInformative(right.p)) return 0;
  const rescaled = Math.min(
    ...left.scales.map(hash => hammingDistance(hash, right.p)),
    ...right.scales.map(hash => hammingDistance(hash, left.p))
  );
  return rescaled <= PERCEPTUAL_LIMIT - 2 && support <= SUPPORT_LIMIT + 6 ? 0.85 : 0;
}

export function cosine(left, right) {
  let sum = 0;
  for (let index = 0; index < left.length; index++) sum += left[index] * right[index];
  return sum;
}

/** Finds the closest approved reference. References: { id, label, safe, fingerprint, embedding }. */
export function matchReferences(references, { fingerprint, embedding }) {
  let best = null;
  for (const reference of references) {
    let similarity = fingerprint ? compareFingerprints(fingerprint, reference.fingerprint) : 0;
    let method = 'perceptual';
    if (!similarity && embedding && reference.embedding) {
      const score = cosine(embedding, reference.embedding);
      if (score >= EMBEDDING_LIMIT) {
        similarity = score;
        method = 'embedding';
      }
    }
    if (similarity && (!best || similarity > best.similarity)) best = { reference, similarity, method };
  }
  return best;
}
