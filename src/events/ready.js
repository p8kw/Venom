import { logger } from '../utils/logger.js';

export async function onReady({ icons, coverage, protection, logs }, client) {
  logger.info('Connected to Discord', { servers: client.guilds.cache.size, protection: protection.isOperational });
  await client.application.fetch();
  await icons.synchronize(client.application);
  for (const guild of client.guilds.cache.values()) {
    if (!protection.isOperational) logs.send(guild, 'engineUnavailable', [['Reason', 'No Safe Decoder']]);
    coverage.report(guild);
  }
}

export function onGuildAvailable({ coverage }, guild) {
  coverage.report(guild);
}
