// Creates and repairs the private log category. Existing channels are never deleted.

import { ChannelType, OverwriteType, PermissionFlagsBits } from 'discord.js';
import { LOG_CATEGORY, LOG_CHANNELS } from '../components/logs/logTypes.js';

const BOT_PERMISSIONS = ['ViewChannel', 'SendMessages', 'ReadMessageHistory'];
const REVIEWER_PERMISSIONS = ['ViewChannel', 'ReadMessageHistory'];
export const SETUP_PERMISSIONS = [PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles];

const bits = names => names.reduce((sum, name) => sum | PermissionFlagsBits[name], 0n);

export class LogSetupService {
  #running = new Map();

  constructor({ settings, owners }) {
    this.settings = settings;
    this.owners = owners;
  }

  /**
   * Returns { created, repaired }. Runs for one server follow each other, so pressing the button
   * twice never creates a second category. revoked: a former owner who loses access.
   */
  setup(guild, revoked = null) {
    const previous = this.#running.get(guild.id) ?? Promise.resolve();
    const running = previous.catch(() => {}).then(() => this.#build(guild, revoked));
    this.#running.set(guild.id, running);
    const release = () => { if (this.#running.get(guild.id) === running) this.#running.delete(guild.id); };
    running.then(release, release);
    return running;
  }

  /** The state shown in the panel: every log channel is stored and still exists. */
  isComplete(guild) {
    const stored = this.settings.logChannels(guild.id);
    return LOG_CHANNELS.every(name => stored[name] && guild.channels.cache.has(stored[name]));
  }

  /** Gives new owners access and takes it from removed ones, in servers where logs already exist. */
  async refreshReviewers(guild, revoked = null) {
    const id = this.settings.logChannels(guild.id).category;
    if (id && guild.channels.cache.has(id)) await this.setup(guild, revoked);
  }

  async #build(guild, revoked) {
    await guild.channels.fetch();
    const overwrites = await this.#overwrites(guild);
    const outcome = { created: 0, repaired: 0 };

    const category = await this.#ensure(guild, outcome, {
      key: 'category', name: LOG_CATEGORY, type: ChannelType.GuildCategory, overwrites, revoked,
      find: channel => channel.type === ChannelType.GuildCategory && channel.name.toUpperCase() === LOG_CATEGORY
    });
    for (const name of LOG_CHANNELS) {
      await this.#ensure(guild, outcome, {
        key: name, name, type: ChannelType.GuildText, parent: category.id, overwrites, revoked,
        find: channel => channel.type === ChannelType.GuildText && channel.parentId === category.id && channel.name === name
      });
    }
    return outcome;
  }

  async #ensure(guild, outcome, { key, name, type, parent, overwrites, revoked, find }) {
    const channels = guild.channels.cache;
    const existing = channels.get(this.settings.logChannels(guild.id)[key]) ?? channels.find(find);
    let channel = existing;
    if (!existing) {
      channel = await guild.channels.create({ name, type, parent, permissionOverwrites: overwrites, reason: 'Venom logs' });
      outcome.created++;
    } else if (!hasOverwrites(existing, overwrites) || existing.permissionOverwrites.cache.has(revoked)) {
      // Reviewers that the server added by hand keep their access.
      const others = existing.permissionOverwrites.cache.filter(({ id }) => id !== revoked && !overwrites.some(own => own.id === id));
      await existing.permissionOverwrites.set([...others.values(), ...overwrites], 'Venom logs stay private');
      outcome.repaired++;
    }
    this.settings.setLogChannel(guild.id, key, channel.id);
    return channel;
  }

  async #overwrites(guild) {
    const overwrites = [
      { id: guild.id, type: OverwriteType.Role, deny: bits(['ViewChannel']) },
      { id: guild.client.user.id, type: OverwriteType.Member, allow: bits(BOT_PERMISSIONS) }
    ];
    for (const userId of this.owners.list()) {
      // Discord only accepts overwrites for people who are in the server.
      const member = await guild.members.fetch(userId).catch(() => null);
      if (member) overwrites.push({ id: userId, type: OverwriteType.Member, allow: bits(REVIEWER_PERMISSIONS) });
    }
    return overwrites;
  }
}

function hasOverwrites(channel, expected) {
  return expected.every(({ id, allow = 0n, deny = 0n }) => {
    const overwrite = channel.permissionOverwrites.cache.get(id);
    return overwrite && overwrite.allow.bitfield === allow && overwrite.deny.bitfield === deny;
  });
}
