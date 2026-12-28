// Isolated process: reads text from normalized pixels.

import path from 'node:path';
import { OcrEngine } from '../engine/ocr/engine.js';
import { serve } from './serve.js';

const engine = OcrEngine.load(path.resolve(import.meta.dirname, '../../data/models'));
const REPORT_EVERY = 2;
// Below the timeout of the request, so that a partial reading still arrives.
const WALL_CLOCK_SHARE = 0.8;

serve({
  async warm() {
    await (await engine).rehearse();
    return {};
  },
  async read({ width, height, budgetMs, ...options }, [rgb], { progress, isCancelled, timeoutMs }) {
    let reported = 0;
    // Processor time, because a busy computer only makes the reading late and must not make it incomplete.
    const usage = process.cpuUsage();
    const latest = performance.now() + timeoutMs * WALL_CLOCK_SHARE;
    return (await engine).read({ rgb, width, height }, options, {
      isExhausted() {
        const { user, system } = process.cpuUsage(usage);
        return (user + system) / 1_000 > budgetMs || performance.now() > latest;
      },
      isCancelled,
      report(lines) {
        if (lines.length - reported < REPORT_EVERY) return;
        reported = lines.length;
        progress({ lines });
      }
    });
  }
});
