// Creates labelled synthetic samples. Everything stays in memory.

import { HARMLESS_TEMPLATES } from './harmlessTemplates.js';
import { FICTIONAL_CREATOR } from './phrases.js';
import { PROHIBITED } from './prohibitedTemplates.js';
import { Random } from './random.js';
import { encodeAnimation, encodeStill, sideBySide, VARIATIONS } from './variations.js';

const NOTHING = Object.freeze({ mrbeast: false, trading: false, promotion: false, transaction: false, giveaway: false, scam: false });
const FORMATS = ['png', 'jpeg', 'webp', 'gif'];
const ANIMATED = { gif: 'gif', apng: 'png', webp: 'webp' };
const variationNames = Object.keys(VARIATIONS);

/** The engine under test treats the invented creator as a protected name. */
export const TEST_IDENTITIES = [FICTIONAL_CREATOR];

export const KINDS = { prohibited: Object.keys(PROHIBITED), harmless: Object.keys(HARMLESS_TEMPLATES) };

function draw(kind, options) {
  const template = PROHIBITED[kind];
  return (template ? template.draw : HARMLESS_TEMPLATES[kind])(options).canvas;
}

/** Deterministic sample: the same kind and index always produce the same picture. */
export async function createSample({ kind, index }) {
  const seed = [...`evaluation/${kind}`].reduce((hash, letter) => (Math.imul(hash, 31) + letter.charCodeAt(0)) | 0, 7) + index * 7_919;
  const random = new Random(seed);
  const options = { random, language: random.chance(0.35) ? 'ar' : 'en' };
  const variation = variationNames[index % variationNames.length];
  let canvas = VARIATIONS[variation](draw(kind, options), random);
  const label = PROHIBITED[kind]?.label ?? NOTHING;
  const tags = [variation, options.language];

  const arrangement = random.next();
  if (arrangement < 0.08) {
    const other = VARIATIONS.scaled(draw(random.pick(['photograph', 'chat']), options), random);
    canvas = random.chance(0.5) ? sideBySide(canvas, other) : sideBySide(other, canvas);
    tags.push('combined');
  } else if (arrangement < 0.18) {
    const container = random.pick(Object.keys(ANIMATED));
    const frames = [draw('photograph', options), canvas, draw('photograph', options)];
    const bytes = await encodeAnimation(random.chance(0.5) ? [canvas, ...frames] : frames, container, random.chance(0.5) ? [80, 900, 80, 80] : [200, 200, 200, 200]);
    return { kind, index, label, tags: [...tags, `animated-${container}`], format: ANIMATED[container], bytes };
  }
  const format = random.pick(FORMATS);
  return { kind, index, label, tags: [...tags, format], format, bytes: await encodeStill(canvas, format, random) };
}

export function planSamples({ prohibitedPerKind, harmlessPerKind, offset = 0 }) {
  return [
    ...KINDS.prohibited.flatMap(kind => Array.from({ length: prohibitedPerKind }, (_, index) => ({ kind, index: index + offset }))),
    ...KINDS.harmless.flatMap(kind => Array.from({ length: harmlessPerKind }, (_, index) => ({ kind, index: index + offset })))
  ];
}
