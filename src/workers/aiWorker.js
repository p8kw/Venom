// Isolated process: turns normalized views into embeddings.

import path from 'node:path';
import { VisionEncoder } from '../engine/ai/inference.js';
import { serve } from './serve.js';

let encoder;

serve({
  async warm({ gpu }) {
    encoder ??= VisionEncoder.load(path.resolve(import.meta.dirname, '../../data/models'), { gpu });
    return { provider: (await encoder).provider };
  },
  async embed(params, views) {
    const loaded = await encoder;
    const buffers = [];
    for (const view of views) buffers.push(await loaded.embed(view));
    return { buffers };
  }
});
