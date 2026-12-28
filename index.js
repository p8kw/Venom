import { start } from './src/core/bootstrap.js';
import { loadEnvironment } from './src/core/environment.js';
import { SetupError } from './src/utils/errors.js';
import { logger } from './src/utils/logger.js';

try {
  const { stop } = await start(loadEnvironment());
  const shutdown = async () => {
    await stop();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  process.on('unhandledRejection', error => logger.error('Unhandled rejection', { error }));
} catch (error) {
  if (error instanceof SetupError) console.error(error.message);
  else logger.error('The bot could not start', { error });
  process.exitCode = 1;
}
