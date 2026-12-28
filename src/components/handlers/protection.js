import { settingBounds } from '../../../config/defaults.js';
import { LAYER_TOGGLES } from '../../../config/protection.js';
import { SETUP_PERMISSIONS } from '../../services/logSetup.js';
import { messages } from '../../utils/messages.js';
import { parseInteger } from '../../utils/input.js';
import { describeSettingChange } from '../logs/settingNames.js';
import { limitModal, thresholdsModal } from '../modals/modals.js';

const { replies } = messages;

/** Stores a change, writes it to the settings log and answers with the refreshed panel. */
async function change(context, values, panel, reply) {
  const { guild, interaction, services: { settings, logs }, show, tell } = context;
  const before = settings.get(guild.id);
  const changed = Object.keys(values).filter(key => String(before[key]) !== String(values[key]));
  if (changed.length) {
    const after = settings.update(guild.id, values);
    for (const key of changed) {
      const [type, old, current] = describeSettingChange(key, before[key], after[key]);
      logs.send(guild, 'settingsUpdated', [
        ['User', `<@${interaction.user.id}>`], ['iD', interaction.user.id], ['Type', type], ['Old', old], ['New', current]
      ]);
    }
  }
  await show(panel);
  await tell('success', changed.length ? reply : replies.unchanged);
}

/** Reads the numbers of a modal. Returns null after answering when one of them is not allowed. */
async function readNumbers({ interaction, tell }, names) {
  const values = {};
  for (const name of names) {
    const [minimum, maximum] = settingBounds[name];
    const value = parseInteger(interaction.fields.getTextInputValue(name));
    if (value === null || value < minimum || value > maximum) {
      await tell('warning', replies.invalidLimit(minimum, maximum));
      return null;
    }
    values[name] = value;
  }
  return values;
}

const inOrder = (known, chosen) => known.filter(item => chosen.includes(item));

export const protectionHandlers = {
  open: { run: ({ interaction, show }) => show(interaction.customId.slice('open:'.length)) },

  'power:on': { run: context => change(context, { enabled: true }, 'protection', replies.turnedOn) },
  'power:off': { run: context => change(context, { enabled: false }, 'protection', replies.turnedOff) },

  'limit:ask': { run: ({ interaction, guild, services }) => interaction.showModal(limitModal(services.settings.get(guild.id))) },
  'limit:set': {
    async run(context) {
      const values = await readNumbers(context, ['limit']);
      if (values) await change(context, values, 'protection', replies.limitChanged);
    }
  },

  'scan:choose': { run: context => change(context, { scan: context.interaction.values[0] }, 'protection', replies.saved) },
  'punishment:choose': { run: context => change(context, { punishment: context.interaction.values[0] }, 'protection', replies.saved) },
  'policy:choose': { run: context => change(context, { policy: context.interaction.values[0] }, 'scan-settings', replies.saved) },

  'categories:choose': {
    run: context => change(context, { categories: inOrder(context.services.settings.defaults.categories, context.interaction.values) }, 'scan-settings', replies.saved)
  },
  'layers:choose': {
    async run(context) {
      const layers = inOrder(LAYER_TOGGLES, context.interaction.values);
      if (layers.includes('ocr') || layers.includes('visual')) return change(context, { layers }, 'scan-settings', replies.saved);
      await context.show('scan-settings');
      return context.tell('warning', replies.needLayer);
    }
  },

  'thresholds:ask': { run: ({ interaction, guild, services }) => interaction.showModal(thresholdsModal(services.settings.get(guild.id))) },
  'thresholds:set': {
    async run(context) {
      const values = await readNumbers(context, ['enforceThreshold', 'reviewThreshold', 'correlationSeconds']);
      if (!values) return;
      if (values.reviewThreshold >= values.enforceThreshold) await context.tell('warning', replies.invalidOrder);
      else await change(context, values, 'scan-settings', replies.saved);
    }
  },

  'logs:setup': {
    async run({ interaction, guild, services: { logSetup, coverage }, show, tell }) {
      const me = guild.members.me ?? await guild.members.fetchMe();
      if (!me.permissions.has(SETUP_PERMISSIONS)) {
        await tell('warning', replies.needPermissions);
        return;
      }
      await interaction.deferUpdate();
      const { created, repaired } = await logSetup.setup(guild);
      await show('protection');
      await tell('success', created || repaired ? replies.logsCreated : replies.logsExist);
      coverage.report(guild);
    }
  }
};
