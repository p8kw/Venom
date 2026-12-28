// Local OCR with the official PaddleOCR PP-OCRv5 mobile models (Apache-2.0) on ONNX Runtime:
// one text detector, one English recogniser and one Arabic recogniser.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import ort from 'onnxruntime-node';
import sharp from 'sharp';
import { analysis, inference } from '../../../config/performance.js';
import { openCpuSession } from '../ai/sessions.js';
import { forEachComponent } from '../vision/components.js';
import { enhanceForText, rotateQuarter } from '../vision/normalizer.js';
import { cropToTensor, deskew, isVertical, minimumRectangle, turn } from './geometry.js';

const PIXEL_THRESHOLD = 0.3;
const BOX_THRESHOLD = 0.55;
const UNCLIP_RATIO = 1.6;
const LINE_HEIGHT = 48;
const MAXIMUM_LINE_WIDTH = 1_200;
const RELIABLE = 0.8;
const READABLE = 0.5;
const CERTAIN = 0.9;
const SAMPLED_LINES = 3;
// Letters per unit of box length. Mixed lines fall below it because each model skips foreign glyphs.
const EXPECTED_DENSITY = 1.3;
const MEAN = [0.406, 0.456, 0.485];
const DEVIATION = [0.225, 0.224, 0.229];

/** Reads the character list out of the configuration file published next to the model. */
async function readDictionary(file) {
  const lines = (await readFile(file, 'utf8')).split(/\r?\n/);
  const start = lines.findIndex(line => line.trim() === 'character_dict:');
  const characters = ['']; // CTC blank
  for (const line of lines.slice(start + 1)) {
    const item = /^\s+- (.*)$/.exec(line)?.[1];
    if (item === undefined) break;
    if (/^'.*'$/.test(item)) characters.push(item.slice(1, -1).replaceAll("''", "'"));
    else if (/^".*"$/.test(item)) characters.push(JSON.parse(item));
    else characters.push(item);
  }
  characters.push(' ');
  return characters;
}

export class OcrEngine {
  static async load(models) {
    const open = name => openCpuSession(path.join(models, name), inference.ocrThreads);
    const engine = new OcrEngine();
    [engine.detector, engine.english, engine.arabic] = await Promise.all([
      open('ocrDetector.onnx'),
      Promise.all([open('ocrEnglish.onnx'), readDictionary(path.join(models, 'ocrEnglish.yml'))]).then(([session, characters]) => ({ session, characters })),
      Promise.all([open('ocrArabic.onnx'), readDictionary(path.join(models, 'ocrArabic.yml'))]).then(([session, characters]) => ({ session, characters }))
    ]);
    return engine;
  }

  /** The first run of a model is several times slower than all others, so it happens before the first picture. */
  async rehearse() {
    const [width, height] = [analysis.detectorLongSide, 544];
    const picture = { rgb: Buffer.alloc(width * height * 3, 255), width, height };
    const line = { cx: width / 2, cy: height / 2, width: 320, height: LINE_HEIGHT, angle: 0 };
    await this.#detect(picture);
    await this.#recognize(picture, line, this.english, false);
    await this.#recognize(picture, line, this.arabic, true);
  }

  async #detect(picture, longSide = analysis.detectorLongSide) {
    const scale = Math.min(1, longSide / Math.max(picture.width, picture.height));
    const width = Math.max(32, Math.round((picture.width * scale) / 32) * 32);
    const height = Math.max(32, Math.round((picture.height * scale) / 32) * 32);
    const resized = await sharp(picture.rgb, { raw: { width: picture.width, height: picture.height, channels: 3 } })
      .resize(width, height, { fit: 'fill', kernel: 'linear' }).raw().toBuffer();

    const plane = width * height;
    const input = new Float32Array(plane * 3);
    for (let index = 0; index < plane; index++) {
      for (let channel = 0; channel < 3; channel++) {
        input[channel * plane + index] = (resized[index * 3 + 2 - channel] / 255 - MEAN[channel]) / DEVIATION[channel];
      }
    }
    const output = await this.detector.run({ [this.detector.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, height, width]) });
    const map = output[this.detector.outputNames[0]].data;
    const mask = new Uint8Array(plane);
    for (let index = 0; index < plane; index++) mask[index] = Number(map[index] > PIXEL_THRESHOLD);

    const boxes = [];
    const scaleX = picture.width / width;
    const scaleY = picture.height / height;
    forEachComponent(mask, width, height, ({ area, pixels }) => {
      if (area < 12) return;
      let sum = 0;
      const extremes = new Map();
      for (const pixel of pixels) {
        sum += map[pixel];
        const y = (pixel / width) | 0;
        const x = pixel - y * width;
        const row = extremes.get(y);
        if (!row) extremes.set(y, [x, x]);
        else if (x < row[0]) row[0] = x;
        else if (x > row[1]) row[1] = x;
      }
      if (sum / area < BOX_THRESHOLD) return;
      const points = [];
      for (const [y, [from, to]] of extremes) points.push([from, y], [to + 1, y], [from, y + 1], [to + 1, y + 1]);
      const box = minimumRectangle(points.map(([x, y]) => [x * scaleX, y * scaleY]));
      if (!box) return;
      // The model predicts shrunken text kernels, the original outline is restored here.
      const grow = (box.width * box.height * UNCLIP_RATIO) / (2 * (box.width + box.height));
      box.width += 2 * grow;
      box.height += 2 * grow;
      if (box.width >= 6 && box.height >= 6) boxes.push(box);
    });
    return boxes;
  }

  async #recognize(picture, box, { session, characters }, reverse) {
    const width = Math.min(MAXIMUM_LINE_WIDTH, Math.max(LINE_HEIGHT, Math.ceil((LINE_HEIGHT * box.width) / box.height / 8) * 8));
    const input = cropToTensor(picture, box, width, LINE_HEIGHT);
    const output = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, LINE_HEIGHT, width]) });
    const { data, dims: [, steps, classes] } = output[session.outputNames[0]];

    const letters = [];
    let confidence = 0;
    let previous = 0;
    for (let step = 0; step < steps; step++) {
      let best = 0;
      const offset = step * classes;
      for (let index = 1; index < classes; index++) if (data[offset + index] > data[offset + best]) best = index;
      if (best !== 0 && best !== previous) {
        letters.push(characters[best] ?? '');
        confidence += data[offset + best];
      }
      previous = best;
    }
    const text = reverse ? toReadingOrder(letters) : letters.join('');
    return { text: text.trim(), confidence: letters.length ? confidence / letters.length : 0 };
  }

  /** A box that was already read for the orientation test is not read a second time. */
  async #readLine(picture, box) {
    box.reading ??= await this.#readBothScripts(picture, box);
    return box.reading;
  }

  /** English first. The Arabic model also reads the line when the result is doubtful or has gaps. */
  async #readBothScripts(picture, box) {
    const english = await this.#recognize(picture, box, this.english, false);
    const sparse = english.text.replaceAll(' ', '').length < (box.width / box.height) * EXPECTED_DENSITY;
    if (english.confidence >= RELIABLE && !sparse) return english;
    const arabic = await this.#recognize(picture, box, this.arabic, true);
    if (english.confidence < RELIABLE) return arabic.confidence > english.confidence ? arabic : english;
    const letters = arabic.text.match(/[\u0621-\u064A]/g)?.length ?? 0;
    if (letters < 3 || arabic.confidence < READABLE) return english;
    return { text: `${arabic.text} ${english.text}`, confidence: Math.min(arabic.confidence, english.confidence) };
  }

  /** Reads the largest lines in both directions and turns all boxes when the picture is upside down. */
  async #orient(picture, boxes) {
    boxes.sort((a, b) => b.width * b.height - a.width * a.height);
    const certainty = async candidates => {
      let sum = 0;
      for (const box of candidates) sum += (await this.#readLine(picture, box)).confidence;
      return sum / candidates.length;
    };
    const normal = await certainty(boxes.slice(0, SAMPLED_LINES));
    if (normal >= CERTAIN) return boxes;
    const flipped = boxes.map(box => turn(box, 2));
    return await certainty(flipped.slice(0, SAMPLED_LINES)) > normal + 0.03 ? flipped : boxes;
  }

  /** Appends to lines. Returns false when the budget ran out before the last box. */
  async #read(picture, boxes, control, lines) {
    const place = deskew(picture, boxes);
    for (const box of boxes) {
      if (control.isCancelled()) return true;
      if (control.isExhausted()) return false;
      const { text, confidence } = await this.#readLine(picture, box);
      if (confidence >= READABLE && text) {
        lines.push({ text, confidence: Number(confidence.toFixed(3)), ...place(box) });
        control.report(lines);
      }
    }
    return true;
  }

  /**
   * Reads a picture. Large text is read first, so a decision is often possible before the end.
   * control: { isExhausted, isCancelled, report(lines) }, enhance: allow the second, enhanced reading,
   * longSide: detector resolution. Returns { lines, complete }.
   */
  async read(picture, { maximum, enhance, longSide }, control) {
    let boxes = await this.#detect(picture, longSide);
    if (boxes.length >= 2 && boxes.filter(isVertical).length > boxes.length * 0.5) {
      picture = await rotateQuarter(picture, 90);
      boxes = await this.#detect(picture, longSide);
    }
    // Single vertical lines appear when a turned picture was pasted next to an upright one.
    const vertical = boxes.filter(isVertical).map(box => turn(box, 1));
    const upright = boxes.filter(box => !isVertical(box));
    boxes = [
      ...(upright.length ? await this.#orient(picture, upright) : []),
      ...(vertical.length >= 2 ? await this.#orient(picture, vertical) : vertical)
    ];
    boxes.sort((a, b) => b.height * Math.min(b.width, b.height * 12) - a.height * Math.min(a.width, a.height * 12));
    boxes = boxes.slice(0, maximum);

    const lines = [];
    const complete = await this.#read(picture, boxes, control, lines);
    const unread = boxes.length - lines.length;
    if (enhance && complete && !control.isCancelled() && boxes.length > 0 && unread > boxes.length * 0.5) {
      const enhanced = await enhanceForText(picture);
      const retry = [];
      await this.#read(enhanced, (await this.#detect(enhanced)).slice(0, maximum), control, retry);
      if (retry.length > lines.length) return { lines: retry, complete };
    }
    return { lines, complete };
  }
}

/** The Arabic model emits glyphs left to right. Arabic runs are flipped, Latin words and numbers are kept. */
export function toReadingOrder(letters) {
  const runs = [];
  let current = '';
  for (const letter of letters) {
    if (/[a-zA-Z0-9 :*./%+-]/.test(letter)) {
      current += letter;
    } else {
      if (current) runs.push(current);
      runs.push(letter);
      current = '';
    }
  }
  if (current) runs.push(current);
  return runs.reverse().join('');
}
