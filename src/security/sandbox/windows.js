// Windows sandbox: low privilege AppContainer + job object, started by native/windows/SandboxHost.cs.

import { execFile, spawn } from 'node:child_process';
import { access, mkdir, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { sandbox as limits } from '../../../config/security.js';
import { SetupError } from '../../utils/errors.js';
import { logger } from '../../utils/logger.js';
import { deployRuntime, describeRuntime, hashFile, projectRoot, verifyRuntime } from './runtime.js';

const run = promisify(execFile);
const systemRoot = process.env.SystemRoot ?? 'C:\\Windows';
const system32 = path.join(systemRoot, 'System32');
const compiler = path.join(systemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const home = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Venom');
const hostSource = path.join(projectRoot, 'native', 'windows', 'SandboxHost.cs');

const exists = file => access(file).then(() => true, () => false);

async function setPermissions(directory, extra = []) {
  const { stdout } = await run(path.join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { windowsHide: true });
  const userSid = /S-1-[\d-]+/.exec(stdout)?.[0];
  if (!userSid) throw new SetupError('Could not determine the SID of the current user');
  await run(path.join(system32, 'icacls.exe'), [
    directory, '/inheritance:r', '/grant:r',
    '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F', `*${userSid}:(OI)(CI)F`, ...extra, '/Q'
  ], { windowsHide: true });
}

/** Compiles the sandbox host with the compiler that ships with Windows, once per source revision. */
async function ensureHost() {
  const revision = (await hashFile(hostSource)).slice(0, 16);
  const executable = path.join(home, `SandboxHost-${revision}.exe`);
  if (await exists(executable)) return executable;
  if (!(await exists(compiler))) throw new SetupError('The .NET Framework 4 compiler (csc.exe) is missing');
  await mkdir(home, { recursive: true });
  await setPermissions(home);
  await run(compiler, ['/nologo', '/optimize+', '/platform:x64', '/target:exe', `/out:${executable}`, hostSource], { windowsHide: true });
  return executable;
}

/** Another running instance may still use an old copy. Windows refuses to rename it then, so it is kept. */
async function removeOutdated(keep) {
  for (const entry of await readdir(home)) {
    if (!/^(?:runtime|SandboxHost)-[0-9a-f]{16}(?:\.exe)?(?:\.old)?$/.test(entry) || keep.includes(entry)) continue;
    const retired = path.join(home, entry.endsWith('.old') ? entry : `${entry}.old`);
    try {
      if (!entry.endsWith('.old')) await rename(path.join(home, entry), retired);
      await rm(retired, { recursive: true, force: true });
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
    }
  }
}

/** Windows stores the copy compressed, which halves the space. Its content and its permissions stay the same. */
async function compress(directory) {
  try {
    await run(path.join(system32, 'compact.exe'), ['/c', '/i', '/q', '/exe:xpress16k', `/s:${directory}`], { windowsHide: true });
  } catch (error) {
    logger.debug('The sandbox runtime was not compressed', { error });
  }
}

export async function prepareWindowsSandbox({ gpu, background }) {
  const host = await ensureHost();
  const { stdout: containerSid } = await run(host, ['register', limits.containerName], { windowsHide: true });
  const { entries, fingerprint } = await describeRuntime({ gpu });
  const directory = path.join(home, `runtime-${fingerprint}`);

  if (!(await verifyRuntime(directory, entries))) {
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    await setPermissions(directory, [`*${containerSid.trim()}:(OI)(CI)RX`]);
    await deployRuntime(directory, entries);
    await compress(directory);
    if (!(await verifyRuntime(directory, entries))) throw new SetupError('The sandbox runtime could not be deployed intact');
  }
  await removeOutdated([path.basename(host), path.basename(directory)]);

  const node = path.join(directory, path.basename(process.execPath));
  return {
    name: 'Windows AppContainer',
    host,
    directory,
    start(script, { memoryBytes, nodeOptions }) {
      return spawn(host, [
        'run', limits.containerName, String(memoryBytes), background ? 'background' : 'normal', directory,
        node, ...nodeOptions(directory), path.join(directory, script)
      ], {
        cwd: directory,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: {
          SystemRoot: systemRoot,
          LOCALAPPDATA: process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local'),
          TEMP: os.tmpdir(),
          TMP: os.tmpdir(),
          USERPROFILE: directory,
          UV_THREADPOOL_SIZE: '2'
        }
      });
    },
    probe: {
      writePath: path.join(directory, 'probe.txt'),
      program: path.join(system32, 'whoami.exe')
    }
  };
}

/** Removes everything this module created outside the project folder. */
export async function removeWindowsSandbox() {
  if (!(await exists(home))) return;
  const host = (await readdir(home)).find(entry => entry.startsWith('SandboxHost-'));
  if (host) await run(path.join(home, host), ['unregister', limits.containerName], { windowsHide: true });
  await rm(home, { recursive: true, force: true });
}
