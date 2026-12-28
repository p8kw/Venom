// Single entrance for untrusted attachments: source, download, structure, antivirus. In this order.

import { files } from '../../config/security.js';
import { sha256 } from '../engine/hashing/sha256.js';
import { ScanError } from '../utils/errors.js';
import { validateSource } from './downloader.js';
import { validateImage } from './validator.js';

const REDUCED_SIDE = 2_048;

// Discord clients still show some pictures that are refused or take too long here. Those must not become a blind spot.
const RENDITION_CODES = new Set([
  'SIZE_LIMIT', 'DIMENSION_LIMIT', 'PIXEL_LIMIT', 'FRAME_LIMIT', 'MALFORMED_IMAGE', 'FORMAT_MISMATCH', 'UNSUPPORTED_FORMAT',
  'MALWARE_DETECTED', 'PROCESSING_TIMEOUT'
]);
export const canUseRendition = error => RENDITION_CODES.has(error?.code);

/** A small, freshly encoded copy made by Discord's own media proxy. The refused original is never decoded. */
export function reducedSource({ proxyUrl, width, height }) {
  if (!proxyUrl || !width || !height) return null;
  const url = validateSource(proxyUrl);
  if (url.hostname !== 'media.discordapp.net') return null;
  const ratio = Math.min(1, REDUCED_SIDE / Math.max(width, height));
  url.searchParams.set('format', 'webp');
  url.searchParams.set('width', String(Math.max(1, Math.round(width * ratio))));
  url.searchParams.set('height', String(Math.max(1, Math.round(height * ratio))));
  return url.href;
}

const isOversized = ({ size, width, height }) =>
  size > files.maxBytes || Math.max(width ?? 0, height ?? 0) > files.maxDimension || (width ?? 0) * (height ?? 0) > files.maxPixels;

export class SecurityGateway {
  constructor({ downloader, antivirus = null }) {
    this.downloader = downloader;
    this.antivirus = antivirus;
  }

  /**
   * source: { url, proxyUrl, size, width, height }, rendition: use Discord's re-encoded copy.
   * Returns { bytes, format, sha256, payload, timings } or throws a ScanError.
   */
  async admit(source, { rendition = isOversized(source) } = {}) {
    const started = performance.now();
    const address = rendition ? reducedSource(source) : source.url;
    if (!address) throw new ScanError('SIZE_LIMIT', 'Image exceeds the processing limits');
    const received = await this.downloader.download(address);
    const downloaded = performance.now();

    const image = validateImage(received);
    if (this.antivirus && await this.antivirus.scan(received) === 'infected') {
      throw new ScanError('MALWARE_DETECTED', 'The local antivirus rejected the file');
    }
    return {
      bytes: image.bytes,
      format: image.format,
      sha256: sha256(image.bytes),
      payload: image.payload,
      timings: { download: downloaded - started, validation: performance.now() - downloaded }
    };
  }

  close() {
    this.downloader.close();
    this.antivirus?.close();
  }
}
