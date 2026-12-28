// Category model shared by the engine, the policy layer and the interface.

export const POLICY = Object.freeze({ STRICT: 'strict', SCAM_ONLY: 'scam' });
export const SCAN = Object.freeze({ BASIC: 'basic', ADVANCED: 'advanced', DEEP: 'deep' });
export const PUNISHMENT = Object.freeze({ DELETE: 'delete', TIMEOUT: 'timeout', KICK: 'kick', BAN: 'ban' });

// kind "scam"   : the image itself carries evidence of fraud.
// kind "policy" : the image belongs to a category the server chose to prohibit. This is not a fraud claim.
export const REASONS = Object.freeze({
  MRBEAST_SCAM: { kind: 'scam', toggle: 'scams', label: 'MrBeast Scam' },
  CRYPTO_SCAM: { kind: 'scam', toggle: 'scams', label: 'Crypto Scam' },
  FAKE_GIVEAWAY: { kind: 'scam', toggle: 'scams', label: 'Fake Giveaway' },
  FAKE_WITHDRAWAL: { kind: 'scam', toggle: 'scams', label: 'Fake Withdrawal' },
  FAKE_TRANSACTION: { kind: 'scam', toggle: 'scams', label: 'Fake Transaction' },
  INVESTMENT_SCAM: { kind: 'scam', toggle: 'scams', label: 'Investment Scam' },
  SUSPICIOUS_QR: { kind: 'scam', toggle: 'scams', label: 'Suspicious QR' },
  MULTI_IMAGE_SCAM: { kind: 'scam', toggle: 'scams', label: 'Multi Image Scam' },
  MRBEAST_CONTENT: { kind: 'policy', toggle: 'mrbeast', label: 'MrBeast Content' },
  TRADING_PROMOTION: { kind: 'policy', toggle: 'promotions', label: 'Trading Promotion' },
  CRYPTO_PROMOTION: { kind: 'policy', toggle: 'promotions', label: 'Crypto Promotion' },
  FINANCIAL_SCREENSHOT: { kind: 'policy', toggle: 'transactions', label: 'Financial Screenshot' },
  TRADING_CONTENT: { kind: 'policy', toggle: 'trading', label: 'Trading Content' }
});

// Switches shown in the scan settings panel. "scams" is what the bot exists for and is always on.
export const CATEGORY_TOGGLES = Object.freeze(['mrbeast', 'trading', 'promotions', 'transactions']);
export const LAYER_TOGGLES = Object.freeze(['ocr', 'visual', 'qr', 'multiImage']);
