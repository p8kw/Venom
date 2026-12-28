import path from 'node:path';
import { sandbox as limits } from '../../config/security.js';
import { SetupError } from '../utils/errors.js';

/** Node's own permission model is the second wall behind the operating system sandbox. */
function nodeOptions(directory) {
  return [
    '--no-warnings',
    '--preserve-symlinks', '--preserve-symlinks-main',
    '--permission', '--allow-addons', `--allow-fs-read=${path.join(directory, '*')}`,
    `--max-old-space-size=${limits.heapMegabytes}`,
    '--disable-proto=delete'
  ];
}

/**
 * Prepares the sandbox of the current platform. Throws when it is not available: the caller then
 * keeps image decoding switched off instead of decoding without isolation.
 * gpu: also provides the graphics libraries of the vision model. background: the isolated processes
 * give way to every other program. Long measurements use it, the bot has to answer quickly.
 */
export async function prepareSandbox({ gpu = false, background = false } = {}) {
  let sandbox;
  if (process.platform === 'win32') {
    const { prepareWindowsSandbox } = await import('./sandbox/windows.js');
    sandbox = await prepareWindowsSandbox({ gpu, background });
  } else if (process.platform === 'linux') {
    const { prepareLinuxSandbox } = await import('./sandbox/linux.js');
    sandbox = await prepareLinuxSandbox({ background });
  } else {
    throw new SetupError(`No sandbox is implemented for ${process.platform}`);
  }
  return {
    ...sandbox,
    startWorker: kind => sandbox.start(`src/workers/${kind}Worker.js`, {
      memoryBytes: limits.memoryBytes[kind],
      nodeOptions
    })
  };
}
