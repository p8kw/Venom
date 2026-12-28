// Small real files for the tests, made with the same libraries that read them.

import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';

export function drawing(width = 200, height = 120, shade = 40) {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = `rgb(${shade}, 90, 160)`;
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.fillRect(width * 0.1, height * 0.2, width * 0.3, height * 0.5);
  context.beginPath();
  context.arc(width * 0.7, height * 0.5, height * 0.3, 0, 7);
  context.fill();
  return canvas;
}

export const png = (...size) => drawing(...size).toBuffer('image/png');
export const jpeg = (...size) => sharp(png(...size)).jpeg().toBuffer();
export const webp = (...size) => sharp(png(...size)).webp().toBuffer();
export const animated = async (format, count = 3) =>
  sharp(Array.from({ length: count }, (_, index) => png(120, 80, 40 + index * 60)), { join: { animated: true } })[format]({ delay: Array(count).fill(100) }).toBuffer();
