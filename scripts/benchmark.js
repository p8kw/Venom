// Measures the real pipeline on this computer: message event, validation, antivirus, isolated
// decoding, classification, and the moment the delete and ban requests leave the bot.
// Discord is replaced by a stand-in, so nobody is banned and Discord's own answer time is not included.
//
//   npm run benchmark [-- --network]   --network also times a real download from Discord's CDN

import os from 'node:os';
import { parseArgs } from 'node:util';
import { guildDefaults } from '../config/defaults.js';
import { SCAN } from '../config/protection.js';
import { createAntivirus } from '../src/security/antivirus.js';
import { SecureDownloader } from '../src/security/downloader.js';
import { SecurityGateway } from '../src/security/gateway.js';
import { Scanner } from '../src/services/scanner.js';
import { createSample } from '../tests/simulation/imageGenerator.js';
import { ALL_LAYERS, measureResources, percentile, startEngine } from '../tests/simulation/pipeline.js';
import { picture } from '../tests/support/fakeDiscord.js';
import { createTestBot } from '../tests/support/testBot.js';

const { values: options } = parseArgs({ options: { network: { type: 'boolean', default: false } } });
const FIRST_SEEN = 24;
const REPEATED = 60;
const PUBLIC_PICTURE = 'https://cdn.discordapp.com/embed/avatars/0.png';

const rows = [];
function record(name, values, goal) {
  if (values.length === 0) return;
  const [p50, p95, p99] = [0.5, 0.95, 0.99].map(share => percentile(values, share));
  rows.push({ measurement: name, runs: values.length, P50: `${p50.toFixed(1)} ms`, P95: `${p95.toFixed(1)} ms`, P99: `${p99.toFixed(1)} ms`, goal: goal ? `${goal} ms` : '-', 'P50 in goal': goal ? (p50 < goal ? 'yes' : 'no') : '-' });
}

function cpuLoad(milliseconds) {
  const read = () => os.cpus().reduce((sum, { times }) => ({ idle: sum.idle + times.idle, total: sum.total + Object.values(times).reduce((a, b) => a + b) }), { idle: 0, total: 0 });
  const before = read();
  return new Promise(resolve => setTimeout(() => {
    const after = read();
    resolve(Math.round(100 * (1 - (after.idle - before.idle) / (after.total - before.total))));
  }, milliseconds));
}

const busy = await cpuLoad(1_500);
let references = [];
const { engine, workers, cache, stop } = await startEngine({ references: () => references, background: false });
const sandboxed = await import('../src/security/sandbox.js').then(({ prepareSandbox }) => prepareSandbox());
const antivirus = await createAntivirus({ sandbox: sandboxed });
const started = performance.now();

// The bot asks for addresses, the stand-in answers with generated pictures.
const files = new Map();
const gateway = new SecurityGateway({ antivirus, downloader: { download: async address => files.get(address), close() {} } });
const scanner = new Scanner({ gateway, engine, layers: ALL_LAYERS });

async function firstSeen(scan, kinds, count) {
  const total = [];
  const timings = [];
  for (let index = 0; index < count; index++) {
    const { bytes } = await createSample({ kind: kinds[index % kinds.length], index: 9_000 + index });
    const source = { url: `https://cdn.discordapp.com/${scan}/${index}`, size: bytes.length, width: 800, height: 600 };
    files.set(source.url, bytes);
    const before = performance.now();
    const result = await scanner.scan(source, { ...guildDefaults, scan });
    total.push(performance.now() - before);
    timings.push({ ...result.timings, ...result.analysis.timings });
  }
  return { total, timings };
}

const MIXED = ['casinoOffer', 'photograph', 'celebrityPost', 'game', 'withdrawalScreen', 'chat', 'tradingDashboard', 'post'];
await firstSeen(SCAN.ADVANCED, MIXED, 3); // warm up
cache.clear();
const basic = await firstSeen(SCAN.BASIC, MIXED, FIRST_SEEN);
const advanced = await firstSeen(SCAN.ADVANCED, MIXED, FIRST_SEEN);
const deep = await firstSeen(SCAN.DEEP, MIXED, FIRST_SEEN / 2);

const stage = name => [...basic.timings, ...advanced.timings].map(timing => timing[name]).filter(Number.isFinite);
record('structure check and antivirus', stage('validation'));
for (const name of new Set(advanced.timings.flatMap(Object.keys))) {
  if (!['download', 'validation', 'analysis'].includes(name)) record(`stage: ${name}`, stage(name));
}
record('new picture, scan type basic', basic.total, 500);
record('new picture, scan type advanced', advanced.total, 1_500);
record('new picture, scan type deep', deep.total);

const scam = await createSample({ kind: 'casinoOffer', index: 9_500 });
const repeated = [];
await engine.analyze(scam, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });
for (let index = 0; index < REPEATED; index++) {
  const before = performance.now();
  await engine.analyze(scam, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });
  repeated.push(performance.now() - before);
}
record('same file again (SHA-256 and cache)', repeated, 5);

const first = await engine.analyze(scam, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });
references = [{ id: 1, sha256: 'x', label: 'CRYPTO_SCAM', safe: false, fingerprint: first.fingerprint, embedding: null }];
const perceptual = [];
for (let index = 0; index < REPEATED / 2; index++) {
  cache.clear();
  const { timings } = await engine.analyze(scam, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });
  perceptual.push(timings.matching);
}
record('changed copy of a known picture, after decoding', perceptual, 50);
references = [];

/** From the message event to the requests, with a known scam picture. */
async function enforcement() {
  const known = await engine.analyze(scam, { scan: SCAN.ADVANCED, layers: ALL_LAYERS });
  const bot = await createTestBot({ scripts: { known: () => ({ analysis: known, payload: null, timings: {} }) } });
  const requests = { DELETE: [], PUT: [] };
  let posted = 0;
  const forward = bot.rest.request.bind(bot.rest);
  bot.rest.request = request => {
    if (requests[request.method]) requests[request.method].push(performance.now() - posted);
    return forward(request);
  };
  for (let index = 0; index < REPEATED; index++) {
    posted = performance.now();
    await bot.post({ attachments: [picture('known')] });
  }
  record('message event to delete request, verdict known', requests.DELETE, 10);
  record('message event to ban request, verdict known', requests.PUT, 10);
}
await enforcement();

if (options.network) {
  const downloader = new SecureDownloader();
  const times = [];
  for (let index = 0; index < 10; index++) {
    const before = performance.now();
    await downloader.download(PUBLIC_PICTURE);
    times.push(performance.now() - before);
  }
  downloader.close();
  record('download from Discord (1 KB, open connection)', times);
}

const resources = await measureResources(workers, started);
console.table(rows);
console.log(`Processor with ${os.cpus().length} threads, ${busy}% busy with other programs before the measurement, inference on ${workers.provider}`);
console.log(`Highest memory use: ${resources.mainMegabytes} MB main process, ${resources.isolatedMegabytes} MB in ${workers.describe().length} isolated processes. Processor use of the benchmark: ${resources.cpuPercent}%`);
console.log('Not measured: the time Discord itself needs for events, deletions and bans. That needs a real bot account.');
antivirus?.close();
await stop();
