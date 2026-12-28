// Sends log messages without ever delaying a deletion or a punishment.

import { buildLogMessage } from '../components/logs/logMessage.js';
import { LOG_TYPES } from '../components/logs/logTypes.js';
import { logger } from '../utils/logger.js';

const MAXIMUM_IN_FLIGHT = 100;

export class LoggingService {
  #inFlight = new Set();

  constructor({ settings, icons }) {
    this.settings = settings;
    this.icons = icons;
  }

  /** Returns immediately. Failures are written to the internal log. */
  send(guild, type, fields, rows) {
    const channelId = this.settings.logChannels(guild.id)[LOG_TYPES[type].channel];
    const channel = channelId && guild.channels.cache.get(channelId);
    if (!channel) {
      logger.debug('Log channel is not set up', { guildId: guild.id, type });
      return;
    }
    if (this.#inFlight.size >= MAXIMUM_IN_FLIGHT) {
      logger.warn('Log message dropped, too many are waiting', { guildId: guild.id, type });
      return;
    }
    const sending = channel.send(buildLogMessage(this.icons, type, fields, rows))
      .catch(error => logger.warn('Log message could not be sent', { guildId: guild.id, type, error }))
      .finally(() => this.#inFlight.delete(sending));
    this.#inFlight.add(sending);
  }

  /** Waits for messages that are still being sent. */
  async flush(timeoutMs = 3_000) {
    await Promise.race([Promise.allSettled([...this.#inFlight]), new Promise(resolve => setTimeout(resolve, timeoutMs).unref())]);
  }
}
