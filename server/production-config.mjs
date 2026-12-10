import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { decodeBackupEncryptionKey } from './backup.mjs';
import { decodeMfaEncryptionKey } from './admin-mfa.mjs';
import { isPathWithin, pathsOverlap, resolvePathWithExistingAncestor } from './path-safety.mjs';

function requireAbsolutePath(name, value, expectedType = null) {
  if (typeof value !== 'string' || !path.isAbsolute(value)) {
    throw new Error(`${name} must be an explicit absolute path on a persistent mount in production.`);
  }
  const resolved = resolvePathWithExistingAncestor(value, name);
  if (resolved.exists && expectedType === 'directory' && !resolved.stat.isDirectory()) {
    throw new Error(`${name} must resolve to a directory.`);
  }
  if (resolved.exists && expectedType === 'file' && !resolved.stat.isFile()) {
    throw new Error(`${name} must resolve to a file path, not a directory or special file.`);
  }
  return resolved.path;
}

function parseOrigin(name, value) {
  if (typeof value !== 'string' || !value) throw new Error(`${name} is required in production.`);
  const origin = new URL(value);
  if (origin.protocol !== 'https:' || origin.origin !== value) {
    throw new Error(`${name} must be an exact HTTPS origin without a path or trailing slash.`);
  }
  return origin.origin;
}

function parseInteger(name, value, defaultValue, minimum, maximum) {
  const parsed = value === undefined || value === '' ? defaultValue : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`);
  }
  return parsed;
}

export function validateProductionConfig(env = process.env, projectRoot = path.resolve('.')) {
  if (env.NODE_ENV !== 'production') return null;

  if (env.TAKECASH_COOKIE_SECURE !== 'true') throw new Error('Production requires TAKECASH_COOKIE_SECURE=true.');
  if (env.TAKECASH_TRUST_PROXY !== 'true') throw new Error('Production requires a trusted HTTPS reverse proxy and TAKECASH_TRUST_PROXY=true.');

  const databasePath = requireAbsolutePath('TAKECASH_DATABASE_PATH', env.TAKECASH_DATABASE_PATH, 'file');
  const backupDirectory = requireAbsolutePath('TAKECASH_BACKUP_DIR', env.TAKECASH_BACKUP_DIR, 'directory');
  if (pathsOverlap(databasePath, backupDirectory)) {
    throw new Error('SQLite database and backup directory paths must be disjoint.');
  }

  const publicOrigin = parseOrigin('TAKECASH_PUBLIC_ORIGIN', env.TAKECASH_PUBLIC_ORIGIN);
  const allowedOrigins = String(env.TAKECASH_ALLOWED_ORIGINS ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);
  if (!allowedOrigins.includes(publicOrigin)) throw new Error('TAKECASH_ALLOWED_ORIGINS must include TAKECASH_PUBLIC_ORIGIN.');
  for (const value of allowedOrigins) parseOrigin('TAKECASH_ALLOWED_ORIGINS entry', value);

  if (typeof env.TAKECASH_RATE_LIMIT_SECRET !== 'string' || Buffer.byteLength(env.TAKECASH_RATE_LIMIT_SECRET, 'utf8') < 32) {
    throw new Error('TAKECASH_RATE_LIMIT_SECRET must contain at least 32 random bytes.');
  }
  const backupKey = decodeBackupEncryptionKey(env.TAKECASH_BACKUP_ENCRYPTION_KEY);
  const mfaKey = decodeMfaEncryptionKey(env.TAKECASH_MFA_ENCRYPTION_KEY);
  const backupIntervalMs = parseInteger('TAKECASH_BACKUP_INTERVAL_MS', env.TAKECASH_BACKUP_INTERVAL_MS, 86_400_000, 60_000, 30 * 86_400_000);
  const backupRetentionCount = parseInteger('TAKECASH_BACKUP_RETENTION_COUNT', env.TAKECASH_BACKUP_RETENTION_COUNT, 14, 2, 365);
  const finalizeIntervalMs = parseInteger('TAKECASH_FINALIZE_INTERVAL_MS', env.TAKECASH_FINALIZE_INTERVAL_MS, 60_000, 10_000, 60 * 60 * 1000);
  const port = parseInteger('PORT/TAKECASH_API_PORT', env.TAKECASH_API_PORT ?? env.PORT, 3001, 1, 65_535);
  const host = env.TAKECASH_API_HOST || '0.0.0.0';
  if (host !== '0.0.0.0') throw new Error('Production TAKECASH_API_HOST must be 0.0.0.0 so the platform proxy can reach the service.');
  const projectRootResolution = resolvePathWithExistingAncestor(path.resolve(projectRoot), 'Project root');
  if (!projectRootResolution.exists || !projectRootResolution.stat.isDirectory()) {
    throw new Error('Project root must resolve to an existing directory.');
  }
  const realProjectRoot = projectRootResolution.path;
  const publicBuildDirectory = path.join(realProjectRoot, 'dist');
  if (env.TAKECASH_STATIC_DIR && !path.isAbsolute(env.TAKECASH_STATIC_DIR)) {
    throw new Error('TAKECASH_STATIC_DIR must be an absolute path to the public dist build directory.');
  }
  const configuredStaticDirectory = path.resolve(env.TAKECASH_STATIC_DIR || publicBuildDirectory);
  if (configuredStaticDirectory !== publicBuildDirectory) {
    throw new Error('TAKECASH_STATIC_DIR must point exactly to the public dist build directory.');
  }
  const staticResolution = resolvePathWithExistingAncestor(configuredStaticDirectory, 'TAKECASH_STATIC_DIR');
  if (!staticResolution.exists || !staticResolution.stat.isDirectory()) {
    throw new Error(`Production static build not found at ${configuredStaticDirectory}; run npm run build first.`);
  }
  if (staticResolution.isSymbolicLink) {
    throw new Error('The public dist build directory must not be a symlink to another location.');
  }
  const staticDirectory = staticResolution.path;
  if (staticDirectory !== publicBuildDirectory) {
    throw new Error('The public dist build directory must resolve to the project dist directory.');
  }
  const indexPath = path.join(staticDirectory, 'index.html');
  const indexResolution = resolvePathWithExistingAncestor(indexPath, 'Production static index');
  if (!existsSync(indexPath) || !statSync(indexPath).isFile()
    || !isPathWithin(staticDirectory, indexResolution.path)) {
    throw new Error(`Production static build not found at ${indexPath}; run npm run build first.`);
  }
  if (pathsOverlap(backupDirectory, staticDirectory)) {
    throw new Error('TAKECASH_BACKUP_DIR must not overlap dist; backups and backup ancestors/descendants cannot be served by the site.');
  }
  if (isPathWithin(staticDirectory, databasePath)) {
    throw new Error('TAKECASH_DATABASE_PATH must not be inside the public static dist directory.');
  }
  if (env.TAKECASH_AUTO_START_FIRST_CYCLE === 'true') {
    throw new Error('Production must not auto-open cycle #1 before a human launch review.');
  }

  return {
    databasePath,
    backupDirectory,
    backupKey,
    backupIntervalMs,
    backupRetentionCount,
    finalizeIntervalMs,
    publicOrigin,
    allowedOrigins,
    host,
    port,
    staticDirectory,
  };
}
