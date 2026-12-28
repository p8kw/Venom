// Structural validation of untrusted bytes in plain, bounds-checked JavaScript.
// Nothing is decoded here. The result is only the exact byte range that belongs to the image.

import { files } from '../../config/security.js';
import { ScanError } from '../utils/errors.js';

const startsWith = (bytes, signature, offset = 0) => signature.every((value, index) => bytes[offset + index] === value);
const ascii = (bytes, offset, length) => bytes.toString('latin1', offset, offset + length);

const REJECTED_SIGNATURES = [
  ['EXE', [0x4d, 0x5a]], ['ZIP', [0x50, 0x4b, 0x03, 0x04]], ['ZIP', [0x50, 0x4b, 0x05, 0x06]], ['RAR', [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07]],
  ['7Z', [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]], ['PDF', [0x25, 0x50, 0x44, 0x46]], ['ELF', [0x7f, 0x45, 0x4c, 0x46]],
  ['MSI', [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]], ['GZIP', [0x1f, 0x8b]], ['SCRIPT', [0x23, 0x21]]
];
// Searched for in the bytes behind the picture, where a second file can hide.
const HIDDEN_PAYLOADS = [
  ['ZIP', Buffer.from('PK\x03\x04', 'latin1')], ['RAR', Buffer.from('Rar!\x1a\x07', 'latin1')], ['7Z', Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])],
  ['PDF', Buffer.from('%PDF-')], ['EXE', Buffer.from('This program cannot be run in DOS mode')], ['HTML', Buffer.from('<script')], ['HTML', Buffer.from('<html')],
  ['PHP', Buffer.from('<?php')], ['ELF', Buffer.from('\x7fELF', 'latin1')]
];

const malformed = message => new ScanError('MALFORMED_IMAGE', message);

function detectFormat(bytes) {
  if (bytes.length < 16) throw malformed('File is too short');
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp';
  for (const [name, signature] of REJECTED_SIGNATURES) {
    if (startsWith(bytes, signature)) throw new ScanError('UNSUPPORTED_FORMAT', `${name} files are not images`);
  }
  if (/^\s*(?:<\?xml|<!doctype|<svg|<html)/i.test(ascii(bytes, 0, 256))) throw new ScanError('UNSUPPORTED_FORMAT', 'Markup files are not accepted');
  throw new ScanError('UNSUPPORTED_FORMAT', 'Unknown file signature');
}

function inspectPng(bytes) {
  if (ascii(bytes, 12, 4) !== 'IHDR') throw malformed('PNG without header');
  let offset = 8;
  let frames = 1;
  let hasData = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = ascii(bytes, offset + 4, 4);
    const end = offset + 12 + length;
    if (!/^[A-Za-z]{4}$/.test(type) || end > bytes.length) throw malformed('PNG chunk exceeds the file');
    if (type === 'IDAT') hasData = true;
    if (type === 'acTL') frames = bytes.readUInt32BE(offset + 8);
    offset = end;
    if (type === 'IEND') {
      if (!hasData) throw malformed('PNG without image data');
      return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), frames, end: offset };
    }
  }
  throw malformed('PNG is truncated');
}

function inspectJpeg(bytes) {
  let offset = 2;
  let size = null;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) throw malformed('Invalid JPEG marker');
    const marker = bytes[offset + 1];
    if (marker === 0xff) { offset++; continue; }
    if (marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { offset += 2; continue; }
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) throw malformed('JPEG segment exceeds the file');
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) throw malformed('Invalid JPEG frame header');
      size ??= { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
    if (marker === 0xda) {
      // Entropy coded data runs until a marker that is neither stuffing nor a restart marker.
      while (offset + 1 < bytes.length && !(bytes[offset] === 0xff && bytes[offset + 1] !== 0 && !(bytes[offset + 1] >= 0xd0 && bytes[offset + 1] <= 0xd7))) offset++;
    }
  }
  if (!size) throw malformed('JPEG without frame header');
  if (offset + 2 > bytes.length || bytes[offset] !== 0xff || bytes[offset + 1] !== 0xd9) throw malformed('JPEG is truncated');
  return { ...size, frames: 1, end: offset + 2 };
}

function inspectGif(bytes) {
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  let offset = 13 + (bytes[10] & 0x80 ? 3 * 2 ** ((bytes[10] & 7) + 1) : 0);
  let frames = 0;
  const skipBlocks = () => {
    while (offset < bytes.length && bytes[offset] !== 0) offset += bytes[offset] + 1;
    offset++;
  };
  while (offset < bytes.length) {
    const type = bytes[offset];
    if (type === 0x3b) {
      if (frames === 0) throw malformed('GIF without frames');
      return { width, height, frames, end: offset + 1 };
    }
    if (type === 0x21) {
      offset += 2;
      skipBlocks();
    } else if (type === 0x2c && offset + 10 < bytes.length) {
      frames++;
      offset += 10 + (bytes[offset + 9] & 0x80 ? 3 * 2 ** ((bytes[offset + 9] & 7) + 1) : 0) + 1;
      skipBlocks();
    } else {
      throw malformed('Invalid GIF block');
    }
  }
  throw malformed('GIF is truncated');
}

function inspectWebp(bytes) {
  const end = 8 + bytes.readUInt32LE(4);
  if (end > bytes.length) throw malformed('WEBP is truncated');
  let size = null;
  let frames = 0;
  for (let offset = 12; offset + 8 <= end;) {
    const type = ascii(bytes, offset, 4);
    const length = bytes.readUInt32LE(offset + 4);
    const data = offset + 8;
    if (data + length > end) throw malformed('WEBP chunk exceeds the file');
    if (type === 'VP8X' && length >= 10) size = { width: 1 + bytes.readUIntLE(data + 4, 3), height: 1 + bytes.readUIntLE(data + 7, 3) };
    else if (type === 'VP8 ' && length >= 10) size ??= { width: bytes.readUInt16LE(data + 6) & 0x3fff, height: bytes.readUInt16LE(data + 8) & 0x3fff };
    else if (type === 'VP8L' && length >= 5) {
      const bits = bytes.readUInt32LE(data + 1);
      size ??= { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    } else if (type === 'ANMF') frames++;
    offset = data + length + (length & 1);
  }
  if (!size) throw malformed('WEBP without image data');
  return { ...size, frames: Math.max(1, frames), end };
}

const INSPECTORS = { png: inspectPng, jpeg: inspectJpeg, gif: inspectGif, webp: inspectWebp };

/** Finds files hidden behind the picture. The picture itself is cut out, so the payload is never processed. */
function findPayload(trailing) {
  for (const [name, signature] of HIDDEN_PAYLOADS) if (trailing.includes(signature)) return name;
  return null;
}

/**
 * Returns { format, width, height, frames, bytes, payload }. bytes only covers the picture;
 * payload names a second file that was appended to it, or is null.
 */
export function validateImage(input) {
  if (input.length > files.maxBytes) throw new ScanError('SIZE_LIMIT', 'File is too large');
  const format = detectFormat(input);
  let structure;
  try {
    structure = INSPECTORS[format](input);
  } catch (error) {
    if (error instanceof ScanError) throw error;
    throw new ScanError('MALFORMED_IMAGE', 'File structure is damaged', { cause: error });
  }
  const { width, height, frames, end } = structure;
  if (!width || !height) throw malformed('Image has no dimensions');
  if (Math.max(width, height) > files.maxDimension) throw new ScanError('DIMENSION_LIMIT', 'Image dimensions are too large');
  if (width * height > files.maxPixels) throw new ScanError('PIXEL_LIMIT', 'Image has too many pixels');
  if (frames > files.maxFrames) throw new ScanError('FRAME_LIMIT', 'Too many animation frames');
  return { format, width, height, frames, bytes: input.subarray(0, end), payload: findPayload(input.subarray(end)) };
}
