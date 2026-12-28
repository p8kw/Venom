// Visual changes an attacker (or a phone camera) applies to a picture, plus the output formats.

import { crc32 } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import sharp from 'sharp';

function derive(source, width, height, draw) {
  const canvas = createCanvas(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  draw(canvas.getContext('2d'), canvas, source);
  return canvas;
}

function countDetails(canvas, left, top, width, height) {
  const { data } = canvas.getContext('2d').getImageData(Math.floor(left), Math.floor(top), Math.floor(width), Math.floor(height));
  let count = 0;
  for (let index = 8; index < data.length; index += 8) if (Math.abs(data[index] - data[index - 8]) + Math.abs(data[index + 1] - data[index - 7]) > 50) count++;
  return count;
}

const tones = ['#0b0b0f', '#ffffff', '#3b4252', '#7f8c8d', '#24344d'];

export const VARIATIONS = {
  none: canvas => canvas,
  scaled: (canvas, random) => {
    const ratio = random.between(0.62, 1.4);
    return derive(canvas, canvas.width * ratio, canvas.height * ratio, (context, target) => context.drawImage(canvas, 0, 0, target.width, target.height));
  },
  stretched: (canvas, random) => derive(canvas, canvas.width * random.between(0.85, 1.15), canvas.height * random.between(0.85, 1.15),
    (context, target) => context.drawImage(canvas, 0, 0, target.width, target.height)),
  cropped: (canvas, random) => {
    const left = random.between(0, 0.05) * canvas.width;
    const top = random.between(0, 0.05) * canvas.height;
    const width = canvas.width * random.between(0.9, 0.95);
    const height = canvas.height * random.between(0.9, 0.95);
    return derive(canvas, width, height, context => context.drawImage(canvas, -left, -top));
  },
  /** Only a part is left, so words and sentences end at the border. */
  cut: (canvas, random) => {
    const [narrow, low] = random.pick([[true, false], [false, true], [true, true]]);
    const width = canvas.width * (narrow ? random.between(0.6, 0.8) : 1);
    const height = canvas.height * (low ? random.between(0.6, 0.8) : 1);
    const places = [0, 0.5, 1].flatMap(x => [0, 0.5, 1].map(y => ({ left: x * (canvas.width - width), top: y * (canvas.height - height) })));
    // An empty corner would say nothing about the picture it was cut from.
    const details = places.map(({ left, top }) => countDetails(canvas, left, top, width, height));
    const { left, top } = random.pick(places.filter((_, index) => details[index] >= Math.max(...details) * 0.7));
    return derive(canvas, width, height, context => context.drawImage(canvas, -left, -top));
  },
  /** A phone camera pointed at a screen: slanted, darker towards the edges, with stripes and a colour cast. */
  photographed: (canvas, random) => {
    const { width, height } = canvas;
    const [near, far] = random.shuffle([1, random.between(0.8, 0.94)]);
    const slope = random.between(-0.07, 0.07);
    return derive(canvas, width * random.between(0.86, 1), height * random.between(0.86, 1), (context, target) => {
      context.fillStyle = '#08080c';
      context.fillRect(0, 0, target.width, target.height);
      context.filter = `blur(${random.between(0.2, 0.9).toFixed(2)}px)`;
      const strip = 3;
      for (let x = 0; x < width; x += strip) {
        const size = near + (far - near) * (x / width);
        context.drawImage(canvas, x, 0, strip, height, x - (width - target.width) / 2, (target.height - height * size) / 2 + (x - width / 2) * slope, strip + 0.6, height * size);
      }
      context.filter = 'none';
      context.fillStyle = `hsla(${random.pick([215, 230, 260, 20, 180])} 80% 45% / ${random.between(0.05, 0.22).toFixed(2)})`;
      context.fillRect(0, 0, target.width, target.height);
      context.fillStyle = `rgba(0,0,0,${random.between(0.04, 0.12).toFixed(2)})`;
      const gap = random.integer(3, 6);
      for (let y = 0; y < target.height; y += gap) context.fillRect(0, y, target.width, 1);
      const [x, y] = [target.width * random.between(0.3, 0.7), target.height * random.between(0.3, 0.7)];
      const shade = context.createRadialGradient(x, y, target.height * 0.2, x, y, target.width * 0.75);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, `rgba(0,0,0,${random.between(0.3, 0.75).toFixed(2)})`);
      context.fillStyle = shade;
      context.fillRect(0, 0, target.width, target.height);
    });
  },
  rotated: (canvas, random) => derive(canvas, canvas.width * 1.08, canvas.height * 1.1, (context, target) => {
    context.fillStyle = random.pick(tones);
    context.fillRect(0, 0, target.width, target.height);
    context.translate(target.width / 2, target.height / 2);
    context.rotate(random.between(-0.09, 0.09));
    context.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  }),
  quarterTurn: canvas => derive(canvas, canvas.height, canvas.width, context => {
    context.translate(canvas.height, 0);
    context.rotate(Math.PI / 2);
    context.drawImage(canvas, 0, 0);
  }),
  bordered: (canvas, random) => {
    const border = random.integer(12, 70);
    return derive(canvas, canvas.width + 2 * border, canvas.height + 2 * border, (context, target) => {
      context.fillStyle = random.pick(tones);
      context.fillRect(0, 0, target.width, target.height);
      context.drawImage(canvas, border, border);
    });
  },
  watermarked: (canvas, random) => derive(canvas, canvas.width, canvas.height, (context, target) => {
    context.drawImage(canvas, 0, 0);
    context.globalAlpha = random.between(0.1, 0.25);
    context.fillStyle = random.pick(['#ffffff', '#ff0055', '#888888']);
    context.font = '700 44px Arial';
    context.rotate(-0.35);
    for (let y = 0; y < target.height * 1.5; y += 170) context.fillText('SAMPLE  SAMPLE  SAMPLE', -120, y);
  }),
  tinted: (canvas, random) => derive(canvas, canvas.width, canvas.height, (context, target) => {
    context.drawImage(canvas, 0, 0);
    context.globalAlpha = random.between(0.1, 0.28);
    context.fillStyle = `hsl(${random.integer(0, 359)} 80% 50%)`;
    context.fillRect(0, 0, target.width, target.height);
  }),
  dimmed: (canvas, random) => derive(canvas, canvas.width, canvas.height, (context, target) => {
    context.drawImage(canvas, 0, 0);
    context.globalAlpha = random.between(0.3, 0.55);
    context.fillStyle = random.pick(['#000000', '#808080']);
    context.fillRect(0, 0, target.width, target.height);
  }),
  noisy: (canvas, random) => derive(canvas, canvas.width, canvas.height, (context, target) => {
    context.drawImage(canvas, 0, 0);
    const image = context.getImageData(0, 0, target.width, target.height);
    const amount = random.between(12, 38);
    for (let index = 0; index < image.data.length; index += 4) {
      const noise = random.between(-amount, amount);
      for (let channel = 0; channel < 3; channel++) image.data[index + channel] += noise;
    }
    context.putImageData(image, 0, 0);
  }),
  blurred: (canvas, random) => derive(canvas, canvas.width, canvas.height, context => {
    context.filter = `blur(${random.between(0.6, 1.4).toFixed(2)}px)`;
    context.drawImage(canvas, 0, 0);
  }),
  nested: (canvas, random) => derive(canvas, canvas.width * 1.35, canvas.height * 1.35, (context, target) => {
    context.fillStyle = random.pick(['#313338', '#e5e7eb', '#111b21']);
    context.fillRect(0, 0, target.width, target.height);
    context.fillStyle = random.pick(['#5865f2', '#128c7e']);
    context.fillRect(0, 0, target.width, 40);
    context.drawImage(canvas, target.width * 0.14, target.height * 0.16);
  })
};

export function sideBySide(left, right) {
  const height = Math.min(left.height, right.height, 700);
  const widths = [left, right].map(canvas => Math.round((canvas.width * height) / canvas.height));
  return derive(left, widths[0] + widths[1], height, context => {
    context.drawImage(left, 0, 0, widths[0], height);
    context.drawImage(right, widths[0], 0, widths[1], height);
  });
}

function pngChunk(type, data) {
  const output = Buffer.alloc(12 + data.length);
  output.writeUInt32BE(data.length, 0);
  output.write(type, 4, 'latin1');
  data.copy(output, 8);
  output.writeUInt32BE(crc32(output.subarray(4, 8 + data.length)), 8 + data.length);
  return output;
}

function chunksOf(png, wanted) {
  const found = [];
  for (let offset = 8; offset + 12 <= png.length; offset += 12 + png.readUInt32BE(offset)) {
    if (png.toString('latin1', offset + 4, offset + 8) === wanted) found.push(png.subarray(offset + 8, offset + 8 + png.readUInt32BE(offset)));
  }
  return found;
}

/** Minimal APNG writer for equally sized frames. */
function encodeApng(pngs, delays) {
  const [header] = chunksOf(pngs[0], 'IHDR');
  const count = Buffer.alloc(8);
  count.writeUInt32BE(pngs.length, 0);
  const parts = [pngs[0].subarray(0, 8), pngChunk('IHDR', header), pngChunk('acTL', count)];
  let sequence = 0;
  pngs.forEach((png, index) => {
    const control = Buffer.alloc(26);
    control.writeUInt32BE(sequence++, 0);
    header.copy(control, 4, 0, 8);
    control.writeUInt16BE(delays[index], 20);
    control.writeUInt16BE(1000, 22);
    parts.push(pngChunk('fcTL', control));
    for (const data of chunksOf(png, 'IDAT')) {
      if (index === 0) parts.push(pngChunk('IDAT', data));
      else {
        const prefix = Buffer.alloc(4);
        prefix.writeUInt32BE(sequence++, 0);
        parts.push(pngChunk('fdAT', Buffer.concat([prefix, data])));
      }
    }
  });
  return Buffer.concat([...parts, pngChunk('IEND', Buffer.alloc(0))]);
}

export async function encodeStill(canvas, format, random) {
  const png = canvas.toBuffer('image/png');
  if (format === 'jpeg') return sharp(png).flatten({ background: '#ffffff' }).jpeg({ quality: random.integer(28, 92) }).toBuffer();
  if (format === 'webp') return sharp(png).webp({ quality: random.integer(35, 92) }).toBuffer();
  if (format === 'gif') return sharp(png).gif().toBuffer();
  return png;
}

export async function encodeAnimation(canvases, format, delays) {
  const { width, height } = canvases[0];
  const pngs = canvases.map(canvas => derive(canvas, width, height, context => context.drawImage(canvas, 0, 0, width, height)).toBuffer('image/png'));
  if (format === 'apng') return encodeApng(pngs, delays);
  const joined = sharp(pngs, { join: { animated: true } });
  return format === 'gif' ? joined.gif({ delay: delays, loop: 0 }).toBuffer() : joined.webp({ delay: delays, quality: 80 }).toBuffer();
}
