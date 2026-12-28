// Image-text similarity against the prompt bank. The text side is precomputed, so the bot only
// ever loads the vision encoder.

import { readFileSync } from 'node:fs';
import { cosine } from '../vision/visualMatcher.js';

const SHARPNESS = 90;
const { dimension, groups } = JSON.parse(readFileSync(new URL('./promptEmbeddings.json', import.meta.url), 'utf8'));

const bank = Object.entries(groups).map(([name, encoded]) => {
  const bytes = Buffer.from(encoded, 'base64');
  const values = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  return { name, prompts: Array.from({ length: values.length / dimension }, (_, index) => values.subarray(index * dimension, (index + 1) * dimension)) };
});

/** Probability per prompt group for one unit-length image embedding. */
export function scoreGroups(embedding) {
  const best = bank.map(({ prompts }) => Math.max(...prompts.map(prompt => cosine(embedding, prompt))));
  const maximum = Math.max(...best);
  const weights = best.map(value => Math.exp((value - maximum) * SHARPNESS));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return Object.fromEntries(bank.map(({ name }, index) => [name, weights[index] / total]));
}
