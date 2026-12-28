// The isolated decoding seen from the bot. Pixels arrive first, so that reading begins while the
// layout and QR codes are still searched.

import { ScanError } from '../../utils/errors.js';

/** Stands in for the layout until it is known. It speaks for nothing. */
export const UNKNOWN_LAYOUT = Object.freeze({ background: 0, candles: 0, badge: null, buttons: 0, panels: Object.freeze([]) });

/**
 * Returns { width, height, total, partial, frames: [{ width, height, fingerprint, picture, view, details }] }.
 * picture: RGB pixels, view: input of the vision model,
 * details: promise of { layout, qr, regions } with one more view per region.
 */
export function decodePicture(workers, bytes, params) {
  return new Promise((resolve, reject) => {
    let pending = null;
    const fail = error => {
      reject(error);
      for (const details of pending ?? []) details.reject(error);
    };
    workers.request('image', 'analyze', params, [bytes], {
      onProgress({ index, frames, ...result }, buffers) {
        if (!frames) {
          const { layout, qr } = result;
          pending[index].resolve({ layout, qr, regions: buffers });
        } else if (!pending) { // After a crash the request is repeated, and so are its pixels.
          pending = frames.map(() => Promise.withResolvers());
          // Nobody waits for the details of a frame that is not needed any more.
          for (const { promise } of pending) promise.catch(() => {});
          resolve({ ...result, frames: frames.map((frame, at) => ({ ...frame, picture: buffers[at * 2], view: buffers[at * 2 + 1], details: pending[at].promise })) });
        }
      }
    }).then(() => fail(new ScanError('WORKER_ERROR', 'The isolated image process sent an incomplete answer')), fail);
  });
}
