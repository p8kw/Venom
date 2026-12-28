// Checks the security of this installation. Every line is a real test, nothing is assumed.
//
//   npm run security-check [-- --offline]   --offline skips the question to the npm advisory database

import { execFile } from 'node:child_process';
import { access, readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, parseEnv, promisify } from 'node:util';
import { files, network } from '../config/security.js';
import { models } from '../config/models.js';
import { createAntivirus } from '../src/security/antivirus.js';
import { isPublicAddress, validateSource } from '../src/security/downloader.js';
import { inspectModel } from '../src/security/models.js';
import { prepareSandbox } from '../src/security/sandbox.js';
import { projectRoot } from '../src/security/sandbox/runtime.js';
import { validateImage } from '../src/security/validator.js';
import { setLogLevel } from '../src/utils/logger.js';
import { WorkerManager } from '../src/workers/workerManager.js';

const { values: options } = parseArgs({ options: { offline: { type: 'boolean', default: false } } });
setLogLevel('error');
const run = promisify(execFile);
const outcome = { passed: 0, warnings: 0, failed: 0 };

function report(state, name, detail = '') {
  outcome[{ PASS: 'passed', WARN: 'warnings', FAIL: 'failed' }[state]]++;
  console.log(`${state}  ${name}${detail ? `: ${detail}` : ''}`);
}

/** action returns true, a warning text, or throws. */
async function check(name, action) {
  try {
    const result = await action();
    if (result === true) report('PASS', name);
    else report('WARN', name, result);
  } catch (error) {
    report('FAIL', name, error.message);
  }
}

const refuses = (action, message) => {
  try {
    action();
  } catch {
    return;
  }
  throw new Error(message);
};

/** Everything that belongs into a public repository. */
async function* publicFiles(directory = projectRoot) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (directory === projectRoot && ['node_modules', 'data', '.git', '.env'].includes(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* publicFiles(file);
    else yield { name: path.relative(projectRoot, file), content: await readFile(file, 'utf8') };
  }
}

const environment = parseEnv(await readFile(path.join(projectRoot, '.env'), 'utf8').catch(() => ''));

await check('no secret in the files for GitHub', async () => {
  for await (const { name, content } of publicFiles()) {
    if (/[MNO][\w-]{23,}\.[\w-]{6}\.[\w-]{27,}|BEGIN [A-Z ]*PRIVATE KEY/.test(content)) throw new Error(name);
    if (environment.DISCORD_TOKEN && content.includes(environment.DISCORD_TOKEN)) throw new Error(`${name} contains your token`);
  }
  return true;
});

await check('nothing about you or this computer in the files for GitHub', async () => {
  const personal = {
    'the name of your Windows or Linux user': os.userInfo().username, 'the name of this computer': os.hostname(),
    'your home folder': os.homedir(), 'your Discord ID': environment.MAIN_OWNER_ID, 'the ID of your bot': environment.CLIENT_ID
  };
  const found = [];
  for await (const { name, content } of publicFiles()) {
    for (const [description, value] of Object.entries(personal)) {
      if (value?.length > 3 && content.toLowerCase().includes(value.toLowerCase())) found.push(`${name} contains ${description}`);
    }
  }
  return found.length ? found.join(', ') : true;
});

await check('.env and the database are excluded from version control', async () => {
  const rules = (await readFile(path.join(projectRoot, '.gitignore'), 'utf8')).split(/\r?\n/);
  for (const rule of ['.env', 'node_modules/']) if (!rules.includes(rule)) throw new Error(`${rule} is missing in .gitignore`);
  if (!rules.some(rule => rule.startsWith('data/'))) throw new Error('data is missing in .gitignore');
  const { stdout } = await run('git', ['ls-files', '.env', 'data', 'node_modules'], { cwd: projectRoot }).catch(() => ({ stdout: '' }));
  if (stdout.trim()) throw new Error('git already tracks private files, remove them with: git rm -r --cached .env data node_modules');
  return true;
});

await check('the project is not in a synchronised folder', () =>
  /[\\/](?:OneDrive|Dropbox|Google Drive|iCloudDrive)[\\/]/i.test(projectRoot) ? '.env and the database may be copied to the cloud, move the project folder' : true);

await check('.env is private', async () => {
  const file = path.join(projectRoot, '.env');
  if (!await access(file).then(() => true, () => false)) return 'there is no .env yet';
  if (process.platform !== 'win32') return (await stat(file)).mode & 0o077 ? 'other users can read it, run: chmod 600 .env' : true;
  const { stdout } = await run('icacls', [file]);
  return /\b(?:Everyone|BUILTIN\\Users)\b/i.test(stdout) ? 'other Windows users can read it' : true;
});

await check('installation scripts of packages are known', async () => {
  const lock = JSON.parse(await readFile(path.join(projectRoot, 'package-lock.json'), 'utf8'));
  const known = ['better-sqlite3', 'onnxruntime-node', 'sharp'];
  const found = Object.entries(lock.packages).filter(([name, item]) => name && item.hasInstallScript).map(([name]) => name.replace(/^.*node_modules\//, ''));
  const unknown = found.filter(name => !known.includes(name));
  if (unknown.length) throw new Error(unknown.join(', '));
  if (!Object.entries(lock.packages).every(([name, item]) => !name || item.integrity)) throw new Error('a package has no checksum');
  return true;
});

if (!options.offline) {
  await check('no known vulnerability in the used packages (npm audit)', async () => {
    const npm = process.platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', 'npm audit --omit=dev --json']] : ['npm', ['audit', '--omit=dev', '--json']];
    const { stdout } = await run(...npm, { cwd: projectRoot }).catch(error => error);
    const { metadata } = JSON.parse(stdout);
    if (!metadata) return 'the npm advisory database did not answer';
    const { total, high, critical } = metadata.vulnerabilities;
    if (high || critical) throw new Error(`${high} high, ${critical} critical`);
    return total ? `${total} of lower severity` : true;
  });
}

await check('model files match their pinned checksums', async () => {
  for (const file of Object.values(models).flat()) {
    const state = await inspectModel(file);
    if (state !== 'valid') throw new Error(`${file.name} is ${state}, run "npm run setup"`);
  }
  return true;
});

await check('attachments are only loaded from Discord', () => {
  for (const host of network.allowedHosts) validateSource(`https://${host}/a.png`);
  for (const address of ['http://cdn.discordapp.com/a', 'https://cdn.discordapp.com.example/a', 'https://127.0.0.1/a', 'https://x@cdn.discordapp.com/a']) refuses(() => validateSource(address), `${address} was accepted`);
  if (!isPublicAddress('162.159.129.233') || ['127.0.0.1', '192.168.1.1', '::ffff:10.0.0.1'].some(isPublicAddress)) throw new Error('addresses are judged incorrectly');
  return true;
});

await check('programs, archives and documents are refused', () => {
  for (const start of ['MZ', 'PK\x03\x04', '%PDF-1.7', '\x7fELF', '<svg ', '<html>', 'Rar!\x1a\x07']) refuses(() => validateImage(Buffer.from(start.padEnd(64, '\0'), 'latin1')), `${start} was accepted`);
  refuses(() => validateImage(Buffer.alloc(files.maxBytes + 1)), 'an oversized file was accepted');
  return true;
});

let sandbox;
await check('the operating system sandbox confines the decoder', async () => {
  sandbox = await prepareSandbox();
  const workers = new WorkerManager(sandbox, { image: 1 });
  await workers.start();
  const [{ confinement }] = workers.describe();
  await workers.stop();
  console.log(`      ${sandbox.name}: ${Object.keys(confinement).map(name => `${name} impossible`).join(', ')}`);
  return true;
});

await check('a local antivirus answers', async () => {
  const antivirus = sandbox && await createAntivirus({ sandbox });
  if (!antivirus) return 'none was reached, pictures are scanned without it';
  antivirus.close();
  return true;
});

console.log(`\n${outcome.passed} passed, ${outcome.warnings} warnings, ${outcome.failed} failed. No test can prove that a file or a computer is safe.`);
process.exitCode = outcome.failed ? 1 : 0;
