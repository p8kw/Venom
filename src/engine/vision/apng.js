// Animated PNG: libvips only decodes the default image, so every frame is rebuilt as a
// standalone PNG, decoded by the same hardened decoder and composed on a canvas.

import { crc32 } from 'node:zlib';
import { createCanvas, ImageData } from '@napi-rs/canvas';
import { ScanError } from '../../utils/errors.js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const SHARED_CHUNKS = new Set(['PLTE', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT']);
const DISPOSE_BACKGROUND = 1;
const DISPOSE_PREVIOUS = 2;
const BLEND_SOURCE = 0;

function chunk(type, data) {
  const output = Buffer.alloc(12 + data.length);
  output.writeUInt32BE(data.length, 0);
  output.write(type, 4, 'latin1');
  data.copy(output, 8);
  output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
  return output;
}

export function isApng(bytes) {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    offset += 12 + bytes.readUInt32BE(offset);
  }
  return false;
}

function parse(bytes, limits) {
  const shared = [];
  const frames = [];
  let header = null;
  let current = null;
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    if (offset + 12 + length > bytes.length) throw new ScanError('MALFORMED_IMAGE', 'APNG chunk exceeds the file');
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') header = data;
    else if (SHARED_CHUNKS.has(type)) shared.push(chunk(type, data));
    else if (type === 'fcTL') {
      if (frames.length >= limits.maxFrames) throw new ScanError('FRAME_LIMIT', 'Too many animation frames');
      if (length < 26) throw new ScanError('MALFORMED_IMAGE', 'Invalid APNG frame control');
      current = {
        width: data.readUInt32BE(4), height: data.readUInt32BE(8), x: data.readUInt32BE(12), y: data.readUInt32BE(16),
        delay: (1000 * data.readUInt16BE(20)) / (data.readUInt16BE(22) || 100),
        dispose: data[24], blend: data[25], parts: []
      };
      frames.push(current);
    } else if (type === 'IDAT') current?.parts.push(data);
    else if (type === 'fdAT') current?.parts.push(data.subarray(4));
    else if (type === 'IEND') break;
  }
  if (!header || frames.length === 0) throw new ScanError('MALFORMED_IMAGE', 'APNG without frames');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  for (const frame of frames) {
    if (!frame.width || !frame.height || frame.x + frame.width > width || frame.y + frame.height > height) {
      throw new ScanError('MALFORMED_IMAGE', 'APNG frame lies outside the canvas');
    }
  }
  return { header, shared, frames, width, height };
}

/** Yields every composed frame in order as { rgba, width, height, delay }. */
export async function* composeApng(bytes, decodePng, limits) {
  const { header, shared, frames, width, height } = parse(bytes, limits);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  let budget = limits.maxAnimationPixels;

  for (const frame of frames) {
    budget -= width * height;
    if (budget < 0) return;
    const frameHeader = Buffer.from(header);
    frameHeader.writeUInt32BE(frame.width, 0);
    frameHeader.writeUInt32BE(frame.height, 4);
    const standalone = Buffer.concat([
      SIGNATURE, chunk('IHDR', frameHeader), ...shared, chunk('IDAT', Buffer.concat(frame.parts)), chunk('IEND', Buffer.alloc(0))
    ]);
    const pixels = await decodePng(standalone);
    const before = frame.dispose === DISPOSE_PREVIOUS ? context.getImageData(0, 0, width, height) : null;
    const layer = createCanvas(frame.width, frame.height);
    layer.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels), frame.width, frame.height), 0, 0);
    if (frame.blend === BLEND_SOURCE) context.clearRect(frame.x, frame.y, frame.width, frame.height);
    context.drawImage(layer, frame.x, frame.y);

    yield { rgba: Buffer.from(context.getImageData(0, 0, width, height).data), width, height, delay: frame.delay };

    if (before) context.putImageData(before, 0, 0);
    else if (frame.dispose === DISPOSE_BACKGROUND) context.clearRect(frame.x, frame.y, frame.width, frame.height);
  }
}
