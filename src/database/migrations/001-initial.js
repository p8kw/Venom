export default {
  version: 1,
  statements: `
    CREATE TABLE owners (
      user_id TEXT PRIMARY KEY,
      added_by TEXT NOT NULL,
      added_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE guild_settings (
      guild_id TEXT PRIMARY KEY,
      settings TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE exemptions (
      guild_id TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('member', 'role', 'channel')),
      target_id TEXT NOT NULL,
      added_by TEXT NOT NULL,
      added_at INTEGER NOT NULL,
      PRIMARY KEY (guild_id, kind, target_id)
    ) STRICT;

    CREATE TABLE log_channels (
      guild_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      PRIMARY KEY (guild_id, kind)
    ) STRICT;

    CREATE TABLE violations (
      id INTEGER PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      score INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      settled INTEGER NOT NULL DEFAULT 0,
      UNIQUE (guild_id, message_id)
    ) STRICT;
    CREATE INDEX violations_open ON violations (guild_id, user_id) WHERE settled = 0;

    CREATE TABLE detections (
      id INTEGER PRIMARY KEY,
      guild_id TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      cache_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      score INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      embedding BLOB,
      analysis TEXT NOT NULL,
      model_version TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (guild_id, cache_key)
    ) STRICT;
    CREATE INDEX detections_age ON detections (created_at);

    CREATE TABLE image_references (
      id INTEGER PRIMARY KEY,
      sha256 TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      safe INTEGER NOT NULL,
      fingerprint TEXT NOT NULL,
      embedding BLOB,
      model_version TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      approved_at INTEGER NOT NULL
    ) STRICT;

    CREATE TABLE icons (
      name TEXT PRIMARY KEY,
      emoji_id TEXT NOT NULL,
      content_hash TEXT NOT NULL
    ) STRICT;

    CREATE TABLE panels (
      message_id TEXT PRIMARY KEY,
      guild_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    ) STRICT;
  `
};
