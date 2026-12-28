// Uses the real sandbox of this computer with the image process only, so it stays light.

import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { deflateSync } from 'node:zlib';
import { files } from '../../config/security.js';
import { createAntivirus } from '../../src/security/antivirus.js';
import { prepareSandbox } from '../../src/security/sandbox.js';
import { decodePicture } from '../../src/engine/vision/isolatedDecoder.js';
import { setLogLevel } from '../../src/utils/logger.js';
import { WorkerManager } from '../../src/workers/workerManager.js';
import { animated, jpeg, png } from '../support/pictures.js';

setLogLevel('silent');
const limits = { ...files };
const analyze = (workers, bytes, format, options = {}) =>
  decodePicture(workers, bytes, { format, limits, longSide: 1_600, maximum: 4, qr: true, regions: 2, ...options });
const pidOf = workers => workers.describe()[0]?.pid;

let sandbox;
let workers;
before(async () => {
  sandbox = await prepareSandbox();
  workers = new WorkerManager(sandbox, { image: 1 });
  await workers.start();
});
after(() => workers?.stop());

describe('confinement', () => {
  test('files, network, programs and secrets are out of reach', () => {
    const [{ confinement }] = workers.describe();
    assert.deepEqual(confinement, { readSecret: false, listHome: false, writeFile: false, startProgram: false, network: false, inheritedSecrets: false });
  });

  test('a process that is not confined is never used', async () => {
    const { spawn } = await import('node:child_process');
    const open = { ...sandbox, startWorker: () => spawn(process.execPath, ['src/workers/imageWorker.js'], { cwd: new URL('../..', import.meta.url), stdio: ['pipe', 'pipe', 'pipe'] }) };
    const probe = { ...sandbox.probe, writePath: '\0' };
    await assert.rejects(new WorkerManager({ ...open, probe }, { image: 1 }).start(), /does not confine image processing/);
  });
});

describe('hostile pictures', () => {
  test('pixel data that contradicts its header fails without harm', async () => {
    const chunk = (type, data) => {
      const { crc32 } = process.getBuiltinModule('node:zlib');
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(crc32(body), body.length + 4);
      return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(5_000, 0);
    header.writeUInt32BE(5_000, 4);
    header.set([8, 6, 0, 0, 0], 8);
    const lie = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.alloc(2_000))), chunk('IEND', Buffer.alloc(0))]);
    await assert.rejects(analyze(workers, lie, 'png'), { code: 'MALFORMED_IMAGE' });
    await assert.rejects(analyze(workers, await jpeg(), 'png'), { code: 'FORMAT_MISMATCH' });
    await assert.rejects(analyze(workers, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'), 'png'), { code: 'MALFORMED_IMAGE' });
  });

  test('the limits are enforced again inside the sandbox', async () => {
    await assert.rejects(analyze(workers, png(), 'png', { limits: { ...limits, maxPixels: 1_000 } }), error => ['PIXEL_LIMIT', 'MALFORMED_IMAGE'].includes(error.code));
    await assert.rejects(analyze(workers, await animated('gif', 5), 'gif', { limits: { ...limits, maxFrames: 2 } }), { code: 'FRAME_LIMIT' });
  });

  test('damaged files never stop the process', async () => {
    const pid = pidOf(workers);
    const sources = [['png', png()], ['jpeg', await jpeg()], ['gif', await animated('gif')], ['webp', await animated('webp')]];
    let seed = 11;
    const random = limit => { seed = (seed * 48_271) % 2_147_483_647; return seed % limit; };
    for (let round = 0; round < 60; round++) {
      const [format, source] = sources[round % sources.length];
      const bytes = Buffer.from(source);
      for (let change = 0; change < 12; change++) bytes[16 + random(bytes.length - 16)] = random(256);
      await analyze(workers, bytes, format).catch(error => assert.ok(error.code, String(error)));
    }
    assert.equal(pidOf(workers), pid);
  });
});

describe('recovery', () => {
  test('a stopped process is replaced and the waiting picture is still analysed', async () => {
    const pid = pidOf(workers);
    const waiting = analyze(workers, png(1_500, 1_000), 'png');
    process.kill(pid);
    const { frames } = await waiting;
    assert.equal(frames.length, 1);
    assert.notEqual(pidOf(workers), pid);
  });

  test('a request that takes too long ends, and the next picture works again', async () => {
    await assert.rejects(workers.request('image', 'analyze', { format: 'png', limits, longSide: 1_600, maximum: 1, qr: true, regions: 2 }, [png(3_000, 2_000)], { timeoutMs: 1 }), { code: 'PROCESSING_TIMEOUT' });
    assert.equal((await analyze(workers, png(), 'png')).frames.length, 1);
  });
});

test('the local antivirus answers without touching the disk', async context => {
  const antivirus = await createAntivirus({ sandbox });
  if (!antivirus) {
    context.skip('no antivirus is reachable on this computer');
    return;
  }
  assert.equal(await antivirus.scan(png()), 'clean');
  antivirus.close();
});
