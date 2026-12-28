import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, test } from 'node:test';
import { guildDefaults } from '../../config/defaults.js';
import { queue as queueLimits } from '../../config/performance.js';
import { explainLoginError } from '../../src/core/client.js';
import { parseEnvironment } from '../../src/core/environment.js';
import { openDatabase } from '../../src/database/connection.js';
import { FingerprintRepository } from '../../src/database/repositories/fingerprints.js';
import { SettingsRepository } from '../../src/database/repositories/settings.js';
import { ViolationRepository } from '../../src/database/repositories/violations.js';
import { BoundedCache } from '../../src/services/cache.js';
import { DiscordConnections } from '../../src/services/connections.js';
import { LoadMonitor } from '../../src/services/loadMonitor.js';
import { ReferenceService } from '../../src/services/references.js';
import { ScanQueue } from '../../src/services/scanQueue.js';
import { renderLine } from '../../src/utils/consoleView.js';
import { parseInteger, parseUserId } from '../../src/utils/input.js';
import { messages } from '../../src/utils/messages.js';
import { setLogLevel } from '../../src/utils/logger.js';
import { analysis } from '../support/scriptedAnalyses.js';

setLogLevel('silent');
const root = path.resolve(import.meta.dirname, '../..');

describe('environment', () => {
  const valid = {
    DISCORD_TOKEN: `${'a'.repeat(24)}.${'b'.repeat(6)}.${'c'.repeat(30)}`, CLIENT_ID: '123456789012345678', MAIN_OWNER_ID: '123456789012345679'
  };

  test('three values are enough, the defaults are strict, ban and limit 1', () => {
    const { prefix, defaults, layers } = parseEnvironment(valid);
    assert.equal(prefix, '!');
    assert.deepEqual([defaults.enabled, defaults.policy, defaults.punishment, defaults.limit], [true, 'strict', 'ban', 1]);
    assert.deepEqual(layers, { ocr: true, visual: true, qr: true, multiImage: true });
  });

  test('every problem is named without showing a value', () => {
    assert.throws(() => parseEnvironment({ ...valid, DISCORD_TOKEN: 'secret-value', DEFAULT_LIMIT: '500' }), error => {
      assert.match(error.message, /DISCORD_TOKEN/);
      assert.match(error.message, /DEFAULT_LIMIT/);
      assert.doesNotMatch(error.message, /secret-value/);
      return true;
    });
  });

  test('mistakes in the Developer Portal are explained', () => {
    assert.match(explainLoginError({ code: 'TokenInvalid' }).message, /DISCORD_TOKEN/);
    assert.match(explainLoginError({ error: new Error('Used disallowed intents') }).message, /Message Content Intent/);
    const other = new Error('network');
    assert.equal(explainLoginError(other), other);
  });

  test('local analysis cannot be switched off and pictures cannot be stored', () => {
    assert.throws(() => parseEnvironment({ ...valid, LOCAL_ANALYSIS: 'false' }), /LOCAL_ANALYSIS/);
    assert.throws(() => parseEnvironment({ ...valid, SAVE_ORIGINAL_IMAGES: 'true' }), /SAVE_ORIGINAL_IMAGES/);
  });

  test('.env.example only contains known settings and no secret', async () => {
    const example = Object.fromEntries((await readFile(path.join(root, '.env.example'), 'utf8')).split(/\r?\n/)
      .filter(line => /^[A-Z_]+=/.test(line)).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]));
    for (const name of Object.keys(valid)) assert.equal(example[name], '');
    assert.doesNotThrow(() => parseEnvironment({ ...example, ...valid }));
  });
});

describe('database', () => {
  test('keeps settings, exemptions and violations across restarts', async () => {
    const folder = await mkdtemp(path.join(os.tmpdir(), 'venom-'));
    const file = path.join(folder, 'nested', 'test.db');
    try {
      const first = openDatabase(file);
      new SettingsRepository(first, guildDefaults).update('1', { limit: 4, layers: ['ocr'] });
      new SettingsRepository(first, guildDefaults).replaceExemptions('1', 'member', ['5'], '9');
      new ViolationRepository(first).register({ guildId: '1', userId: '2', channelId: '3', messageId: '4', reason: 'MRBEAST_SCAM', score: 99 });
      first.close();
      const second = openDatabase(file);
      const settings = new SettingsRepository(second, guildDefaults);
      assert.equal(settings.get('1').limit, 4);
      assert.deepEqual(settings.get('1').layers, ['ocr']);
      assert.ok(settings.exemptions('1').member.has('5'));
      assert.equal(second.prepare('SELECT COUNT(*) FROM violations').pluck().get(), 1);
      second.close();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  test('refuses invalid settings', () => {
    const settings = new SettingsRepository(openDatabase(':memory:'), guildDefaults);
    assert.throws(() => settings.update('1', { limit: 0 }));
    assert.throws(() => settings.update('1', { layers: ['qr'] }));
    assert.throws(() => settings.update('1', { reviewThreshold: 95 }));
  });
});

describe('queue', () => {
  const hold = () => { let release; const promise = new Promise(resolve => { release = resolve; }); return { promise, release }; };

  test('confirmed threats overtake waiting pictures', async () => {
    const queue = new ScanQueue(1);
    const gate = hold();
    const order = [];
    const jobs = [queue.add({ guildId: '1', userId: 'a' }, () => gate.promise)];
    for (const userId of ['b', 'c', 'd']) jobs.push(queue.add({ guildId: '1', userId }, () => order.push(userId)));
    queue.prioritize('1', 'd');
    gate.release();
    await Promise.all(jobs);
    assert.deepEqual(order, ['d', 'b', 'c']);
  });

  test('one member cannot fill the queue and does not delay others', async () => {
    const queue = new ScanQueue(1);
    const gate = hold();
    const order = [];
    const jobs = [queue.add({ guildId: '1', userId: 'x' }, () => gate.promise)];
    for (let index = 0; index < queueLimits.maxPendingPerUser; index++) jobs.push(queue.add({ guildId: '1', userId: 'flood' }, () => order.push('flood')));
    await assert.rejects(queue.add({ guildId: '1', userId: 'flood' }, () => {}), { code: 'QUEUE_FULL' });
    jobs.push(queue.add({ guildId: '1', userId: 'calm' }, () => order.push('calm')));
    gate.release();
    await Promise.all(jobs);
    assert.ok(order.indexOf('calm') <= queueLimits.userBurst);
  });

  test('a failing scan does not stop the queue', async () => {
    const queue = new ScanQueue(1);
    await assert.rejects(queue.add({ guildId: '1', userId: 'a' }, () => { throw new Error('x'); }));
    assert.equal(await queue.add({ guildId: '1', userId: 'a' }, () => 5), 5);
    await queue.close();
    await assert.rejects(queue.add({ guildId: '1', userId: 'a' }, () => 5), { code: 'SHUTTING_DOWN' });
  });
});

test('the cache is bounded and forgets old entries', async () => {
  const cache = new BoundedCache({ maximum: 2, ttlMs: 30 });
  cache.set('a', 1);
  cache.set('b', 2);
  cache.get('a');
  cache.set('c', 3);
  assert.deepEqual([cache.get('a'), cache.get('b'), cache.get('c')], [1, undefined, 3]);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(cache.get('a'), undefined);
});

test('a busy computer lowers the scan concurrency and recovers step by step', () => {
  const values = [];
  let clock = { idle: 0, total: 0 };
  const advance = busy => { clock = { idle: clock.idle + 100 * (1 - busy), total: clock.total + 100 }; };
  const monitor = new LoadMonitor({ maximum: 3, onChange: value => values.push(value), measure: () => clock, freeMemory: () => 8e9 });
  monitor.sample();
  for (const busy of [0.95, 0.2, 0.2, 0.2]) {
    advance(busy);
    monitor.sample();
  }
  assert.deepEqual(values, [1, 2, 3]);
});

test('connections to Discord stay open and a failure is harmless', async () => {
  const seen = [];
  let warmed = 0;
  const fetch = async (address, { dispatcher }) => {
    seen.push([address, dispatcher]);
    if (seen.length === 1) throw new Error('offline');
    return { body: { dump: async () => {} } };
  };
  const connections = new DiscordConnections({ fetch, downloader: { warm: async () => { warmed++; } } });
  await connections.start();
  await connections.stop();
  assert.equal(warmed, 1);
  assert.ok(seen.length >= 2 && seen.every(([address, agent]) => address === 'https://discord.com/api/v10/gateway' && agent === connections.agent));
});

describe('console', () => {
  const render = entry => renderLine({ time: '2026-01-01T10:20:30.000Z', level: 'info', ...entry }, new PassThrough());
  const timings = { download: 100, validation: 0, analysis: 400 };

  test('a scan is one short line', () => {
    const clean = render({ message: 'Picture examined', category: null, confidence: 0, violation: false, review: false, cached: false, timings });
    assert.match(clean, /CLEAN {3}Nothing found {2}\| {2}0\.5 s/);
    const blocked = render({ message: 'Picture examined', category: 'MRBEAST_SCAM', confidence: 0.99, violation: true, cached: true, timings });
    assert.match(blocked, /BLOCK .* 99\/100 .*known picture/);
    assert.doesNotMatch(`${clean}${blocked}`, /\n/);
  });

  test('a ban that failed is never shown as done', () => {
    const entry = { message: 'Violation handled', category: 'MRBEAST_SCAM', deleted: false, punishment: 'ban', punished: false, timings: { sinceMessage: 900 } };
    assert.match(render(entry), /picture NOT deleted, ban NOT possible/);
    assert.match(render({ ...entry, deleted: true, punished: true }), /picture deleted, member banned/);
  });
});

describe('references', () => {
  function setup() {
    const repository = new FingerprintRepository(openDatabase(':memory:'));
    const cache = new BoundedCache({ maximum: 5, ttlMs: 1_000 });
    return { repository, cache, service: new ReferenceService({ repository, cache, modelVersion: 'test/1' }) };
  }
  const store = (repository, content, extra = {}) => repository.recordDetection({ guildId: '1', reason: 'MRBEAST_SCAM', score: 80, analysis: { ...content, ...extra } });

  test('are stored without a picture, activated at once and clear the cache', () => {
    const { repository, cache, service } = setup();
    cache.set('x', 1);
    const id = store(repository, analysis('one'));
    assert.deepEqual(service.approve({ detectionId: id, guildId: '1', safe: false, approvedBy: '9' }), { status: 'added', label: 'MRBEAST_SCAM' });
    assert.equal(service.list().length, 1);
    assert.equal(cache.size, 0);
  });

  test('of another server cannot be approved', () => {
    const { repository, service } = setup();
    const id = store(repository, analysis('one'));
    assert.equal(service.approve({ detectionId: id, guildId: '2', safe: false, approvedBy: '9' }).status, 'missing');
  });

  test('that collide with the independent pictures are refused', async () => {
    const { repository, service } = setup();
    const { harmless } = JSON.parse(await readFile(path.join(root, 'config/referenceValidation.json'), 'utf8'));
    const [{ fingerprint }] = harmless;
    const id = store(repository, analysis('one'), { fingerprint });
    assert.equal(service.approve({ detectionId: id, guildId: '1', safe: false, approvedBy: '9' }).status, 'conflict');
    assert.equal(service.list().length, 0);
  });
});

describe('texts', () => {
  const strings = value => (typeof value === 'string' ? [value] : typeof value === 'function' ? [String(value(1, 2, 3))] : Object.values(value).flatMap(strings));

  test('Arabic replies avoid the letters with hamza on alef', () => {
    for (const text of strings(messages)) assert.doesNotMatch(text, /[أإآ]/, text);
  });

  test('numbers and IDs can be typed in both number styles', () => {
    assert.equal(parseInteger(' ٣ '), 3);
    assert.equal(parseInteger('3.5'), null);
    assert.equal(parseUserId('<@!123456789012345678>'), '123456789012345678');
    assert.equal(parseUserId('123'), null);
  });

  test('no source file contains a token, a key or an address of a private computer', async () => {
    for (const folder of ['src', 'config', 'scripts']) {
      for (const entry of await readdir(path.join(root, folder), { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const content = await readFile(path.join(entry.parentPath, entry.name), 'utf8');
        assert.doesNotMatch(content, /[MNO][\w-]{23,}\.[\w-]{6}\.[\w-]{27,}|C:\\Users\\|BEGIN [A-Z ]*PRIVATE KEY/, entry.name);
      }
    }
  });
});
