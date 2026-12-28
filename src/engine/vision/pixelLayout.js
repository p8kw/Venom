// Pixel level layout evidence: candlestick charts, status badges, buttons and embedded screenshots.
// Everything is expressed relative to the picture, never as fixed coordinates.

import { scoreCandlesticks } from './candlesticks.js';
import { forEachComponent } from './components.js';
import { balanceColors, detectEdges, segmentBackground, toGrayscale } from './normalizer.js';

const RED = 1;
const GREEN = 2;

/** Labels saturated red and green (including teal). */
function classifyColors(rgb) {
  const labels = new Uint8Array(rgb.length / 3);
  for (let index = 0, from = 0; index < labels.length; index++, from += 3) {
    const r = rgb[from], g = rgb[from + 1], b = rgb[from + 2];
    const maximum = Math.max(r, g, b);
    const chroma = maximum - Math.min(r, g, b);
    if (maximum < 70 || chroma < 0.35 * maximum) continue;
    if (maximum === r && Math.abs(g - b) < 0.45 * chroma) labels[index] = RED;
    else if (maximum === g && b - r < 0.95 * chroma && r - b < 0.4 * chroma) labels[index] = GREEN;
  }
  return labels;
}

function collect(labels, label, width, height) {
  const mask = new Uint8Array(labels.length);
  for (let index = 0; index < labels.length; index++) mask[index] = Number(labels[index] === label);
  const shapes = [];
  forEachComponent(mask, width, height, component => {
    if (component.area < 6) return;
    const w = component.right - component.left + 1;
    const h = component.bottom - component.top + 1;
    shapes.push({
      label, w, h, area: component.area, fill: component.area / (w * h),
      x: component.left + w / 2, y: component.top + h / 2, top: component.top, bottom: component.bottom
    });
  });
  return shapes;
}

/** A large filled circle is the usual success or error symbol of confirmation screens. */
function findBadge(shapes, width, height) {
  const side = Math.min(width, height);
  const badge = shapes
    .filter(shape => shape.w > side * 0.07 && shape.w < side * 0.5 && Math.abs(shape.w / shape.h - 1) < 0.15 &&
      shape.fill > 0.5 && shape.fill < 0.9 && Math.abs(shape.x / width - 0.5) < 0.3)
    .sort((a, b) => b.area - a.area)[0];
  return badge ? (badge.label === GREEN ? 'success' : 'error') : null;
}

function countButtons(rgb, width, height, background) {
  const mask = new Uint8Array(width * height);
  for (let index = 0, from = 0; index < mask.length; index++, from += 3) {
    const maximum = Math.max(rgb[from], rgb[from + 1], rgb[from + 2]);
    mask[index] = Number(maximum > 90 && maximum - Math.min(rgb[from], rgb[from + 1], rgb[from + 2]) > maximum * 0.4);
  }
  let buttons = 0;
  if (background.ratio < 0.12) return buttons;
  forEachComponent(mask, width, height, ({ area, left, right, top, bottom }) => {
    const w = right - left + 1;
    const h = bottom - top + 1;
    if (w > width * 0.1 && h > height * 0.02 && h < height * 0.15 && w / h > 1.8 && w / h < 14 && area / (w * h) > 0.75) buttons++;
  });
  return buttons;
}

/** Straight cuts through the whole picture separate screenshots that were combined into one image. */
function splitPanels(gray, width, height, region = { left: 0, top: 0, width: 1, height: 1 }, depth = 0) {
  if (depth === 2) return [region];
  const x0 = Math.floor(region.left * width), x1 = Math.floor((region.left + region.width) * width);
  const y0 = Math.floor(region.top * height), y1 = Math.floor((region.top + region.height) * height);
  let best = { strength: 0.72 };

  const scan = (from, to, start, end, at, axis) => {
    const length = end - start;
    for (let line = from + Math.floor((to - from) * 0.22); line < from + (to - from) * 0.78; line++) {
      let strong = 0;
      for (let position = start; position < end; position++) {
        if (Math.abs(at(line, position) - at(line - 1, position)) > 22) strong++;
      }
      if (strong / length > best.strength) best = { strength: strong / length, line, axis };
    }
  };
  if (x1 - x0 > 60) scan(x0, x1, y0, y1, (x, y) => gray[y * width + x], 'x');
  if (y1 - y0 > 60) scan(y0, y1, x0, x1, (y, x) => gray[y * width + x], 'y');
  if (!best.axis) return [region];

  const [first, second] = best.axis === 'x'
    ? [{ ...region, width: best.line / width - region.left }, { ...region, left: best.line / width, width: region.left + region.width - best.line / width }]
    : [{ ...region, height: best.line / height - region.top }, { ...region, top: best.line / height, height: region.top + region.height - best.line / height }];
  return [...splitPanels(gray, width, height, first, depth + 1), ...splitPanels(gray, width, height, second, depth + 1)];
}

/** Regions that deserve their own look: embedded screenshots, or the halves of very long pictures. */
export function chooseRegions(panels, aspect, maximum) {
  if (panels.length > 1) {
    return [...panels].sort((a, b) => b.width * b.height - a.width * a.height).slice(0, maximum);
  }
  if (aspect > 1.9) return [{ left: 0, top: 0, width: 0.5, height: 1 }, { left: 0.5, top: 0, width: 0.5, height: 1 }].slice(0, maximum);
  if (aspect < 0.6) return [{ left: 0, top: 0, width: 1, height: 0.5 }, { left: 0, top: 0.5, width: 1, height: 0.5 }].slice(0, maximum);
  return [];
}

export function measureLayout({ rgb, width, height }) {
  const gray = toGrayscale(rgb);
  const labels = classifyColors(balanceColors(rgb));
  const shapes = [...collect(labels, RED, width, height), ...collect(labels, GREEN, width, height)];
  const background = segmentBackground(rgb);
  const edges = detectEdges(gray, width, height);
  let edgePixels = 0;
  let luminance = 0;
  for (let index = 0; index < gray.length; index++) {
    if (edges[index] > 40) edgePixels++;
    luminance += gray[index];
  }
  return {
    background: Number(background.ratio.toFixed(3)),
    colors: background.colors,
    luminance: Number((luminance / gray.length / 255).toFixed(3)),
    edges: Number((edgePixels / gray.length).toFixed(3)),
    candles: Number(scoreCandlesticks({ rgb, width, height }).toFixed(3)),
    badge: findBadge(shapes, width, height),
    buttons: countButtons(rgb, width, height, background),
    panels: splitPanels(gray, width, height)
  };
}
