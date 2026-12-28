// Fuses text, visual, layout and QR evidence into independent category probabilities.

import { existsSync, readFileSync } from 'node:fs';
import { settingBounds } from '../../config/defaults.js';
import { evaluateModel, measureSupport } from './confidence.js';

const relations = (...names) => names.map(name => `relation.${name}`);
const visual = (...names) => names.map(name => `visual.${name}`);
const layout = (...names) => names.map(name => `layout.${name}`);

const BENIGN = ['context.benign', ...visual('receipt', 'code', 'gaming', 'scenery', 'chat')];

/** Which evidence may speak for or against a category. The strength is learned by the calibration. look: the learned look of it. */
export const TARGETS = Object.freeze({
  mrbeast: {
    support: [...relations('creatorFocus', 'creatorOffer'), 'concept.mrbeast', ...visual('mrbeast'), ...layout('socialPost')],
    against: visual('scenery', 'code', 'document', 'ordinaryChart')
  },
  trading: {
    support: [...relations('marketScreen', 'marketTopic'), 'concept.trading', 'concept.crypto', 'look.trading', ...layout('candles', 'tradingDashboard', 'priceAxis'), ...visual('tradingDashboard', 'investmentPromo')],
    look: 'look.trading',
    against: ['context.benign', ...visual('receipt', 'code', 'gaming', 'scenery', 'people')]
  },
  promotion: {
    support: [
      ...relations('codeForReward', 'registerForReward', 'guaranteedProfit', 'casinoOffer', 'marketOffer', 'celebrityMarket', 'celebrityGiveaway', 'codeScan'),
      'concept.trading', ...visual('cryptoPromo', 'investmentPromo', 'celebrityGiveaway'), ...layout('advertisement')
    ],
    against: BENIGN
  },
  transaction: {
    support: [
      ...relations('withdrawalScreen', 'blockedWithdrawal', 'transactionScreen', 'walletScreen'), 'concept.balance', 'concept.transaction', 'concept.withdrawal',
      ...visual('withdrawal', 'wallet', 'payment'), ...layout('confirmation')
    ],
    against: BENIGN
  },
  giveaway: {
    support: [...relations('celebrityGiveaway', 'prizeNotice', 'registerForReward', 'codeForReward', 'codeScan'), 'concept.giveaway', ...visual('celebrityGiveaway', 'cryptoPromo')],
    against: BENIGN
  },
  scam: {
    support: [
      ...relations(
        'celebrityGiveaway', 'celebrityMarket', 'celebrityLure', 'codeForReward', 'registerForReward', 'guaranteedProfit', 'casinoOffer',
        'prizeNotice', 'blockedWithdrawal', 'transactionLure', 'codeScan'
      ),
      'concept.campaign', 'concept.casino', 'concept.promoCode', 'context.website', 'qr.finance', 'look.campaign', ...visual('celebrityGiveaway', 'cryptoPromo', 'investmentPromo', 'withdrawal')
    ],
    look: 'look.campaign',
    against: [...BENIGN, ...visual('people', 'document')]
  }
});

const calibrationFile = new URL('../../config/calibration.json', import.meta.url);
const calibration = existsSync(calibrationFile) ? JSON.parse(readFileSync(calibrationFile, 'utf8')) : null;

export const calibrationVersion = calibration?.version ?? 'uncalibrated';

/** semantics: output of relateConcepts, groups: visual group probabilities, looks: learned looks, layouts: detectLayouts, pixels: pixel layout. */
export function buildFeatures({ semantics, groups, looks, layouts, pixels }) {
  const features = { 'context.benign': semantics.benign, 'context.website': semantics.website, 'context.money': semantics.money, 'qr.finance': semantics.qr };
  for (const [name, value] of Object.entries(semantics.concepts)) features[`concept.${name}`] = value;
  for (const [name, value] of Object.entries(semantics.relations)) features[`relation.${name}`] = value;
  for (const [name, value] of Object.entries(groups)) features[`visual.${name}`] = value;
  for (const [name, value] of Object.entries(looks)) features[`look.${name}`] = value;
  for (const [name, value] of Object.entries(layouts)) features[`layout.${name}`] = value;
  features['layout.candles'] = pixels.candles;
  return features;
}

export const isCalibrated = calibration !== null;

// A look this clear did not occur on any harmless picture of the calibration. It is worth the attention
// of a person, also when nothing can be read, but always stays below every threshold for a punishment.
const CLEAR_LOOK = 0.9;
const REVIEW_CONFIDENCE = settingBounds.enforceThreshold[0] / 100 - 0.01;

/** Without a calibration every probability is 0. The bot refuses to start in that state. */
export function classify(features) {
  return Object.fromEntries(Object.entries(TARGETS).map(([target, { support, look }]) => {
    const { count, evidence } = measureSupport(support, features);
    const probability = calibration ? evaluateModel(calibration.targets[target], features) : 0;
    const confidence = features[look] >= CLEAR_LOOK ? Math.max(probability, REVIEW_CONFIDENCE) : probability;
    // A warning about a scam repeats its words. It may still break a rule of the server, but only a person can call it fraud.
    const warning = target === 'scam' && features['concept.awareness'] > 0;
    return [target, { confidence, support: warning ? Math.min(count, 1) : count, evidence }];
  }));
}

const PRESENT = 0.5;

function nameScam(targets, features) {
  const value = name => features[name] ?? 0;
  if (value('concept.mrbeast') > 0 || targets.mrbeast.confidence >= 0.8) return 'MRBEAST_SCAM';
  if (value('qr.finance') > 0) return 'SUSPICIOUS_QR';
  if (value('relation.guaranteedProfit') > 0) return 'INVESTMENT_SCAM';
  if (value('relation.blockedWithdrawal') > 0) return 'FAKE_WITHDRAWAL';
  if (value('concept.giveaway') > 0 || value('concept.celebrity') > 0) return 'FAKE_GIVEAWAY';
  if (value('concept.casino') > 0 || value('concept.crypto') > 0) return 'CRYPTO_SCAM';
  if (value('relation.withdrawalScreen') > 0) return 'FAKE_WITHDRAWAL';
  if (targets.transaction.confidence >= PRESENT) return 'FAKE_TRANSACTION';
  return targets.giveaway.confidence >= PRESENT ? 'FAKE_GIVEAWAY' : 'CRYPTO_SCAM';
}

/** Translates probabilities into reason codes. Whether a code matters is decided by the server policy. */
export function explain(targets, features) {
  const from = (reason, target) => ({ reason, ...targets[target] });
  const promotion = (features['concept.trading'] ?? 0) >= Math.max(features['concept.crypto'] ?? 0, features['concept.casino'] ?? 0)
    ? 'TRADING_PROMOTION' : 'CRYPTO_PROMOTION';
  return [
    from(nameScam(targets, features), 'scam'),
    from('MRBEAST_CONTENT', 'mrbeast'),
    from(promotion, 'promotion'),
    from('FINANCIAL_SCREENSHOT', 'transaction'),
    from('TRADING_CONTENT', 'trading')
  ].sort((a, b) => b.confidence - a.confidence);
}
