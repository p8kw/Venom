// The complete bot without a network and without the image engine: real database, services, events
// and interface, a scripted scanner and an in-memory Discord.

import { guildDefaults } from '../../config/defaults.js';
import { cache as cacheLimits } from '../../config/performance.js';
import { ComponentRouter } from '../../src/components/router.js';
import { openDatabase } from '../../src/database/connection.js';
import { FingerprintRepository } from '../../src/database/repositories/fingerprints.js';
import { InterfaceRepository } from '../../src/database/repositories/interface.js';
import { OwnerRepository } from '../../src/database/repositories/owners.js';
import { SettingsRepository } from '../../src/database/repositories/settings.js';
import { ViolationRepository } from '../../src/database/repositories/violations.js';
import { ImageCorrelator } from '../../src/engine/correlation/multiImage.js';
import { registerEvents } from '../../src/events/index.js';
import { BoundedCache } from '../../src/services/cache.js';
import { CoverageService } from '../../src/services/coverage.js';
import { IconService } from '../../src/services/icons.js';
import { LoggingService } from '../../src/services/logging.js';
import { LogSetupService } from '../../src/services/logSetup.js';
import { OwnerService } from '../../src/services/owners.js';
import { ProtectionService } from '../../src/services/protection.js';
import { PunishmentService } from '../../src/services/punishment.js';
import { ReferenceService } from '../../src/services/references.js';
import { ScanQueue } from '../../src/services/scanQueue.js';
import { setLogLevel } from '../../src/utils/logger.js';
import { FakeWorld, IDS } from './fakeDiscord.js';
import { SCRIPTS } from './scriptedAnalyses.js';

export async function createTestBot({ settings = {}, database = openDatabase(':memory:'), scripts = {}, operational = true, world = {}, scanDelayMs = 0 } = {}) {
  setLogLevel(process.env.TEST_LOG_LEVEL ?? 'silent');
  const discord = new FakeWorld(world);
  const settingsRepository = new SettingsRepository(database, { ...guildDefaults, ...settings });
  const fingerprints = new FingerprintRepository(database);
  const interfaceRepository = new InterfaceRepository(database);
  const cache = new BoundedCache({ maximum: cacheLimits.analyses, ttlMs: cacheLimits.analysisTtlMs });
  const icons = new IconService(interfaceRepository);
  const logs = new LoggingService({ settings: settingsRepository, icons });
  const owners = new OwnerService({ repository: new OwnerRepository(database), mainOwnerId: IDS.mainOwner });
  const scanned = [];
  const scanner = {
    async scan(source) {
      const name = /([\w-]+)\.\w+(?:$|\?)/.exec(source.url)[1];
      scanned.push(name);
      if (scanDelayMs) await new Promise(resolve => setTimeout(resolve, scanDelayMs));
      const script = { ...SCRIPTS, ...scripts }[name];
      if (!script) throw new Error(`No scripted analysis for ${name}`);
      return script(name);
    }
  };
  const protection = new ProtectionService({
    settings: settingsRepository, fingerprints, logs, icons, multiImage: true,
    queue: new ScanQueue(2),
    scanner: operational ? scanner : null,
    correlator: new ImageCorrelator(),
    punishments: new PunishmentService({ violations: new ViolationRepository(database), logs, timeoutMinutes: 60 })
  });
  const services = {
    settings: settingsRepository, owners, interface: interfaceRepository, icons, logs, protection,
    references: new ReferenceService({ repository: fingerprints, cache, modelVersion: 'test/1' }),
    logSetup: new LogSetupService({ settings: settingsRepository, owners }),
    coverage: new CoverageService({ settings: settingsRepository, logs })
  };
  const router = new ComponentRouter(services);
  registerEvents(discord.client, { ...services, router, prefix: '!' });

  const bot = {
    ...services, router, discord, database, scanned, guild: discord.guild, rest: discord.rest,
    /** Delivers a message and waits until the bot finished handling it. */
    async post(options) {
      const before = protection.handle.bind(protection);
      let handled = Promise.resolve();
      protection.handle = message => (handled = before(message));
      const message = discord.receive(options);
      await handled;
      protection.handle = before;
      await logs.flush();
      return message;
    },
    /** Sends !help and returns the raw panel message. */
    async openPanel(userId = IDS.mainOwner) {
      const start = discord.rest.requests.length;
      discord.receive({ userId, content: '!help' });
      await settle(discord.rest);
      const request = discord.rest.requests.slice(start).find(({ method, route }) => method === 'POST' && /\/messages$/.test(route));
      const panelId = database.prepare('SELECT message_id FROM panels ORDER BY rowid DESC LIMIT 1').pluck().get();
      return request && discord.rawMessage({ id: panelId, userId: IDS.application, components: request.body.components, flags: request.body.flags });
    },
    async click(options) {
      await discord.component(options);
      await settle(discord.rest);
    },
    async submit(options) {
      await discord.modal(options);
      await settle(discord.rest);
    },
    settle: () => settle(discord.rest),
    /** Text of the log messages sent to one channel. */
    logTexts(channelName) {
      const id = settingsRepository.logChannels(IDS.guild)[channelName];
      return discord.rest.find('POST', new RegExp(`/channels/${id}/messages$`)).map(({ body }) => collectText(body.components));
    }
  };
  return bot;
}

const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

/** Waits until the bot has sent no request to Discord for a moment. */
async function settle(rest) {
  let seen = -1;
  while (rest.active || rest.requests.length !== seen) {
    seen = rest.requests.length;
    await pause(20);
  }
}

export function collectText(components) {
  return components.flatMap(component => [
    ...(component.content ? [component.content] : []),
    ...(component.components ? [collectText(component.components)] : [])
  ]).join('\n');
}

/** Every component of a payload, whatever its depth. */
export function flatten(components) {
  return components.flatMap(component => [component, ...flatten(component.components ?? []), ...flatten(component.accessory ? [component.accessory] : [])]);
}
