// Reads values people type into modals.

const latinDigits = text => text.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660));

export function parseInteger(text) {
  const value = latinDigits(text).trim();
  return /^\d{1,9}$/.test(value) ? Number(value) : null;
}

/** Accepts a plain ID or a mention. */
export function parseUserId(text) {
  return /^<?@?!?(\d{17,20})>?$/.exec(latinDigits(text).trim())?.[1] ?? null;
}
