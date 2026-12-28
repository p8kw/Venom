// Internal logging. A terminal shows short readable lines, a file or another program receives one JSON
// object per line. The home folder, which contains the name of the user, is always replaced.

import { homedir } from 'node:os';
import { renderLine } from './consoleView.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
let threshold = LEVELS.info;

export function setLogLevel(level) {
  threshold = LEVELS[level] ?? LEVELS.info;
}

const homes = [JSON.stringify(homedir()).slice(1, -1), homedir()];

function write(level, message, details = {}) {
  if (LEVELS[level] < threshold) return;
  const { error, ...rest } = details;
  const entry = { time: new Date().toISOString(), level, message, ...rest };
  if (error) entry.error = { name: error.name, code: error.code, message: error.message, stack: threshold <= LEVELS.debug ? error.stack : undefined };
  const stream = LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout;
  const line = stream.isTTY ? renderLine(entry, stream) : JSON.stringify(entry);
  stream.write(`${homes.reduce((content, home) => content.replaceAll(home, '~'), line)}\n`);
}

export const logger = Object.freeze({
  debug: (message, details) => write('debug', message, details),
  info: (message, details) => write('info', message, details),
  warn: (message, details) => write('warn', message, details),
  error: (message, details) => write('error', message, details)
});
