// Central orchestration of the image intelligence engine.
//
// Stage 1  exact fingerprint and cached classification
// Stage 2  isolated decoding, perceptual matching against approved references
// Stage 3  text recognition and visual embedding side by side
// Stage 4  semantic fusion into independent, calibrated category probabilities
//
// No Discord and no punishment logic lives here. The caller applies the server policy.

import { settingBounds } from '../../config/defaults.js';
import { analysis as limits } from '../../config/performance.js';
import { files } from '../../config/security.js';
import { REASONS, SCAN } from '../../config/protection.js';
import { EMPTY_TEXT, relateConcepts } from './ai/semanticAnalyzer.js';
import { scoreLooks } from './ai/learnedLook.js';
import { scoreGroups } from './ai/visualSemantics.js';
import { buildFeatures, calibrationVersion, classify, explain } from './classifier.js';
import { sha256 as hash } from './hashing/sha256.js';
import { analyzeText } from './ocr/textAnalyzer.js';
import { decodePicture, UNKNOWN_LAYOUT } from './vision/isolatedDecoder.js';
import { detectLayouts } from './vision/layoutDetector.js';
import { matchReferences } from './vision/visualMatcher.js';

// Enough for the highest threshold a server can choose, so stopping early never changes a decision.
const DECISIVE_CONFIDENCE = settingBounds.enforceThreshold[1] / 100;
// Processor time over all threads. Normal pictures need a fraction of it.
const OCR_BUDGET_MS = { [SCAN.BASIC]: 6_000, [SCAN.ADVANCED]: 15_000, [SCAN.DEEP]: 25_000 };
const OCR_LINES = { [SCAN.BASIC]: 16, [SCAN.ADVANCED]: limits.maxTextLines, [SCAN.DEEP]: limits.maxTextLines * 2 };

export const MODEL_VERSION = `siglip2-b32-256/ppocr-v5/${calibrationVersion}`;

const toVector = buffer => new Float32Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));

function mergeStrongest(list) {
  const merged = {};
  for (const groups of list) {
    for (const [name, value] of Object.entries(groups)) merged[name] = Math.max(merged[name] ?? 0, value);
  }
  return merged;
}

const isDecisive = (targets, names) => names.some(name => targets[name].confidence >= DECISIVE_CONFIDENCE && targets[name].support >= 2);

export class ImageIntelligence {
  #running = new Map();

  /**
   * workers: WorkerManager, cache: { get, set }, references: () => approved references held in memory.
   * identities: additional protected creator names, used by the simulation with invented names.
   */
  constructor({ workers, cache, references = () => [], identities = [] }) {
    this.workers = workers;
    this.cache = cache;
    this.references = references;
    this.identities = identities;
  }

  /**
   * Analyses one validated attachment.
   * options: { scan, layers: { ocr, visual, qr }, decisive }
   * decisive: targets that settle the matter, so nothing else has to be read after one of them is certain.
   */
  async analyze({ bytes, format, sha256 = hash(bytes) }, { scan, layers, decisive = ['scam'] }) {
    const started = performance.now();
    const cacheKey = `${sha256}:${scan}:${Number(layers.ocr)}${Number(layers.visual)}${Number(layers.qr)}:${decisive.join('+')}`;
    const details = { sha256, cacheKey, format, scan, layers, decisive, started };
    const cached = this.cache.get(cacheKey);
    if (cached) return { ...cached, cached: true, processingTimeMs: performance.now() - started };

    const exact = this.references().find(reference => reference.sha256 === sha256);
    if (exact) return this.#fromExactReference(exact, cacheKey, started);

    // A raid posts one file many times at once. All of them wait for the same analysis.
    const same = this.#running.get(cacheKey);
    if (same) return { ...await same, cached: true, processingTimeMs: performance.now() - started };
    const running = this.#examine(bytes, details);
    this.#running.set(cacheKey, running);
    try {
      return await running;
    } finally {
      this.#running.delete(cacheKey);
    }
  }

  async #examine(bytes, { sha256, cacheKey, format, scan, layers, decisive, started }) {
    const { frames, ...decoded } = await decodePicture(this.workers, bytes, {
      format, limits: files, longSide: limits.baseLongSide,
      maximum: limits.frames[scan], regions: limits.regionCrops[scan], qr: layers.qr
    });
    const timings = { decode: performance.now() - started };

    const received = performance.now();
    const known = this.#matchFingerprints(frames);
    timings.matching = performance.now() - received;
    const result = known
      ? this.#fromReference(known)
      : await this.#inspect(frames, { scan, layers, decisive: scan === SCAN.DEEP ? [] : decisive }, timings);

    const analysis = {
      sha256,
      cacheKey,
      width: decoded.width,
      height: decoded.height,
      frames: frames.length,
      partial: decoded.partial,
      fingerprint: frames[0].fingerprint,
      embedding: frames[0].embedding ?? null,
      modelVersion: MODEL_VERSION,
      timings,
      ...result
    };
    // A layer that failed must not turn into a cached "clean" result.
    if (!result.degraded) this.cache.set(cacheKey, analysis);
    return { ...analysis, cached: false, processingTimeMs: performance.now() - started };
  }

  #matchFingerprints(frames) {
    const references = this.references();
    if (references.length === 0) return null;
    for (const { fingerprint } of frames) {
      const match = matchReferences(references, { fingerprint });
      if (match) return match;
    }
    return null;
  }

  #fromReference({ reference, similarity, method }) {
    const empty = { confidence: 0, support: 0, evidence: [] };
    const targets = { mrbeast: empty, trading: empty, promotion: empty, transaction: empty, giveaway: empty, scam: empty };
    if (reference.safe) return { trusted: true, targets, reasons: [] };
    const entry = { confidence: similarity, support: 2, evidence: [`REFERENCE:${method}`] };
    const isScam = REASONS[reference.label].kind === 'scam';
    return { targets: isScam ? { ...targets, scam: entry } : targets, reasons: [{ reason: reference.label, ...entry }] };
  }

  /** The very same file was approved before, so it does not even have to be decoded. */
  #fromExactReference(reference, cacheKey, started) {
    const { sha256, fingerprint, embedding } = reference;
    return {
      sha256, cacheKey, fingerprint, embedding, width: null, height: null, frames: 1, partial: false, modelVersion: MODEL_VERSION, timings: {},
      ...this.#fromReference({ reference, similarity: 1, method: 'exact' }), cached: true, processingTimeMs: performance.now() - started
    };
  }

  async #inspect(frames, options, timings) {
    const observations = [];
    let degraded = false;
    for (const frame of frames) {
      const { observation, reference, failed } = await this.#observe(frame, options, timings);
      degraded ||= failed;
      if (reference) return this.#fromReference(reference);
      observations.push(observation);
      if (options.decisive.length && observations.length < frames.length && isDecisive(this.#classify(observation).targets, options.decisive)) break;
    }
    return { ...this.interpret(observations), degraded };
  }

  /** Collects text and visual evidence of one frame side by side. */
  async #observe(frame, { scan, layers, decisive }, timings) {
    const observation = { lines: [], groups: {}, looks: {}, layout: UNKNOWN_LAYOUT, qr: null };
    const started = performance.now();
    let decided = false;
    const settle = lines => {
      observation.lines = lines;
      decided ||= decisive.length > 0 && isDecisive(this.#classify(observation).targets, decisive);
      return decided;
    };

    const details = frame.details.then(({ layout, qr, regions }) => {
      Object.assign(observation, { layout, qr });
      settle(observation.lines);
      return regions;
    });
    // It is awaited below. A failure must not surface before that.
    details.catch(() => {});
    const embed = async views => {
      const vectors = (await this.workers.request('ai', 'embed', {}, views)).buffers.map(toVector);
      frame.embedding ??= vectors[0];
      observation.groups = mergeStrongest([observation.groups, ...vectors.map(scoreGroups)]);
      observation.looks = mergeStrongest([observation.looks, ...vectors.map(vector => scoreLooks(vector))]);
      settle(observation.lines);
    };
    const look = async () => {
      // The whole picture first. Its regions only matter while nothing has settled the matter.
      await embed([frame.view]);
      const regions = decided ? [] : await details;
      if (regions.length && !decided) await embed(regions);
      timings.visual = (timings.visual ?? 0) + performance.now() - started;
    };
    const visual = layers.visual ? look() : null;
    const reading = !layers.ocr ? null : this.workers.request('ocr', 'read', {
      width: frame.width, height: frame.height, budgetMs: OCR_BUDGET_MS[scan], maximum: OCR_LINES[scan],
      enhance: scan !== SCAN.BASIC, longSide: scan === SCAN.BASIC ? limits.fastDetectorLongSide : limits.detectorLongSide
    }, [frame.picture], {
      // Large text arrives first. As soon as it is conclusive the rest is not worth waiting for.
      onProgress: ({ lines }) => settle(lines)
    }).then(({ lines, complete }) => {
      settle(lines);
      observation.complete = complete;
      timings.ocr = (timings.ocr ?? 0) + performance.now() - started;
    });

    const outcomes = await Promise.allSettled([visual, reading]);
    if (!decided) await details;
    const failures = outcomes.filter(outcome => outcome.status === 'rejected');
    // One failed layer weakens the evidence, but only the loss of all layers fails the scan.
    if (failures.length && failures.length === Number(layers.visual) + Number(layers.ocr)) throw failures[0].reason;
    const reference = frame.embedding ? matchReferences(this.references(), { embedding: frame.embedding }) : null;
    const failed = failures.length > 0 || observation.complete === false;
    return { observation, reference, failed };
  }

  /**
   * Turns the observations of all frames into categories. Every frame is judged alone and all of
   * them together, because an animation can spread its message or hide it between clean frames.
   */
  interpret(observations) {
    const joined = this.#classify(this.#join(observations));
    const candidates = observations.length > 1 ? [joined, ...observations.map(item => this.#classify(item))] : [joined];
    const strongest = name => candidates.reduce((best, { targets }) => (targets[name].confidence > best.confidence ? targets[name] : best), joined.targets[name]);
    const targets = Object.fromEntries(Object.keys(joined.targets).map(name => [name, strongest(name)]));
    return { targets, reasons: explain(targets, joined.features) };
  }

  #join(observations) {
    if (observations.length === 1) return observations[0];
    const [first] = observations;
    return {
      lines: observations.flatMap(item => item.lines),
      groups: mergeStrongest(observations.map(item => item.groups)),
      looks: mergeStrongest(observations.map(item => item.looks)),
      layout: { ...first.layout, candles: Math.max(...observations.map(item => item.layout.candles)) },
      qr: observations.find(item => item.qr)?.qr ?? null
    };
  }

  #classify({ lines, groups, looks, layout, qr }) {
    const text = lines.length ? analyzeText(lines, this.identities) : EMPTY_TEXT;
    const features = buildFeatures({ semantics: relateConcepts(text, qr), groups, looks, layouts: detectLayouts(layout, text), pixels: layout });
    return { features, targets: classify(features) };
  }
}
