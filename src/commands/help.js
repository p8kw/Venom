import { notice } from '../components/layout.js';
import { BoundedCache } from '../services/cache.js';
import { messages } from '../utils/messages.js';

// Members without access get one answer, not a way to make the bot flood a channel.
const answered = new BoundedCache({ maximum: 1_000, ttlMs: 15_000 });

export async function runHelp({ prefix, owners, icons, router, interface: interfaceRepository }, message) {
  const { guild, author } = message;
  if (!guild || author.bot || message.webhookId || message.content.trim().toLowerCase() !== `${prefix}help`) return;
  if (!owners.isOwner(author.id)) {
    if (answered.get(author.id)) return;
    answered.set(author.id, true);
    await message.reply(notice(icons, 'warning', messages.replies.denied, { visible: true }));
    return;
  }
  const panel = await message.reply(router.render('help', { guild, user: author }));
  interfaceRepository.bindPanel(panel.id, guild.id, author.id);
}
