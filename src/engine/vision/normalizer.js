// Normalized representations of one decoded frame. Canvas composes and scales, the numeric
// representations are plain typed arrays. Each one is only computed by the layer that needs it.

import { createCanvas, ImageData } from '@napi-rs/canvas';
import sharp from 'sharp';

const LIGHT_BACKDROP = '#ffffff';
const DARK_BACKDROP = '#313338';

function canvasFromRgba(rgba, width, height) {
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').putImageData(
    new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height), 0, 0);
  return canvas;
}

/** Transparent pictures are read on the backdrop that makes their content visible. */
function chooseBackdrop(rgba) {
  let weight = 0;
  let luminance = 0;
  let transparent = 0;
  for (let index = 0; index < rgba.length; index += 16) {
    const alpha = rgba[index + 3];
    if (alpha < 250) transparent++;
    weight += alpha;
    luminance += alpha * (0.299 * rgba[index] + 0.587 * rgba[index + 1] + 0.114 * rgba[index + 2]);
  }
  if (transparent === 0 || weight === 0) return null;
  return luminance / weight > 150 ? DARK_BACKDROP : LIGHT_BACKDROP;
}

function rgbOf(context, width, height) {
  const { data } = context.getImageData(0, 0, width, height);
  const rgb = Buffer.allocUnsafe(width * height * 3);
  for (let from = 0, to = 0; from < data.length; from += 4) {
    rgb[to++] = data[from];
    rgb[to++] = data[from + 1];
    rgb[to++] = data[from + 2];
  }
  return rgb;
}

/** Flattened, upright picture held on a canvas, from which all other representations are derived. */
export class NormalizedFrame {
  constructor(rgba, width, height) {
    this.width = width;
    this.height = height;
    const backdrop = chooseBackdrop(rgba);
    const picture = canvasFromRgba(rgba, width, height);
    if (backdrop) {
      this.canvas = createCanvas(width, height);
      const context = this.canvas.getContext('2d');
      context.fillStyle = backdrop;
      context.fillRect(0, 0, width, height);
      context.drawImage(picture, 0, 0);
    } else {
      this.canvas = picture;
    }
  }

  rgb() {
    return rgbOf(this.canvas.getContext('2d'), this.width, this.height);
  }

  /** Any region (fractions of the frame) at any size: multi-scale, resized and region views. */
  view(outWidth, outHeight, region = { left: 0, top: 0, width: 1, height: 1 }) {
    const canvas = createCanvas(outWidth, outHeight);
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(this.canvas,
      region.left * this.width, region.top * this.height, region.width * this.width, region.height * this.height,
      0, 0, outWidth, outHeight);
    return rgbOf(context, outWidth, outHeight);
  }

  scaled(longSide) {
    const ratio = Math.min(1, longSide / Math.max(this.width, this.height));
    const width = Math.max(1, Math.round(this.width * ratio));
    const height = Math.max(1, Math.round(this.height * ratio));
    return { rgb: this.view(width, height), width, height };
  }
}

export function toGrayscale(rgb) {
  const gray = new Uint8Array(rgb.length / 3);
  for (let index = 0, from = 0; index < gray.length; index++, from += 3) {
    gray[index] = (rgb[from] * 77 + rgb[from + 1] * 150 + rgb[from + 2] * 29) >> 8;
  }
  return gray;
}

/** Removes a colour cast (tinted photo of a screen) with the gray-world assumption. */
export function balanceColors(rgb) {
  const sums = [0, 0, 0];
  for (let index = 0; index < rgb.length; index += 3) {
    sums[0] += rgb[index];
    sums[1] += rgb[index + 1];
    sums[2] += rgb[index + 2];
  }
  const mean = (sums[0] + sums[1] + sums[2]) / 3;
  const gains = sums.map(sum => (sum ? Math.min(1.6, Math.max(0.6, mean / sum)) : 1));
  if (gains.every(gain => Math.abs(gain - 1) < 0.08)) return rgb;
  const output = Buffer.allocUnsafe(rgb.length);
  for (let index = 0; index < rgb.length; index++) output[index] = Math.min(255, rgb[index] * gains[index % 3]);
  return output;
}

/** Sobel gradient magnitude. */
export function detectEdges(gray, width, height) {
  const edges = new Uint8Array(gray.length);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = gray[i - width + 1] + 2 * gray[i + 1] + gray[i + width + 1] - gray[i - width - 1] - 2 * gray[i - 1] - gray[i + width - 1];
      const gy = gray[i + width - 1] + 2 * gray[i + width] + gray[i + width + 1] - gray[i - width - 1] - 2 * gray[i - width] - gray[i - width + 1];
      edges[i] = Math.min(255, (Math.abs(gx) + Math.abs(gy)) >> 2);
    }
  }
  return edges;
}

/** Local mean threshold: keeps codes and text readable under uneven light. */
export function adaptiveThreshold(gray, width, height, radius = 12, offset = 6) {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += gray[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row;
    }
  }
  const output = new Uint8Array(gray.length);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius);
      const right = Math.min(width, x + radius + 1);
      const sum = integral[bottom * (width + 1) + right] - integral[top * (width + 1) + right] -
        integral[bottom * (width + 1) + left] + integral[top * (width + 1) + left];
      output[y * width + x] = gray[y * width + x] * (bottom - top) * (right - left) > sum - offset * (bottom - top) * (right - left) ? 255 : 0;
    }
  }
  return output;
}

/** Splits flat interface backgrounds from content. ratio is the share of the dominant colour. */
export function segmentBackground(rgb) {
  const histogram = new Uint32Array(4096);
  for (let index = 0; index < rgb.length; index += 3) {
    histogram[((rgb[index] >> 4) << 8) | ((rgb[index + 1] >> 4) << 4) | (rgb[index + 2] >> 4)]++;
  }
  let dominant = 0;
  let colors = 0;
  const significant = rgb.length / 3 / 2000;
  histogram.forEach((count, bin) => {
    if (count > histogram[dominant]) dominant = bin;
    if (count > significant) colors++;
  });
  return { ratio: (histogram[dominant] * 3) / rgb.length, colors };
}

/** Second reading of difficult pictures: noise reduction, local contrast and sharpened strokes. */
export async function enhanceForText({ rgb, width, height }) {
  const enhanced = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .median(3)
    .clahe({ width: Math.max(8, Math.round(width / 8)), height: Math.max(8, Math.round(height / 8)), maxSlope: 3 })
    .sharpen({ sigma: 1.2 })
    .removeAlpha()
    .raw()
    .toBuffer();
  return { rgb: enhanced, width, height };
}

/** Quarter turns for pictures whose text runs vertically. */
export async function rotateQuarter({ rgb, width, height }, angle) {
  const { data, info } = await sharp(rgb, { raw: { width, height, channels: 3 } })
    .rotate(angle).raw().toBuffer({ resolveWithObject: true });
  return { rgb: data, width: info.width, height: info.height };
}
