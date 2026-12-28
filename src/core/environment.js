// Reads and validates the configuration. Problems name the setting, never its value.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { environmentDefaults, guildDefaults, settingBounds } from '../../config/defaults.js';
import { POLICY, PUNISHMENT } from '../../config/protection.js';
import { projectRoot } from '../security/sandbox/runtime.js';
import { SetupError } from '../utils/errors.js';

const SNOWFLAKE = /^\d{17,20}$/;
const MAXIMUM_TIMEOUT_MINUTES = 28 * 24 * 60;

/** Parses raw variables. Exported separately so that it can be tested without touching the process. */
export function parseEnvironment(variables) {
  const problems = [];
  const read = name => (variables[name] ?? '').trim() || environmentDefaults[name] || '';
  const check = (name, valid, expected) => {
    if (!valid) problems.push(`${name} ${expected}`);
  };
  const flag = name => {
    const value = read(name).toLowerCase();
    check(name, value === 'true' || value === 'false', 'must be true or false');
    return value === 'true';
  };
  const integer = (name, minimum, maximum) => {
    const value = Number(read(name));
    check(name, Number.isInteger(value) && value >= minimum && value <= maximum, `must be a whole number from ${minimum} to ${maximum}`);
    return value;
  };
  const choice = (name, options) => {
    const value = read(name).toLowerCase();
    check(name, options.includes(value), `must be one of: ${options.join(', ')}`);
    return value;
  };

  const token = read('DISCORD_TOKEN');
  const clientId = read('CLIENT_ID');
  const mainOwnerId = read('MAIN_OWNER_ID');
  const prefix = read('PREFIX');
  check('DISCORD_TOKEN', /^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(token), 'is missing or has the wrong form');
  check('CLIENT_ID', SNOWFLAKE.test(clientId), 'must be the numeric application ID');
  check('MAIN_OWNER_ID', SNOWFLAKE.test(mainOwnerId), 'must be a numeric Discord user ID');
  check('PREFIX', prefix.length <= 5 && !/\s/.test(prefix), 'must have 1 to 5 characters without spaces');
  // These two exist to state a promise. There is no code that could do otherwise.
  check('LOCAL_ANALYSIS', flag('LOCAL_ANALYSIS'), 'must stay true, images are only ever analysed on this computer');
  check('SAVE_ORIGINAL_IMAGES', !flag('SAVE_ORIGINAL_IMAGES'), 'must stay false, member images are never stored');

  const environment = {
    token,
    clientId,
    mainOwnerId,
    prefix,
    databasePath: path.resolve(projectRoot, read('DATABASE_PATH')),
    logLevel: choice('LOG_LEVEL', ['debug', 'info', 'warn', 'error']),
    layers: {
      ocr: flag('ENABLE_OCR'),
      visual: flag('ENABLE_VISUAL_AI'),
      qr: flag('ENABLE_QR_DETECTION'),
      multiImage: flag('ENABLE_MULTI_IMAGE_ANALYSIS')
    },
    antivirus: flag('ENABLE_ANTIVIRUS'),
    gpu: flag('ENABLE_GPU'),
    concurrentScans: integer('MAX_CONCURRENT_SCANS', 1, 8),
    timeoutMinutes: integer('TIMEOUT_MINUTES', 1, MAXIMUM_TIMEOUT_MINUTES),
    defaults: {
      ...guildDefaults,
      policy: choice('DEFAULT_POLICY', Object.values(POLICY)),
      punishment: choice('DEFAULT_PUNISHMENT', Object.values(PUNISHMENT)),
      limit: integer('DEFAULT_LIMIT', ...settingBounds.limit)
    }
  };
  check('ENABLE_OCR', environment.layers.ocr || environment.layers.visual, 'and ENABLE_VISUAL_AI cannot both be false');
  if (problems.length) throw new SetupError(`Check the .env file:\n${problems.map(problem => `  - ${problem}`).join('\n')}`);
  return Object.freeze(environment);
}

export function loadEnvironment() {
  const file = path.join(projectRoot, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const environment = parseEnvironment(process.env);
  // Child processes and error reports have no business with the token.
  delete process.env.DISCORD_TOKEN;
  return environment;
}
