// Deletes prohibited messages and punishes their author. Nothing is reported as done before Discord
// confirmed it.

import { PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import { PUNISHMENT, REASONS } from '../../config/protection.js';
import { logger } from '../utils/logger.js';

const PERMISSIONS = {
  [PUNISHMENT.BAN]: PermissionFlagsBits.BanMembers,
  [PUNISHMENT.KICK]: PermissionFlagsBits.KickMembers,
  [PUNISHMENT.TIMEOUT]: PermissionFlagsBits.ModerateMembers
};
const NAMES = { [PUNISHMENT.BAN]: 'Ban', [PUNISHMENT.KICK]: 'Kick', [PUNISHMENT.TIMEOUT]: 'Timeout' };

class Refused extends Error {}

function describeFailure(error) {
  if (error instanceof Refused) return error.message;
  if (error.code === RESTJSONErrorCodes.MissingPermissions || error.code === RESTJSONErrorCodes.MissingAccess) return 'Missing Permissions';
  if (error.code === RESTJSONErrorCodes.UnknownMember || error.code === RESTJSONErrorCodes.UnknownUser) return 'Member Left';
  return 'Discord Error';
}

function formatDuration(minutes) {
  const [amount, unit] = minutes % 1_440 === 0 ? [minutes / 1_440, 'Day'] : minutes % 60 === 0 ? [minutes / 60, 'Hour'] : [minutes, 'Minute'];
  return `${amount} ${unit}${amount === 1 ? '' : 's'}`;
}

export class PunishmentService {
  #active = new Map();
  #completed = new Map();

  constructor({ violations, logs, timeoutMinutes }) {
    this.violations = violations;
    this.logs = logs;
    this.timeoutMinutes = timeoutMinutes;
  }

  /**
   * Handles one confirmed violation. related: further messages of the same member that belong to it.
   * Returns { duplicate, deleted, punishment, punished, timings }.
   */
  async enforce({ message, verdict, settings, related = [], actions = [] }) {
    const started = performance.now();
    const { guild, author } = message;
    // A webhook has no account and a bot often repeats what somebody else asked for. Punishing the
    // account behind the message could hit the wrong one, so only the message is removed.
    const isPerson = !message.webhookId && !author.bot;
    const count = this.violations.register({
      guildId: guild.id, userId: author.id, messageId: message.id, channelId: message.channelId,
      reason: verdict.category, score: Math.round(verdict.confidence * 100)
    });
    if (count === null) return { duplicate: true };

    const punishment = isPerson && settings.punishment !== PUNISHMENT.DELETE && count >= settings.limit ? settings.punishment : null;
    const timings = { dispatch: performance.now() - started };
    const measure = (name, promise) => promise.finally(() => { timings[name] = performance.now() - started; });
    const [deleted, outcome] = await Promise.all([
      measure('deletion', this.#deleteAll(message, related)),
      punishment ? measure('punishment', this.#punish(message, punishment, verdict)) : null
    ]);

    this.#report({ message, verdict, settings, count, deleted, punishment, outcome, actions });
    return { duplicate: false, deleted: deleted.ok, punishment, punished: outcome?.ok ?? false, timings };
  }

  async #deleteAll(message, related) {
    const remove = async deletion => {
      try {
        await deletion();
        return { ok: true };
      } catch (error) {
        if (error.code === RESTJSONErrorCodes.UnknownMessage) return { ok: true };
        logger.warn('Message could not be deleted', { guildId: message.guild.id, channelId: message.channelId, error });
        return { ok: false, reason: describeFailure(error) };
      }
    };
    const [main] = await Promise.all([
      remove(() => message.delete()),
      ...related.filter(({ messageId }) => messageId !== message.id).map(({ messageId, channelId }) =>
        remove(async () => message.guild.channels.cache.get(channelId)?.messages.delete(messageId)))
    ]);
    return main;
  }

  /** Several pictures of one member lead to exactly one punishment. */
  async #punish(message, punishment, verdict) {
    const key = `${message.guild.id}:${message.author.id}`;
    const postedAt = message.editedTimestamp ?? message.createdTimestamp;
    if ((this.#completed.get(key) ?? 0) >= postedAt) {
      this.violations.settle(message.guild.id, message.author.id);
      return { ok: true, repeated: true };
    }
    const running = this.#active.get(key);
    if (running) return { ...(await running), repeated: true };

    const attempt = this.#apply(message, punishment, verdict);
    this.#active.set(key, attempt);
    const outcome = await attempt;
    this.#active.delete(key);
    if (outcome.ok) {
      this.violations.settle(message.guild.id, message.author.id);
      this.#completed.delete(key);
      this.#completed.set(key, Date.now());
      if (this.#completed.size > 1_000) this.#completed.delete(this.#completed.keys().next().value);
    }
    return outcome;
  }

  async #apply({ guild, author, member: known }, punishment, verdict) {
    const reason = `Venom: ${REASONS[verdict.category].label} (${Math.round(verdict.confidence * 100)}/100)`;
    try {
      const me = guild.members.me ?? await guild.members.fetchMe();
      if (author.id === guild.ownerId) throw new Refused('Server Owner');
      if (!me.permissions.has(PERMISSIONS[punishment])) throw new Refused('Missing Permissions');
      // A ban also works after the member left, everything else needs the member.
      const member = known ?? await guild.members.fetch(author.id).catch(() => null);
      if (member && !member.manageable) throw new Refused('Higher Role');
      if (!member && punishment !== PUNISHMENT.BAN) throw new Refused('Member Left');

      if (punishment === PUNISHMENT.BAN) {
        await guild.bans.create(author.id, { deleteMessageSeconds: 0, reason });
      } else if (punishment === PUNISHMENT.KICK) {
        await member.kick(reason);
      } else {
        if (member.permissions.has(PermissionFlagsBits.Administrator)) throw new Refused('Administrator');
        const updated = await member.timeout(this.timeoutMinutes * 60_000, reason);
        if (!updated.isCommunicationDisabled()) throw new Refused('Discord Did Not Confirm');
      }
      return { ok: true };
    } catch (error) {
      logger.warn('Punishment was not carried out', { guildId: guild.id, userId: author.id, punishment, error });
      return { ok: false, reason: describeFailure(error) };
    }
  }

  #report({ message, verdict, settings, count, deleted, punishment, outcome, actions }) {
    const { guild, author, channelId, webhookId } = message;
    const { label, kind } = REASONS[verdict.category];
    const who = webhookId ? [['Webhook iD', webhookId]] : [['User', `<@${author.id}>`], ['iD', author.id]];
    const base = [...who, ['Channel', `<#${channelId}>`]];
    const limit = ['Limit', `${Math.min(count, settings.limit)}/${settings.limit}`];

    if (deleted.ok) this.logs.send(guild, 'imageDeleted', [...base, ['Type', label], limit], actions);
    else this.logs.send(guild, 'deleteFailed', [...base, ['Type', label], ['Reason', deleted.reason]]);
    if (!punishment || outcome.repeated) return;
    if (!outcome.ok) {
      this.logs.send(guild, 'punishmentFailed', [...base, ['Type', NAMES[punishment]], ['Reason', outcome.reason]]);
    } else if (punishment === PUNISHMENT.BAN) {
      this.logs.send(guild, 'ban', [...base, ['Reason', label], limit]);
    } else {
      const reason = ['Reason', kind === 'scam' ? 'Scam Images' : label];
      const duration = punishment === PUNISHMENT.TIMEOUT ? [['Duration', formatDuration(this.timeoutMinutes)]] : [];
      this.logs.send(guild, punishment, [...base, ...duration, reason]);
    }
  }
}
