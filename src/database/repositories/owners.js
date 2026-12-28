export class OwnerRepository {
  constructor(database) {
    this.selectAll = database.prepare('SELECT user_id AS userId, added_by AS addedBy, added_at AS addedAt FROM owners ORDER BY added_at');
    this.insert = database.prepare('INSERT OR IGNORE INTO owners (user_id, added_by, added_at) VALUES (?, ?, ?)');
    this.delete = database.prepare('DELETE FROM owners WHERE user_id = ?');
  }

  list() {
    return this.selectAll.all();
  }

  add(userId, addedBy) {
    return this.insert.run(userId, addedBy, Date.now()).changes === 1;
  }

  remove(userId) {
    return this.delete.run(userId).changes === 1;
  }
}
