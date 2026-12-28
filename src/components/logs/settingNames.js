// English names used by "@Settings Updated".

import { POLICY, PUNISHMENT, SCAN } from '../../../config/protection.js';

const PUNISHMENTS = { [PUNISHMENT.DELETE]: 'Delete Only', [PUNISHMENT.TIMEOUT]: 'Timeout', [PUNISHMENT.KICK]: 'Kick', [PUNISHMENT.BAN]: 'Ban' };
const SCANS = { [SCAN.BASIC]: 'Basic', [SCAN.ADVANCED]: 'Advanced', [SCAN.DEEP]: 'Deep' };
const POLICIES = { [POLICY.STRICT]: 'Strict', [POLICY.SCAM_ONLY]: 'Scam Only' };
const CATEGORIES = { mrbeast: 'MrBeast Images', trading: 'Trading Images', promotions: 'Promotions', transactions: 'Transactions' };
const LAYERS = { ocr: 'OCR', visual: 'Visual Matching', qr: 'QR', multiImage: 'Multi Image' };

const list = names => value => value.map(item => names[item]).join(', ') || 'None';
const percent = value => `${value}%`;

const SETTINGS = {
  enabled: ['Protection', value => (value ? 'On' : 'Off')],
  scan: ['Protection Type', value => SCANS[value]],
  limit: ['Protection Limit', String],
  punishment: ['Punishment', value => PUNISHMENTS[value]],
  policy: ['Policy', value => POLICIES[value]],
  categories: ['Prohibited Categories', list(CATEGORIES)],
  layers: ['Scan Layers', list(LAYERS)],
  enforceThreshold: ['Punishment Threshold', percent],
  reviewThreshold: ['Review Threshold', percent],
  correlationSeconds: ['Correlation Time', value => `${value} Seconds`]
};

/** Returns [name, old value, new value] for the log. */
export function describeSettingChange(key, before, after) {
  const [name, format] = SETTINGS[key];
  return [name, format(before), format(after)];
}
