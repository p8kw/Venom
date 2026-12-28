// Runs samples through the production engine: real sandbox, real workers, real models.

import os from 'node:os';
import { cache as cacheLimits } from '../../config/performance.js';
import { ImageIntelligence } from '../../src/engine/canvas.js';
import { prepareSandbox } from '../../src/security/sandbox.js';
import { BoundedCache } from '../../src/services/cache.js';
import { WorkerManager } from '../../src/workers/workerManager.js';
import { TEST_IDENTITIES } from './imageGenerator.js';

export const ALL_LAYERS = Object.freeze({ ocr: true, visual: true, qr: true });

/** background: a long measurement gives way to whatever else runs on the computer. */
export async function startEngine({ sizes = { image: 1, ocr: 2, ai: 1 }, gpu = false, background = true, references } = {}) {
  const { PRIORITY_BELOW_NORMAL, PRIORITY_NORMAL } = os.constants.priority;
  os.setPriority(process.pid, background ? PRIORITY_BELOW_NORMAL : PRIORITY_NORMAL);
  const workers = new WorkerManager(await prepareSandbox({ gpu, background }), sizes, { gpu });
  await workers.start();
  const cache = new BoundedCache({ maximum: cacheLimits.analyses, ttlMs: cacheLimits.analysisTtlMs });
  const engine = new ImageIntelligence({ workers, cache, references, identities: TEST_IDENTITIES });
  return { engine, workers, cache, stop: () => workers.stop() };
}

/** Processes items with bounded parallelism and keeps their order. */
export async function runAll(items, parallel, action, onProgress = () => {}) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await action(items[index], index);
      onProgress(++done, items.length);
    }
  }));
  return results;
}

export function percentile(values, share) {
  if (values.length === 0) return null;
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.min(ordered.length - 1, Math.ceil(share * ordered.length) - 1)];
}

/** Memory and processor use of the bot process and all isolated processes since the given start. */
export async function measureResources(workers, startedAt) {
  const processes = await workers.usage();
  const own = process.resourceUsage();
  const cpuMs = processes.reduce((sum, item) => sum + item.cpuMs, 0) + (own.userCPUTime + own.systemCPUTime) / 1_000;
  const peakBytes = processes.reduce((sum, item) => sum + item.peakBytes, 0);
  return {
    isolatedMegabytes: Math.round(peakBytes / 2 ** 20),
    mainMegabytes: Math.round((own.maxRSS * 1_024) / 2 ** 20),
    cpuPercent: Number((100 * cpuMs / ((performance.now() - startedAt) * os.availableParallelism())).toFixed(1))
  };
}
