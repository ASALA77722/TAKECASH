import { createApiServer } from './http.mjs';
import { openDatabase, closeDatabase } from './db.mjs';
import { createEncryptedBackup } from './backup.mjs';
import { validateProductionConfig } from './production-config.mjs';
import { finalizeExpiredContests, startInitialContest } from './leaderboard-service.mjs';

const productionConfig = validateProductionConfig();
const db = openDatabase(productionConfig?.databasePath);
const initial = db.prepare('SELECT id FROM leaderboard_contests ORDER BY cycle_number ASC LIMIT 1').get();
if (!initial && process.env.TAKECASH_AUTO_START_FIRST_CYCLE === 'true') {
  try {
    startInitialContest(db, null, 'startup-initial-cycle');
  } catch (error) {
    if (error?.code !== 'INSUFFICIENT_VERIFIED_FUNDS') throw error;
    console.warn(`Automatic initial cycle start refused: ${error.message}`);
  }
}

const server = createApiServer({
  database: db,
  staticDirectory: productionConfig?.staticDirectory ?? null,
});
const host = productionConfig?.host ?? process.env.TAKECASH_API_HOST ?? '0.0.0.0';
const port = productionConfig?.port ?? Number(process.env.TAKECASH_API_PORT ?? process.env.PORT ?? 3001);
const configuredFinalizeInterval = productionConfig?.finalizeIntervalMs ?? Number(process.env.TAKECASH_FINALIZE_INTERVAL_MS ?? 60_000);
const finalizeIntervalMs = Number.isFinite(configuredFinalizeInterval)
  ? Math.max(10_000, Math.min(configuredFinalizeInterval, 60 * 60 * 1000))
  : 60_000;
let backupInFlight = null;

function logFinalizationResult(result) {
  if (result.renewalStatus === 'blocked_insufficient_funds' && result.message) {
    console.warn(result.message);
    return;
  }
  console.log(`Cycle #${result.cycleNumber}: ${result.status}`);
}

async function runEncryptedBackup() {
  if (!productionConfig) return;
  if (backupInFlight) return backupInFlight;
  backupInFlight = createEncryptedBackup(db, {
    backupDirectory: productionConfig.backupDirectory,
    encryptionKey: productionConfig.backupKey,
    retentionCount: productionConfig.backupRetentionCount,
  });
  try {
    const result = await backupInFlight;
    console.info(`Encrypted SQLite backup completed: ${result.fileName} (schema v${result.schemaVersion}).`);
  } catch (error) {
    console.error('Encrypted SQLite backup failed:', error?.message ?? 'unknown error');
  } finally {
    backupInFlight = null;
  }
}

server.listen(port, host, () => {
  console.log(`TAKECASH API listening on ${host}:${port}`);
  if (productionConfig) {
    console.log(`Production static build served from ${productionConfig.staticDirectory}.`);
    console.log('HTTP registration remains disabled; no advertising provider, payment or payout is connected.');
    void runEncryptedBackup();
  } else {
    console.log('Advertising providers, external callbacks and payments are not connected.');
  }
  try {
    for (const result of finalizeExpiredContests(db)) logFinalizationResult(result);
  } catch (error) {
    console.error('Unable to process due contest finalization:', error?.message ?? 'unknown error');
  }
});

const finalizeTimer = setInterval(() => {
  try {
    for (const result of finalizeExpiredContests(db)) logFinalizationResult(result);
  } catch (error) {
    console.error('Unable to process due contest finalization:', error?.message ?? 'unknown error');
  }
}, Math.max(10_000, Math.min(finalizeIntervalMs, 60 * 60 * 1000)));
finalizeTimer.unref();

const backupTimer = productionConfig
  ? setInterval(() => { void runEncryptedBackup(); }, productionConfig.backupIntervalMs)
  : null;
backupTimer?.unref();

function shutdown(signal) {
  console.log(`Received ${signal}; closing API and database.`);
  clearInterval(finalizeTimer);
  if (backupTimer) clearInterval(backupTimer);
  server.close(async () => {
    try { await server.securityEmailService.flush(); } catch { /* Delivery failures are recorded without message data. */ }
    try { await backupInFlight; } catch { /* Backup errors were already logged. */ }
    closeDatabase(db);
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
