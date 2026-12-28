// Isolated process: decodes untrusted bytes and returns normalized pixels plus cheap visual features.

import sharp from 'sharp';
import { files } from '../../config/security.js';
import { fingerprint } from '../engine/hashing/regional.js';
import { decodeFrames } from '../engine/vision/frameAnalyzer.js';
import { NormalizedFrame, toGrayscale } from '../engine/vision/normalizer.js';
import { chooseRegions, measureLayout } from '../engine/vision/pixelLayout.js';
import { detectQr } from '../engine/vision/qrDetector.js';
import { serve } from './serve.js';

const MODEL_SIDE = 256;
const LAYOUT_SIDE = 640;
const QR_SIDE = 1_280;

/** The first picture is several times slower than all others, so an own one goes through before it. */
async function rehearse() {
  const bytes = await sharp({ create: { width: 1_280, height: 720, channels: 3, background: '#334455' } }).png().toBuffer();
  await analyze({ format: 'png', limits: files, longSide: 1_600, maximum: 1, regions: 2, qr: true }, [bytes], { progress() {} });
}

/** Reports the pixels of all frames as soon as they exist, then the details of one frame after the other. */
async function analyze({ qr, regions, ...params }, [bytes], { progress }) {
  const { frames: sources, ...picture } = await decodeFrames(bytes, params);
  const frames = sources.map(({ rgba, width, height }) => {
    const frame = new NormalizedFrame(rgba, width, height);
    return { frame, layoutView: frame.scaled(LAYOUT_SIDE) };
  });
  progress({
    ...picture,
    frames: frames.map(({ frame: { width, height }, layoutView }) => ({
      width, height, fingerprint: fingerprint(toGrayscale(layoutView.rgb), layoutView.width, layoutView.height)
    }))
  }, frames.flatMap(({ frame }) => [frame.rgb(), frame.view(MODEL_SIDE, MODEL_SIDE)]));

  frames.forEach(({ frame, layoutView }, index) => {
    const layout = measureLayout(layoutView);
    const crops = chooseRegions(layout.panels, frame.width / frame.height, regions);
    const view = qr ? frame.scaled(QR_SIDE) : null;
    progress({ index, layout, qr: view && detectQr(toGrayscale(view.rgb), view.width, view.height) },
      crops.map(region => frame.view(MODEL_SIDE, MODEL_SIDE, region)));
  });
  return {};
}

serve({
  async warm() {
    await rehearse();
    return {};
  },
  analyze
});
