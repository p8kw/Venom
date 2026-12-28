// Turns a log entry into one short line for a person in front of the terminal.

import { styleText } from 'node:util';
import { REASONS } from '../../config/protection.js';

const COLORS = { DEBUG: 'gray', INFO: 'cyan', CLEAN: 'green', REVIEW: 'yellow', BLOCK: 'red', PUNISH: 'red', WARN: 'yellow', ERROR: 'red' };
const LABELS = { guildId: 'Server iD', channelId: 'Channel iD', userId: 'User iD', customId: 'Button', timeToReset: 'wait ms' };
const PUNISHMENTS = { ban: 'member banned', kick: 'member kicked', timeout: 'member timed out' };

const seconds = value => `${(value / 1_000).toFixed(value < 100 ? 2 : 1)} s`;
const describeValue = value => (typeof value === 'boolean' ? (value ? 'yes' : 'no') : Array.isArray(value) ? value.join(' ') : String(value));

/** Log lines that are read most often get their own wording. Each returns [tag, text, details]. */
const VIEWS = {
  'Picture examined'({ category, confidence, violation, review, cached, degraded, timings }) {
    const { download = 0, validation = 0, analysis = 0 } = timings;
    const text = category ? `${REASONS[category].label} ${Math.round(confidence * 100)}/100` : 'Nothing found';
    const details = [seconds(download + validation + analysis), cached ? 'known picture' : `download ${seconds(download)}, scan ${seconds(analysis)}`];
    return [violation ? 'BLOCK' : review ? 'REVIEW' : 'CLEAN', text, [...details, ...(degraded ? ['not read completely'] : [])]];
  },
  'Violation handled'({ category, deleted, punishment, punished, timings }) {
    const actions = [deleted ? 'picture deleted' : 'picture NOT deleted'];
    if (punishment) actions.push(punished ? PUNISHMENTS[punishment] : `${punishment} NOT possible`);
    return ['PUNISH', `${REASONS[category].label}, ${actions.join(', ')}`, [`${seconds(timings.sinceMessage)} after the message`]];
  }
};

/** entry: { time, level, message, error, ...details } */
export function renderLine({ time, level, message, error, ...details }, stream) {
  const [tag, text, notes] = VIEWS[message]?.(details) ?? [level.toUpperCase(), message, [
    ...Object.entries(details).filter(([, value]) => value !== undefined && value !== null)
      .map(([name, value]) => `${LABELS[name] ?? name} ${describeValue(value)}`),
    ...(error ? [[error.code, error.message].filter(Boolean).join(': ')] : [])
  ]];
  const style = (format, content) => styleText(format, content, { stream });
  const clock = new Date(time).toTimeString().slice(0, 8);
  const line = `${style('gray', clock)}  ${style(['bold', COLORS[tag]], tag.padEnd(6))}  ${text}${notes.length ? style('gray', `  |  ${notes.join('  |  ')}`) : ''}`;
  return error?.stack ? `${line}\n${style('gray', error.stack)}` : line;
}
