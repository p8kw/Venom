// Sends every button, select and modal to its handler after checking who used it. Custom IDs only
// choose the handler, they never grant anything.

import { logger } from '../utils/logger.js';
import { messages } from '../utils/messages.js';
import { exemptionHandlers } from './handlers/exemptions.js';
import { ownerHandlers } from './handlers/owners.js';
import { protectionHandlers } from './handlers/protection.js';
import { reviewHandlers } from './handlers/review.js';
import { notice } from './layout.js';
import { exemptionsPanel } from './panels/exemptionsPanel.js';
import { helpPanel } from './panels/helpPanel.js';
import { ownersPanel } from './panels/ownersPanel.js';
import { protectionPanel, punishmentPanel, scanPanel } from './panels/protectionPanel.js';
import { scanSettingsPanel } from './panels/scanSettingsPanel.js';

const PANELS = {
  help: helpPanel,
  protection: protectionPanel,
  scan: scanPanel,
  punishment: punishmentPanel,
  exemptions: exemptionsPanel,
  'scan-settings': scanSettingsPanel,
  owners: ownersPanel
};

const HANDLERS = { ...ownerHandlers, ...protectionHandlers, ...exemptionHandlers, ...reviewHandlers };

export class ComponentRouter {
  /** services: { settings, owners, interface, icons, logs, logSetup, protection, references } */
  constructor(services) {
    this.services = services;
  }

  /** Builds a panel from the current state. */
  render(name, { guild, user }) {
    const { settings, owners, icons, logSetup, protection } = this.services;
    return PANELS[name](icons, {
      guild,
      userId: user.id,
      settings: settings.get(guild.id),
      exemptions: settings.exemptions(guild.id),
      ownerIds: owners.list(),
      logsReady: logSetup.isComplete(guild),
      operational: protection.isOperational
    });
  }

  async handle(interaction) {
    if (!interaction.isMessageComponent() && !interaction.isModalSubmit()) return;
    const { icons, owners } = this.services;
    const [scope, action] = interaction.customId.split(':');
    const handler = HANDLERS[`${scope}:${action}`] ?? HANDLERS[scope];
    if (!handler) return;
    const tell = (icon, content) => {
      const message = notice(icons, icon, content);
      return interaction.replied || interaction.deferred ? interaction.followUp(message) : interaction.reply(message);
    };
    try {
      const refusal = this.#refuse(interaction, handler, owners);
      if (refusal) {
        await tell('warning', refusal);
        return;
      }
      await handler.run({
        interaction,
        action,
        guild: interaction.guild,
        services: this.services,
        tell,
        render: name => this.render(name, interaction),
        show: name => {
          const message = this.render(name, interaction);
          return interaction.deferred || interaction.replied ? interaction.editReply(message) : interaction.update(message);
        }
      });
    } catch (error) {
      logger.error('Interaction failed', { customId: interaction.customId, guildId: interaction.guildId, error });
      await tell('error', messages.replies.failed).catch(() => {});
    }
  }

  /** Returns the text of the refusal, or null when the member may continue. */
  #refuse(interaction, { mainOwnerOnly = false, sharedMessage = false }, owners) {
    const { user, guild, message } = interaction;
    if (!guild || !owners.isOwner(user.id) || (mainOwnerOnly && !owners.isMainOwner(user.id))) return messages.replies.denied;
    if (sharedMessage) return null;
    return message && this.services.interface.panelOwner(message.id, guild.id) === user.id ? null : messages.replies.notYourPanel;
  }
}
