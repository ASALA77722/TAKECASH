import { openDatabase, closeDatabase } from './db.mjs';

const database = openDatabase();
try {
  const applied = database.prepare('SELECT version, applied_at AS appliedAt FROM schema_migrations ORDER BY version').all();
  console.log(`SQLite ready: ${applied.length} migration(s) applied.`);
  for (const migration of applied) console.log(`  v${migration.version} · ${migration.appliedAt}`);
  console.log('No demo rows, advertising providers, users or payments were imported.');
} finally {
  closeDatabase(database);
}
