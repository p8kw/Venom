import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations } from './migrations/index.js';

function migrate(database) {
  const current = database.pragma('user_version', { simple: true });
  const newest = migrations.at(-1).version;
  if (current > newest) throw new Error(`Database version ${current} is newer than this bot understands (${newest})`);
  for (const { version, statements } of migrations) {
    if (version <= current) continue;
    database.transaction(() => {
      database.exec(statements);
      database.pragma(`user_version = ${version}`);
    })();
  }
}

/** Opens the database and brings its schema up to date. ":memory:" is used by the tests. */
export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const database = new Database(file);
  database.pragma('journal_mode = WAL');
  database.pragma('synchronous = NORMAL');
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 3000');
  migrate(database);
  return database;
}
