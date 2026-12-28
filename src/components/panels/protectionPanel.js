import { ButtonStyle } from 'discord.js';
import { messages } from '../../utils/messages.js';
import { backButton, button, heading, lines, panel, row, select, separator } from '../layout.js';

const SCAN_ICONS = { basic: 'image', advanced: 'image-scan', deep: 'artificial-intelligence' };
const PUNISHMENT_ICONS = { delete: 'image-delete', timeout: 'timeout', kick: 'kick', ban: 'ban' };

export function protectionPanel(icons, { settings, logsReady, operational }) {
  const { protection: labels, buttons, scans, punishments } = messages;
  const state = !settings.enabled ? labels.off : operational ? labels.on : labels.broken;
  return panel(
    heading(icons, 'shield', labels.title),
    separator(),
    lines([
      [labels.state, state],
      [labels.scan, scans[settings.scan]],
      [labels.limit, settings.limit],
      [labels.punishment, punishments[settings.punishment]],
      [labels.logs, logsReady ? labels.logsReady : labels.logsMissing]
    ]),
    separator(),
    row(
      button(icons, 'limit:ask', buttons.limit, 'limit'),
      button(icons, 'open:scan', buttons.scan, 'protection-type'),
      button(icons, 'logs:setup', buttons.logs, 'setup'),
      button(icons, 'open:punishment', buttons.punishment, 'punishment')
    ),
    row(
      button(icons, 'open:exemptions', buttons.exemptions, 'exclusions'),
      button(icons, 'open:scan-settings', buttons.scanSettings, 'settings'),
      settings.enabled
        ? button(icons, 'power:off', buttons.turnOff, 'power', ButtonStyle.Danger)
        : button(icons, 'power:on', buttons.turnOn, 'shield-check', ButtonStyle.Success),
      backButton(icons, 'help')
    )
  );
}

export function scanPanel(icons, { settings }) {
  const { scans, scanHints, questions, buttons } = messages;
  return panel(
    heading(icons, 'protection-type', buttons.scan),
    separator(),
    row(select(icons, {
      id: 'scan:choose',
      placeholder: questions.scan,
      options: Object.entries(scans).map(([value, label]) =>
        ({ value, label, icon: SCAN_ICONS[value], description: scanHints[value], selected: settings.scan === value }))
    })),
    separator(),
    row(backButton(icons, 'protection'))
  );
}

export function punishmentPanel(icons, { settings }) {
  const { punishments, questions, buttons } = messages;
  return panel(
    heading(icons, 'punishment', buttons.punishment),
    separator(),
    row(select(icons, {
      id: 'punishment:choose',
      placeholder: questions.punishment,
      options: Object.entries(punishments).map(([value, label]) =>
        ({ value, label, icon: PUNISHMENT_ICONS[value], selected: settings.punishment === value }))
    })),
    separator(),
    row(backButton(icons, 'protection'))
  );
}
