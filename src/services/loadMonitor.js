// Lowers the scan concurrency while the computer is busy with something else, for example a game.

import os from 'node:os';
import { adaptive } from '../../config/performance.js';
import { logger } from '../utils/logger.js';

function readCpu() {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

export class LoadMonitor {
  #last = readCpu();

  /** onChange receives the number of scans that may run at the same time. */
  constructor({ maximum, onChange, measure = readCpu, freeMemory = os.freemem }) {
    this.maximum = maximum;
    this.current = maximum;
    this.onChange = onChange;
    this.measure = measure;
    this.freeMemory = freeMemory;
  }

  start() {
    this.timer = setInterval(() => this.sample(), adaptive.sampleIntervalMs);
    this.timer.unref();
  }

  sample() {
    const now = this.measure();
    const total = now.total - this.#last.total;
    const busy = total > 0 ? 1 - (now.idle - this.#last.idle) / total : 0;
    this.#last = now;
    const strained = busy >= adaptive.busyCpuRatio || this.freeMemory() < adaptive.minimumFreeBytes;
    const next = strained ? 1 : Math.min(this.maximum, this.current + 1);
    if (next === this.current) return;
    this.current = next;
    logger.debug('Scan concurrency changed', { concurrency: next, cpu: Number(busy.toFixed(2)) });
    this.onChange(next);
  }

  stop() {
    clearInterval(this.timer);
  }
}
