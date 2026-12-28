// Detections (untrusted observations) and image references (approved by a person). The two never mix:
// a detection only becomes a reference through ReferenceService.approve.

const toBlob = vector => (vector ? Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength) : null);
const toVector = blob => (blob ? new Float32Array(blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength)) : null);

export class FingerprintRepository {
  constructor(database) {
    this.insertDetection = database.prepare(`INSERT INTO detections
      (guild_id, sha256, cache_key, reason, score, fingerprint, embedding, analysis, model_version, created_at)
      VALUES (@guildId, @sha256, @cacheKey, @reason, @score, @fingerprint, @embedding, @analysis, @modelVersion, @createdAt)
      ON CONFLICT (guild_id, cache_key) DO UPDATE SET reason = excluded.reason, score = excluded.score,
        analysis = excluded.analysis, model_version = excluded.model_version, created_at = excluded.created_at
      RETURNING id`).pluck();
    this.selectDetection = database.prepare('SELECT * FROM detections WHERE id = ? AND guild_id = ?');
    this.selectRecent = database.prepare(`SELECT cache_key AS cacheKey, analysis, embedding, MAX(created_at)
      FROM detections WHERE model_version = ? GROUP BY cache_key ORDER BY MAX(created_at) DESC LIMIT ?`);
    this.purge = database.prepare('DELETE FROM detections WHERE created_at < ?');
    this.selectReferences = database.prepare('SELECT * FROM image_references');
    this.saveReference = database.prepare(`INSERT INTO image_references
      (sha256, label, safe, fingerprint, embedding, model_version, approved_by, approved_at)
      VALUES (@sha256, @label, @safe, @fingerprint, @embedding, @modelVersion, @approvedBy, @approvedAt)
      ON CONFLICT (sha256) DO UPDATE SET label = excluded.label, safe = excluded.safe, approved_by = excluded.approved_by, approved_at = excluded.approved_at`);
  }

  recordDetection({ guildId, reason, score, analysis }) {
    const { embedding, fingerprint, sha256, cacheKey, modelVersion } = analysis;
    const { width, height, frames, partial, targets, reasons, trusted } = analysis;
    return this.insertDetection.get({
      guildId, reason, score, sha256, cacheKey, modelVersion,
      fingerprint: JSON.stringify(fingerprint),
      embedding: toBlob(embedding),
      analysis: JSON.stringify({ sha256, cacheKey, modelVersion, width, height, frames, partial, targets, reasons, trusted, fingerprint, timings: {} }),
      createdAt: Date.now()
    });
  }

  detection(id, guildId) {
    const row = this.selectDetection.get(id, guildId);
    return row && {
      sha256: row.sha256, reason: row.reason, modelVersion: row.model_version,
      fingerprint: JSON.parse(row.fingerprint), embedding: toVector(row.embedding)
    };
  }

  /** Classifications of recent detections, used to answer repeated images instantly after a restart. */
  recentAnalyses(modelVersion, limit) {
    return this.selectRecent.all(modelVersion, limit).map(({ cacheKey, analysis, embedding }) =>
      [cacheKey, { ...JSON.parse(analysis), embedding: toVector(embedding) }]);
  }

  purgeDetectionsOlderThan(timestamp) {
    return this.purge.run(timestamp).changes;
  }

  references() {
    return this.selectReferences.all().map(row => ({
      id: row.id, sha256: row.sha256, label: row.label, safe: row.safe === 1, modelVersion: row.model_version,
      fingerprint: JSON.parse(row.fingerprint), embedding: toVector(row.embedding)
    }));
  }

  saveApproved({ sha256, label, safe, fingerprint, embedding, modelVersion, approvedBy }) {
    this.saveReference.run({
      sha256, label, safe: Number(safe), fingerprint: JSON.stringify(fingerprint), embedding: toBlob(embedding), modelVersion, approvedBy, approvedAt: Date.now()
    });
  }
}
