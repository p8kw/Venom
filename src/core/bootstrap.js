// Builds all services, connects them and starts the bot. The order matters: nothing untrusted is
// accepted before the isolated engine proved its confinement.

import { cache as cacheLimits, retention } from '../../config/performance.js';
import { openDatabase } from '../database/connection.js';
import { FingerprintRepository } from '../database/repositories/fingerprints.js';
import { InterfaceRepository } from '../database/repositories/interface.js';
import { OwnerRepository } from '../database/repositories/owners.js';
import { SettingsRepository } from '../database/repositories/settings.js';
import { ViolationRepository } from '../database/repositories/violations.js';
import { ComponentRouter } from '../components/router.js';
import { ImageCorrelator } from '../engine/correlation/multiImage.js';
import { MODEL_VERSION } from '../engine/canvas.js';
import { registerEvents } from '../events/index.js';
import { BoundedCache } from '../services/cache.js';
import { DiscordConnections } from '../services/connections.js';
import { CoverageService } from '../services/coverage.js';
import { IconService } from '../services/icons.js';
import { LoadMonitor } from '../services/loadMonitor.js';
import { LoggingService } from '../services/logging.js';
import { LogSetupService } from '../services/logSetup.js';
import { OwnerService } from '../services/owners.js';
import { ProtectionService } from '../services/protection.js';
import { PunishmentService } from '../services/punishment.js';
import { ReferenceService } from '../services/references.js';
import { ScanQueue } from '../services/scanQueue.js';
import { projectRoot } from '../security/sandbox/runtime.js';
import { logger, setLogLevel } from '../utils/logger.js';
import { createClient, explainLoginError } from './client.js';
import { startEngine } from './engine.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export async function start(environment) {
  setLogLevel(environment.logLevel);
  logger.info('Venom is starting');
  if ([projectRoot, environment.databasePath].some(location => /[\\/]OneDrive[\\/]/i.test(location))) {
    logger.warn('Move the project out of OneDrive, it copies .env and the database to the cloud');
  }

  const database = openDatabase(environment.databasePath);
  const settings = new SettingsRepository(database, environment.defaults);
  const violations = new ViolationRepository(database);
  const fingerprints = new FingerprintRepository(database);
  const interfaceRepository = new InterfaceRepository(database);
  const analyses = new BoundedCache({ maximum: cacheLimits.analyses, ttlMs: cacheLimits.analysisTtlMs });
  for (const [key, analysis] of fingerprints.recentAnalyses(MODEL_VERSION, cacheLimits.analyses / 2)) analyses.set(key, analysis);

  const owners = new OwnerService({ repository: new OwnerRepository(database), mainOwnerId: environment.mainOwnerId });
  const references = new ReferenceService({ repository: fingerprints, cache: analyses, modelVersion: MODEL_VERSION });
  const icons = new IconService(interfaceRepository);
  const logs = new LoggingService({ settings, icons });
  const queue = new ScanQueue(environment.concurrentScans);
  const loadMonitor = new LoadMonitor({ maximum: environment.concurrentScans, onChange: value => queue.setConcurrency(value) });
  const engine = await startEngine({ environment, cache: analyses, references: () => references.list() });

  const protection = new ProtectionService({
    settings, queue, fingerprints, logs, icons,
    scanner: engine?.scanner ?? null,
    correlator: new ImageCorrelator(),
    punishments: new PunishmentService({ violations, logs, timeoutMinutes: environment.timeoutMinutes }),
    multiImage: environment.layers.multiImage
  });
  const services = {
    settings, owners, interface: interfaceRepository, icons, logs, protection, references,
    logSetup: new LogSetupService({ settings, owners }),
    coverage: new CoverageService({ settings, logs })
  };
  const connections = new DiscordConnections({ downloader: engine?.downloader });
  const client = createClient({ agent: connections.agent });
  registerEvents(client, { ...services, router: new ComponentRouter(services), prefix: environment.prefix });

  const purge = () => {
    violations.purgeOlderThan(Date.now() - retention.violationDays * DAY);
    fingerprints.purgeDetectionsOlderThan(Date.now() - retention.detectionDays * DAY);
    interfaceRepository.purgePanelsOlderThan(Date.now() - retention.panelDays * DAY);
  };
  purge();
  const timers = [setInterval(purge, DAY), setInterval(() => protection.sweep(), HOUR / 4)];
  for (const timer of timers) timer.unref();
  loadMonitor.start();
  connections.start();

  let stopping = null;
  const stop = () => {
    stopping ??= (async () => {
      logger.info('Shutting down');
      for (const timer of timers) clearInterval(timer);
      loadMonitor.stop();
      client.removeAllListeners();
      await queue.close();
      await logs.flush();
      await client.destroy();
      await connections.stop();
      await engine?.stop();
      database.close();
    })();
    return stopping;
  };

  try {
    await client.login(environment.token);
  } catch (error) {
    await stop();
    throw explainLoginError(error);
  }
  return { client, stop };
}
