// Recognises screenshot structures from the arrangement of text lines plus the pixel evidence of
// the isolated process. Positions are relative, so scaling and cropping do not matter.

const clamp = value => Math.max(0, Math.min(1, value));

function countPairs(lines) {
  // "Label ........ value" rows: two lines on the same height, one left, one right.
  let pairs = 0;
  for (const left of lines) {
    if (left.x > 0.45) continue;
    if (lines.some(right => right.x > left.x + 0.25 && Math.abs(right.y - left.y) < Math.max(left.h, right.h) * 0.6)) pairs++;
  }
  return pairs;
}

const AXIS_LABELS = 5;

function toPrice(text) {
  const match = /^[$€£]?\s?(\d{1,3}(?:[ ,]\d{3})+|\d+)(\.\d+)?$/.exec(text.trim());
  if (!match) return null;
  const [, whole, decimals] = match;
  // Plain small integers are years, line numbers or counts.
  if (!decimals && !/[ ,]/.test(whole) && whole.length < 5) return null;
  return Number(whole.replaceAll(/[ ,]/g, '') + (decimals ?? ''));
}

/**
 * The price scale at the side of a market chart: numbers below each other that fall evenly from top
 * to bottom. Other charts start at zero, a price scale only shows a narrow range far away from it.
 */
export function findPriceAxis(lines) {
  const prices = lines.map(({ text, x, y }) => ({ x, y, value: toPrice(text) })).filter(({ value }) => value);
  let best = 0;
  for (const top of prices) {
    for (const bottom of prices) {
      const slope = (bottom.value - top.value) / (bottom.y - top.y);
      if (bottom.y - top.y < 0.1 || slope >= 0 || bottom.value < top.value * 0.5) continue;
      const tolerance = (top.value - bottom.value) * 0.02;
      const labels = prices.filter(({ x, y, value }) => Math.abs(x - top.x) < 0.05 && Math.abs(top.value + slope * (y - top.y) - value) < tolerance);
      best = Math.max(best, new Set(labels.map(({ value }) => value)).size);
    }
  }
  return best < AXIS_LABELS ? 0 : clamp(best / (AXIS_LABELS * 2) + 0.2);
}

export function detectLayouts(pixels, text) {
  const { lines, concepts } = text;
  const heights = lines.map(line => line.h).sort((a, b) => a - b);
  const median = heights[heights.length >> 1] ?? 0;
  const largest = heights.at(-1) ?? 0;
  const pairs = countPairs(lines);
  const centered = lines.length ? lines.filter(line => Math.abs(line.x - 0.5) < 0.08).length / lines.length : 0;
  const flat = clamp((pixels.background - 0.12) / 0.35);
  const numeric = lines.length ? lines.filter(line => /^[+\-$€£]?[\d.,\s%$kKmMbB:]+$/.test(line.text)).length / lines.length : 0;
  const social = concepts.social ?? 0;

  return {
    socialPost: clamp((text.handle ? 0.45 : 0) + Math.min(0.5, social * 0.17) + (flat > 0.4 ? 0.1 : 0)),
    tradingDashboard: clamp(pixels.candles * 0.7 + clamp((numeric - 0.2) / 0.4) * 0.3 + Math.min(0.3, (concepts.trading ?? 0) * 0.1)),
    priceAxis: findPriceAxis(lines),
    confirmation: clamp((pixels.badge ? 0.45 : 0) + (centered > 0.4 ? 0.2 : 0) + Math.min(0.25, pairs * 0.06) + (pixels.buttons ? 0.1 : 0) - (lines.length > 30 ? 0.3 : 0)),
    advertisement: clamp((median && largest / median > 2 ? 0.35 : 0) + (centered > 0.4 ? 0.2 : 0) + (pixels.buttons ? 0.2 : 0) + (lines.length && lines.length < 16 ? 0.15 : 0)),
    interfaceLike: flat,
    combined: pixels.panels.length > 1 ? 1 : 0
  };
}
