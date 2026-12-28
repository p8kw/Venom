// Runs after "npm install" and removes the parts of the packages that this computer never loads:
// programs for other systems, sources of already compiled packages and debug maps.
// "npm install" brings all of it back, licenses and type declarations stay.

import { access, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';

const packages = path.resolve(import.meta.dirname, '../node_modules');
const system = `${process.platform}-${process.arch}`;
const list = directory => readdir(path.join(packages, directory)).catch(() => []);
const exists = relative => access(path.join(packages, relative)).then(() => true, () => false);

async function unusedParts() {
  const unused = [];
  const runtime = 'onnxruntime-node/bin/napi-v6';
  if (await exists(`${runtime}/${process.platform}/${process.arch}`)) {
    for (const platform of await list(runtime)) {
      for (const arch of await list(`${runtime}/${platform}`)) {
        if (`${platform}-${arch}` !== system) unused.push(`${runtime}/${platform}/${arch}`);
      }
    }
    // Shader compiler of the WebGPU provider. The bot uses the processor, DirectML or CUDA.
    unused.push(`${runtime}/${process.platform}/${process.arch}/dxcompiler.dll`);
  }
  const database = 'better-sqlite3/prebuilds';
  const ownBuilds = [`${system}.node`, ...(process.platform === 'linux' ? [`linuxmusl-${process.arch}.node`] : [])];
  const builds = await list(database);
  if (builds.includes(ownBuilds[0])) {
    unused.push(...builds.filter(name => !ownBuilds.includes(name)).map(name => `${database}/${name}`), 'better-sqlite3/deps', 'better-sqlite3/src');
  }
  // Slow substitute for systems without a native build of sharp.
  if (await exists(`@img/sharp-${system}`)) unused.push('@img/sharp-wasm32');
  for (const entry of await readdir(packages, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && /\.(?:js|cjs|mjs|ts|mts|cts)\.map$/.test(entry.name)) unused.push(path.relative(packages, path.join(entry.parentPath, entry.name)));
  }
  return unused;
}

async function sizeOf(target) {
  const information = await stat(target).catch(() => null);
  if (!information?.isDirectory()) return information?.size ?? 0;
  const sizes = await Promise.all((await readdir(target)).map(name => sizeOf(path.join(target, name))));
  return sizes.reduce((sum, size) => sum + size, 0);
}

let saved = 0;
for (const part of await unusedParts()) {
  const target = path.join(packages, part);
  saved += await sizeOf(target);
  await rm(target, { recursive: true, force: true });
}
console.log(`Removed ${Math.round(saved / 1024 / 1024)} MB of package files that ${system} does not use`);
