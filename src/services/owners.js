/** The main owner comes from .env. Additional owners are stored in the database and apply to every server. */
export class OwnerService {
  constructor({ repository, mainOwnerId }) {
    this.repository = repository;
    this.mainOwnerId = mainOwnerId;
    this.additional = new Set(repository.list().map(({ userId }) => userId));
    this.additional.delete(mainOwnerId);
  }

  isMainOwner(userId) {
    return userId === this.mainOwnerId;
  }

  isOwner(userId) {
    return this.isMainOwner(userId) || this.additional.has(userId);
  }

  /** Main owner first. */
  list() {
    return [this.mainOwnerId, ...this.additional];
  }

  /** Only the main owner may call this. Returns false when the member already is an owner. */
  add(userId, actorId) {
    this.#requireMainOwner(actorId);
    if (this.isOwner(userId)) return false;
    this.repository.add(userId, actorId);
    this.additional.add(userId);
    return true;
  }

  /** Returns false when the member is no additional owner. The main owner can never be removed. */
  remove(userId, actorId) {
    this.#requireMainOwner(actorId);
    if (!this.additional.has(userId)) return false;
    this.repository.remove(userId);
    this.additional.delete(userId);
    return true;
  }

  #requireMainOwner(actorId) {
    if (!this.isMainOwner(actorId)) throw new Error('Only the main owner may change owners');
  }
}
