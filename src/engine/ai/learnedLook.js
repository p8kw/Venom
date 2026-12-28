// What the scam campaign and trading screens look like, learned from real pictures.
// It recognises a picture whose words are cut off, blurred or too small to read.

import { existsSync, readFileSync } from 'node:fs';
import { sigmoid } from '../confidence.js';

const file = new URL('./lookModel.json', import.meta.url);

export function unpackLooks(looks) {
  return Object.entries(looks).map(([name, { weights, bias, scale }]) => {
    const bytes = Buffer.from(weights, 'base64');
    return { name, bias, scale, weights: new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)) };
  });
}

const learned = existsSync(file) ? unpackLooks(JSON.parse(readFileSync(file, 'utf8')).looks) : [];

/** Probability per learned look for one unit-length image embedding. */
export function scoreLooks(embedding, models = learned) {
  return Object.fromEntries(models.map(({ name, bias, scale: [slope, intercept], weights }) => {
    let sum = bias;
    for (let index = 0; index < weights.length; index++) sum += weights[index] * embedding[index];
    return [name, sigmoid(slope * sum + intercept)];
  }));
}
