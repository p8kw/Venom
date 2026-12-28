// Connects Discord messages with the engine, the policy and the punishments.

import { settingBounds } from '../../config/defaults.js';
import { REASONS } from '../../config/protection.js';
import { describeScanFailure } from '../components/logs/logTypes.js';
import { detectionButtons } from '../components/logs/reviewButtons.js';
import { decide } from '../engine/detection.js';
import { logger } from '../utils/logger.js';
import { BoundedCache } from './cache.js';
import { collectPictures } from './mediaCollector.js';

const HOUR = 60 * 60 * 1000;
const RETRY_DELAY_MS = 3_000;
// Overload and a restarting worker are temporary. The number says how often such a scan is repeated.
const RETRIES = { QUEUE_FULL: 5, ENGINE_UNAVAILABLE: 2, WORKER_CRASHED: 1 };

export class ProtectionService {
  #seen = new BoundedCache({ maximum: 20_000, ttlMs: HOUR });
  #suspects = new BoundedCache({ maximum: 2_000, ttlMs: HOUR / 6 });
  #reported = new BoundedCache({ maximum: 2_000, ttlMs: 30_000 });

  /** scanner is null while no sandbox is available. Then nothing is decoded and the server is told so. */
  constructor({ settings, queue, scanner, correlator, punishments, fingerprints, logs, icons, multiImage }) {
    Object.assign(this, { settings, queue, scanner, correlator, punishments, fingerprints, logs, icons, multiImage });
  }

  get isOperational() {
    return this.scanner !== null;
  }

  /** Entry point for new and edited messages. */
  async handle(message) {
    const received = performance.now();
    const { guild, author } = message;
    if (!guild || !author || author.id === message.client.user.id) return;
    const settings = this.settings.get(guild.id);
    if (!settings.enabled) return;

    const pictures = collectPictures(message).filter(({ key }) => !this.#seen.get(`${message.id}:${key}`));
    if (pictures.length === 0 || await this.#isExempt(message)) return;
    if (!this.scanner) {
      this.#reportOnce(guild, 'engine', 'engineUnavailable', [['Reason', 'No Safe Decoder']]);
      return;
    }
    for (const { key } of pictures) this.#seen.set(`${message.id}:${key}`, true);
    const job = { message, settings, received, enforced: false, review: null };
    await Promise.all(pictures.map(picture => this.#examine(job, picture)));
    if (job.review && !job.enforced) this.#requestReview(job);
  }

  async #isExempt({ guild, author, member, channel, webhookId }) {
    const exempt = this.settings.exemptions(guild.id);
    if ([channel.id, channel.parentId, channel.parent?.parentId].some(id => id && exempt.channel.has(id))) return true;
    if (webhookId) return false;
    if (exempt.member.has(author.id)) return true;
    if (exempt.role.size === 0) return false;
    const known = member ?? await guild.members.fetch(author.id).catch(() => null);
    return known?.roles.cache.some(role => exempt.role.has(role.id)) ?? false;
  }

  async #examine(job, picture) {
    const { message, settings } = job;
    const { guild, author } = message;
    let scan;
    try {
      scan = await this.#schedule(job, picture);
    } catch (error) {
      // A picture that cannot be examined is no evidence against anybody.
      this.#reportFailure(message, error);
      return;
    }
    if (!scan || !this.settings.get(guild.id).enabled) return;
    if (scan.payload) this.#reportOnce(guild, `${message.id}:payload`, 'hiddenFile', [...this.#describe(message), ['Type', scan.payload]]);

    const { verdict, related } = this.#judge(message, settings, scan.analysis);
    logger.info('Picture examined', {
      guildId: guild.id, channelId: message.channelId, messageId: message.id,
      category: verdict.category, confidence: verdict.confidence, violation: verdict.policyViolation, review: verdict.requiresReview,
      cached: scan.analysis.cached, degraded: scan.analysis.degraded ?? false, timings: scan.timings
    });

    if (verdict.policyViolation) await this.#enforce(job, verdict, related, scan.analysis);
    else if (verdict.requiresReview && verdict.confidence > (job.review?.verdict.confidence ?? 0)) job.review = { verdict, analysis: scan.analysis };
    if (verdict.requiresReview) this.#suspects.set(`${guild.id}:${author.id}`, true);
  }

  async #schedule(job, picture) {
    const { message, settings } = job;
    const owner = { guildId: message.guild.id, userId: message.author.id };
    for (let attempt = 0; ; attempt++) {
      try {
        const urgent = this.#suspects.get(`${owner.guildId}:${owner.userId}`) === true;
        // The message is already being deleted, so its remaining pictures do not matter any more.
        return await this.queue.add({ ...owner, urgent }, () => (job.enforced ? null : this.scanner.scan(picture, settings)));
      } catch (error) {
        if (attempt >= (RETRIES[error.code] ?? 0)) throw error;
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * (attempt + 1)).unref());
      }
    }
  }

  /** The picture alone, then together with the other recent pictures of the same member. */
  #judge(message, settings, analysis) {
    const single = decide(settings, analysis);
    if (!this.multiImage || !settings.layers.includes('multiImage') || analysis.trusted) return { verdict: single, related: [] };
    const combination = this.correlator.add({
      guildId: message.guild.id, userId: message.author.id, messageId: message.id, channelId: message.channelId,
      analysis, windowMs: settings.correlationSeconds * 1_000
    });
    if (single.policyViolation || !combination) return { verdict: single, related: [] };
    const joint = decide(settings, { reasons: [combination], processingTimeMs: analysis.processingTimeMs });
    if (joint.policyViolation) return { verdict: joint, related: combination.messages };
    return { verdict: single.requiresReview ? single : joint, related: [] };
  }

  async #enforce(job, verdict, related, analysis) {
    if (job.enforced) return;
    job.enforced = true;
    const { message, settings, received } = job;
    const { guild, author } = message;
    this.#suspects.set(`${guild.id}:${author.id}`, true);
    this.queue.prioritize(guild.id, author.id);

    const detectionId = this.#record(message, verdict, analysis);
    const result = await this.punishments.enforce({
      message, verdict, settings, related, actions: detectionButtons(this.icons, { detectionId })
    });
    if (result.duplicate) return;
    if (result.punished) this.correlator.forget(guild.id, author.id);
    logger.info('Violation handled', {
      guildId: guild.id, channelId: message.channelId, messageId: message.id, category: verdict.category, evidence: verdict.evidence,
      deleted: result.deleted, punishment: result.punishment, punished: result.punished,
      timings: { ...result.timings, sinceMessage: performance.now() - received }
    });
  }

  #requestReview({ message, review: { verdict, analysis } }) {
    const detectionId = this.#record(message, verdict, analysis);
    const type = REASONS[verdict.category].kind === 'scam' ? 'Suspicious Image' : REASONS[verdict.category].label;
    this.logs.send(message.guild, 'reviewRequired', [
      ...this.#describe(message), ['Type', type], ['Score', `${Math.round(verdict.confidence * 100)}/100`]
    ], detectionButtons(this.icons, { detectionId, message }));
  }

  #record(message, verdict, analysis) {
    return this.fingerprints.recordDetection({
      guildId: message.guild.id, reason: verdict.category, score: Math.round(verdict.confidence * 100), analysis
    });
  }

  #describe({ webhookId, author, channelId }) {
    const who = webhookId ? [['Webhook iD', webhookId]] : [['User', `<@${author.id}>`], ['iD', author.id]];
    return [...who, ['Channel', `<#${channelId}>`]];
  }

  #reportFailure(message, error) {
    if (error.code === 'SHUTTING_DOWN') return;
    const reason = describeScanFailure(error);
    logger.warn('Picture could not be examined', { guildId: message.guild.id, channelId: message.channelId, messageId: message.id, error });
    this.#reportOnce(message.guild, `${message.author.id}:${reason}`, 'scanFailed', [...this.#describe(message), ['Reason', reason]]);
  }

  /** The same event is reported at most every 30 seconds, so nobody can flood the log channels. */
  #reportOnce(guild, key, type, fields) {
    const id = `${guild.id}:${type}:${key}`;
    if (this.#reported.get(id)) return;
    this.#reported.set(id, true);
    this.logs.send(guild, type, fields);
  }

  /** Forgets correlation data that can no longer matter. */
  sweep() {
    this.correlator.sweep(settingBounds.correlationSeconds[1] * 1_000);
  }
}
