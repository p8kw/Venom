// Local QR decoding. The content is returned as text and is never opened.

import jsQR from 'jsqr';
import { adaptiveThreshold } from './normalizer.js';

const MAXIMUM_CONTENT = 512;
const FINDER = [1, 1, 3, 1, 1];
const DARK = 0;

const isFinder = runs => {
  const unit = (runs[0] + runs[1] + runs[2] + runs[3] + runs[4]) / 7;
  return unit >= 1 && FINDER.every((expected, index) => Math.abs(runs[index] - expected * unit) <= Math.max(0.9, expected * unit * 0.45));
};

/** Measures dark, light, dark, light, dark through a point along one direction, or returns null. */
function measureThrough(binary, width, height, x, y, dx, dy) {
  const at = step => {
    const px = x + dx * step;
    const py = y + dy * step;
    return px < 0 || py < 0 || px >= width || py >= height ? -1 : binary[py * width + px];
  };
  if (at(0) !== DARK) return null;
  const walk = direction => {
    const runs = [];
    let step = direction;
    for (const color of [DARK, 255, DARK]) {
      let count = 0;
      while (at(step) === color) {
        count++;
        step += direction;
      }
      runs.push(count);
    }
    return runs;
  };
  const back = walk(-1);
  const ahead = walk(1);
  const runs = [back[2], back[1], back[0] + 1 + ahead[0], ahead[1], ahead[2]];
  return isFinder(runs) ? runs.reduce((sum, run) => sum + run, 0) / 7 : null;
}

function findPatterns(binary, width, height) {
  const patterns = [];
  for (let y = 2; y < height; y += 2) {
    const runs = [0, 0, 0, 0, 0];
    let color = 255;
    let count = 0;
    for (let x = 0; x < width; x++) {
      const value = binary[y * width + x];
      if (value === color) {
        count++;
        continue;
      }
      runs.shift();
      runs.push(count);
      count = 1;
      color = value;
      if (value === DARK || !runs[0] || !isFinder(runs)) continue;
      const center = Math.round(x - runs[4] - runs[3] - runs[2] / 2);
      const unit = measureThrough(binary, width, height, center, y, 0, 1);
      if (unit === null) continue;
      const known = patterns.find(item => Math.abs(item.x - center) < unit * 3 && Math.abs(item.y - y) < unit * 3);
      if (known) known.hits++;
      else patterns.push({ x: center, y, unit, hits: 1 });
    }
  }
  return patterns.filter(pattern => pattern.hits >= 2 || pattern.unit < 1.6);
}

/** Three finder patterns of one size that form a right angle. Returns the area around them. */
function findCodeArea(patterns, width, height) {
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  for (let i = 0; i < patterns.length; i++) {
    for (let j = i + 1; j < patterns.length; j++) {
      for (let k = j + 1; k < patterns.length; k++) {
        const trio = [patterns[i], patterns[j], patterns[k]];
        const units = trio.map(pattern => pattern.unit);
        if (Math.max(...units) > Math.min(...units) * 1.7) continue;
        const [short, middle, long] = [distance(trio[0], trio[1]), distance(trio[1], trio[2]), distance(trio[0], trio[2])].sort((a, b) => a - b);
        if (short < units[0] * 10 || middle > short * 1.35 || Math.abs(long - Math.hypot(short, middle)) > long * 0.15) continue;
        const margin = Math.max(...units) * 9;
        const left = Math.max(0, Math.floor(Math.min(...trio.map(p => p.x)) - margin));
        const top = Math.max(0, Math.floor(Math.min(...trio.map(p => p.y)) - margin));
        return {
          left, top,
          width: Math.min(width, Math.ceil(Math.max(...trio.map(p => p.x)) + margin)) - left,
          height: Math.min(height, Math.ceil(Math.max(...trio.map(p => p.y)) + margin)) - top
        };
      }
    }
  }
  return null;
}

function cutRgba(gray, width, area) {
  const rgba = new Uint8ClampedArray(area.width * area.height * 4);
  for (let y = 0, to = 0; y < area.height; y++) {
    for (let x = 0; x < area.width; x++, to += 4) {
      rgba[to] = rgba[to + 1] = rgba[to + 2] = gray[(area.top + y) * width + area.left + x];
      rgba[to + 3] = 255;
    }
  }
  return rgba;
}

export function detectQr(gray, width, height) {
  const binary = adaptiveThreshold(gray, width, height, Math.max(12, Math.round(Math.min(width, height) / 20)));
  const patterns = findPatterns(binary, width, height).sort((a, b) => b.hits - a.hits).slice(0, 24);
  const area = findCodeArea(patterns, width, height);
  if (!area) return null;
  const code = jsQR(cutRgba(gray, width, area), area.width, area.height) ?? jsQR(cutRgba(binary, width, area), area.width, area.height);
  // A code that cannot be read is still reported, its content stays unknown.
  return { text: code ? code.data.slice(0, MAXIMUM_CONTENT) : null };
}
