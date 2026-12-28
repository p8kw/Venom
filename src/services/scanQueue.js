// Bounded queue in front of the image engine. Confirmed threats overtake everything else, and one
// member or one server can never occupy the whole queue.

import { queue as limits } from '../../config/performance.js';
import { ScanError } from '../utils/errors.js';

const URGENT = 2;
const NORMAL = 1;
const PATIENT = 0;

export class ScanQueue {
  #pending = [];
  #running = 0;
  #recent = new Map();
  #closed = false;

  constructor(concurrency) {
    this.concurrency = concurrency;
  }

  setConcurrency(value) {
    this.concurrency = value;
    this.#next();
  }

  get size() {
    return this.#pending.length;
  }

  get running() {
    return this.#running;
  }

  /** Runs action as soon as a slot is free. Rejects with QUEUE_FULL when a limit is reached. */
  add({ guildId, userId, urgent = false }, action) {
    const ofGuild = this.#pending.filter(task => task.guildId === guildId);
    const ofMember = ofGuild.filter(task => task.userId === userId);
    if (this.#closed) return Promise.reject(new ScanError('SHUTTING_DOWN', 'The bot is shutting down'));
    if (this.#pending.length >= limits.maxPending || ofGuild.length >= limits.maxPendingPerGuild || ofMember.length >= limits.maxPendingPerUser) {
      return Promise.reject(new ScanError('QUEUE_FULL', 'Too many images are waiting'));
    }
    return new Promise((resolve, reject) => {
      this.#pending.push({ guildId, userId, action, resolve, reject, priority: urgent ? URGENT : this.#paceOf(userId) });
      this.#next();
    });
  }

  /** Moves the waiting images of a member to the front, used after a confirmed violation. */
  prioritize(guildId, userId) {
    for (const task of this.#pending) if (task.guildId === guildId && task.userId === userId) task.priority = URGENT;
  }

  /** Members above the burst limit are still scanned, only after everyone else. */
  #paceOf(userId) {
    const now = Date.now();
    const times = (this.#recent.get(userId) ?? []).filter(time => now - time < limits.userWindowMs);
    times.push(now);
    this.#recent.delete(userId);
    this.#recent.set(userId, times.slice(-limits.userBurst - 1));
    if (this.#recent.size > 2_000) this.#recent.delete(this.#recent.keys().next().value);
    return times.length > limits.userBurst ? PATIENT : NORMAL;
  }

  #next() {
    while (this.#running < this.concurrency && this.#pending.length) {
      let best = 0;
      this.#pending.forEach((task, index) => { if (task.priority > this.#pending[best].priority) best = index; });
      const [task] = this.#pending.splice(best, 1);
      this.#running++;
      Promise.resolve().then(task.action).then(task.resolve, task.reject).finally(() => {
        this.#running--;
        this.#next();
      });
    }
  }

  /** Refuses new work, drops waiting work and waits for running scans. */
  async close(timeoutMs = 5_000) {
    this.#closed = true;
    for (const task of this.#pending.splice(0)) task.reject(new ScanError('SHUTTING_DOWN', 'The bot is shutting down'));
    const deadline = Date.now() + timeoutMs;
    while (this.#running > 0 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  }
}
