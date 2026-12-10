import { validateProductionConfig } from './production-config.mjs';
import { startApiRuntime } from './api-runtime.mjs';

// The production CLI always runs the full deployment validation before opening
// the database or listening. Test-only listen overrides are not read from env.
const productionConfig = validateProductionConfig();
const runtime = await startApiRuntime({ productionConfig, env: process.env });
let shuttingDown = false;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; closing API and database.`);
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  void runtime.close().then(() => {
    clearTimeout(forceExit);
  }).catch((error) => {
    console.error('Unable to close API cleanly:', error?.message ?? 'unknown error');
    process.exitCode = 1;
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
