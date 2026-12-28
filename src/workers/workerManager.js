// Owns the isolated worker processes: start, confinement check, request routing, timeouts, recovery.

import { createServer } from 'node:net';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { sandbox as limits } from '../../config/security.js';
import { projectRoot } from '../security/sandbox/runtime.js';
import { ScanError, SetupError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { encodeFrame, FrameDecoder } from './protocol.js';

const RESTART_WINDOW_MS = 60_000;

/** What a stopped process wrote last, without colours and the start messages of the model runtime. */
const lastWords = stderr => stderr.replace(/\u001b\[[\d;]*m/g, '').split(/\r?\n/).filter(line => line.trim() && !/telemetry|ETW registration/i.test(line)).join(' ').slice(-240);

class Worker {
  #requests = new Map();
  #nextId = 1;
  #turn = Promise.resolve();

  constructor(kind, process, onExit) {
    this.kind = kind;
    this.process = process;
    this.alive = true;
    this.active = 0;
    const decoder = new FrameDecoder((message, buffers) => this.#receive(message, buffers));
    process.stdout.on('data', chunk => {
      try {
        decoder.push(chunk);
      } catch (error) {
        // A process that breaks the protocol may be compromised.
        logger.error('Worker violated the protocol', { kind, error });
        this.kill('protocol violation');
      }
    });
    let stderr = '';
    process.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2_000); });
    process.stdin.on('error', () => {});
    process.once('error', error => this.#close(error.message, onExit));
    process.once('exit', code => this.#close([this.killedFor ?? `exit code ${code}`, lastWords(stderr)].filter(Boolean).join(': '), onExit));
  }

  get pid() {
    return this.process.pid;
  }

  #close(reason, onExit) {
    if (!this.alive) return;
    this.alive = false;
    for (const request of this.#requests.values()) {
      clearTimeout(request.timer);
      request.reject(new ScanError('WORKER_CRASHED', `The isolated ${this.kind} process stopped`));
    }
    this.#requests.clear();
    onExit(this, reason);
  }

  #receive({ id, progress, result, error }, buffers) {
    const request = this.#requests.get(id);
    if (!request) return;
    if (progress) {
      if (request.onProgress?.(progress, buffers) === true) this.#write({ op: 'cancel', params: { target: id } });
      return;
    }
    clearTimeout(request.timer);
    this.#requests.delete(id);
    if (error) request.reject(new ScanError(String(error.code), String(error.message)));
    else request.resolve({ ...result, buffers });
  }

  #write(message, buffers) {
    for (const part of encodeFrame(message, buffers)) this.process.stdin.write(part);
  }

  /** One request after the other: the first picture is finished sooner than when several share the process. */
  request(op, params, buffers, options) {
    this.active++;
    const turn = this.#turn.then(() => this.#send(op, params, buffers, options));
    this.#turn = turn.catch(() => {});
    return turn.finally(() => { this.active--; });
  }

  #send(op, params, buffers, { timeoutMs, onProgress } = {}) {
    if (!this.alive) return Promise.reject(new ScanError('WORKER_CRASHED', `The isolated ${this.kind} process is not running`));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        // Hostile input may keep native code busy forever, so the whole process is replaced.
        reject(new ScanError('PROCESSING_TIMEOUT', 'Image processing took too long'));
        this.#requests.delete(id);
        this.kill(`no answer to "${op}" within ${timeoutMs / 1_000} s`);
      }, timeoutMs);
      this.#requests.set(id, { resolve, reject, timer, onProgress });
      this.#write({ id, op, params, timeoutMs }, buffers);
    });
  }

  kill(reason = 'replaced') {
    this.killedFor ??= reason;
    this.process.kill('SIGKILL');
  }

  stop() {
    this.process.stdin.end();
  }
}

export class WorkerManager {
  #pools = new Map();
  #replacements = new Map();
  #restarts = [];
  #listener = null;
  #stopping = false;

  /** sizes: { image, ocr, ai } number of processes per kind, 0 disables the kind. */
  constructor(sandbox, sizes, { gpu = false } = {}) {
    this.sandbox = sandbox;
    this.sizes = sizes;
    this.gpu = gpu;
    this.provider = null;
  }

  async start() {
    this.#listener = await new Promise((resolve, reject) => {
      const server = createServer(socket => socket.destroy());
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => resolve(server));
    });
    this.#listener.unref();
    const pending = [];
    for (const [kind, size] of Object.entries(this.sizes)) {
      this.#pools.set(kind, []);
      for (let index = 0; index < size; index++) pending.push(this.#launch(kind));
    }
    try {
      await Promise.all(pending);
    } catch (error) {
      await this.stop();
      throw error;
    }
  }

  async #launch(kind) {
    const worker = new Worker(kind, this.sandbox.startWorker(kind), (stopped, reason) => this.#recover(stopped, reason));
    try {
      await this.#verifyConfinement(worker);
      const { provider } = await worker.request('warm', { gpu: this.gpu }, [], { timeoutMs: limits.startupTimeoutMs });
      if (provider) this.provider = provider;
    } catch (error) {
      worker.kill();
      throw error;
    }
    if (this.#stopping) {
      worker.stop();
      return;
    }
    worker.ready = true;
    this.#pools.get(kind).push(worker);
  }

  /** No worker receives an attachment before it failed to break out of its own sandbox. */
  async #verifyConfinement(worker) {
    const environment = path.join(projectRoot, '.env');
    const { violations } = await worker.request('probe', {
      secretPath: await access(environment).then(() => environment, () => path.join(projectRoot, 'package.json')),
      homePath: os.homedir(),
      port: this.#listener.address().port,
      ...this.sandbox.probe
    }, [], { timeoutMs: limits.startupTimeoutMs });
    const broken = Object.keys(violations).filter(name => violations[name] !== false);
    if (broken.length) throw new SetupError(`The sandbox does not confine image processing (${broken.join(', ')})`);
    worker.confinement = violations;
  }

  #recover(worker, reason) {
    const pool = this.#pools.get(worker.kind);
    const index = pool?.indexOf(worker) ?? -1;
    if (index >= 0) pool.splice(index, 1);
    if (this.#stopping || !worker.ready) return;

    logger.warn('Isolated worker stopped', { kind: worker.kind, reason });
    this.#replacements.set(worker.kind, this.#replace(worker.kind));
  }

  /** Starts a new process, and keeps trying: a kind that is missing would leave pictures unscanned. */
  async #replace(kind) {
    while (!this.#stopping) {
      const now = Date.now();
      this.#restarts = this.#restarts.filter(time => now - time < RESTART_WINDOW_MS);
      if (this.#restarts.length >= limits.maxRestartsPerMinute) await wait(RESTART_WINDOW_MS, undefined, { ref: false });
      if (this.#stopping) return;
      this.#restarts.push(Date.now());
      try {
        await this.#launch(kind);
        return;
      } catch (error) {
        logger.error('Isolated worker could not be restarted', { kind, error });
      }
    }
  }

  isAvailable(kind) {
    return (this.#pools.get(kind)?.length ?? 0) > 0;
  }

  /**
   * Sends one request to the least busy process of a kind. When that process stops because of
   * another picture, the request is repeated once, so that one hostile file cannot hide others.
   */
  async request(kind, op, params, buffers, options = {}) {
    const attempt = async () => {
      if (!this.isAvailable(kind)) await this.#replacements.get(kind);
      const pool = this.#pools.get(kind) ?? [];
      if (pool.length === 0) throw new ScanError('ENGINE_UNAVAILABLE', `The isolated ${kind} process is not available`);
      const worker = pool.reduce((best, candidate) => (candidate.active < best.active ? candidate : best));
      return worker.request(op, params, buffers, { timeoutMs: limits.requestTimeoutMs[kind], ...options });
    };
    try {
      return await attempt();
    } catch (error) {
      if (error.code !== 'WORKER_CRASHED' || this.#stopping) throw error;
      return attempt();
    }
  }

  describe() {
    return [...this.#pools].flatMap(([kind, pool]) => pool.map(worker => ({ kind, pid: worker.pid, confinement: worker.confinement })));
  }

  /** [{ kind, peakBytes, cpuMs }] per process. */
  usage() {
    return Promise.all([...this.#pools.values()].flat().map(async worker => {
      const { peakBytes, cpuMs } = await worker.request('usage', {}, [], { timeoutMs: limits.startupTimeoutMs });
      return { kind: worker.kind, peakBytes, cpuMs };
    }));
  }

  async stop() {
    this.#stopping = true;
    this.#listener?.close();
    const workers = [...this.#pools.values()].flat();
    await Promise.all(workers.map(worker => new Promise(resolve => {
      const force = setTimeout(() => worker.kill(), 2_000);
      worker.process.once('exit', () => {
        clearTimeout(force);
        resolve();
      });
      worker.stop();
    })));
    this.#pools.clear();
  }
}
