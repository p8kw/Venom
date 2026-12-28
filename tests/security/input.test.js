import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, test } from 'node:test';
import { files } from '../../config/security.js';
import { guardedLookup, isPublicAddress, SecureDownloader, validateSource } from '../../src/security/downloader.js';
import { canUseRendition, reducedSource, SecurityGateway } from '../../src/security/gateway.js';
import { validateImage } from '../../src/security/validator.js';
import { Scanner } from '../../src/services/scanner.js';
import { ScanError } from '../../src/utils/errors.js';
import { animated, jpeg, png, webp } from '../support/pictures.js';

const refused = (bytes, code) => assert.throws(() => validateImage(bytes), { code });
const samples = { png: png(), jpeg: await jpeg(), webp: await webp(), gif: await animated('gif'), animatedWebp: await animated('webp') };

describe('file validation', () => {
  test('accepts every supported format and reads its real size', () => {
    for (const [name, bytes] of Object.entries(samples)) {
      const { width, height, frames, payload } = validateImage(bytes);
      assert.deepEqual([width, height, payload], name.includes('nimated') || name === 'gif' ? [120, 80, null] : [200, 120, null], name);
      assert.equal(frames, name.includes('nimated') || name === 'gif' ? 3 : 1, name);
    }
  });

  test('ignores the file name and refuses other file types by their content', () => {
    const file = (...start) => Buffer.concat([Buffer.from(start), Buffer.alloc(200)]);
    refused(file(0x4d, 0x5a, 0x90, 0), 'UNSUPPORTED_FORMAT');
    refused(file(0x50, 0x4b, 3, 4), 'UNSUPPORTED_FORMAT');
    refused(file(0x7f, 0x45, 0x4c, 0x46), 'UNSUPPORTED_FORMAT');
    refused(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'UNSUPPORTED_FORMAT');
    refused(Buffer.from('<html><body>not a picture</body></html>'), 'UNSUPPORTED_FORMAT');
    refused(Buffer.alloc(4), 'MALFORMED_IMAGE');
  });

  test('refuses truncated files of every format', () => {
    for (const [name, bytes] of Object.entries(samples)) {
      assert.throws(() => validateImage(bytes.subarray(0, bytes.length - 12)), { code: 'MALFORMED_IMAGE' }, name);
      assert.throws(() => validateImage(bytes.subarray(0, 24)), { code: 'MALFORMED_IMAGE' }, name);
    }
  });

  test('refuses decompression bombs by their header, before anything is decoded', () => {
    const bomb = (width, height) => {
      const bytes = Buffer.from(samples.png);
      bytes.writeUInt32BE(width, 16);
      bytes.writeUInt32BE(height, 20);
      return bytes;
    };
    refused(bomb(60_000, 60_000), 'DIMENSION_LIMIT');
    refused(bomb(11_000, 11_000), 'PIXEL_LIMIT');
    refused(bomb(0, 10), 'MALFORMED_IMAGE');
    refused(Buffer.alloc(files.maxBytes + 1), 'SIZE_LIMIT');
  });

  test('cuts off a second file behind the picture and names it', () => {
    for (const bytes of Object.values(samples)) {
      const { bytes: clean, payload } = validateImage(Buffer.concat([bytes, Buffer.from('PK\x03\x04hidden archive', 'latin1')]));
      assert.equal(payload, 'ZIP');
      assert.ok(clean.length <= bytes.length);
      assert.ok(!clean.includes('hidden archive'));
    }
  });

  test('damaged bytes never lead to anything but a ScanError', () => {
    let seed = 7;
    const random = limit => { seed = (seed * 48_271) % 2_147_483_647; return seed % limit; };
    for (let round = 0; round < 3_000; round++) {
      const source = Object.values(samples)[round % 5];
      const bytes = Buffer.from(source.subarray(0, round % 3 ? source.length : 20 + random(source.length - 20)));
      for (let change = 0; change < 1 + random(8); change++) bytes[random(Math.min(bytes.length, 400))] = random(256);
      try {
        validateImage(bytes);
      } catch (error) {
        assert.ok(error instanceof ScanError, `${error.stack}`);
      }
    }
  });
});

describe('sources', () => {
  test('only https addresses on the Discord hosts are accepted', () => {
    assert.ok(validateSource('https://cdn.discordapp.com/attachments/1/2/a.png?ex=1'));
    for (const address of [
      'http://cdn.discordapp.com/a.png', 'https://cdn.discordapp.com.evil.example/a.png', 'https://evil.example/cdn.discordapp.com/a.png',
      'https://user@cdn.discordapp.com/a.png', 'https://cdn.discordapp.com@evil.example/a.png', 'https://cdn.discordapp.com:8443/a.png', 'https://127.0.0.1/a.png',
      'https://[::1]/a.png', 'https://localhost/a.png', 'file:///C:/Windows/win.ini', 'data:image/png;base64,AAAA', 'ftp://cdn.discordapp.com/a', 'not an address'
    ]) assert.throws(() => validateSource(address), { code: 'UNTRUSTED_SOURCE' }, address);
  });

  test('private, local and reserved addresses are recognised', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.5.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255',
      '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::', 'ff02::1', 'text']) {
      assert.equal(isPublicAddress(address), false, address);
    }
    for (const address of ['162.159.129.233', '8.8.8.8', '2606:4700::6810:1']) assert.equal(isPublicAddress(address), true, address);
  });

  test('a DNS answer with any private address stops the connection', async () => {
    const look = addresses => new Promise((resolve, reject) => guardedLookup('cdn.discordapp.com', { all: true },
      (error, result) => (error ? reject(error) : resolve(result)), (_, __, callback) => callback(null, addresses.map(address => ({ address, family: 4 })))));
    await assert.rejects(look(['162.159.129.233', '192.168.0.10']), { code: 'UNTRUSTED_SOURCE' });
    await assert.rejects(look([]), { code: 'UNTRUSTED_SOURCE' });
    assert.equal((await look(['162.159.129.233'])).length, 1);
  });
});

/** answers: list of { status, headers, chunks, error } used one after another. */
function fakeRequest(answers, seen = []) {
  return (url, options, onResponse) => {
    const { status = 200, headers = {}, chunks = [], error } = answers.length > 1 ? answers.shift() : answers[0];
    seen.push(url.href);
    const request = new EventEmitter();
    request.destroy = () => { request.destroyed = true; };
    setImmediate(() => {
      if (error) {
        request.emit('error', new Error(error));
        return;
      }
      const response = new EventEmitter();
      Object.assign(response, { statusCode: status, headers });
      onResponse(response);
      for (const chunk of chunks) if (!request.destroyed) response.emit('data', chunk);
      if (!request.destroyed) response.emit('end');
    });
    return request;
  };
}
const ADDRESS = 'https://cdn.discordapp.com/attachments/1/2/a.png';

describe('downloads', () => {
  test('redirects are never followed', async () => {
    const seen = [];
    const downloader = new SecureDownloader({ request: fakeRequest([{ status: 302, headers: { location: 'https://evil.example/' } }], seen) });
    await assert.rejects(downloader.download(ADDRESS), { code: 'DOWNLOAD_FAILED' });
    assert.ok(seen.every(address => address === ADDRESS));
  });

  test('stops at the size limit, whether it is announced or not', async () => {
    const announced = new SecureDownloader({ maxBytes: 100, request: fakeRequest([{ headers: { 'content-length': '101' } }]) });
    await assert.rejects(announced.download(ADDRESS), { code: 'SIZE_LIMIT' });
    const hidden = new SecureDownloader({ maxBytes: 100, request: fakeRequest([{ chunks: [Buffer.alloc(60), Buffer.alloc(60)] }]) });
    await assert.rejects(hidden.download(ADDRESS), { code: 'SIZE_LIMIT' });
  });

  test('connections are only kept open to Discord', async () => {
    const seen = [];
    await new SecureDownloader({ request: fakeRequest([{ error: 'reset' }, {}], seen) }).warm();
    assert.ok(seen.length >= 2 && seen.every(address => address.startsWith('https://cdn.discordapp.com/')));
  });

  test('a dropped connection is tried once more', async () => {
    const downloader = new SecureDownloader({ request: fakeRequest([{ error: 'reset' }, { chunks: [samples.png] }]) });
    assert.equal((await downloader.download(ADDRESS)).length, samples.png.length);
  });
});

describe('gateway', () => {
  const source = { url: ADDRESS, proxyUrl: 'https://media.discordapp.net/attachments/1/2/a.png', size: 100, width: 200, height: 120 };
  const gateway = (answers, antivirus) => new SecurityGateway({ antivirus, downloader: { download: async address => answers(address) } });

  test('oversized originals are never downloaded, only the small copy from Discord', async () => {
    const seen = [];
    await gateway(address => { seen.push(address); return samples.webp; }).admit({ ...source, size: files.maxBytes + 1, width: 9_000, height: 3_000 });
    assert.equal(seen.length, 1);
    assert.match(seen[0], /^https:\/\/media\.discordapp\.net\/.*format=webp.*width=2048/);
    assert.equal(reducedSource({ ...source, proxyUrl: 'https://images-ext-1.discordapp.net/x.png' }), null);
  });

  test('antivirus runs on everything that was received', async () => {
    const received = [];
    const antivirus = { scan: async bytes => { received.push(bytes.length); return 'clean'; }, close() {} };
    const hidden = Buffer.concat([samples.png, Buffer.from('%PDF-1.7 x')]);
    const { bytes, payload } = await gateway(() => hidden, antivirus).admit(source);
    assert.deepEqual(received, [hidden.length]);
    assert.equal(bytes.length, samples.png.length);
    assert.equal(payload, 'PDF');
  });

  test('a scam cannot hide behind a malware signature or a broken header', async () => {
    const analysed = [];
    const engine = { analyze: async ({ bytes }) => { analysed.push(bytes); return { processingTimeMs: 1 }; } };
    const settings = { layers: ['ocr', 'visual', 'qr'], scan: 'advanced' };
    const layers = { ocr: true, visual: true, qr: true };
    const antivirus = { scan: async bytes => (bytes.includes('signature') ? 'infected' : 'clean') };
    const answer = original => address => (address === ADDRESS ? original : samples.webp);

    const infected = await new Scanner({ gateway: gateway(answer(Buffer.concat([samples.png, Buffer.from('signature')])), antivirus), engine, layers }).scan(source, settings);
    assert.equal(infected.payload, 'Malware');
    const broken = await new Scanner({ gateway: gateway(answer(samples.png.subarray(0, 60)), antivirus), engine, layers }).scan(source, settings);
    assert.equal(broken.payload, null);
    assert.equal(analysed.length, 2);
    assert.ok(analysed.every(bytes => bytes.equals(samples.webp)), 'only the copy from Discord was analysed');
    assert.equal(canUseRendition(new ScanError('UNTRUSTED_SOURCE', '')), false);
  });

  test('a picture that takes too long is examined again as the smaller copy, once', async () => {
    const analysed = [];
    const engine = answers => ({ analyze: async ({ format }) => {
      analysed.push(format);
      if (!answers.includes(format)) throw new ScanError('PROCESSING_TIMEOUT', '');
      return { processingTimeMs: 1 };
    } });
    const options = { gateway: gateway(address => (address === ADDRESS ? samples.png : samples.webp)), layers: { ocr: true, visual: true, qr: true } };
    const settings = { layers: ['ocr'], scan: 'advanced' };
    await new Scanner({ ...options, engine: engine(['webp']) }).scan(source, settings);
    await assert.rejects(new Scanner({ ...options, engine: engine([]) }).scan(source, settings), { code: 'PROCESSING_TIMEOUT' });
    assert.deepEqual(analysed, ['png', 'webp', 'png', 'webp']);
  });
});
