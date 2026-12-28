// One picture from its address to a finished analysis.

import { decisiveTargets } from '../engine/detection.js';
import { canUseRendition } from '../security/gateway.js';

export class Scanner {
  constructor({ gateway, engine, layers }) {
    this.gateway = gateway;
    this.engine = engine;
    // Switched off in .env means off everywhere.
    this.layers = layers;
  }

  layersFor(settings) {
    const wanted = Object.fromEntries(['ocr', 'visual', 'qr'].map(name => [name, this.layers[name] && settings.layers.includes(name)]));
    // The server may only want the one layer that .env switched off.
    return wanted.ocr || wanted.visual ? wanted : { ...wanted, ocr: this.layers.ocr, visual: this.layers.visual };
  }

  /**
   * Returns { analysis, payload, timings }. When the original is refused or cannot be decoded, the
   * copy that Discord itself renders for its clients is examined instead.
   */
  async scan(picture, settings) {
    try {
      return await this.#run(picture, settings, {});
    } catch (error) {
      if (!canUseRendition(error)) throw error;
      try {
        const result = await this.#run(picture, settings, { rendition: true });
        return error.code === 'MALWARE_DETECTED' ? { ...result, payload: 'Malware' } : result;
      } catch {
        throw error;
      }
    }
  }

  async #run(picture, settings, options) {
    const image = await this.gateway.admit(picture, options);
    const analysis = await this.engine.analyze(image, {
      scan: settings.scan, layers: this.layersFor(settings), decisive: decisiveTargets(settings)
    });
    return { analysis, payload: image.payload, timings: { ...image.timings, analysis: analysis.processingTimeMs } };
  }
}
