// Finds the channels and actions Discord permissions keep the bot away from.

import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { PUNISHMENT } from '../../config/protection.js';
import { logger } from '../utils/logger.js';

const VOICE = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];
const PROTECTED = [ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia, ...VOICE];
const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages];
const FOR_PUNISHMENT = {
  [PUNISHMENT.BAN]: ['BanMembers', 'Ban Members'],
  [PUNISHMENT.KICK]: ['KickMembers', 'Kick Members'],
  [PUNISHMENT.TIMEOUT]: ['ModerateMembers', 'Timeout Members']
};
const LISTED = 15;

/** Returns { channels, permission }: channel IDs without protection and the missing punishment permission. */
function findGaps(guild, settings) {
  const me = guild.members.me;
  const channels = guild.channels.cache.filter(channel => PROTECTED.includes(channel.type)).filter(channel => {
    const permissions = channel.permissionsFor(me);
    // Discord only delivers messages of a voice channel to accounts that may join it.
    return !permissions?.has(VOICE.includes(channel.type) ? [...NEEDED, PermissionFlagsBits.Connect] : NEEDED);
  }).map(channel => channel.id);
  const [flag, name] = FOR_PUNISHMENT[settings.punishment] ?? [];
  return { channels, permission: flag && !me.permissions.has(PermissionFlagsBits[flag]) ? name : null };
}

export class CoverageService {
  #last = new Map();

  constructor({ settings, logs }) {
    this.settings = settings;
    this.logs = logs;
  }

  /** Reports gaps once, and again only after they changed. */
  report(guild) {
    if (!guild.members.me) return;
    const { channels, permission } = findGaps(guild, this.settings.get(guild.id));
    const state = `${channels.join()}|${permission}`;
    if (this.#last.get(guild.id) === state) return;
    this.#last.set(guild.id, state);
    if (channels.length) {
      logger.warn('Channels cannot be protected, permissions are missing', { guildId: guild.id, channels });
      const rest = channels.length - LISTED;
      const list = channels.slice(0, LISTED).map(id => `<#${id}>`).join(' ');
      this.logs.send(guild, 'unprotectedChannels', [['Channels', rest > 0 ? `${list} +${rest}` : list], ['Reason', 'Missing Permissions']]);
    }
    if (permission) {
      logger.warn('The configured punishment is not possible', { guildId: guild.id, permission });
      this.logs.send(guild, 'missingPermissions', [['Permission', permission]]);
    }
  }
}
