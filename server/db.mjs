import Database from 'better-sqlite3';
import { chmodSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationDirectory = path.join(projectRoot, 'database', 'sqlite');

function loadMigrations() {
  const migrations = readdirSync(migrationDirectory)
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/i.test(name))
    .sort()
    .map((name) => ({
      version: Number(name.slice(0, 3)),
      path: path.join(migrationDirectory, name),
    }));
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) throw new Error('SQLite migrations must be contiguous and start at version 001.');
  });
  if (!migrations.length) throw new Error('No SQLite migrations were found.');
  return migrations;
}

export function openDatabase(databasePath = process.env.TAKECASH_DATABASE_PATH ?? path.join(projectRoot, '.data', 'takecash.sqlite')) {
  if (databasePath !== ':memory:') mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

  const database = new Database(databasePath, { timeout: 5_000 });
  database.pragma('foreign_keys = ON');
  database.pragma('busy_timeout = 5000');
  if (databasePath !== ':memory:') {
    database.pragma('journal_mode = WAL');
    database.pragma('synchronous = FULL');
  }

  database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
  const migrations = loadMigrations();
  const latestSupportedVersion = migrations.at(-1).version;
  const latestVersion = database.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations').get().version;
  if (latestVersion > latestSupportedVersion) {
    database.close();
    throw new Error(`Database schema version ${latestVersion} is newer than this server supports (${latestSupportedVersion}).`);
  }
  const appliedVersions = new Set(database.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version));
  for (const migration of migrations) {
    if (appliedVersions.has(migration.version)) continue;
    const migrationSql = readFileSync(migration.path, 'utf8');
    database.transaction(() => {
      database.exec(migrationSql);
      database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, new Date().toISOString());
    }).immediate();
  }

  if (databasePath !== ':memory:') {
    const absolutePath = path.resolve(databasePath);
    chmodSync(absolutePath, 0o600);
    for (const suffix of ['-wal', '-shm']) {
      try { chmodSync(`${absolutePath}${suffix}`, 0o600); } catch { /* WAL/SHM may not exist until first write. */ }
    }
  }
  return database;
}

export function closeDatabase(database) {
  if (database?.open) database.close();
}
