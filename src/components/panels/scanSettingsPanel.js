import { POLICY } from '../../../config/protection.js';
import { messages } from '../../utils/messages.js';
import { backButton, button, heading, lines, panel, row, select, separator } from '../layout.js';

const POLICY_ICONS = { strict: 'shield-check', scam: 'warning' };
const CATEGORY_ICONS = { mrbeast: 'owner', trading: 'visual-analysis', promotions: 'warning', transactions: 'database' };
const LAYER_ICONS = { ocr: 'image-scan', visual: 'visual-analysis', qr: 'qr-code', multiImage: 'image' };

export function scanSettingsPanel(icons, { settings }) {
  const { scanSettings: labels, policies, policyHints, categories, layers, buttons } = messages;
  const multiple = (id, placeholder, entries, chosen, images) => row(select(icons, {
    id, placeholder, minimum: 0, maximum: Object.keys(entries).length,
    options: Object.entries(entries).map(([value, label]) => ({ value, label, icon: images[value], selected: chosen.includes(value) }))
  }));
  const parts = [
    heading(icons, 'settings', labels.title),
    separator(),
    lines([
      [labels.policy, policies[settings.policy]],
      [labels.thresholds, `${settings.enforceThreshold}%`],
      [labels.review, `${settings.reviewThreshold}%`],
      [labels.correlation, `${settings.correlationSeconds} ${labels.seconds}`]
    ]),
    separator(),
    row(select(icons, {
      id: 'policy:choose',
      placeholder: labels.policyPlaceholder,
      options: Object.entries(policies).map(([value, label]) =>
        ({ value, label, icon: POLICY_ICONS[value], description: policyHints[value], selected: settings.policy === value }))
    }))
  ];
  // The categories only matter while the strict policy is active.
  if (settings.policy === POLICY.STRICT) {
    parts.push(multiple('categories:choose', labels.categoriesPlaceholder, categories, settings.categories, CATEGORY_ICONS));
  }
  parts.push(
    multiple('layers:choose', labels.layersPlaceholder, layers, settings.layers, LAYER_ICONS),
    separator(),
    row(button(icons, 'thresholds:ask', buttons.thresholds, 'limit'), backButton(icons, 'protection'))
  );
  return panel(...parts);
}
