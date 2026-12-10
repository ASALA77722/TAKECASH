import { openDatabase, closeDatabase } from './db.mjs';
import { createEncryptedBackup } from './backup.mjs';
import { createApiServer } from './http.mjs';
import { finalizeExpiredContests, startInitialContest } from './leaderboard-service.mjs';
import { createPrivateDemoAccess } from './private-demo-access.mjs';

function logFinalizationResult(result) {
  if (result.renewalStatus === 'blocked_insufficient_funds' && result.message) {
    console.warn(result.message);
    return;
  }
  console.log(`Cycle #${result.cycleNumber}: ${result.status}`);
}

/**
 * Start the API runtime using already-validated production configuration.
 *
 * `testListenAddress` is an internal, non-environment test seam. When used with
 * a production configuration it is deliberately restricted to 127.0.0.1:0;
 * the production CLI never supplies it and production validation is unchanged.
 */
export async function startApiRuntime({
  env = process.env,
  productionConfig = null,
  testListenAddress = null,
} = {}) {
  if (env.NODE_ENV === 'production' && !productionConfig) {
    throw new Error('Production API startup requires a validated production configuration.');
  }

  if (testListenAddress !== null && (
    env.NODE_ENV !== 'production'
    || productionConfig?.host !== '0.0.0.0'
    || testListenAddress.host !== '127.0.0.1'
    || testListenAddress.port !== 0
  )) {
    throw new Error('The isolated production test listener must use validated configuration and bind exactly 127.0.0.1:0.');
  }

  const privateDemoAccess = createPrivateDemoAccess(env);
  if (env.TAKECASH_SYNTHETIC_PREVIEW === 'true' && !privateDemoAccess) {
    throw new Error('Synthetic leaderboard fixtures require the private-demo access gate.');
  }
  if (env.NODE_ENV === 'production' && privateDemoAccess && env.TAKECASH_DEMO_VOLUME_MOUNTED !== 'true') {
    throw new Error('Confirm the dedicated persistent private-demo volume before opening SQLite (TAKECASH_DEMO_VOLUME_MOUNTED=true).');
  }

  const database = openDatabase(productionConfig?.databasePath ?? env.TAKECASH_DATABASE_PATH);
  const initial = database.prepare('SELECT id FROM leaderboard_contests ORDER BY cycle_number ASC LIMIT 1').get();
  if (!initial && env.TAKECASH_AUTO_START_FIRST_CYCLE === 'true') {
    try {
      startInitialContest(database, null, 'startup-initial-cycle');
    } catch (error) {
      if (error?.code !== 'INSUFFICIENT_VERIFIED_FUNDS') throw error;
      console.warn(`Automatic initial cycle start refused: ${error.message}`);
    }
  }

  const server = createApiServer({
    database,
    staticDirectory: productionConfig?.staticDirectory ?? null,
    backupDirectory: productionConfig?.backupDirectory ?? null,
    env,
    privateDemoAccess,
  });
  const configuredHost = env.TAKECASH_API_HOST || '127.0.0.1';
  if (!productionConfig && configuredHost !== '127.0.0.1') {
    closeDatabase(database);
    throw new Error('Local API startup must bind to 127.0.0.1; use an Arena preview launcher for proxy access.');
  }

  const host = testListenAddress?.host ?? productionConfig?.host ?? configuredHost;
  const port = testListenAddress?.port
    ?? productionConfig?.port
    ?? Number(env.TAKECASH_API_PORT ?? env.PORT ?? 3001);
  const configuredFinalizeInterval = productionConfig?.finalizeIntervalMs
    ?? Number(env.TAKECASH_FINALIZE_INTERVAL_MS ?? 60_000);
  const finalizeIntervalMs = Number.isFinite(configuredFinalizeInterval)
    ? Math.max(10_000, Math.min(configuredFinalizeInterval, 60 * 60 * 1000))
    : 60_000;
  let backupInFlight = null;
  let finalizeTimer = null;
  let backupTimer = null;
  let closePromise = null;

  async function runEncryptedBackup() {
    if (!productionConfig) return;
    if (backupInFlight) return backupInFlight;
    backupInFlight = createEncryptedBackup(database, {
      backupDirectory: productionConfig.backupDirectory,
      staticDirectory: productionConfig.staticDirectory,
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

  try {
    await new Promise((resolve, reject) => {
      const onError = (error) => {
        server.removeListener('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        server.removeListener('error', onError);
        resolve();
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(port, host);
    });
  } catch (error) {
    closeDatabase(database);
    throw error;
  }

  const address = server.address();
  const actualHost = typeof address === 'object' && address !== null ? address.address : host;
  const actualPort = typeof address === 'object' && address !== null ? address.port : port;
  console.log(`TAKECASH API listening on ${actualHost}:${actualPort}`);
  if (productionConfig) {
    console.log(`Production static build served from ${productionConfig.staticDirectory}.`);
    console.log('HTTP registration remains disabled; no advertising provider, payment or payout is connected.');
    void runEncryptedBackup();
  } else {
    console.log('Advertising providers, external callbacks and payments are not connected.');
  }
  try {
    for (const result of finalizeExpiredContests(database)) logFinalizationResult(result);
  } catch (error) {
    console.error('Unable to process due contest finalization:', error?.message ?? 'unknown error');
  }

  finalizeTimer = setInterval(() => {
    try {
      for (const result of finalizeExpiredContests(database)) logFinalizationResult(result);
    } catch (error) {
      console.error('Unable to process due contest finalization:', error?.message ?? 'unknown error');
    }
  }, Math.max(10_000, Math.min(finalizeIntervalMs, 60 * 60 * 1000)));
  finalizeTimer.unref();

  if (productionConfig) {
    backupTimer = setInterval(() => { void runEncryptedBackup(); }, productionConfig.backupIntervalMs);
    backupTimer.unref();
  }

  async function close() {
    if (closePromise) return closePromise;
    closePromise = (async () => {
      if (finalizeTimer) clearInterval(finalizeTimer);
      if (backupTimer) clearInterval(backupTimer);
      if (server.listening) {
        await new Promise((resolve, reject) => {
          server.close((error) => error ? reject(error) : resolve());
        });
      }
      try { await server.securityEmailService.flush(); } catch { /* Delivery failures are recorded without message data. */ }
      try { await backupInFlight; } catch { /* Backup errors were already logged. */ }
      closeDatabase(database);
    })();
    return closePromise;
  }

  return {
    server,
    database,
    address,
    close,
  };
}
