// Linux sandbox: bubblewrap with every namespace unshared and only read-only mounts.
// Memory is capped by a watchdog because RLIMIT_AS cannot be combined with V8.

import { execFile, spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { SetupError } from '../../utils/errors.js';
import { listRuntimeFiles, projectRoot } from './runtime.js';

const run = promisify(execFile);
const PAGE = 4096;
const WATCHDOG_INTERVAL_MS = 500;
const exists = file => access(file).then(() => true, () => false);

async function findBubblewrap() {
  for (const candidate of ['/usr/bin/bwrap', '/usr/local/bin/bwrap', '/bin/bwrap']) {
    if (await exists(candidate)) return candidate;
  }
  throw new SetupError('bubblewrap (bwrap) is not installed');
}

async function residentBytes(pid) {
  const children = await readFile(`/proc/${pid}/task/${pid}/children`, 'utf8').catch(() => '');
  let total = Number((await readFile(`/proc/${pid}/statm`, 'utf8').catch(() => '0 0')).split(' ')[1]) * PAGE;
  for (const child of children.trim().split(/\s+/).filter(Boolean)) total += await residentBytes(child);
  return total;
}

function watchMemory(child, limit) {
  const timer = setInterval(async () => {
    if (await residentBytes(child.pid) > limit) child.kill('SIGKILL');
  }, WATCHDOG_INTERVAL_MS);
  timer.unref();
  child.once('exit', () => clearInterval(timer));
}

export async function prepareLinuxSandbox({ background }) {
  const bwrap = await findBubblewrap();
  const top = new Set((await listRuntimeFiles()).map(file => {
    const parts = file.split('/');
    if (parts[0] !== 'node_modules') return parts.slice(0, 2).join('/');
    return parts.slice(0, parts[1].startsWith('@') ? 3 : 2).join('/');
  }));
  const mounts = [];
  for (const directory of ['/usr', '/lib', '/lib64', '/bin', '/etc/ld.so.cache', '/etc/fonts']) {
    if (await exists(directory)) mounts.push('--ro-bind', directory, directory);
  }
  for (const relative of top) mounts.push('--ro-bind', path.join(projectRoot, relative), `/app/${relative}`);

  const base = [
    '--unshare-all', '--die-with-parent', '--new-session', '--cap-drop', 'ALL', '--clearenv',
    '--setenv', 'HOME', '/tmp', '--setenv', 'UV_THREADPOOL_SIZE', '2',
    ...mounts,
    '--ro-bind', process.execPath, '/app/node',
    '--ro-bind', path.join(projectRoot, 'package.json'), '/app/package.json',
    '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp', '--chdir', '/app'
  ];
  // Fails here, and not on the first image, when user namespaces are disabled.
  await run(bwrap, [...base, '/app/node', '--version']);

  return {
    name: 'bubblewrap',
    directory: '/app',
    start(script, { memoryBytes, nodeOptions }) {
      const child = spawn(bwrap, [...base, '/app/node', ...nodeOptions('/app'), `/app/${script}`], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {}
      });
      if (background && child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
      watchMemory(child, memoryBytes);
      return child;
    },
    probe: { writePath: '/app/probe.txt', program: '/bin/sh' }
  };
}
