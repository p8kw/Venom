// Finds candlestick charts by their shape, so hollow, black and white and single coloured candles
// count as well: many narrow upright marks, one per column, that wander up and down the picture.

import { forEachComponent } from './components.js';

const MINIMUM_MARKS = 14;
// The strong contrast separates candles that touch each other in a reduced picture.
const CONTRASTS = [70, 130];

const quantile = (sorted, share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
const ascending = values => values.sort((a, b) => a - b);
const ramp = (value, from, to) => Math.max(0, Math.min(1, (value - from) / (to - from)));

/** Difference of every pixel from the most frequent colour, and how common that colour is. */
function measureContrast(rgb) {
  const counts = new Uint32Array(4096);
  for (let from = 0; from < rgb.length; from += 3) counts[((rgb[from] >> 4) << 8) | ((rgb[from + 1] >> 4) << 4) | (rgb[from + 2] >> 4)]++;
  let dominant = 0;
  for (let bin = 1; bin < counts.length; bin++) if (counts[bin] > counts[dominant]) dominant = bin;
  const r = (dominant >> 8) * 16 + 8, g = ((dominant >> 4) & 15) * 16 + 8, b = (dominant & 15) * 16 + 8;
  const contrast = new Uint8Array(rgb.length / 3);
  for (let index = 0, from = 0; index < contrast.length; index++, from += 3) {
    contrast[index] = Math.max(Math.abs(rgb[from] - r), Math.abs(rgb[from + 1] - g), Math.abs(rgb[from + 2] - b));
  }
  return { contrast, share: (counts[dominant] * 3) / rgb.length };
}

function findMarks(ink, width, height) {
  const marks = [];
  forEachComponent(ink, width, height, ({ area, left, top, right, bottom }) => {
    const w = right - left + 1;
    const h = bottom - top + 1;
    if (w > Math.max(4, width * 0.035) || h < 5 || h < w * 1.1 || h > height * 0.6 || area < 5) return;
    marks.push({ x: (left + right) / 2, y: (top + bottom) / 2, h, top, bottom });
  });
  return marks.sort((a, b) => a.x - b.x);
}

/** Letters and digits stand in rows: neighbours of the same height on the same line. */
function withoutText(marks) {
  return marks.filter(mark => {
    let neighbours = 0;
    for (const other of marks) {
      if (Math.abs(other.x - mark.x) <= mark.h * 5 && Math.abs(other.bottom - mark.bottom) <= 1 && Math.abs(other.top - mark.top) <= 1) neighbours++;
    }
    return neighbours < 4;
  });
}

/** Bars of ordinary charts start or end on one common line. Candles do not. */
function shareOnCommonLine(marks) {
  const lines = new Map();
  for (const { top, bottom } of marks) {
    for (const line of new Set([top, bottom].flatMap(y => [y - 1, y, y + 1]))) lines.set(line, (lines.get(line) ?? 0) + 1);
  }
  return Math.max(...lines.values()) / marks.length;
}

function scoreMarks(marks, width, height) {
  if (marks.length < MINIMUM_MARKS) return 0;
  const columnWidth = Math.max(3, width * 0.008);
  const single = new Set(marks.map(({ x }) => Math.round(x / columnWidth))).size / marks.length;
  const xs = marks.map(({ x }) => x);
  const spread = (quantile(xs, 0.95) - quantile(xs, 0.05)) / width;
  const heights = ascending(marks.map(({ h }) => h));
  const variation = quantile(heights, 0.9) / quantile(heights, 0.1);
  const centers = ascending(marks.map(({ y }) => y));
  const travel = (quantile(centers, 0.9) - quantile(centers, 0.1)) / height;
  const margin = height * 0.05;
  const connected = marks.slice(1).filter((mark, index) =>
    mark.top <= marks[index].bottom + margin && mark.bottom >= marks[index].top - margin).length / (marks.length - 1);

  return ramp(marks.length, MINIMUM_MARKS / 2, 30) * ramp(single, 0.45, 0.75) * ramp(spread, 0.15, 0.4) * ramp(variation, 1.3, 2.2) *
    ramp(travel, 0.08, 0.2) * ramp(connected, 0.55, 0.8) * (1 - ramp(shareOnCommonLine(marks), 0.25, 0.5));
}

/** Returns 0 to 1. */
export function scoreCandlesticks({ rgb, width, height }) {
  const { contrast, share } = measureContrast(rgb);
  if (share < 0.2) return 0;
  return Math.max(...CONTRASTS.map(minimum =>
    scoreMarks(withoutText(findMarks(contrast.map(value => Number(value > minimum)), width, height)), width, height)));
}
