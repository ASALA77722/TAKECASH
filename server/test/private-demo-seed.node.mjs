import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeDatabase, openDatabase } from '../db.mjs';
import { verifyLoginCredentials } from '../auth.mjs';
import { PRIVATE_DEMO_MEMBER_PSEUDONYM, PRIVATE_DEMO_SEED_CONFIRMATION, seedPrivateDemoMember } from '../private-demo-seed.mjs';

const demoEnv = {
  NODE_ENV: 'test',
  TAKECASH_PRIVATE_DEMO: 'true',
  TAKECASH_PRIVATE_DEMO_USER: 'takecash-preview',
  TAKECASH_PRIVATE_DEMO_PASSWORD: '8jW-7vB4XxZpN2cM9rKs6QhD',
  TAKECASH_SYNTHETIC_PREVIEW: 'true',
  TAKECASH_DEMO_SEED_CONFIRM: PRIVATE_DEMO_SEED_CONFIRMATION,
  TAKECASH_DEMO_MEMBER_EMAIL: 'demo-member@takecash.invalid',
  TAKECASH_DEMO_MEMBER_PASSWORD: 'A-Unique-Preview-Password-2026!',
};

test('private-demo seeder provisions only one verified synthetic member without rankings, providers, or funding records', async (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));

  const seeded = await seedPrivateDemoMember(database, {
    env: demoEnv,
    now: Date.parse('2026-12-08T12:00:00.000Z'),
  });
  assert.equal(seeded.email, demoEnv.TAKECASH_DEMO_MEMBER_EMAIL);
  assert.equal(seeded.pseudonym, PRIVATE_DEMO_MEMBER_PSEUDONYM);

  const user = await verifyLoginCredentials(database, {
    email: seeded.email,
    password: demoEnv.TAKECASH_DEMO_MEMBER_PASSWORD,
  });
  assert.equal(user.role, 'member');
  assert.equal(user.emailVerifiedAt, '2026-12-08T12:00:00.000Z');
  assert.equal(user.emailVerificationRequired, false);

  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM leaderboard_contests').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM advertising_providers').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_ad_events').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_payouts').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_funding_pool_reconciliations').get().count, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM financial_receipt_reversals').get().count, 0);

  await assert.rejects(seedPrivateDemoMember(database, { env: demoEnv }), /existing records/);
});

test('private-demo seeder refuses real-world email domains and missing explicit confirmation', async (t) => {
  const database = openDatabase(':memory:');
  t.after(() => closeDatabase(database));

  await assert.rejects(seedPrivateDemoMember(database, {
    env: { ...demoEnv, TAKECASH_DEMO_MEMBER_EMAIL: 'person@example.com' },
  }), /reserved \.invalid domain/);
  await assert.rejects(seedPrivateDemoMember(database, {
    env: { ...demoEnv, TAKECASH_DEMO_SEED_CONFIRM: '' },
  }), /explicit private-demo seed confirmation/);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM users').get().count, 0);
});
