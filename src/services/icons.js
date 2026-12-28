// Uploads the white icons as emojis of the Discord application and remembers their real IDs.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { projectRoot } from '../security/sandbox/runtime.js';
import { sha256 } from '../engine/hashing/sha256.js';
import { logger } from '../utils/logger.js';

const directory = path.join(projectRoot, 'assets', 'icons');
const emojiName = name => `v_${name.replaceAll('-', '_')}`;

export class IconService {
  #ids = new Map();

  constructor(repository) {
    this.repository = repository;
  }

  /** Uploads missing or changed icons. Without an icon the interface still works, it only shows no picture. */
  async synchronize(application) {
    const stored = new Map(this.repository.icons().map(icon => [icon.name, icon]));
    const online = await application.emojis.fetch();
    let uploaded = 0;
    for (const file of await listIcons()) {
      const content = await readFile(file.path);
      const hash = sha256(content);
      const known = stored.get(file.name);
      const existing = online.get(known?.emojiId) ?? online.find(emoji => emoji.name === emojiName(file.name));
      try {
        if (existing && known?.emojiId === existing.id && known.contentHash === hash) {
          // Keeps the ID, so messages that already show the icon stay intact.
          if (existing.name !== emojiName(file.name)) await existing.edit({ name: emojiName(file.name) });
          this.#ids.set(file.name, existing.id);
          continue;
        }
        if (existing && known && known.contentHash !== hash) await existing.delete();
        const emoji = existing && (!known || known.contentHash === hash)
          ? existing
          : await application.emojis.create({ attachment: content, name: emojiName(file.name) });
        if (emoji !== existing) uploaded++;
        this.repository.saveIcon(file.name, emoji.id, hash);
        this.#ids.set(file.name, emoji.id);
      } catch (error) {
        logger.warn('Icon could not be uploaded', { icon: file.name, error });
      }
    }
    logger.info('Icons are ready', { available: this.#ids.size, uploaded });
  }

  /** Icon for text, followed by a space, or nothing when it is not available. */
  text(name) {
    const id = this.#ids.get(name);
    return id ? `<:${emojiName(name)}:${id}> ` : '';
  }

  /** Adds the icon to a button or select option. */
  decorate(builder, name) {
    const id = this.#ids.get(name);
    return id ? builder.setEmoji({ id, name: emojiName(name) }) : builder;
  }
}

/** Every PNG below assets/icons as { name, path }. */
export async function listIcons() {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return entries.filter(entry => entry.isFile() && entry.name.endsWith('.png'))
    .map(entry => ({ name: entry.name.slice(0, -4), path: path.join(entry.parentPath, entry.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
