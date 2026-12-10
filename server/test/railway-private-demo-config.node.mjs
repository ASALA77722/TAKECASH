import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const railwayConfig = await readFile(new URL('../../railway.toml', import.meta.url), 'utf8');
const dockerfile = await readFile(new URL('../../Dockerfile.private-demo', import.meta.url), 'utf8');
const environmentTemplate = await readFile(new URL('../../deploy/private-demo/server.env.template', import.meta.url), 'utf8');

test('Railway config selects only the dedicated private-demo Docker image and keeps platform controls manual', () => {
  assert.match(railwayConfig, /builder\s*=\s*"DOCKERFILE"/u);
  assert.match(railwayConfig, /dockerfilePath\s*=\s*"Dockerfile\.private-demo"/u);
  assert.doesNotMatch(railwayConfig, /healthcheckPath\s*=/u);
  assert.match(dockerfile, /ENV VITE_SYNTHETIC_PREVIEW=true/u);
  assert.match(dockerfile, /TAKECASH_PRIVATE_DEMO=true/u);
  assert.match(dockerfile, /TAKECASH_SYNTHETIC_PREVIEW=true/u);
  assert.match(dockerfile, /TAKECASH_COOKIE_SECURE=true/u);
  assert.match(dockerfile, /TAKECASH_TRUST_PROXY=true/u);
  assert.match(dockerfile, /TAKECASH_ENABLE_MEMBER_REGISTRATION=false/u);
  assert.match(dockerfile, /TAKECASH_AUTO_START_FIRST_CYCLE=false/u);
  assert.match(dockerfile, /TAKECASH_DATABASE_PATH=\/var\/lib\/takecash\/data\/takecash\.sqlite/u);
  assert.match(dockerfile, /TAKECASH_BACKUP_DIR=\/var\/lib\/takecash\/backups/u);
  assert.match(dockerfile, /CMD \["node", "server\/api\.mjs"\]/u);
});

test('Railway service variables template contains placeholders only and keeps member seed credentials out of the web service', () => {
  assert.match(environmentTemplate, /TAKECASH_PRIVATE_DEMO_PASSWORD=<[^\n]+>/u);
  assert.match(environmentTemplate, /TAKECASH_RATE_LIMIT_SECRET=<[^\n]+>/u);
  assert.match(environmentTemplate, /TAKECASH_MFA_ENCRYPTION_KEY=<[^\n]+>/u);
  assert.match(environmentTemplate, /TAKECASH_BACKUP_ENCRYPTION_KEY=<[^\n]+>/u);
  assert.match(environmentTemplate, /task-only values to a task attached to the/u);
  assert.match(environmentTemplate, /# task-only values to a task attached to the same volume, not this web service\./u);
  assert.doesNotMatch(environmentTemplate, /TAKECASH_DEMO_MEMBER_PASSWORD=\S/u);
  assert.match(environmentTemplate, /TAKECASH_DATABASE_PATH=\/var\/lib\/takecash\/data\/takecash\.sqlite/u);
  assert.match(environmentTemplate, /TAKECASH_BACKUP_DIR=\/var\/lib\/takecash\/backups/u);
  assert.match(environmentTemplate, /TAKECASH_DEMO_VOLUME_MOUNTED=true/u);
});
