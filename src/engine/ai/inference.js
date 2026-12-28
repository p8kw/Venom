// SigLIP 2 vision encoder on ONNX Runtime. Runs inside the sandbox.

import path from 'node:path';
import ort from 'onnxruntime-node';
import { inference } from '../../../config/performance.js';
import { openCpuSession, openGpuSession } from './sessions.js';

const SIDE = 256;
const PLANE = SIDE * SIDE;

export class VisionEncoder {
  static async load(models, { gpu }) {
    const encoder = new VisionEncoder();
    const model = path.join(models, 'vision.onnx');
    encoder.session = await openCpuSession(model, inference.aiThreads);
    encoder.provider = 'cpu';
    if (gpu) await encoder.#tryGpu(model, encoder.session);
    // The first run is several times slower than all others, so it happens before the first picture.
    await encoder.embed(Buffer.alloc(PLANE * 3, 128));
    return encoder;
  }

  /** The GPU is only used after it reproduced the CPU result and was measurably faster. */
  async #tryGpu(model, cpu) {
    try {
      const { session: candidate, provider } = await openGpuSession(model);
      const sample = Buffer.from({ length: PLANE * 3 }, (_, index) => (index * 37 + (index >> 8) * 11) & 255);
      const timed = async session => {
        await this.#embed(session, sample);
        const started = performance.now();
        const vector = await this.#embed(session, sample);
        return { vector, elapsed: performance.now() - started };
      };
      const [reference, accelerated] = [await timed(cpu), await timed(candidate)];
      const agreement = reference.vector.reduce((sum, value, index) => sum + value * accelerated.vector[index], 0);
      if (agreement > 0.995 && accelerated.elapsed < reference.elapsed) {
        this.session = candidate;
        this.provider = provider;
      }
    } catch (error) {
      console.error(`GPU execution is not available, using the CPU: ${error.message}`);
    }
  }

  async #embed(session, rgb) {
    const input = new Float32Array(PLANE * 3);
    for (let index = 0; index < PLANE; index++) {
      input[index] = rgb[index * 3] / 127.5 - 1;
      input[PLANE + index] = rgb[index * 3 + 1] / 127.5 - 1;
      input[2 * PLANE + index] = rgb[index * 3 + 2] / 127.5 - 1;
    }
    const { pooler_output: output } = await session.run({ pixel_values: new ort.Tensor('float32', input, [1, 3, SIDE, SIDE]) });
    const vector = Float32Array.from(output.data);
    const norm = Math.hypot(...vector);
    return vector.map(value => value / norm);
  }

  /** Unit-length embedding of a 256x256 RGB view. */
  embed(rgb) {
    return this.#embed(this.session, rgb);
  }
}
