import { ChannelSelectMenuBuilder, ChannelType, RoleSelectMenuBuilder, UserSelectMenuBuilder } from 'discord.js';
import { messages } from '../../utils/messages.js';
import { backButton, heading, lines, panel, row, separator } from '../layout.js';

const MAXIMUM_EXEMPTIONS = 25;
const CHANNEL_TYPES = [
  ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildMedia,
  ChannelType.GuildVoice, ChannelType.GuildStageVoice, ChannelType.GuildCategory
];

/** exemptions: { member, role, channel } as sets of IDs. */
export function exemptionsPanel(icons, { exemptions }) {
  const labels = messages.exemptions;
  const configure = (builder, id, placeholder) => builder.setCustomId(id).setPlaceholder(placeholder).setMinValues(0).setMaxValues(MAXIMUM_EXEMPTIONS);
  const chosen = kind => [...exemptions[kind]].slice(0, MAXIMUM_EXEMPTIONS);
  const count = kind => exemptions[kind].size || labels.none;
  return panel(
    heading(icons, 'exclusions', labels.title),
    separator(),
    lines([[labels.members, count('member')], [labels.roles, count('role')], [labels.channels, count('channel')]]),
    separator(),
    row(configure(new UserSelectMenuBuilder(), 'exempt:member', labels.membersPlaceholder).setDefaultUsers(chosen('member'))),
    row(configure(new RoleSelectMenuBuilder(), 'exempt:role', labels.rolesPlaceholder).setDefaultRoles(chosen('role'))),
    row(configure(new ChannelSelectMenuBuilder(), 'exempt:channel', labels.channelsPlaceholder)
      .setChannelTypes(...CHANNEL_TYPES).setDefaultChannels(chosen('channel'))),
    separator(),
    row(backButton(icons, 'protection'))
  );
}
