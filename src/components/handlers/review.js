import { ComponentType, RESTJSONErrorCodes } from 'discord.js';
import { REASONS } from '../../../config/protection.js';
import { messages } from '../../utils/messages.js';
import { parseReviewButton } from '../logs/reviewButtons.js';

const ANSWERS = {
  added: ['success', messages.replies.referenceSaved],
  conflict: ['warning', messages.replies.referenceConflict],
  missing: ['warning', messages.replies.referenceMissing]
};

/** The log entry stays, only its buttons and the line above them disappear. */
function withoutButtons(message) {
  const { flags } = message;
  const components = message.components.map(component => component.toJSON()).map(container => {
    const content = container.components.filter(({ type }) => type !== ComponentType.ActionRow);
    if (content.at(-1)?.type === ComponentType.Separator) content.pop();
    return { ...container, components: content };
  });
  return { components, flags: flags.bitfield, allowedMentions: { parse: [] } };
}

async function removeMessage(guild, { channelId, messageId }) {
  const channel = channelId && await guild.channels.fetch(channelId).catch(() => null);
  if (!channel) return;
  await channel.messages.delete(messageId).catch(error => {
    if (error.code !== RESTJSONErrorCodes.UnknownMessage) throw error;
  });
}

export const reviewHandlers = {
  // Log messages are shared by all owners, so they are not bound to one member.
  review: {
    sharedMessage: true,
    async run({ interaction, guild, services: { references, logs }, tell }) {
      const review = parseReviewButton(interaction.customId);
      if (!review) return;
      await interaction.deferUpdate();
      const { status, label } = references.approve({
        detectionId: review.detectionId, guildId: guild.id, safe: review.safe, approvedBy: interaction.user.id
      });
      if (!review.safe) await removeMessage(guild, review);
      if (status === 'added') {
        logs.send(guild, 'referenceAdded', [
          ['Type', review.safe ? 'Safe Image' : REASONS[label].label], ['By', `<@${interaction.user.id}>`], ['iD', interaction.user.id]
        ]);
      }
      await interaction.editReply(withoutButtons(interaction.message));
      await tell(...ANSWERS[status]);
    }
  }
};
