import { validateProductionConfig } from '../../production-config.mjs';
import { startApiRuntime } from '../../api-runtime.mjs';

const productionConfig = validateProductionConfig(process.env, process.cwd());
if (!productionConfig) throw new Error('This isolated runner requires NODE_ENV=production.');

const runtime = await startApiRuntime({
  env: process.env,
  productionConfig,
  testListenAddress: { host: '127.0.0.1', port: 0 },
});
process.stdout.write(`TAKECASH_TEST_READY ${JSON.stringify(runtime.address)}\n`);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await runtime.close();
}

process.on('SIGTERM', () => {
  void shutdown().catch((error) => {
    console.error('Isolated API shutdown failed:', error?.message ?? 'unknown error');
    process.exitCode = 1;
  });
});
process.on('SIGINT', () => {
  void shutdown().catch((error) => {
    console.error('Isolated API shutdown failed:', error?.message ?? 'unknown error');
    process.exitCode = 1;
  });
});
