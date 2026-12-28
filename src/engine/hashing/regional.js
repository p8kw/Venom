import { aHash, dHash, pHash } from './perceptual.js';

// Overlapping windows. A crop or an added border changes some regions, the others keep matching.
const WINDOWS = [
  [0, 0, 0.6, 0.6], [0.4, 0, 0.6, 0.6], [0, 0.4, 0.6, 0.6], [0.4, 0.4, 0.6, 0.6],
  [0.2, 0.2, 0.6, 0.6], [0, 0, 1, 0.5], [0, 0.5, 1, 0.5]
];
// Centre crops: the same picture at another scale lines up with one of them.
const SCALES = [0.9, 0.8];

/** Global, regional and multi-scale fingerprint of one grayscale frame. */
export function fingerprint(gray, width, height) {
  const region = (left, top, w, h) => ({
    left: Math.floor(left * width),
    top: Math.floor(top * height),
    width: Math.max(1, Math.floor(w * width)),
    height: Math.max(1, Math.floor(h * height))
  });
  const whole = region(0, 0, 1, 1);
  return {
    p: pHash(gray, width, whole),
    d: dHash(gray, width, whole),
    a: aHash(gray, width, whole),
    regions: WINDOWS.map(window => pHash(gray, width, region(...window))),
    scales: SCALES.map(scale => pHash(gray, width, region((1 - scale) / 2, (1 - scale) / 2, scale, scale))),
    aspect: Number((width / height).toFixed(3))
  };
}
