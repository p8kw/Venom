// Measures the engine on synthetic pictures that the calibration never saw.
//
//   npm run simulate                          1050 pictures, takes long on a busy computer
//   npm run simulate -- --per-kind 2          quick look
//   npm run simulate -- --images my-pictures  additionally your own files, in the folders
//                                             scam, strict (only prohibited by the strict policy) and harmless
//   npm run simulate -- --save results.jsonl  keeps every result, an interrupted run continues where it stopped
//   npm run simulate -- --offset 5000         other random pictures than in the last run
//
// Never runs together with the bot and never adds a picture to its references.

import { appendFile, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { guildDefaults } from '../../config/defaults.js';
import { POLICY, REASONS, SCAN } from '../../config/protection.js';
import { ImageCorrelator } from '../../src/engine/correlation/multiImage.js';
import { MODEL_VERSION } from '../../src/engine/canvas.js';
import { decide } from '../../src/engine/detection.js';
import { validateImage } from '../../src/security/validator.js';
import { createSample, KINDS, planSamples } from './imageGenerator.js';
import { ALL_LAYERS, measureResources, percentile, runAll, startEngine } from './pipeline.js';

const { values: options } = parseArgs({ options: { 'per-kind': { type: 'string', default: '35' }, images: { type: 'string' }, misses: { type: 'boolean', default: false }, save: { type: 'string' }, offset: { type: 'string', default: '0' } } });
const PARALLEL = 2;
const FOLDERS = ['scam', 'strict', 'harmless'];
const policies = Object.fromEntries(Object.values(POLICY).map(policy => [policy, { ...guildDefaults, policy }]));

const isProhibited = { [POLICY.STRICT]: label => Object.values(label).some(Boolean), [POLICY.SCAM_ONLY]: label => label.scam };
const share = (part, whole) => (whole ? `${(100 * part / whole).toFixed(1)}%` : '-');
const milliseconds = value => `${Math.round(value)} ms`;

function score(results, policy) {
  const counts = { tp: 0, fp: 0, tn: 0, fn: 0, reviewedScams: 0, reviewedHarmless: 0 };
  for (const { label, analysis } of results) {
    const verdict = decide(policies[policy], analysis);
    const positive = isProhibited[policy](label);
    counts[verdict.policyViolation ? (positive ? 'tp' : 'fp') : (positive ? 'fn' : 'tn')]++;
    if (verdict.requiresReview) counts[positive ? 'reviewedScams' : 'reviewedHarmless']++;
  }
  return counts;
}

function report(title, results) {
  console.log(`\n=== ${title}: ${results.length} pictures ===`);
  for (const policy of Object.values(POLICY)) {
    const { tp, fp, tn, fn, reviewedScams, reviewedHarmless } = score(results, policy);
    console.log(`\nPolicy ${policy}: accuracy ${share(tp + tn, results.length)}, precision ${share(tp, tp + fp)}, recall ${share(tp, tp + fn)}, ` +
      `false positives ${share(fp, fp + tn)} (${fp}), false negatives ${share(fn, tp + fn)} (${fn})`);
    console.log(`  not punished but sent to review: ${reviewedScams} of ${fn} missed, ${reviewedHarmless} of ${tn} harmless`);
  }
  console.log(`\n${'category'.padEnd(20)}${'pictures'.padStart(9)}${'strict'.padStart(9)}${'review'.padStart(9)}${'scam only'.padStart(11)}${'review'.padStart(9)}   strict verdict expected`);
  for (const kind of new Set(results.map(result => result.kind))) {
    const own = results.filter(result => result.kind === kind);
    const columns = Object.values(POLICY).flatMap(policy => {
      const verdicts = own.map(({ analysis }) => decide(policies[policy], analysis));
      return [share(verdicts.filter(verdict => verdict.policyViolation).length, own.length), share(verdicts.filter(verdict => verdict.requiresReview).length, own.length)];
    });
    console.log(kind.padEnd(20) + String(own.length).padStart(9) + columns.map((value, index) => value.padStart(index === 2 ? 11 : 9)).join('') + `   ${isProhibited[POLICY.STRICT](own[0].label) ? 'violation' : 'nothing'}`);
  }
  const times = results.map(({ analysis }) => analysis.processingTimeMs);
  console.log(`\nProcessing time: average ${milliseconds(times.reduce((sum, time) => sum + time, 0) / times.length)}, P50 ${milliseconds(percentile(times, 0.5))}, P95 ${milliseconds(percentile(times, 0.95))}`);
}

/** A campaign split over three pictures of one member, none of which is a scam alone. */
function simulateSequences(results) {
  const pictures = kind => results.filter(result => result.kind === kind);
  const run = groups => groups.filter(group => {
    const correlator = new ImageCorrelator();
    let found = null;
    group.forEach(({ analysis }, index) => {
      found = correlator.add({ guildId: '1', userId: '1', messageId: String(index), channelId: String(index), analysis, windowMs: 60_000 }) ?? found;
    });
    return found !== null;
  }).length;
  const columns = ['creatorCard', 'tradingAd', 'withdrawalScreen'].map(pictures);
  const campaigns = columns[0].map((_, index) => columns.map(column => column[index]));
  const harmless = results.filter(({ kind }) => KINDS.harmless.includes(kind));
  const ordinary = Array.from({ length: Math.floor(harmless.length / 3) }, (_, index) => [0, 1, 2].map(step => harmless[(index + step * 97) % harmless.length]));
  console.log(`\n=== Several pictures of one member (policy scam) ===\ncampaigns noticed: ${run(campaigns)} of ${campaigns.length}, harmless series noticed: ${run(ordinary)} of ${ordinary.length}`);
}

async function loadOwnPictures(folder) {
  const items = [];
  for (const kind of FOLDERS) {
    for (const entry of await readdir(path.join(folder, kind)).catch(() => [])) {
      if (/\.(?:png|jpe?g|webp|gif)$/i.test(entry)) items.push({ kind, file: path.join(folder, kind, entry) });
    }
  }
  return items;
}

const { engine, workers, stop } = await startEngine();
const started = performance.now();
const analyze = image => engine.analyze(image, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });

const saved = new Map();
if (options.save) {
  for (const line of (await readFile(options.save, 'utf8').catch(() => '')).split('\n').filter(Boolean)) {
    const result = JSON.parse(line);
    if (result.analysis.modelVersion === MODEL_VERSION) saved.set(result.name, result);
  }
}

/** A picture the busy computer did not finish in time is tried once more, then it is counted as not analysed. */
let unfinished = 0;
async function examine({ kind, name, label }, image) {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = { kind, name, label, analysis: { ...await analyze(image), embedding: null } };
      if (options.save) await appendFile(options.save, `${JSON.stringify(result)}\n`);
      return result;
    } catch (error) {
      if (attempt < 2) continue;
      console.log(`${name} was not analysed: ${error.message}`);
      unfinished++;
      return null;
    }
  }
}

const plan = planSamples({ prohibitedPerKind: Number(options['per-kind']), harmlessPerKind: Number(options['per-kind']), offset: Number(options.offset) });
const results = (await runAll(plan, PARALLEL, async item => {
  const sample = await createSample(item);
  const description = { kind: item.kind, name: `${item.kind}/${item.index} ${sample.tags.join('+')}`, label: sample.label };
  return saved.get(description.name) ?? examine(description, sample);
}, (done, total) => { if (done % 100 === 0) console.log(`${done}/${total}`); })).filter(Boolean);
const resources = await measureResources(workers, started);
report('Synthetic pictures', results);
simulateSequences(results);
console.log(`\nHighest memory use: ${resources.mainMegabytes} MB simulation and bot code, ${resources.isolatedMegabytes} MB in the isolated processes. Processor: ${resources.cpuPercent}% on average`);

let own = [];
if (options.images) {
  own = (await runAll(await loadOwnPictures(options.images), PARALLEL, async ({ kind, file }) => {
    const description = { kind, name: `${kind}/${path.basename(file)}`, label: { scam: kind === 'scam', other: kind !== 'harmless' } };
    try {
      return saved.get(description.name) ?? await examine(description, validateImage(await readFile(file)));
    } catch (error) {
      console.log(`${description.name} was refused: ${error.message}`);
      return null;
    }
  })).filter(Boolean);
  if (own.length) report('Your own pictures', own);
}
if (options.misses) {
  for (const { kind, name, label, analysis } of [...results, ...own]) {
    for (const policy of Object.values(POLICY)) {
      const verdict = decide(policies[policy], analysis);
      if (verdict.policyViolation === isProhibited[policy](label)) continue;
      console.log(`${policy} ${verdict.policyViolation ? 'WRONG' : 'missed'} ${kind} ${name} ${verdict.category ?? ''} ` +
        Object.entries(analysis.targets).map(([target, { confidence, support }]) => `${target}:${Math.round(confidence * 100)}/${support}`).join(' '));
    }
  }
}
console.log(`\nNot analysed in time: ${unfinished}`);
console.log(`Synthetic results describe synthetic pictures. They are no promise about real ones. ${Object.keys(REASONS).length} reason codes, engine ${results[0].analysis.modelVersion}`);
await stop();
