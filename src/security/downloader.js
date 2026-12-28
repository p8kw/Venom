// Downloads attachments from Discord's own CDN and from nowhere else.

import { lookup } from 'node:dns';
import { Agent, get } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { connections } from '../../config/performance.js';
import { files, network } from '../../config/security.js';
import { ScanError } from '../utils/errors.js';

// A tiny public picture of Discord itself.
const WARM_UP_ADDRESS = 'https://cdn.discordapp.com/embed/avatars/0.png';

// Two lists: a single one also applies the IPv6 rule for mapped addresses to every IPv4 address.
const blocked = { 4: new BlockList(), 6: new BlockList() };
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blocked[4].addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]
]) blocked[6].addSubnet(address, prefix, 'ipv6');

export function isPublicAddress(address) {
  const version = isIP(address);
  return version !== 0 && !blocked[version].check(address, version === 6 ? 'ipv6' : 'ipv4');
}

/** Accepts only https URLs on the approved hosts, without port, credentials or fragments. */
export function validateSource(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ScanError('UNTRUSTED_SOURCE', 'Attachment address is invalid');
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !network.allowedHosts.includes(url.hostname)) {
    throw new ScanError('UNTRUSTED_SOURCE', 'Attachment is not hosted by Discord');
  }
  url.hash = '';
  return url;
}

/**
 * The connection is made to exactly the addresses that were checked here, so a second DNS answer
 * (rebinding) can never redirect it to the local network.
 */
export function guardedLookup(hostname, options, callback, resolve = lookup) {
  resolve(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (addresses.length === 0 || !addresses.every(({ address }) => isPublicAddress(address))) {
      return callback(new ScanError('UNTRUSTED_SOURCE', 'Host resolves to a private address'));
    }
    return options.all ? callback(null, addresses) : callback(null, addresses[0].address, addresses[0].family);
  });
}

export class SecureDownloader {
  /** request is replaceable for tests. */
  constructor({ request = get, maxBytes = files.maxBytes } = {}) {
    this.request = request;
    this.maxBytes = maxBytes;
    this.agent = new Agent({ keepAlive: true, maxSockets: network.maxSockets, keepAliveMsecs: 30_000, scheduling: 'lifo' });
  }

  /** One dropped connection must not leave a picture unscanned, so it is tried a second time. */
  async download(value) {
    const url = validateSource(value);
    try {
      return await this.#fetch(url);
    } catch (error) {
      if (error.code !== 'DOWNLOAD_FAILED' && error.code !== 'DOWNLOAD_TIMEOUT') throw error;
      return this.#fetch(url);
    }
  }

  /** Keeps connections open, so that the pictures of a message do not wait for new ones. */
  async warm() {
    const url = validateSource(WARM_UP_ADDRESS);
    await Promise.allSettled(Array.from({ length: connections.downloads }, () => this.#fetch(url)));
  }

  #fetch(url) {
    return new Promise((resolve, reject) => {
      const fail = error => {
        clearTimeout(deadline);
        request.destroy();
        reject(error instanceof ScanError ? error : new ScanError('DOWNLOAD_FAILED', 'Attachment could not be downloaded', { cause: error }));
      };
      const deadline = setTimeout(() => fail(new ScanError('DOWNLOAD_TIMEOUT', 'Attachment download took too long')), network.totalTimeoutMs);
      const request = this.request(url, {
        agent: this.agent,
        lookup: guardedLookup,
        timeout: network.connectTimeoutMs,
        headers: { accept: 'image/png,image/jpeg,image/webp,image/gif', 'accept-encoding': 'identity', 'user-agent': 'DiscordBot (Venom, 1.0)' }
      }, response => {
        // Redirects are never followed: the approved hosts serve attachments directly.
        if (response.statusCode !== 200) return fail(new ScanError('DOWNLOAD_FAILED', `Discord answered with status ${response.statusCode}`));
        if (Number(response.headers['content-length'] ?? 0) > this.maxBytes) return fail(new ScanError('SIZE_LIMIT', 'File is too large'));
        const chunks = [];
        let size = 0;
        response.on('data', chunk => {
          size += chunk.length;
          if (size > this.maxBytes) return fail(new ScanError('SIZE_LIMIT', 'File is too large'));
          chunks.push(chunk);
        });
        response.once('error', fail);
        response.once('aborted', () => fail(new Error('Connection was interrupted')));
        response.once('end', () => {
          clearTimeout(deadline);
          resolve(Buffer.concat(chunks, size));
        });
      });
      request.once('timeout', () => fail(new ScanError('DOWNLOAD_TIMEOUT', 'Discord did not answer in time')));
      request.once('error', fail);
    });
  }

  close() {
    this.agent.destroy();
  }
}
