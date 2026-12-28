// Prepares the computer: .env, verified model files and the operating system sandbox.
//
//   npm run setup              set everything up, safe to repeat
//   npm run setup -- --remove  remove what was created outside the project folder

import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, open, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { models } from '../config/models.js';
import { inspectModel, modelPath } from '../src/security/models.js';
import { prepareSandbox } from '../src/security/sandbox.js';
import { projectRoot } from '../src/security/sandbox/runtime.js';
import { WorkerManager } from '../src/workers/workerManager.js';

const { values: options } = parseArgs({ options: { remove: { type: 'boolean', default: false } } });
const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function createEnvironmentFile() {
  const target = path.join(projectRoot, '.env');
  if (await access(target).then(() => true, () => false)) return console.log('.env exists, it was not changed');
  await copyFile(path.join(projectRoot, '.env.example'), target);
  return console.log('.env was created. Fill in DISCORD_TOKEN, CLIENT_ID and MAIN_OWNER_ID');
}

/** The file only gets its real name after size and SHA-256 matched the pinned values. */
async function download({ name, url, sha256, bytes }) {
  const target = modelPath(name);
  const temporary = `${target}.download`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
  if (!response.ok) throw new Error(`${name}: the server answered with status ${response.status}`);
  const hash = createHash('sha256');
  const file = await open(temporary, 'w');
  try {
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > bytes) throw new Error(`${name}: the download is larger than expected`);
      hash.update(chunk);
      await file.write(chunk);
    }
    if (size !== bytes || hash.digest('hex') !== sha256) throw new Error(`${name}: the checksum does not match, the file was discarded`);
  } catch (error) {
    await file.close();
    await rm(temporary, { force: true });
    throw error;
  }
  await file.close();
  await rename(temporary, target);
}

async function installModels() {
  await mkdir(path.dirname(modelPath('')), { recursive: true });
  for (const model of Object.values(models).flat()) {
    if (await inspectModel(model) === 'valid') {
      console.log(`${model.name} is verified`);
      continue;
    }
    console.log(`${model.name}: downloading ${megabytes(model.bytes)} from ${model.repository}`);
    await download(model);
    console.log(`${model.name} is verified`);
  }
}

async function checkSandbox() {
  const sandbox = await prepareSandbox();
  const workers = new WorkerManager(sandbox, { image: 1, ocr: 1, ai: 1 });
  await workers.start();
  console.log(`Sandbox is ready: ${sandbox.name}, ${workers.describe().length} isolated processes passed the confinement test`);
  await workers.stop();
}

if (options.remove) {
  if (process.platform === 'win32') {
    const { removeWindowsSandbox } = await import('../src/security/sandbox/windows.js');
    await removeWindowsSandbox();
  }
  console.log('Everything outside the project folder was removed');
} else {
  try {
    await createEnvironmentFile();
    await installModels();
    await checkSandbox();
    console.log('Setup is complete. Start the bot with "npm start"');
  } catch (error) {
    console.error(`Setup failed: ${error.message}`);
    process.exitCode = 1;
  }
}
