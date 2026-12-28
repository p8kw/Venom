/** State of the Discord interface: uploaded icons and the member each panel belongs to. */
export class InterfaceRepository {
  constructor(database) {
    this.selectIcons = database.prepare('SELECT name, emoji_id AS emojiId, content_hash AS contentHash FROM icons');
    this.upsertIcon = database.prepare(`INSERT INTO icons (name, emoji_id, content_hash) VALUES (?, ?, ?)
      ON CONFLICT (name) DO UPDATE SET emoji_id = excluded.emoji_id, content_hash = excluded.content_hash`);
    this.insertPanel = database.prepare('INSERT OR REPLACE INTO panels (message_id, guild_id, user_id, created_at) VALUES (?, ?, ?, ?)');
    this.selectPanel = database.prepare('SELECT user_id FROM panels WHERE message_id = ? AND guild_id = ?').pluck();
    this.purge = database.prepare('DELETE FROM panels WHERE created_at < ?');
  }

  icons() {
    return this.selectIcons.all();
  }

  saveIcon(name, emojiId, contentHash) {
    this.upsertIcon.run(name, emojiId, contentHash);
  }

  bindPanel(messageId, guildId, userId) {
    this.insertPanel.run(messageId, guildId, userId, Date.now());
  }

  panelOwner(messageId, guildId) {
    return this.selectPanel.get(messageId, guildId) ?? null;
  }

  purgePanelsOlderThan(timestamp) {
    return this.purge.run(timestamp).changes;
  }
}
