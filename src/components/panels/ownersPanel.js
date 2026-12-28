import { bold, messages } from '../../utils/messages.js';
import { backButton, heading, panel, row, separator, text } from '../layout.js';

const MAXIMUM_LISTED = 60;

export function ownersPanel(icons, { ownerIds }) {
  const [mainOwner, ...additional] = ownerIds;
  const entries = [`<@${mainOwner}> ${mainOwner} ${messages.owners.main}`, ...additional.slice(0, MAXIMUM_LISTED).map(id => `<@${id}> ${id}`)];
  return panel(
    heading(icons, 'owners', messages.owners.title),
    separator(),
    text(entries.map(bold).join('\n')),
    separator(),
    row(backButton(icons, 'help'))
  );
}
