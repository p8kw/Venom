// Shared building blocks of all panels and log messages: a large title, a straight line over the whole
// width of the message, the content, and a second line above the controls.

import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SeparatorBuilder, SeparatorSpacingSize,
  StringSelectMenuBuilder, StringSelectMenuOptionBuilder, TextDisplayBuilder
} from 'discord.js';
import { bold, messages } from '../utils/messages.js';

export const text = content => new TextDisplayBuilder().setContent(content);
export const heading = (icons, icon, title) => text(`# ${icons.text(icon)}${bold(title)}`);
export const separator = () => new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Large);
export const row = (...components) => new ActionRowBuilder().addComponents(...components);
export const lines = entries => text(entries.map(([label, value]) => bold(`${label} : ${value}`)).join('\n'));

export function button(icons, id, label, icon, style = ButtonStyle.Secondary) {
  return icons.decorate(new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style), icon);
}

export const backButton = (icons, target) => button(icons, `open:${target}`, messages.buttons.back, 'back');

/** options: [{ value, label, icon, description, selected }] */
export function select(icons, { id, placeholder, options, minimum = 1, maximum = 1 }) {
  return new StringSelectMenuBuilder()
    .setCustomId(id).setPlaceholder(placeholder).setMinValues(minimum).setMaxValues(maximum)
    .addOptions(options.map(({ value, label, icon, description, selected = false }) => {
      const option = new StringSelectMenuOptionBuilder().setValue(value).setLabel(label).setDefault(selected);
      if (description) option.setDescription(description);
      return icon ? icons.decorate(option, icon) : option;
    }));
}

/** parts: text displays, separators, sections and action rows from top to bottom. */
export function panel(...parts) {
  const container = new ContainerBuilder();
  for (const part of parts) container.spliceComponents(container.components.length, 0, part);
  return { components: [container], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

/** Short answer, only visible to the member who used the panel unless it is a reply to a command. */
export function notice(icons, icon, content, { visible = false } = {}) {
  const message = panel(text(`### ${icons.text(icon)}${bold(content)}`));
  return visible ? message : { ...message, flags: message.flags | MessageFlags.Ephemeral };
}
