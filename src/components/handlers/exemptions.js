import { messages } from '../../utils/messages.js';

const KINDS = {
  member: { name: 'Exempt Members', mention: id => `<@${id}>` },
  role: { name: 'Exempt Roles', mention: id => `<@&${id}>` },
  channel: { name: 'Exempt Channels', mention: id => `<#${id}>` }
};

export const exemptionHandlers = {
  exempt: {
    async run({ interaction, action: kind, guild, services: { settings, logs }, show, tell }) {
      const { name, mention } = KINDS[kind];
      const chosen = [...interaction.values];
      if (kind === 'role' && chosen.includes(guild.id)) {
        await show('exemptions');
        await tell('warning', messages.replies.everyoneRole);
        return;
      }
      const before = [...settings.exemptions(guild.id)[kind]];
      const { added, removed } = settings.replaceExemptions(guild.id, kind, chosen, interaction.user.id);
      const changed = added.length + removed.length > 0;
      if (changed) {
        const list = ids => ids.map(mention).join(' ') || 'None';
        logs.send(guild, 'settingsUpdated', [
          ['User', `<@${interaction.user.id}>`], ['iD', interaction.user.id], ['Type', name], ['Old', list(before)], ['New', list(chosen)]
        ]);
      }
      await show('exemptions');
      await tell('success', changed ? messages.replies.saved : messages.replies.unchanged);
    }
  }
};
