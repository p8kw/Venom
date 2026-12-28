// Decodes untrusted bytes (inside the sandbox only) and picks the frames worth analysing.

import sharp from 'sharp';
import { ScanError } from '../../utils/errors.js';
import { composeApng, isApng } from './apng.js';

// Everything libvips could open is switched off, then only the four needed decoders are allowed.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: ['VipsForeignLoadJpegBuffer', 'VipsForeignLoadPngBuffer', 'VipsForeignLoadWebpBuffer', 'VipsForeignLoadNsgifBuffer']
});
sharp.cache(false);
sharp.concurrency(2);

const THUMB = 32;
const MINIMUM_DIFFERENCE = 5;

function open(bytes, limits, options = {}) {
  return sharp(bytes, { limitInputPixels: limits.maxPixels, failOn: 'error', sequentialRead: true, ...options });
}

async function decodePage(bytes, limits, longSide, options) {
  const { data, info } = await open(bytes, limits, options)
    .autoOrient()
    .resize({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new ScanError('MALFORMED_IMAGE', 'Unexpected channel layout');
  return { rgba: data, width: info.width, height: info.height };
}

function difference(left, right) {
  let sum = 0;
  for (let index = 0; index < left.length; index++) sum += Math.abs(left[index] - right[index]);
  return sum / left.length;
}

/** First frame, longest visible frame, then whatever differs most from the frames already chosen. */
export function chooseFrames(thumbs, delays, maximum) {
  const longest = delays.reduce((best, delay, index) => (delay > delays[best] ? index : best), 0);
  const chosen = [0];
  const distances = thumbs.map(thumb => difference(thumb, thumbs[0]));
  const add = index => {
    chosen.push(index);
    thumbs.forEach((thumb, other) => { distances[other] = Math.min(distances[other], difference(thumb, thumbs[index])); });
  };
  if (distances[longest] >= MINIMUM_DIFFERENCE) add(longest);
  while (chosen.length < maximum) {
    const next = distances.reduce((best, value, index) => (value > distances[best] ? index : best), 0);
    if (distances[next] < MINIMUM_DIFFERENCE) break;
    add(next);
  }
  return chosen;
}

async function thumbnail(rgba, width, height) {
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .flatten({ background: '#808080' }).resize(THUMB, THUMB, { fit: 'fill' }).grayscale().raw().toBuffer();
}

async function decodeApng(bytes, limits, longSide, maximum) {
  const decodePng = async png => (await open(png, limits).toColourspace('srgb').ensureAlpha().raw().toBuffer());
  const thumbs = [];
  const delays = [];
  for await (const frame of composeApng(bytes, decodePng, limits)) {
    thumbs.push(await thumbnail(frame.rgba, frame.width, frame.height));
    delays.push(frame.delay);
  }
  const chosen = new Set(chooseFrames(thumbs, delays, maximum));
  const frames = [];
  let index = 0;
  for await (const frame of composeApng(bytes, decodePng, limits)) {
    if (chosen.has(index++)) {
      const { data, info } = await sharp(frame.rgba, { raw: { width: frame.width, height: frame.height, channels: 4 } })
        .resize({ width: longSide, height: longSide, fit: 'inside', withoutEnlargement: true })
        .raw().toBuffer({ resolveWithObject: true });
      frames.push({ rgba: data, width: info.width, height: info.height });
      if (frames.length === chosen.size) break;
    }
  }
  return { frames, total: thumbs.length };
}

async function decodeAnimation(bytes, metadata, limits, longSide, maximum) {
  const pagePixels = metadata.width * (metadata.pageHeight ?? metadata.height);
  // Animations beyond the pixel budget are inspected up to the budget and reported as partial.
  const pages = Math.max(1, Math.min(metadata.pages, Math.floor(limits.maxAnimationPixels / pagePixels)));
  const strip = await open(bytes, limits, { pages, limitInputPixels: limits.maxAnimationPixels })
    .flatten({ background: '#808080' }).resize(THUMB, THUMB, { fit: 'fill' }).grayscale().raw().toBuffer();
  const thumbs = Array.from({ length: pages }, (_, page) => strip.subarray(page * THUMB * THUMB, (page + 1) * THUMB * THUMB));
  const chosen = chooseFrames(thumbs, thumbs.map((_, page) => metadata.delay?.[page] ?? 100), maximum);
  const frames = [];
  for (const page of chosen) frames.push(await decodePage(bytes, limits, longSide, { page, pages: 1 }));
  return { frames, total: metadata.pages, partial: pages < metadata.pages };
}

/** Returns { width, height, total, partial, frames: [{ rgba, width, height }] }. */
export async function decodeFrames(bytes, { format, limits, longSide, maximum }) {
  let metadata;
  try {
    metadata = await open(bytes, limits, { limitInputPixels: limits.maxAnimationPixels }).metadata();
  } catch (error) {
    throw new ScanError('MALFORMED_IMAGE', 'The image header cannot be decoded', { cause: error });
  }
  const height = metadata.pageHeight ?? metadata.height;
  if (metadata.format !== format) throw new ScanError('FORMAT_MISMATCH', 'Decoder and signature disagree about the format');
  if (Math.max(metadata.width, height) > limits.maxDimension) throw new ScanError('DIMENSION_LIMIT', 'Image dimensions are too large');
  if (metadata.width * height > limits.maxPixels) throw new ScanError('PIXEL_LIMIT', 'Image has too many pixels');
  if ((metadata.pages ?? 1) > limits.maxFrames) throw new ScanError('FRAME_LIMIT', 'Too many animation frames');

  try {
    let decoded;
    if (format === 'png' && isApng(bytes)) decoded = await decodeApng(bytes, limits, longSide, maximum);
    else if ((metadata.pages ?? 1) > 1) decoded = await decodeAnimation(bytes, metadata, limits, longSide, maximum);
    else decoded = { frames: [await decodePage(bytes, limits, longSide)], total: 1 };
    return { width: metadata.width, height, partial: false, ...decoded };
  } catch (error) {
    if (error instanceof ScanError) throw error;
    throw new ScanError('MALFORMED_IMAGE', 'The image data cannot be decoded', { cause: error });
  }
}
