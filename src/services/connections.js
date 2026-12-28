// Keeps connections to Discord open. Without them every quiet minute ends with a slow first
// download, a slow deletion and a slow ban.

import { Agent, request } from 'undici';
import { connections as limits } from '../../config/performance.js';

// Public and without any authorization.
const WARM_UP_ADDRESS = 'https://discord.com/api/v10/gateway';

export class DiscordConnections {
  #timer = null;

  /** agent carries every request of the Discord client. fetch is replaceable for tests. */
  constructor({ downloader = null, fetch = request } = {}) {
    this.agent = new Agent({ keepAliveTimeout: limits.keepAliveMs, keepAliveMaxTimeout: limits.keepAliveMs });
    this.downloader = downloader;
    this.fetch = fetch;
  }

  /** A failure only means that the next real request opens its own connection. */
  async refresh() {
    const requests = Array.from({ length: limits.requests }, async () => {
      const { body } = await this.fetch(WARM_UP_ADDRESS, { dispatcher: this.agent });
      await body.dump();
    });
    await Promise.allSettled([...requests, this.downloader?.warm()]);
  }

  start() {
    this.#timer = setInterval(() => this.refresh(), limits.refreshIntervalMs).unref();
    return this.refresh();
  }

  async stop() {
    clearInterval(this.#timer);
    await this.agent.destroy();
  }
}
