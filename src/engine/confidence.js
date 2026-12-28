// Calibrated linear evidence models. The numbers come from config/calibration.json, which
// were fitted on labelled pictures and are never edited by hand.

export const sigmoid = value => 1 / (1 + Math.exp(-value));

/** Weighted sum of the evidence. Unknown features count as absent. */
export function scoreEvidence({ bias, weights }, features) {
  let sum = bias;
  for (const [name, weight] of Object.entries(weights)) sum += weight * (features[name] ?? 0);
  return sum;
}

/** Probability of one target. */
export function evaluateModel(model, features) {
  const [slope, intercept] = model.scale;
  return sigmoid(slope * scoreEvidence(model, features) + intercept);
}

const VISUAL_SUPPORT = 0.25;
const LOOK_SUPPORT = 0.6;
const LAYOUT_SUPPORT = 0.45;
const RELATION_SUPPORT = 0.35;

/**
 * Counts independent pieces of evidence for a target. A relation joins at least two different
 * concepts and counts twice, a single word counts once, and so does everything the vision model sees.
 * Automatic punishment needs two.
 */
export function measureSupport(names, features) {
  const evidence = [];
  let relation = false;
  let concept = false;
  let visual = 0;
  let look = false;
  let layout = false;
  let code = false;
  for (const name of names) {
    const value = features[name] ?? 0;
    const [family, detail] = name.split('.');
    if (family === 'relation' && value >= RELATION_SUPPORT) {
      relation = true;
      evidence.push(`TEXT_RELATION:${detail}`);
    } else if (family === 'concept' && value > 0) {
      concept = true;
      evidence.push(`TEXT_CONCEPT:${detail}`);
    } else if (family === 'visual') {
      visual += value;
      if (value >= 0.1) evidence.push(`VISUAL:${detail}`);
    } else if (family === 'look' && value >= LOOK_SUPPORT) {
      look = true;
      evidence.push(`LOOK:${detail}`);
    } else if (family === 'layout' && value >= LAYOUT_SUPPORT) {
      layout = true;
      evidence.push(`LAYOUT:${detail}`);
    } else if (family === 'qr' && value >= LAYOUT_SUPPORT) {
      code = true;
      evidence.push('QR_CODE');
    }
  }
  const count = (relation ? 2 : Number(concept)) + Number(look || visual >= VISUAL_SUPPORT) + Number(layout) + Number(code);
  return { count, evidence };
}
