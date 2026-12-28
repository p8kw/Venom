import { Client, GatewayIntentBits, Options, Partials } from 'discord.js';
import { SetupError } from '../utils/errors.js';

const HOUR = 3_600;

/** Only the intents and caches this bot needs. Nobody is ever pinged by a message of the bot. */
export function createClient({ agent = null } = {}) {
  return new Client({
    rest: { agent },
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    partials: [Partials.Message, Partials.Channel, Partials.GuildMember],
    allowedMentions: { parse: [] },
    makeCache: Options.cacheWithLimits({
      ...Options.DefaultMakeCacheSettings,
      MessageManager: 25,
      ReactionManager: 0,
      PresenceManager: 0,
      GuildEmojiManager: 0,
      GuildStickerManager: 0,
      GuildInviteManager: 0,
      GuildMemberManager: { maxSize: 200, keepOverLimit: member => member.id === member.client.user.id },
      UserManager: { maxSize: 500, keepOverLimit: user => user.id === user.client.user.id }
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: { interval: HOUR, lifetime: HOUR / 2 }
    }
  });
}

/** Turns the two usual mistakes in the Developer Portal into an instruction. */
export function explainLoginError(error) {
  // The gateway wraps its errors in an object.
  const cause = error?.error ?? error;
  if (cause?.code === 'TokenInvalid') return new SetupError('Discord refused DISCORD_TOKEN. Copy the current token from the Developer Portal into .env', { cause });
  if (/disallowed intents/i.test(cause?.message)) return new SetupError('Switch on "Message Content Intent" for the bot in the Developer Portal', { cause });
  return cause;
}
