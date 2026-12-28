import { SectionBuilder, ThumbnailBuilder } from 'discord.js';
import { bold, messages } from '../../utils/messages.js';
import { panel, row, select, separator, text } from '../layout.js';

export const HELP_CHOICES = Object.freeze({ PROTECTION: 'protection', ADD_OWNER: 'add-owner', REMOVE_OWNER: 'remove-owner', LIST_OWNERS: 'list-owners' });

/** Main panel. The server logo is shown on the right side here and nowhere else. */
export function helpPanel(icons, { guild, userId }) {
  const { greeting, question, placeholder, protection, addOwner, removeOwner, listOwners } = messages.help;
  const introduction = text(`# ${bold(greeting(userId))}\n### ${bold(question)}`);
  const logo = guild.iconURL({ extension: 'png', size: 256 });
  return panel(
    logo ? new SectionBuilder().addTextDisplayComponents(introduction).setThumbnailAccessory(new ThumbnailBuilder().setURL(logo)) : introduction,
    separator(),
    row(select(icons, {
      id: 'help:choose',
      placeholder,
      options: [
        { value: HELP_CHOICES.PROTECTION, label: protection, icon: 'image-scan' },
        { value: HELP_CHOICES.ADD_OWNER, label: addOwner, icon: 'owner-add' },
        { value: HELP_CHOICES.REMOVE_OWNER, label: removeOwner, icon: 'owner-remove' },
        { value: HELP_CHOICES.LIST_OWNERS, label: listOwners, icon: 'owners' }
      ]
    }))
  );
}
