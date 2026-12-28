import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';

const PATTERN = /^review:(confirm|safe):(\d+):(\d+|-):(\d+|-)$/;

/**
 * Buttons that let an owner correct or confirm a classification. message is given while the picture
 * is still online, so that it can be opened and removed.
 */
export function detectionButtons(icons, { detectionId, message }) {
  const place = message ? `${message.channelId}:${message.id}` : '-:-';
  const button = (action, label, icon, style) =>
    icons.decorate(new ButtonBuilder().setCustomId(`review:${action}:${detectionId}:${place}`).setLabel(label).setStyle(style), icon);
  const buttons = [button('safe', 'Mark Safe', 'success', ButtonStyle.Secondary)];
  if (message) {
    buttons.unshift(button('confirm', 'Confirm', 'image-delete', ButtonStyle.Danger));
    buttons.push(new ButtonBuilder().setLabel('Open Message').setStyle(ButtonStyle.Link).setURL(message.url));
  }
  return [new ActionRowBuilder().addComponents(...buttons)];
}

export function parseReviewButton(customId) {
  const match = PATTERN.exec(customId);
  return match && {
    safe: match[1] === 'safe', detectionId: Number(match[2]),
    channelId: match[3] === '-' ? null : match[3], messageId: match[4] === '-' ? null : match[4]
  };
}
