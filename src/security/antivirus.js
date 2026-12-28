// Optional extra layer: hands the raw bytes to the local antivirus, in memory and without a file.
// A clean answer is never treated as proof that a file is safe.

import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { access } from 'node:fs/promises';
import { antivirus as limits } from '../../config/security.js';
import { logger } from '../utils/logger.js';

const CLAMD_SOCKETS = ['/run/clamav/clamd.ctl', '/var/run/clamav/clamd.ctl', '/run/clamd.scan/clamd.sock'];
const CLAMD_CHUNK = 64 * 1024;

/** Windows: AMSI, answered by Microsoft Defender or whichever antivirus is registered. */
class AmsiScanner {
  name = 'AMSI';
  #waiting = [];
  #buffer = Buffer.alloc(0);

  constructor(host) {
    this.process = spawn(host, ['amsi'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: { SystemRoot: process.env.SystemRoot } });
    this.process.stdout.on('data', chunk => {
      this.#buffer = Buffer.concat([this.#buffer, chunk]);
      while (this.#buffer.length >= 4) {
        this.#waiting.shift()?.(this.#buffer.readUInt32LE(0));
        this.#buffer = this.#buffer.subarray(4);
      }
    });
    this.process.stdin.on('error', () => {});
    const close = () => {
      this.closed = true;
      for (const answer of this.#waiting.splice(0)) answer(null);
    };
    this.process.once('error', close);
    this.process.once('exit', close);
    this.ready = this.#next();
  }

  #next() {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), limits.timeoutMs);
      this.#waiting.push(value => {
        clearTimeout(timer);
        resolve(value);
      });
    });
  }

  async scan(bytes) {
    if (this.closed) return 'unavailable';
    const header = Buffer.alloc(4);
    header.writeUInt32LE(bytes.length);
    const answer = this.#next();
    this.process.stdin.write(header);
    this.process.stdin.write(bytes);
    const result = await answer;
    if (result === null || result === 0xffffffff) return 'unavailable';
    return result >= limits.amsiDetected ? 'infected' : 'clean';
  }

  close() {
    this.process.stdin.end();
  }
}

/** Linux: ClamAV daemon through its local socket (INSTREAM). */
class ClamdScanner {
  name = 'ClamAV';

  constructor(address) {
    this.address = address;
  }

  scan(bytes) {
    return new Promise(resolve => {
      const socket = connect(this.address);
      let reply = '';
      const finish = result => {
        socket.destroy();
        resolve(result);
      };
      socket.setTimeout(limits.timeoutMs, () => finish('unavailable'));
      socket.once('error', () => finish('unavailable'));
      socket.on('data', chunk => { reply += chunk; });
      socket.once('end', () => finish(/FOUND/.test(reply) ? 'infected' : /OK/.test(reply) ? 'clean' : 'unavailable'));
      socket.once('connect', () => {
        socket.write('zINSTREAM\0');
        for (let offset = 0; offset < bytes.length; offset += CLAMD_CHUNK) {
          const chunk = bytes.subarray(offset, offset + CLAMD_CHUNK);
          const header = Buffer.alloc(4);
          header.writeUInt32BE(chunk.length);
          socket.write(header);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }

  close() {}
}

/** Returns a scanner, or null when no antivirus can be reached. */
export async function createAntivirus({ sandbox }) {
  if (sandbox.host) {
    const scanner = new AmsiScanner(sandbox.host);
    if (await scanner.ready === 0) return scanner;
    scanner.close();
  } else {
    for (const path of CLAMD_SOCKETS) {
      if (await access(path).then(() => true, () => false)) return new ClamdScanner({ path });
    }
  }
  logger.warn('No local antivirus answered, attachments are scanned without it');
  return null;
}
