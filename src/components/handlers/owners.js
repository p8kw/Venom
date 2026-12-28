import { logger } from '../../utils/logger.js';
import { messages } from '../../utils/messages.js';
import { parseUserId } from '../../utils/input.js';
import { ownerModal } from '../modals/modals.js';
import { HELP_CHOICES } from '../panels/helpPanel.js';

const { replies } = messages;

function report({ guild, interaction, services: { logs, logSetup } }, type, userId) {
  logs.send(guild, type, [['User', `<@${userId}>`], ['iD', userId], ['By', `<@${interaction.user.id}>`]]);
  logSetup.refreshReviewers(guild, type === 'ownerRemoved' ? userId : null)
    .catch(error => logger.warn('Access to the logs could not be updated', { guildId: guild.id, error }));
}

export const ownerHandlers = {
  'help:choose': {
    async run({ interaction, services: { owners }, show, tell, render }) {
      const [choice] = interaction.values;
      if (choice === HELP_CHOICES.PROTECTION) return show('protection');
      if (choice === HELP_CHOICES.LIST_OWNERS) return show('owners');
      if (!owners.isMainOwner(interaction.user.id)) {
        await show('help');
        return tell('warning', replies.denied);
      }
      await interaction.showModal(ownerModal(choice === HELP_CHOICES.ADD_OWNER));
      // Discord keeps the chosen option selected, and an option that is selected cannot be chosen again.
      return interaction.message.edit(render('help')).catch(error => logger.debug('Menu was not reset', { error }));
    }
  },

  'owner:add': {
    mainOwnerOnly: true,
    async run(context) {
      const { interaction, services: { owners }, tell } = context;
      const userId = parseUserId(interaction.fields.getTextInputValue('userId'));
      if (!userId) return tell('warning', replies.invalidId);
      if (owners.isOwner(userId)) return tell('warning', replies.alreadyOwner);
      const user = await interaction.client.users.fetch(userId).catch(() => null);
      if (!user) return tell('warning', replies.unknownUser);
      if (user.bot) return tell('warning', replies.noBots);
      if (!owners.add(userId, interaction.user.id)) return tell('warning', replies.alreadyOwner);
      report(context, 'ownerAdded', userId);
      return tell('owner-add', replies.ownerAdded);
    }
  },

  'owner:remove': {
    mainOwnerOnly: true,
    async run(context) {
      const { interaction, services: { owners }, tell } = context;
      const userId = parseUserId(interaction.fields.getTextInputValue('userId'));
      if (!userId) return tell('warning', replies.invalidId);
      if (owners.isMainOwner(userId)) return tell('warning', replies.mainOwnerStays);
      if (!owners.remove(userId, interaction.user.id)) return tell('warning', replies.notOwner);
      report(context, 'ownerRemoved', userId);
      return tell('owner-remove', replies.ownerRemoved);
    }
  }
};
