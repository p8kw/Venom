// The isolated processes never see the project folder. They get their own read-only copy of the
// few files they need, so .env, the database and everything else stay out of reach.

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export const projectRoot = path.resolve(import.meta.dirname, '../../..');

const NATIVE_PACKAGES = ['sharp', '@napi-rs/canvas', 'onnxruntime-node', 'jsqr'];
// Only used by the installer of onnxruntime-node.
const INSTALL_ONLY = new Set(['adm-zip', 'global-agent']);
const SOURCE_DIRECTORIES = ['src/workers', 'src/engine', 'src/utils', 'config', 'data/models'];
const CONCURRENCY = 6;

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

async function packageClosure() {
  const found = new Set();
  const visit = async name => {
    if (found.has(name) || INSTALL_ONLY.has(name)) return;
    let manifest;
    try {
      manifest = JSON.parse(await readFile(path.join(projectRoot, 'node_modules', name, 'package.json'), 'utf8'));
    } catch {
      return; // optional package of another platform
    }
    found.add(name);
    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies })) await visit(dependency);
  };
  for (const name of NATIVE_PACKAGES) await visit(name);
  return [...found];
}

/** Leaves out programs of other systems and graphics libraries nobody asked for. */
function isNeeded(file, gpu) {
  const match = /onnxruntime-node[\\/]bin[\\/]napi-v\d+[\\/](\w+)[\\/](\w+)[\\/](.+)$/.exec(file);
  if (!match) return true;
  const [, platform, arch, name] = match;
  return platform === process.platform && arch === process.arch && name !== 'dxcompiler.dll' && (gpu || name !== 'DirectML.dll');
}

const RUNTIME_FILE = /\.(?:c?js|mjs|json|node|dll|so(?:\.[\d.]+)?|dylib|dat|onnx|yml)$/;

/** Absolute paths of everything the isolated processes need, relative to the project root. */
export async function listRuntimeFiles({ gpu = false } = {}) {
  const files = [];
  const directories = [...SOURCE_DIRECTORIES, ...(await packageClosure()).map(name => `node_modules/${name}`)];
  for (const directory of directories) {
    try {
      for await (const file of walk(path.join(projectRoot, directory))) {
        if (RUNTIME_FILE.test(file) && isNeeded(file, gpu)) files.push(path.relative(projectRoot, file));
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return files.sort();
}

export async function hashFile(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file, { highWaterMark: 1024 * 1024 }), hash);
  return hash.digest('hex');
}

async function mapLimited(items, action) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await action(items[index]);
    }
  }));
  return results;
}

/** Describes the runtime: target path, source path and SHA-256 of every file plus one overall fingerprint. */
export async function describeRuntime(options) {
  const entries = (await listRuntimeFiles(options)).map(relative => ({ target: relative, source: path.join(projectRoot, relative) }));
  entries.push({ target: path.basename(process.execPath), source: process.execPath });
  const hashes = await mapLimited(entries, entry => hashFile(entry.source));
  const fingerprint = createHash('sha256');
  entries.forEach((entry, index) => {
    entry.sha256 = hashes[index];
    fingerprint.update(`${entry.target}\0${entry.sha256}\n`);
  });
  return { entries, fingerprint: fingerprint.digest('hex').slice(0, 16) };
}

export async function deployRuntime(directory, entries) {
  const folders = new Set(entries.map(entry => path.dirname(path.join(directory, entry.target))));
  for (const folder of folders) await mkdir(folder, { recursive: true });
  await mapLimited(entries, entry => copyFile(entry.source, path.join(directory, entry.target)));
  await writeFile(path.join(directory, 'package.json'), '{"type":"module"}');
}

/** True when the deployed copy still matches the project byte for byte. */
export async function verifyRuntime(directory, entries) {
  try {
    const hashes = await mapLimited(entries, entry => hashFile(path.join(directory, entry.target)));
    return hashes.every((hash, index) => hash === entries[index].sha256);
  } catch {
    return false;
  }
}
