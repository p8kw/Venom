// Image references that a trusted person approved. Nothing a member posts gets here on its own.

import { readFileSync } from 'node:fs';
import { matchReferences } from '../engine/vision/visualMatcher.js';

const validation = JSON.parse(readFileSync(new URL('../../config/referenceValidation.json', import.meta.url), 'utf8'));

function decodeEmbedding(encoded) {
  const values = new Int8Array(Buffer.from(encoded, 'base64'));
  const length = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return Float32Array.from(values, value => value / length);
}

const independent = Object.fromEntries(['harmless', 'prohibited'].map(name =>
  [name, validation[name].map(({ fingerprint, embedding }) => ({ fingerprint, embedding: decodeEmbedding(embedding) }))]));

// Fingerprints outlive a new calibration, embeddings only make sense for the model that made them.
const visualModel = version => version.split('/')[0];

export class ReferenceService {
  #active = [];

  constructor({ repository, cache, modelVersion }) {
    this.repository = repository;
    this.cache = cache;
    this.modelVersion = modelVersion;
    this.#load();
  }

  #load() {
    this.#active = this.repository.references().map(reference => ({
      ...reference,
      embedding: visualModel(reference.modelVersion) === visualModel(this.modelVersion) ? reference.embedding : null
    }));
  }

  /** References held in memory for the engine. */
  list() {
    return this.#active;
  }

  /**
   * Turns a stored detection into a reference. It is only activated when it does not collide with
   * the independent validation pictures or with an opposite reference.
   * Returns { status: 'added' | 'missing' | 'conflict', label }.
   */
  approve({ detectionId, guildId, safe, approvedBy }) {
    const detection = this.repository.detection(detectionId, guildId);
    if (!detection) return { status: 'missing' };
    const opposite = [
      ...(safe ? independent.prohibited : independent.harmless),
      ...this.#active.filter(reference => reference.safe !== safe && reference.sha256 !== detection.sha256)
    ];
    if (matchReferences(opposite, detection)) return { status: 'conflict' };

    this.repository.saveApproved({ ...detection, label: detection.reason, safe, approvedBy });
    this.#load();
    // Stored classifications were made without this reference.
    this.cache.clear();
    return { status: 'added', label: detection.reason };
  }
}
