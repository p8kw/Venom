import { heading, lines, panel, separator } from '../layout.js';
import { LOG_TYPES } from './logTypes.js';

/**
 * Builds a log message. fields: [[label, value], ...], rows: optional action rows.
 * Values are only IDs, mentions, numbers and fixed labels, never text written by a member.
 */
export function buildLogMessage(icons, type, fields, rows = []) {
  const { title, icon } = LOG_TYPES[type];
  return panel(heading(icons, icon, `@${title}`), separator(), lines(fields), ...(rows.length ? [separator(), ...rows] : []));
}
