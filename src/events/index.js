import { Events } from 'discord.js';
import { logger } from '../utils/logger.js';
import { onGuildAvailable, onReady } from './ready.js';
import { onInteraction } from './interactionCreate.js';
import { onMessage, onMessageEdit } from './messageCreate.js';

/** Connects Discord events with their handlers. An error in one event never stops the bot. */
export function registerEvents(client, services) {
  const listen = (event, handler, method = 'on') => client[method](event, async (...parameters) => {
    try {
      await handler(services, ...parameters);
    } catch (error) {
      logger.error('Event could not be handled', { event, error });
    }
  });
  listen(Events.ClientReady, onReady, 'once');
  listen(Events.GuildCreate, onGuildAvailable);
  listen(Events.MessageCreate, onMessage);
  listen(Events.MessageUpdate, onMessageEdit);
  listen(Events.InteractionCreate, onInteraction);
  client.on(Events.Error, error => logger.error('Discord client error', { error }));
  client.on(Events.ShardDisconnect, ({ code }) => logger.warn('Disconnected from Discord', { code }));
  client.on(Events.ShardResume, () => logger.info('Connection to Discord resumed'));
  client.rest.on('rateLimited', ({ route, timeToReset, global }) => logger.warn('Discord rate limit', { route, timeToReset, global }));
}
