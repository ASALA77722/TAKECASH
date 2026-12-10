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

function applicationTables(database) {
  return database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'
  `).all().map((row) => row.name);
}

function inspectMigrationHistory(database, migrations, { allowFresh = false } = {}) {
  const hasLedger = Boolean(database.prepare(`
    SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'
  `).get());
  const tables = applicationTables(database);
  if (!hasLedger) {
    if (allowFresh && tables.length === 0) return { version: 0, appliedVersions: new Set() };
    throw new Error('SQLite schema migration ledger is missing; this database is not migrable by this server.');
  }

  const rows = database.prepare('SELECT version FROM schema_migrations ORDER BY version').all();
  if (!rows.length) {
    if (allowFresh && tables.length === 0) return { version: 0, appliedVersions: new Set() };
    throw new Error('SQLite schema migration ledger is empty for a non-empty database; manual review is required.');
  }

  const latestSupportedVersion = migrations.at(-1).version;
  const versions = rows.map((row) => row.version);
  for (const version of versions) {
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new Error(`SQLite schema version ${version} is too old or invalid to migrate safely.`);
    }
    if (version > latestSupportedVersion) {
      throw new Error(`Database schema version ${version} is newer than this server supports (${latestSupportedVersion}).`);
    }
  }
  versions.forEach((version, index) => {
    if (version !== index + 1) {
      throw new Error('SQLite schema migration history is incomplete; this database is not migrable by this server.');
    }
  });
  return { version: versions.at(-1), appliedVersions: new Set(versions) };
}

const REQUIRED_SCHEMA_COLUMNS = {
  users: ['id', 'email', 'pseudonym', 'role', 'state', 'created_at', 'email_verified_at'],
  auth_sessions: ['id', 'user_id', 'token_hash', 'expires_at', 'revoked_at'],
  leaderboard_contests: ['id', 'cycle_number', 'target_video_ads', 'validated_video_ads', 'phase'],
  contest_ad_events: ['id', 'contest_id', 'user_id', 'kind', 'state', 'payload_sha256'],
  contest_participants: ['contest_id', 'user_id', 'validated_video_ads'],
  contest_payouts: ['id', 'contest_id', 'user_id', 'amount_cents', 'state'],
  contest_funding_pool_reconciliations: ['id', 'amount_cents', 'provider_id'],
  financial_receipt_reversals: ['id', 'source_kind', 'amount_cents', 'reversal_type'],
  financial_receipt_reversal_reviews: ['id', 'reversal_id', 'decision', 'reviewer_user_id'],
  user_deletion_requests: ['id', 'user_id', 'status', 'submitted_at'],
  user_deletion_request_events: ['id', 'deletion_request_id', 'action', 'created_at'],
};

function validateRequiredSchema(database) {
  for (const [table, requiredColumns] of Object.entries(REQUIRED_SCHEMA_COLUMNS)) {
    const columns = new Set(database.prepare(`PRAGMA table_info("${table}")`).all().map((row) => row.name));
    if (!columns.size || requiredColumns.some((column) => !columns.has(column))) {
      throw new Error(`SQLite schema is incomplete: required table or columns are missing from ${table}.`);
    }
  }
}

export function getLatestSupportedSchemaVersion() {
  return loadMigrations().at(-1).version;
}

export function getDatabaseSchemaVersion(database) {
  return inspectMigrationHistory(database, loadMigrations()).version;
}

export function openDatabase(databasePath = process.env.TAKECASH_DATABASE_PATH ?? path.join(projectRoot, '.data', 'takecash.sqlite')) {
  if (databasePath !== ':memory:') mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });

  const database = new Database(databasePath, { timeout: 5_000 });
  try {
    database.pragma('foreign_keys = ON');
    database.pragma('busy_timeout = 5000');
    const migrations = loadMigrations();
    const migrationState = inspectMigrationHistory(database, migrations, { allowFresh: true });
    if (migrationState.version === 0) {
      database.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)');
    }
    if (databasePath !== ':memory:') {
      database.pragma('journal_mode = WAL');
      database.pragma('synchronous = FULL');
    }

    for (const migration of migrations) {
      if (migrationState.appliedVersions.has(migration.version)) continue;
      const migrationSql = readFileSync(migration.path, 'utf8');
      database.transaction(() => {
        database.exec(migrationSql);
        database.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, new Date().toISOString());
      }).immediate();
    }
    validateRequiredSchema(database);

    if (databasePath !== ':memory:') {
      const absolutePath = path.resolve(databasePath);
      chmodSync(absolutePath, 0o600);
      for (const suffix of ['-wal', '-shm']) {
        try { chmodSync(`${absolutePath}${suffix}`, 0o600); } catch { /* WAL/SHM may not exist until first write. */ }
      }
    }
    return database;
  } catch (error) {
    if (database.open) database.close();
    throw error;
  }
}

export function closeDatabase(database) {
  if (database?.open) database.close();
}
