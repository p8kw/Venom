// Starts the isolated image engine, or reports clearly why no picture will be decoded.

import { ImageIntelligence } from '../engine/canvas.js';
import { isCalibrated } from '../engine/classifier.js';
import { createAntivirus } from '../security/antivirus.js';
import { SecureDownloader } from '../security/downloader.js';
import { SecurityGateway } from '../security/gateway.js';
import { requireModels } from '../security/models.js';
import { prepareSandbox } from '../security/sandbox.js';
import { Scanner } from '../services/scanner.js';
import { SetupError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { WorkerManager } from '../workers/workerManager.js';

/** Returns { scanner, workers, downloader, stop } or null. Without isolation nothing is decoded at all. */
export async function startEngine({ environment, cache, references }) {
  const { layers, gpu, concurrentScans } = environment;
  let workers;
  try {
    if (!isCalibrated) throw new SetupError('config/calibration.json is missing');
    await requireModels(layers);
    const sandbox = await prepareSandbox({ gpu });
    workers = new WorkerManager(sandbox, {
      image: concurrentScans > 2 ? 2 : 1,
      ocr: layers.ocr ? Math.min(2, concurrentScans) : 0,
      ai: layers.visual ? 1 : 0
    }, { gpu });
    await workers.start();
    const antivirus = environment.antivirus ? await createAntivirus({ sandbox }) : null;
    const downloader = new SecureDownloader();
    const gateway = new SecurityGateway({ downloader, antivirus });
    const engine = new ImageIntelligence({ workers, cache, references });
    logger.info('Image engine is isolated and ready', {
      sandbox: sandbox.name, processes: workers.describe().length, provider: workers.provider, antivirus: antivirus?.name ?? 'none'
    });
    return {
      workers,
      downloader,
      scanner: new Scanner({ gateway, engine, layers }),
      async stop() {
        gateway.close();
        await workers.stop();
      }
    };
  } catch (error) {
    await workers?.stop();
    logger.error('SECURITY WARNING: images cannot be decoded safely, so the image protection is switched off', { error });
    return null;
  }
}
