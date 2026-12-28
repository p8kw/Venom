export class ViolationRepository {
  constructor(database) {
    this.insert = database.prepare(`INSERT OR IGNORE INTO violations (guild_id, user_id, message_id, channel_id, reason, score, created_at)
      VALUES (@guildId, @userId, @messageId, @channelId, @reason, @score, @createdAt)`);
    this.count = database.prepare('SELECT COUNT(*) FROM violations WHERE guild_id = ? AND user_id = ? AND settled = 0').pluck();
    this.settleAll = database.prepare('UPDATE violations SET settled = 1 WHERE guild_id = ? AND user_id = ? AND settled = 0');
    this.purge = database.prepare('DELETE FROM violations WHERE created_at < ?');
  }

  /** Returns the number of open violations, or null when this message was registered before. */
  register(violation) {
    const { changes } = this.insert.run({ ...violation, createdAt: Date.now() });
    return changes === 0 ? null : this.count.get(violation.guildId, violation.userId);
  }

  /** Called after a punishment was confirmed by Discord. */
  settle(guildId, userId) {
    this.settleAll.run(guildId, userId);
  }

  purgeOlderThan(timestamp) {
    return this.purge.run(timestamp).changes;
  }
}
