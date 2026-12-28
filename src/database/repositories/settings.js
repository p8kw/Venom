// Server settings, exemptions and log channels. Reads come from memory because every message needs them.

import { CATEGORY_TOGGLES, LAYER_TOGGLES, POLICY, PUNISHMENT, SCAN } from '../../../config/protection.js';
import { settingBounds } from '../../../config/defaults.js';

const isOneOf = options => value => Object.values(options).includes(value);
const isSubsetOf = options => value => Array.isArray(value) && value.every(item => options.includes(item));
const isWithin = name => value => Number.isInteger(value) && value >= settingBounds[name][0] && value <= settingBounds[name][1];

const VALIDATORS = {
  enabled: value => typeof value === 'boolean',
  policy: isOneOf(POLICY),
  scan: isOneOf(SCAN),
  punishment: isOneOf(PUNISHMENT),
  limit: isWithin('limit'),
  categories: isSubsetOf(CATEGORY_TOGGLES),
  // Without text and without the visual model there is nothing left to judge a picture by.
  layers: value => isSubsetOf(LAYER_TOGGLES)(value) && (value.includes('ocr') || value.includes('visual')),
  enforceThreshold: isWithin('enforceThreshold'),
  reviewThreshold: isWithin('reviewThreshold'),
  correlationSeconds: isWithin('correlationSeconds')
};

function validateSettings(settings) {
  for (const [name, isValid] of Object.entries(VALIDATORS)) {
    if (!isValid(settings[name])) throw new RangeError(`Invalid value for ${name}`);
  }
  if (settings.reviewThreshold >= settings.enforceThreshold) throw new RangeError('The review threshold must stay below the enforcement threshold');
  return settings;
}

export class SettingsRepository {
  #settings = new Map();
  #exemptions = new Map();
  #channels = new Map();

  constructor(database, defaults) {
    this.defaults = Object.freeze(validateSettings({ ...defaults }));
    this.selectSettings = database.prepare('SELECT settings FROM guild_settings WHERE guild_id = ?').pluck();
    this.saveSettings = database.prepare(`INSERT INTO guild_settings (guild_id, settings, updated_at) VALUES (?, ?, ?)
      ON CONFLICT (guild_id) DO UPDATE SET settings = excluded.settings, updated_at = excluded.updated_at`);
    this.selectExemptions = database.prepare('SELECT kind, target_id AS targetId FROM exemptions WHERE guild_id = ?');
    this.insertExemption = database.prepare('INSERT OR IGNORE INTO exemptions (guild_id, kind, target_id, added_by, added_at) VALUES (?, ?, ?, ?, ?)');
    this.deleteExemption = database.prepare('DELETE FROM exemptions WHERE guild_id = ? AND kind = ? AND target_id = ?');
    this.selectChannels = database.prepare('SELECT kind, channel_id AS channelId FROM log_channels WHERE guild_id = ?');
    this.saveChannel = database.prepare(`INSERT INTO log_channels (guild_id, kind, channel_id) VALUES (?, ?, ?)
      ON CONFLICT (guild_id, kind) DO UPDATE SET channel_id = excluded.channel_id`);
    this.transaction = action => database.transaction(action)();
  }

  get(guildId) {
    let settings = this.#settings.get(guildId);
    if (!settings) {
      const stored = this.selectSettings.get(guildId);
      settings = Object.freeze(validateSettings({ ...this.defaults, ...(stored ? JSON.parse(stored) : {}) }));
      this.#settings.set(guildId, settings);
    }
    return settings;
  }

  /** Validates and stores a change at once. Returns the new settings. */
  update(guildId, change) {
    const settings = Object.freeze(validateSettings({ ...this.get(guildId), ...change }));
    this.saveSettings.run(guildId, JSON.stringify(settings), Date.now());
    this.#settings.set(guildId, settings);
    return settings;
  }

  exemptions(guildId) {
    let sets = this.#exemptions.get(guildId);
    if (!sets) {
      sets = { member: new Set(), role: new Set(), channel: new Set() };
      for (const { kind, targetId } of this.selectExemptions.all(guildId)) sets[kind].add(targetId);
      this.#exemptions.set(guildId, sets);
    }
    return sets;
  }

  /** Replaces the exemptions of one kind. Returns { added, removed }. */
  replaceExemptions(guildId, kind, targetIds, addedBy) {
    const current = this.exemptions(guildId)[kind];
    const added = targetIds.filter(id => !current.has(id));
    const removed = [...current].filter(id => !targetIds.includes(id));
    this.transaction(() => {
      for (const id of added) this.insertExemption.run(guildId, kind, id, addedBy, Date.now());
      for (const id of removed) this.deleteExemption.run(guildId, kind, id);
    });
    this.#exemptions.delete(guildId);
    return { added, removed };
  }

  logChannels(guildId) {
    let channels = this.#channels.get(guildId);
    if (!channels) {
      channels = Object.fromEntries(this.selectChannels.all(guildId).map(({ kind, channelId }) => [kind, channelId]));
      this.#channels.set(guildId, channels);
    }
    return channels;
  }

  setLogChannel(guildId, kind, channelId) {
    this.saveChannel.run(guildId, kind, channelId);
    this.#channels.delete(guildId);
  }
}
