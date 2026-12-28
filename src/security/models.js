// Checks the local model files against the pinned hashes. A changed file is never loaded.

import path from 'node:path';
import { models } from '../../config/models.js';
import { SetupError } from '../utils/errors.js';
import { hashFile, projectRoot } from './sandbox/runtime.js';

export const modelPath = name => path.join(projectRoot, 'data', 'models', name);

/** Returns 'valid', 'missing' or 'changed'. */
export async function inspectModel({ name, sha256 }) {
  try {
    return await hashFile(modelPath(name)) === sha256 ? 'valid' : 'changed';
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing';
    throw error;
  }
}

/** layers: { ocr, visual }. Throws unless every model of the enabled layers is present and unchanged. */
export async function requireModels(layers) {
  for (const [layer, files] of Object.entries(models)) {
    if (!layers[layer]) continue;
    for (const file of files) {
      const state = await inspectModel(file);
      if (state !== 'valid') throw new SetupError(`Model file ${file.name} is ${state}, run "npm run setup"`);
    }
  }
}
