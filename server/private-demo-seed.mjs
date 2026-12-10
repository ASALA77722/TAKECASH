import Database from 'better-sqlite3';
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendAudit } from './audit.mjs';
import { closeDatabase, getDatabaseSchemaVersion, getLatestSupportedSchemaVersion, openDatabase } from './db.mjs';
import { createPrivateDemoAccess } from './private-demo-access.mjs';
import { createId, hashPassword, normalizeEmail, validatePassword } from './security.mjs';
import { validateProductionConfig } from './production-config.mjs';
import { isPathWithin } from './path-safety.mjs';

export const PRIVATE_DEMO_SEED_CONFIRMATION = 'I_CONFIRM_NEW_PRIVATE_DEMO_DATABASE';
export const PRIVATE_DEMO_MEMBER_PSEUDONYM = 'SYNTHÉTIQUE · MEMBRE TEST';

function assertDemoSeedEnabled(env) {
  if (env.TAKECASH_PRIVATE_DEMO !== 'true' || !createPrivateDemoAccess(env)) {
    throw new Error('The private-demo access gate must be enabled before seeding a demo account.');
  }
  if (env.TAKECASH_SYNTHETIC_PREVIEW !== 'true') {
    throw new Error('TAKECASH_SYNTHETIC_PREVIEW=true is required for synthetic demo accounts.');
  }
  if (env.TAKECASH_ENABLE_MEMBER_REGISTRATION === 'true') {
    throw new Error('Public member registration must remain disabled in the private demo.');
  }
  if (env.TAKECASH_DEMO_SEED_CONFIRM !== PRIVATE_DEMO_SEED_CONFIRMATION) {
    throw new Error('Set the explicit private-demo seed confirmation before creating the test account.');
  }
}

function assertDatabaseIsEmpty(database) {
  const tables = database.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'
  `).all().map((row) => row.name);
  const nonEmpty = tables.filter((name) => {
    const quotedName = `"${String(name).replaceAll('"', '""')}"`;
    return database.prepare(`SELECT 1 FROM ${quotedName} LIMIT 1`).get();
  });
  if (nonEmpty.length) {
    throw new Error(`Refusing to seed a database containing existing records (${nonEmpty.slice(0, 5).join(', ')}).`);
  }
}

export async function seedPrivateDemoMember(database, { env = process.env, now = Date.now() } = {}) {
  assertDemoSeedEnabled(env);
  assertDatabaseIsEmpty(database);

  const email = normalizeEmail(env.TAKECASH_DEMO_MEMBER_EMAIL);
  const password = env.TAKECASH_DEMO_MEMBER_PASSWORD;
  if (!email || !email.endsWith('.invalid')) {
    throw new Error('TAKECASH_DEMO_MEMBER_EMAIL must use the reserved .invalid domain.');
  }
  if (!validatePassword(password, { email })) {
    throw new Error('TAKECASH_DEMO_MEMBER_PASSWORD must meet the existing account password policy.');
  }

  const passwordData = await hashPassword(password, { email });
  const userId = createId();
  const timestamp = new Date(now).toISOString();
  database.transaction(() => {
    database.prepare(`
      INSERT INTO users (
        id, email, pseudonym, password_salt, password_hash,
        password_n, password_r, password_p, role, state,
        created_at, updated_at, email_verified_at, email_verification_required
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'member', 'active', ?, ?, ?, 0)
    `).run(
      userId,
      email,
      PRIVATE_DEMO_MEMBER_PSEUDONYM,
      passwordData.salt,
      passwordData.hash,
      passwordData.n,
      passwordData.r,
      passwordData.p,
      timestamp,
      timestamp,
      timestamp,
    );
    appendAudit(database, {
      actorUserId: userId,
      action: 'demo.synthetic_member_seeded',
      targetKind: 'user',
      targetId: userId,
      reason: 'SYNTHÉTIQUE uniquement; compte de démonstration sans donnée personnelle réelle.',
      requestId: 'private-demo-seed-member',
    });
  }).immediate();

  return { userId, email, pseudonym: PRIVATE_DEMO_MEMBER_PSEUDONYM };
}

function assertSafeDatabaseTarget(databasePath, projectRoot) {
  if (!path.isAbsolute(databasePath)) throw new Error('TAKECASH_DATABASE_PATH must be absolute for private-demo seeding.');
  const realProjectRoot = realpathSync(projectRoot);
  if (isPathWithin(realProjectRoot, databasePath)) {
    throw new Error('Private-demo seeding refuses every database path inside the repository, including .data.');
  }
  if (existsSync(databasePath)) {
    const fileInfo = lstatSync(databasePath);
    if (fileInfo.isSymbolicLink() || !fileInfo.isFile()) {
      throw new Error('The private-demo database path must be a regular file, never a symlink or special file.');
    }
    const readOnly = new Database(databasePath, { readonly: true, fileMustExist: true });
    try {
      const tables = readOnly.prepare(`
        SELECT name FROM sqlite_master
        WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations'
      `).all().map((row) => row.name);
      if (tables.some((name) => {
        const quotedName = `"${String(name).replaceAll('"', '""')}"`;
        return readOnly.prepare(`SELECT 1 FROM ${quotedName} LIMIT 1`).get();
      })) {
        throw new Error('The private-demo target database already contains application records.');
      }
      if (tables.length) {
        const version = getDatabaseSchemaVersion(readOnly);
        if (version !== getLatestSupportedSchemaVersion()) {
          throw new Error('The private-demo seeder only accepts a fresh or current-schema empty database.');
        }
      }
    } finally {
      readOnly.close();
    }
  } else if (existsSync(`${databasePath}-wal`) || existsSync(`${databasePath}-shm`)) {
    throw new Error('Refusing a missing database path with pre-existing SQLite sidecar files.');
  }
}

export async function runPrivateDemoSeed(env = process.env) {
  const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  if (env.NODE_ENV !== 'production') throw new Error('The remote private-demo seed command only runs in production mode.');
  if (env.TAKECASH_DEMO_VOLUME_MOUNTED !== 'true') {
    throw new Error('Confirm that a new, dedicated persistent demo volume is mounted before seeding.');
  }
  assertDemoSeedEnabled(env);
  const productionConfig = validateProductionConfig(env, projectRoot);
  if (!productionConfig) throw new Error('A fully validated production-style configuration is required for the one-off seed task.');
  assertSafeDatabaseTarget(productionConfig.databasePath, projectRoot);

  let database;
  try {
    database = openDatabase(productionConfig.databasePath);
    const seededAccount = await seedPrivateDemoMember(database, { env });
    console.log(JSON.stringify({
      result: 'seeded',
      syntheticOnly: true,
      account: { email: seededAccount.email, pseudonym: seededAccount.pseudonym, role: 'member' },
      rankingFixture: 'GET /api/leaderboard/public (display-only; not written to SQLite)',
      adminAccountsCreated: 0,
      providerEventsCreated: 0,
      paymentRecordsCreated: 0,
    }, null, 2));
    return seededAccount;
  } finally {
    closeDatabase(database);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runPrivateDemoSeed().catch((error) => {
    console.error(error?.message ?? 'Private demo account creation failed.');
    process.exitCode = 1;
  });
}
