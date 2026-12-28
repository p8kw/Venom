// Common request loop of every isolated worker process.
// stdout carries the protocol, so anything a library prints is redirected to stderr.

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { encodeFrame, FrameDecoder } from './protocol.js';

console.log = console.info = console.debug = console.warn = console.error;

export function serve(handlers) {
  const cancelled = new Set();
  const send = (message, buffers) => {
    for (const part of encodeFrame(message, buffers)) process.stdout.write(part);
  };

  const decoder = new FrameDecoder(async (message, buffers) => {
    const { id, op, params = {} } = message;
    if (op === 'cancel') {
      cancelled.add(params.target);
      return;
    }
    try {
      const handler = COMMON[op] ?? handlers[op];
      if (!handler) throw new Error(`Unknown operation ${op}`);
      const { buffers: output = [], ...result } = await handler(params, buffers, {
        timeoutMs: message.timeoutMs,
        progress: (partial, parts) => send({ id, progress: partial }, parts),
        isCancelled: () => cancelled.has(id)
      });
      send({ id, result }, output);
    } catch (error) {
      send({ id, error: { code: error.code ?? 'WORKER_ERROR', message: String(error.message).slice(0, 300) } });
    } finally {
      cancelled.delete(id);
    }
  });

  process.stdin.on('data', chunk => decoder.push(chunk));
  process.stdin.on('end', () => process.exit(0));
}

// Every worker has to demonstrate its own confinement before it receives a single untrusted byte.
// Each entry is true when the forbidden action was possible.
async function probe({ secretPath, homePath, writePath, port, program }) {
  const possible = action => {
    try {
      action();
      return true;
    } catch {
      return false;
    }
  };
  return {
    violations: {
      readSecret: possible(() => readFileSync(secretPath)),
      listHome: possible(() => readdirSync(homePath)),
      writeFile: possible(() => writeFileSync(writePath, 'probe')),
      startProgram: possible(() => {
        const outcome = spawnSync(program, [], { stdio: 'ignore', timeout: 2_000 });
        if (outcome.error) throw outcome.error;
      }),
      network: await canConnect(port),
      inheritedSecrets: Object.keys(process.env).some(name => /TOKEN|SECRET|KEY|PASSWORD|DISCORD/i.test(name))
    }
  };
}

/** Highest memory use and processor time so far, for the benchmark. */
function usage() {
  const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage();
  return { peakBytes: maxRSS * 1024, cpuMs: (userCPUTime + systemCPUTime) / 1_000 };
}

const COMMON = { probe, usage };

function canConnect(port) {
  return new Promise(resolve => {
    const socket = connect({ host: '127.0.0.1', port });
    const finish = outcome => {
      socket.destroy();
      resolve(outcome);
    };
    socket.setTimeout(1_500, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}
