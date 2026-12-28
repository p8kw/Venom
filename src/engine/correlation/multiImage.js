// Correlates the images one member posts within a short time, across messages and channels.

const MAXIMUM_IMAGES = 12;
const MAXIMUM_MEMBERS = 5_000;
const ROLE_PRESENT = 0.5;
const ROLE_WEIGHT = 0.75;
const SCAM_HINT = 0.3;
// Without any fraud evidence of its own a combination is only worth a review.
const UNPROVEN_LIMIT = 0.85;

/** The parts a campaign is assembled from. */
function rolesOf({ targets }) {
  return {
    celebrity: targets.mrbeast.confidence,
    offer: Math.max(targets.promotion.confidence, targets.giveaway.confidence),
    market: targets.trading.confidence,
    payout: targets.transaction.confidence
  };
}

/** Best assignment of different images to different roles. */
function assignRoles(images, roles, used = new Set(), index = 0) {
  if (index === roles.length) return [];
  let best = assignRoles(images, roles, used, index + 1);
  images.forEach((image, position) => {
    if (used.has(position) || image.roles[roles[index]] < ROLE_PRESENT) return;
    const rest = assignRoles(images, roles, new Set(used).add(position), index + 1);
    const candidate = [{ image, role: roles[index], confidence: image.roles[roles[index]] }, ...rest];
    const total = list => list.reduce((sum, item) => sum + item.confidence, 0);
    if (total(candidate) > total(best)) best = candidate;
  });
  return best;
}

export class ImageCorrelator {
  #members = new Map();

  /**
   * Adds an analysed image and evaluates the member's recent images together.
   * Returns null or { reason, confidence, support, evidence, images }.
   */
  add({ guildId, userId, messageId, channelId, analysis, windowMs, now = Date.now() }) {
    const key = `${guildId}:${userId}`;
    const recent = (this.#members.get(key) ?? []).filter(image => now - image.time <= windowMs);
    // The same picture posted twice is no additional evidence, but its message still belongs to the group.
    const known = recent.find(image => image.sha256 === analysis.sha256);
    if (known) {
      known.time = now;
      known.messages.push({ messageId, channelId });
    } else {
      recent.push({
        sha256: analysis.sha256, time: now, messages: [{ messageId, channelId }],
        roles: rolesOf(analysis), scam: analysis.targets.scam.confidence
      });
    }
    this.#members.delete(key);
    this.#members.set(key, recent.slice(-MAXIMUM_IMAGES));
    if (this.#members.size > MAXIMUM_MEMBERS) this.#members.delete(this.#members.keys().next().value);
    return this.#evaluate(recent.slice(-MAXIMUM_IMAGES));
  }

  #evaluate(images) {
    if (images.length < 2) return null;
    const parts = assignRoles(images, ['celebrity', 'offer', 'market', 'payout']);
    if (parts.length < 2 || !parts.some(({ role }) => role === 'celebrity' || role === 'offer')) return null;
    const combined = 1 - parts.reduce((rest, { confidence }) => rest * (1 - ROLE_WEIGHT * confidence), 1);
    const hint = Math.max(...parts.map(({ image }) => image.scam));
    return {
      reason: 'MULTI_IMAGE_SCAM',
      confidence: hint >= SCAM_HINT ? combined : Math.min(combined, UNPROVEN_LIMIT),
      support: parts.length,
      evidence: parts.map(({ role }) => `MULTI_IMAGE:${role}`),
      messages: parts.flatMap(({ image }) => image.messages)
    };
  }

  forget(guildId, userId) {
    this.#members.delete(`${guildId}:${userId}`);
  }

  /** Drops members without recent images. */
  sweep(windowMs, now = Date.now()) {
    for (const [key, images] of this.#members) {
      if (images.every(image => now - image.time > windowMs)) this.#members.delete(key);
    }
  }

  get size() {
    return this.#members.size;
  }
}
