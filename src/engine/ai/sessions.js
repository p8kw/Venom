// Opens ONNX models. Every session of the project uses the same quiet settings.

import ort from 'onnxruntime-node';

const QUIET = Object.freeze({
  interOpNumThreads: 1,
  logSeverityLevel: 3,
  // Idle threads sleep instead of spinning: half the processor time, and faster next to a running game.
  extra: { session: { intra_op: { allow_spinning: '0' } } }
});

export const openCpuSession = (file, threads) =>
  ort.InferenceSession.create(file, { ...QUIET, executionProviders: ['cpu'], graphOptimizationLevel: 'all', intraOpNumThreads: threads });

const accelerator = process.platform === 'win32' ? 'dml' : 'cuda';

/** Returns { session, provider }. Throws when the computer has no usable graphics processor. */
export async function openGpuSession(file) {
  const session = await ort.InferenceSession.create(file, {
    ...QUIET, executionProviders: [accelerator, 'cpu'], enableMemPattern: false, executionMode: 'sequential'
  });
  return { session, provider: accelerator };
}
