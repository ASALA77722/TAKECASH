import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import Database from 'better-sqlite3';
import { openDatabase, closeDatabase } from '../db.mjs';
import { AuthError, createAdminUser, createAuthenticatedSession, getSession, issueAccountSecurityToken, loginMember, logoutSession, registerMember, verifyEmailAddress } from '../auth.mjs';
import { hashSessionToken } from '../security.mjs';
import { createAdminMfaChallenge, decodeBase32, encryptMfaSecret, totpCode } from '../admin-mfa.mjs';
import { appendAudit } from '../audit.mjs';
import {
  applyVerifiedEventCorrection,
  approveContestFinalization,
  createDispute,
  finalizeExpiredContests,
  getAdminLeaderboardOverview,
  getAdminRecentEvents,
  getCurrentLeaderboard,
  getMemberVideoHistory,
  getPublicLeaderboard,
  getPayloadDigest,
  getPrizeForRank,
  recordProviderVideoLifecycleEvent,
  resolveDispute,
  startInitialContest,
} from '../leaderboard-service.mjs';
import { createApiServer } from '../http.mjs';
import { getAdminUsers } from '../admin-service.mjs';
import {
  addFinancialEvidenceRevision,
  createFinancialReconciliation,
  createFundingPoolReconciliation,
  fundCycleRewards,
  getAdminFinancialOverview,
  getVerifiedFundingSummary,
  recordProviderRevenueAdjustment,
  recordProviderRevenueEntry,
  reviewFinancialReconciliation,
  reviewFundingPoolReconciliation,
} from '../financial-service.mjs';
import { ProviderAdapterError, ProviderAdapterRegistry, verifyTimestampedHmacSha256 } from '../provider-adapter-registry.mjs';
import { createEncryptedBackup, decodeBackupEncryptionKey, restoreEncryptedBackup } from '../backup.mjs';
import { validateProductionConfig } from '../production-config.mjs';

function newDatabase() {
  return openDatabase(':memory:');
}

function insertBareUser(database, id, email = `${id}@example.test`, pseudonym = id) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO users (id, email, pseudonym, password_salt, password_hash, password_n, password_r, password_p, role, state, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)
  `).run(id, email, pseudonym, Buffer.alloc(16, 1), Buffer.alloc(32, 2), timestamp, timestamp);
}

function insertBareAdmin(database, id, email = `${id}@example.test`, pseudonym = id) {
  insertBareUser(database, id, email, pseudonym);
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(id);
}

function createProvisionalDisputeFixture(database, { reviewEndsAt, prefix = 'dispute-fixture' }) {
  const adminId = `${prefix}-admin`;
  const userId = `${prefix}-member`;
  insertBareAdmin(database, adminId);
  insertBareUser(database, userId);
  const contest = startFundedContest(database, adminId, `${prefix}-start`);
  const targetReachedAt = new Date(Date.parse(reviewEndsAt) - 24 * 60 * 60 * 1000).toISOString();
  database.prepare(`
    UPDATE leaderboard_contests
    SET validated_video_ads = 1500000, phase = 'provisional', target_reached_at = ?, review_ends_at = ?
    WHERE id = ?
  `).run(targetReachedAt, reviewEndsAt, contest.id);
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 1, ?)
  `).run(contest.id, userId, targetReachedAt);
  return { adminId, userId, contestId: contest.id, targetReachedAt };
}

function insertApprovedTestProvider(database, providerId, adminId) {
  const timestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers
      (id, display_name, state, rewarded_traffic_authorized_at, cash_rewards_authorized_at, approved_by_user_id, approved_at, created_at)
    VALUES (?, 'Test fixture — never a live provider', 'approved', ?, ?, ?, ?, ?)
  `).run(providerId, timestamp, timestamp, adminId, timestamp, timestamp);
}

function seedVerifiedPoolFunding(database, {
  amountCents = 346_500, suffix = 'cycle', submittedByUserId = null,
} = {}) {
  const submitterId = submittedByUserId ?? `fixture-pool-submitter-${suffix}`;
  const reviewerId = `fixture-pool-reviewer-${suffix}`;
  const providerId = `fixture-pool-provider-${suffix}`;
  if (!database.prepare('SELECT 1 FROM users WHERE id = ?').get(submitterId)) {
    insertBareAdmin(database, submitterId, `${submitterId}@example.test`, 'Pool submitter');
  }
  if (!database.prepare('SELECT 1 FROM users WHERE id = ?').get(reviewerId)) {
    insertBareAdmin(database, reviewerId, `${reviewerId}@example.test`, 'Pool reviewer');
  }
  if (!database.prepare('SELECT 1 FROM advertising_providers WHERE id = ?').get(providerId)) {
    insertApprovedTestProvider(database, providerId, reviewerId);
  }
  const created = createFundingPoolReconciliation(database, {
    providerId, amountCents, externalReference: `fixture-receipt-${suffix}`,
    idempotencyKey: `fixture-pool-key-${suffix}`,
    evidenceReference: `test-fixture://funding-proof/${suffix}`,
    evidenceSha256: 'e'.repeat(64), evidenceReason: 'Fixture-only reviewed receipt.',
    submittedByUserId: submitterId, requestId: `fixture-pool-submit-${suffix}`,
  });
  reviewFundingPoolReconciliation(database, {
    reconciliationId: created.id, evidenceId: created.evidenceId,
    decision: 'approved', reason: 'Test fixture independent approval.',
    reviewerUserId: reviewerId, requestId: `fixture-pool-review-${suffix}`,
  });
  return created.id;
}

function startFundedContest(database, actorUserId, requestId) {
  seedVerifiedPoolFunding(database, { suffix: requestId, submittedByUserId: actorUserId });
  return startInitialContest(database, actorUserId, requestId);
}

function insertAcceptedEvent(database, { eventId, contestId, providerId, userId, acceptedAt, sequence, externalConversionId = `conversion-${sequence}` }) {
  database.transaction(() => {
    database.prepare(`
      INSERT INTO provider_conversion_claims (provider_id, external_conversion_id, source_event_id, claimed_at)
      VALUES (?, ?, ?, ?)
    `).run(providerId, externalConversionId, eventId, acceptedAt);
    database.prepare(`
      INSERT INTO contest_ad_events (
        id, contest_id, provider_id, external_event_id, external_conversion_id,
        user_id, kind, state, completed_at, provider_confirmed_at,
        signature_verified_at, payload_sha256, accepted_at, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'video_ad', 'accepted', ?, ?, ?, ?, ?, ?)
    `).run(
      eventId, contestId, providerId, `event-${sequence}`, externalConversionId, userId,
      acceptedAt, acceptedAt, acceptedAt, 'a'.repeat(64), acceptedAt, acceptedAt,
    );
  }).immediate();
}

function insertFinalizedCycleWithPayouts(database, { adminId, cycleNumber, prefix = 'financial-fixture' }) {
  const contestId = `${prefix}-cycle-${cycleNumber}`;
  const snapshotId = `${contestId}-final-snapshot`;
  const now = Date.now();
  const startedAt = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString();
  const reachedAt = new Date(now - 25 * 60 * 60 * 1000).toISOString();
  const reviewedAt = new Date(now - 60 * 60 * 1000).toISOString();
  const finalizedAt = new Date(now - 30 * 60 * 1000).toISOString();
  database.prepare(`
    INSERT INTO leaderboard_contests (
      id, cycle_number, target_video_ads, validated_video_ads, phase,
      started_at, target_reached_at, review_ends_at, finalized_at, created_at
    ) VALUES (?, ?, 1500000, 0, 'active', ?, NULL, NULL, NULL, ?)
  `).run(contestId, cycleNumber, startedAt, startedAt);
  database.prepare(`
    INSERT INTO contest_funding (
      contest_id, budget_required_cents, funds_verified_cents, funds_available_cents,
      funds_reserved_cents, updated_at
    ) VALUES (?, 346500, 0, 0, 0, ?)
  `).run(contestId, startedAt);
  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = 1500000, phase = 'finalized',
      target_reached_at = ?, review_ends_at = ?, finalized_at = ? WHERE id = ?
  `).run(reachedAt, reviewedAt, finalizedAt, contestId);
  database.prepare(`
    INSERT INTO leaderboard_snapshots (
      id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version
    ) VALUES (?, ?, 'final', 1, ?, ?, 'leaderboard-v1')
  `).run(snapshotId, contestId, finalizedAt, adminId);

  const insertRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows (
      snapshot_id, user_id, position, pseudonym_snapshot,
      validated_video_ads, prize_cents, tie_break_at
    ) VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  const insertPayout = database.prepare(`
    INSERT INTO contest_payouts (
      id, contest_id, user_id, final_snapshot_id, position, amount_cents,
      state, reason, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'waiting_funds', 'Synthetic fixture only; not a real reward payment.', ?, ?)
  `);
  for (let position = 1; position <= 100; position += 1) {
    const userId = `${prefix}-winner-${cycleNumber}-${String(position).padStart(3, '0')}`;
    insertBareUser(database, userId, `${userId}@example.test`, `Gagnant ${position}`);
    insertRow.run(snapshotId, userId, position, `Gagnant ${position}`, getPrizeForRank(position), startedAt);
    insertPayout.run(`${contestId}-payout-${position}`, contestId, userId, snapshotId,
      position, getPrizeForRank(position), finalizedAt, finalizedAt);
  }
  return { id: contestId, cycleNumber, snapshotId };
}

const databases = new Set();
function track(database, t) {
  databases.add(database);
  t.after(() => {
    databases.delete(database);
    closeDatabase(database);
  });
  return database;
}

after(() => {
  for (const database of databases) closeDatabase(database);
  databases.clear();
});

const DISPUTE_QUOTA_TEST_SECRET = 'synthetic-dispute-quota-shared-secret-2026';

function createDisputeQuotaFixture(database, { prefix, now }) {
  const userId = `${prefix}-member`;
  const email = `${prefix}-member@example.test`;
  const timestamp = new Date(now).toISOString();
  insertBareUser(database, userId, email, 'Synthetic quota participant');
  database.prepare('UPDATE users SET email_verified_at = ?, email_verification_required = 0 WHERE id = ?')
    .run(timestamp, userId);

  const contestId = `${prefix}-contest`;
  const targetReachedAt = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const reviewEndsAt = new Date(now + 4 * 60 * 60 * 1000).toISOString();
  database.prepare(`
    INSERT INTO leaderboard_contests (
      id, cycle_number, target_video_ads, validated_video_ads, phase,
      started_at, target_reached_at, review_ends_at, created_at
    ) VALUES (?, 1, 1500000, 1500000, 'provisional', ?, ?, ?, ?)
  `).run(contestId, targetReachedAt, targetReachedAt, reviewEndsAt, timestamp);
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 1, ?)
  `).run(contestId, userId, targetReachedAt);
  const session = createAuthenticatedSession(database, {
    userId, requestId: `${prefix}-session`, now,
  });
  return { userId, email, contestId, sessionToken: session.token };
}

async function startDisputeQuotaApi(database, clock) {
  const server = createApiServer({
    database,
    now: () => clock.value,
    env: {
      NODE_ENV: 'test',
      TAKECASH_RATE_LIMIT_SECRET: DISPUTE_QUOTA_TEST_SECRET,
    },
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { server, origin, base: `${origin}/api` };
}

async function closeDisputeQuotaApi(api) {
  if (!api) return;
  await api.server.securityEmailService.flush();
  if (api.server.listening) {
    await new Promise((resolve, reject) => api.server.close((error) => error ? reject(error) : resolve()));
  }
}

function submitSyntheticDispute(api, fixture, sequence) {
  return fetch(`${api.base}/leaderboard/disputes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: api.origin,
      Cookie: `takecash_session=${fixture.sessionToken}`,
    },
    body: JSON.stringify({
      contestId: fixture.contestId,
      category: 'synthetic quota test',
      message: `Synthetic dispute request ${sequence}`,
    }),
  });
}

function rawLoopbackGet(port, requestPath) {
  return new Promise((resolve, reject) => {
    const request = httpRequest({
      hostname: '127.0.0.1', port, method: 'GET', path: requestPath,
    }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({
        status: response.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    request.on('error', reject);
    request.end();
  });
}

test('SQLite migration creates an empty schema, protects append-only audit, and keeps the fixed prize total', (t) => {
  const database = track(newDatabase(), t);
  assert.deepEqual(database.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM advertising_providers').get().n, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM leaderboard_contests').get().n, 0);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table'").get().n >= 15, true);
  assert.deepEqual(getPublicLeaderboard(database), { current: null, rows: [], history: [] });
  assert.throws(() => database.prepare("INSERT INTO contest_ad_events (kind) VALUES ('survey')").run(), /only video advertising events are supported/);

  const total = database.prepare(`
    SELECT SUM(CASE
      WHEN position = 1 THEN 105000 WHEN position = 2 THEN 52500 WHEN position = 3 THEN 28000
      WHEN position BETWEEN 4 AND 10 THEN 7000 WHEN position BETWEEN 11 AND 20 THEN 3500
      WHEN position BETWEEN 21 AND 50 THEN 1400 ELSE 700 END) AS cents
    FROM (SELECT 1 AS position UNION ALL SELECT 2 UNION ALL SELECT 3
      UNION ALL SELECT 4 UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
      UNION ALL SELECT 8 UNION ALL SELECT 9 UNION ALL SELECT 10
      UNION ALL SELECT 11 UNION ALL SELECT 12 UNION ALL SELECT 13 UNION ALL SELECT 14
      UNION ALL SELECT 15 UNION ALL SELECT 16 UNION ALL SELECT 17 UNION ALL SELECT 18
      UNION ALL SELECT 19 UNION ALL SELECT 20
      UNION ALL SELECT 21 UNION ALL SELECT 22 UNION ALL SELECT 23 UNION ALL SELECT 24
      UNION ALL SELECT 25 UNION ALL SELECT 26 UNION ALL SELECT 27 UNION ALL SELECT 28
      UNION ALL SELECT 29 UNION ALL SELECT 30 UNION ALL SELECT 31 UNION ALL SELECT 32
      UNION ALL SELECT 33 UNION ALL SELECT 34 UNION ALL SELECT 35 UNION ALL SELECT 36
      UNION ALL SELECT 37 UNION ALL SELECT 38 UNION ALL SELECT 39 UNION ALL SELECT 40
      UNION ALL SELECT 41 UNION ALL SELECT 42 UNION ALL SELECT 43 UNION ALL SELECT 44
      UNION ALL SELECT 45 UNION ALL SELECT 46 UNION ALL SELECT 47 UNION ALL SELECT 48
      UNION ALL SELECT 49 UNION ALL SELECT 50
      UNION ALL SELECT 51 UNION ALL SELECT 52 UNION ALL SELECT 53 UNION ALL SELECT 54
      UNION ALL SELECT 55 UNION ALL SELECT 56 UNION ALL SELECT 57 UNION ALL SELECT 58
      UNION ALL SELECT 59 UNION ALL SELECT 60 UNION ALL SELECT 61 UNION ALL SELECT 62
      UNION ALL SELECT 63 UNION ALL SELECT 64 UNION ALL SELECT 65 UNION ALL SELECT 66
      UNION ALL SELECT 67 UNION ALL SELECT 68 UNION ALL SELECT 69 UNION ALL SELECT 70
      UNION ALL SELECT 71 UNION ALL SELECT 72 UNION ALL SELECT 73 UNION ALL SELECT 74
      UNION ALL SELECT 75 UNION ALL SELECT 76 UNION ALL SELECT 77 UNION ALL SELECT 78
      UNION ALL SELECT 79 UNION ALL SELECT 80 UNION ALL SELECT 81 UNION ALL SELECT 82
      UNION ALL SELECT 83 UNION ALL SELECT 84 UNION ALL SELECT 85 UNION ALL SELECT 86
      UNION ALL SELECT 87 UNION ALL SELECT 88 UNION ALL SELECT 89 UNION ALL SELECT 90
      UNION ALL SELECT 91 UNION ALL SELECT 92 UNION ALL SELECT 93 UNION ALL SELECT 94
      UNION ALL SELECT 95 UNION ALL SELECT 96 UNION ALL SELECT 97 UNION ALL SELECT 98
      UNION ALL SELECT 99 UNION ALL SELECT 100)
  `).get().cents;
  assert.equal(total, 346_500);

  appendAudit(database, { action: 'test.entry', targetKind: 'test', targetId: 'one', reason: 'append-only check', requestId: 'test-request' });
  const auditId = database.prepare("SELECT id FROM audit_log WHERE action = 'test.entry'").get().id;
  assert.throws(() => database.prepare('UPDATE audit_log SET reason = ? WHERE id = ?').run('changed', auditId), /append-only/);
  assert.throws(() => database.prepare('DELETE FROM audit_log WHERE id = ?').run(auditId), /append-only/);
});

test('administrator user listing is paginated and omits contact details and authentication data', (t) => {
  const database = track(newDatabase(), t);
  insertBareAdmin(database, 'admin-list', 'admin-list@example.test', 'Operations');
  insertBareUser(database, 'member-list-a', 'private-a@example.test', 'Pseudonym A');
  insertBareUser(database, 'member-list-b', 'private-b@example.test', null);
  const contest = startFundedContest(database, 'admin-list', 'admin-list-cycle');
  database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 4, ?)
  `).run(contest.id, 'member-list-a', new Date().toISOString());

  const firstPage = getAdminUsers(database, { limit: 2, offset: 0 });
  assert.equal(firstPage.total, 4);
  assert.equal(firstPage.limit, 2);
  assert.equal(firstPage.offset, 0);
  assert.equal(firstPage.users.length, 2);
  assert.equal(firstPage.hasMore, true);
  assert.deepEqual(Object.keys(firstPage.users[0]).sort(), [
    'createdAt', 'id', 'pseudonym', 'role', 'state', 'validatedVideos',
  ]);
  assert.equal(firstPage.users.some((row) => Object.hasOwn(row, 'email') || Object.hasOwn(row, 'password_hash')), false);

  const secondPage = getAdminUsers(database, { limit: 2, offset: 2 });
  assert.equal(secondPage.users.length, 2);
  assert.equal(secondPage.hasMore, false);
  const allUsers = [...firstPage.users, ...secondPage.users];
  assert.equal(new Set(allUsers.map((row) => row.id)).size, 4);
  assert.equal(allUsers.find((row) => row.id === 'member-list-a')?.validatedVideos, 4);
  assert.equal(getAdminUsers(database, { limit: 1000, offset: -1 }).limit, 100);
  assert.equal(getAdminUsers(database, { limit: Number.NaN, offset: Number.NaN }).offset, 0);
});

test('migration 003 preserves legacy events and backfills only unambiguous provider conversion claims', () => {
  const database = new Database(':memory:');
  try {
    database.pragma('foreign_keys = ON');
    const migrationRoot = new URL('../../database/sqlite/', import.meta.url);
    database.exec(readFileSync(new URL('001_initial.sql', migrationRoot), 'utf8'));
    database.exec(readFileSync(new URL('002_video_only_and_reviews.sql', migrationRoot), 'utf8'));
    const timestamp = new Date().toISOString();
    database.prepare(`
      INSERT INTO users (id, email, password_salt, password_hash, password_n, password_r, password_p, created_at, updated_at)
      VALUES ('legacy-user', 'legacy@example.test', ?, ?, 32768, 8, 1, ?, ?)
    `).run(Buffer.alloc(16, 3), Buffer.alloc(32, 4), timestamp, timestamp);
    database.prepare(`INSERT INTO advertising_providers (id, display_name, created_at) VALUES ('legacy-provider', 'Synthetic legacy provider', ?)`)
      .run(timestamp);
    database.prepare(`INSERT INTO leaderboard_contests (id, cycle_number, started_at, created_at) VALUES ('legacy-cycle', 1, ?, ?)`)
      .run(timestamp, timestamp);
    const insertEvent = database.prepare(`
      INSERT INTO contest_ad_events (
        id, contest_id, provider_id, external_event_id, external_conversion_id,
        user_id, kind, state, completed_at, provider_confirmed_at,
        signature_verified_at, payload_sha256, accepted_at, received_at
      ) VALUES (?, 'legacy-cycle', 'legacy-provider', ?, ?, 'legacy-user', 'video_ad', 'accepted', ?, ?, ?, ?, ?, ?)
    `);
    insertEvent.run('legacy-unique', 'legacy-event-unique', 'legacy-conversion-unique', timestamp, timestamp, timestamp, 'a'.repeat(64), timestamp, timestamp);
    insertEvent.run('legacy-duplicate-a', 'legacy-event-a', 'legacy-conversion-duplicate', timestamp, timestamp, timestamp, 'b'.repeat(64), timestamp, timestamp);
    insertEvent.run('legacy-duplicate-b', 'legacy-event-b', 'legacy-conversion-duplicate', timestamp, timestamp, timestamp, 'c'.repeat(64), timestamp, timestamp);
    insertEvent.run('legacy-missing', 'legacy-event-missing', null, timestamp, timestamp, timestamp, 'd'.repeat(64), timestamp, timestamp);

    database.exec(readFileSync(new URL('003_financial_controls.sql', migrationRoot), 'utf8'));
    database.exec(readFileSync(new URL('004_auth_security.sql', migrationRoot), 'utf8'));
    database.exec(readFileSync(new URL('005_email_security.sql', migrationRoot), 'utf8'));
    database.exec(readFileSync(new URL('006_verified_cycle_funding.sql', migrationRoot), 'utf8'));
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_ad_events').get().count, 4);
    assert.deepEqual(database.prepare('SELECT provider_id AS providerId, external_conversion_id AS conversionId, source_event_id AS sourceEventId FROM provider_conversion_claims').all(), [
      { providerId: 'legacy-provider', conversionId: 'legacy-conversion-unique', sourceEventId: 'legacy-unique' },
    ]);
    database.exec(readFileSync(new URL('007_financial_receipt_reversals.sql', migrationRoot), 'utf8'));
    database.exec(readFileSync(new URL('008_member_data_rights.sql', migrationRoot), 'utf8'));
    const alertCodes = getAdminFinancialOverview(database).alerts.map((alert) => alert.code);
    assert.ok(alertCodes.includes('legacy_duplicate_conversion'));
    assert.ok(alertCodes.includes('legacy_conversion_identity_missing'));
  } finally {
    database.close();
  }
});

test('provider adapters use an empty registry, freshness-bounded constant-time HMAC verification and normalized provider identity', async () => {
  const registry = new ProviderAdapterRegistry();
  assert.deepEqual(registry.providerIds(), [], 'no advertising provider is preconfigured');
  const rawBody = Buffer.from('{"fixture":"synthetic-only"}');
  const secret = Buffer.alloc(32, 17);
  const now = Date.UTC(2026, 11, 8, 12, 0, 0);
  const timestamp = String(now);
  const sign = (signedTimestamp) => `sha256=${createHmac('sha256', secret)
    .update(`${signedTimestamp}.`).update(rawBody).digest('hex')}`;
  const verified = verifyTimestampedHmacSha256({ rawBody, signature: sign(timestamp), timestamp, secret, now });
  assert.equal(verified.signedAt, new Date(now).toISOString());
  assert.equal(verified.signatureVerifiedAt, new Date(now).toISOString());
  assert.equal(verified.payloadSha256, getPayloadDigest(rawBody));
  assert.throws(() => verifyTimestampedHmacSha256({
    rawBody, signature: `sha256=${'0'.repeat(64)}`, timestamp, secret, now,
  }), (error) => error instanceof ProviderAdapterError && error.code === 'invalid_signature');
  assert.throws(() => verifyTimestampedHmacSha256({
    rawBody, signature: sign(String(now - 10 * 60 * 1000)), timestamp: String(now - 10 * 60 * 1000), secret, now,
  }), (error) => error instanceof ProviderAdapterError && error.code === 'stale_callback');
  await assert.rejects(registry.verifyAndNormalize('unknown-provider', {}),
    (error) => error instanceof ProviderAdapterError && error.code === 'adapter_not_configured');
  registry.register('fixture-provider-only', {
    verifyAndNormalize(input) {
      const envelope = verifyTimestampedHmacSha256({ ...input, now });
      return { providerId: 'fixture-provider-only', externalEventId: 'synthetic-event-1', payloadSha256: envelope.payloadSha256 };
    },
  });
  const normalized = await registry.verifyAndNormalize('fixture-provider-only', {
    rawBody, signature: sign(timestamp), timestamp, secret,
  });
  assert.equal(normalized.providerId, 'fixture-provider-only');
  assert.equal(registry.has('fixture-provider-only'), true);
  assert.throws(() => registry.register('fixture-provider-only', { verifyAndNormalize() { return {}; } }), /already registered/);
});

test('estimated and confirmed revenue are idempotent, corrections append and collected cannot be claimed from callbacks', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'revenue-admin';
  const memberId = 'revenue-member';
  insertBareAdmin(database, adminId);
  insertBareUser(database, memberId);
  const providerId = 'synthetic-revenue-provider';
  insertApprovedTestProvider(database, providerId, adminId);
  const contest = startFundedContest(database, adminId, 'revenue-cycle');
  const now = Date.now();
  const timestamp = new Date(now).toISOString();
  const eventId = 'revenue-validated-event';
  insertAcceptedEvent(database, {
    eventId, contestId: contest.id, providerId, userId: memberId, acceptedAt: timestamp,
    sequence: 'revenue', externalConversionId: 'synthetic-conversion-revenue',
  });
  const attemptId = 'revenue-validated-attempt';
  database.prepare(`
    INSERT INTO video_ad_attempts (
      id, contest_id, provider_id, user_id, external_attempt_id, state,
      started_at, completed_at, validated_at, counted_event_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'validated', ?, ?, ?, ?, ?, ?)
  `).run(attemptId, contest.id, providerId, memberId, 'external-revenue-attempt',
    new Date(now - 3_000).toISOString(), new Date(now - 2_000).toISOString(),
    new Date(now - 1_000).toISOString(), eventId, timestamp, timestamp);

  const estimate = recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'estimated', amountMinorUnits: 5_000, currencyCode: 'EUR',
    externalReference: 'synthetic-estimate-conversion', idempotencyKey: 'estimate-operation-1',
    requestId: 'test-estimate', now,
  });
  assert.equal(estimate.created, true);
  assert.equal(recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'estimated', amountMinorUnits: 5_000, currencyCode: 'EUR',
    externalReference: 'synthetic-estimate-conversion', idempotencyKey: 'estimate-operation-1',
    requestId: 'test-estimate-retry', now,
  }).created, false);
  assert.equal(recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'estimated', amountMinorUnits: 5_000, currencyCode: 'EUR',
    externalReference: 'synthetic-estimate-conversion', idempotencyKey: 'alternate-estimate-key',
    requestId: 'test-estimate-source-retry', now,
  }).created, false, 'a provider source reference is also deduplicated independently of the callback key');
  const confirmed = recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'confirmed', amountMinorUnits: 4_000, currencyCode: 'EUR',
    externalReference: 'synthetic-confirmed-conversion', idempotencyKey: 'confirmed-operation-1',
    requestId: 'test-confirmed', now,
  });
  assert.equal(confirmed.created, true);
  assert.throws(() => recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'collected', amountMinorUnits: 4_000, currencyCode: 'EUR',
    externalReference: 'pretend-collected', idempotencyKey: 'forbidden-collected', requestId: 'test-collected', now,
  }), (error) => error.code === 'INVALID_REVENUE_STAGE');
  assert.deepEqual(getVerifiedFundingSummary(database, contest.id), {
    requiredCents: 346_500, collectedCents: 346_500, allocatedCents: 0,
    availableCents: 346_500, reservedCents: 346_500,
    pendingReversalCents: 0, reservationShortfallCents: 0,
    allocatedShortfallCents: 0, reconciliationCount: 1,
  }, 'only the independently reviewed global receipt funds the cycle; estimated and confirmed entries do not increase the pool');

  const cancellation = recordProviderRevenueAdjustment(database, {
    sourceEntryId: confirmed.id, providerId, entryType: 'cancellation', amountMinorUnits: -500,
    externalReference: 'synthetic-cancellation-1', idempotencyKey: 'cancel-operation-1',
    reason: 'Synthetic provider cancellation.', requestId: 'test-cancellation', now,
  });
  assert.equal(cancellation.created, true);
  assert.equal(recordProviderRevenueAdjustment(database, {
    sourceEntryId: confirmed.id, providerId, entryType: 'cancellation', amountMinorUnits: -500,
    externalReference: 'synthetic-cancellation-1', idempotencyKey: 'cancel-operation-1',
    reason: 'Synthetic provider cancellation.', requestId: 'test-cancellation-retry', now,
  }).created, false);
  assert.throws(() => recordProviderRevenueAdjustment(database, {
    sourceEntryId: confirmed.id, providerId, entryType: 'cancellation', amountMinorUnits: -3_600,
    externalReference: 'synthetic-cancellation-too-large', idempotencyKey: 'cancel-too-large',
    reason: 'Synthetic over-cancellation.', requestId: 'test-cancellation-invalid', now,
  }), (error) => error.code === 'REVENUE_ADJUSTMENT_EXCEEDS_SOURCE');

  database.prepare("UPDATE advertising_providers SET state = 'disabled' WHERE id = ?").run(providerId);
  assert.throws(() => recordProviderRevenueEntry(database, {
    attemptId, providerId, stage: 'estimated', amountMinorUnits: 100, currencyCode: 'EUR',
    externalReference: 'disabled-provider-estimate', idempotencyKey: 'disabled-provider-estimate',
    requestId: 'disabled-provider-revenue', now,
  }), (error) => error.code === 'PROVIDER_NOT_APPROVED');
  const disabledProviderCancellation = recordProviderRevenueAdjustment(database, {
    sourceEntryId: estimate.id, providerId, entryType: 'cancellation', amountMinorUnits: -200,
    externalReference: 'synthetic-cancellation-after-disable', idempotencyKey: 'cancel-after-disable',
    reason: 'Synthetic late cancellation after disablement.', requestId: 'test-late-cancellation', now,
  });
  assert.equal(disabledProviderCancellation.created, true, 'a late reversal remains traceable after a provider is disabled');
  const overview = getAdminFinancialOverview(database);
  assert.deepEqual(overview.revenueTotals, [{
    currencyCode: 'EUR', estimatedMinorUnits: 4_800, confirmedMinorUnits: 3_500, collectedMinorUnits: 346_500,
  }]);
  assert.ok(overview.alerts.some((alert) => alert.code === 'provider_disabled_with_financial_history'));
});

test('financial reconciliation requires evidence and independent review; rewards reserve only fully available verified funds', (t) => {
  const database = track(newDatabase(), t);
  const submitterId = 'finance-submitter';
  const reviewerId = 'finance-reviewer';
  const memberId = 'finance-member';
  insertBareAdmin(database, submitterId);
  insertBareAdmin(database, reviewerId);
  insertBareUser(database, memberId);
  const providerId = 'synthetic-finance-provider';
  insertApprovedTestProvider(database, providerId, submitterId);
  const cycle = insertFinalizedCycleWithPayouts(database, { adminId: submitterId, cycleNumber: 1, prefix: 'finance-flow' });
  const now = Date.now();
  const initialSubmission = {
    contestId: cycle.id, providerId, amountCents: 346_499,
    externalReference: 'synthetic-bank-receipt-1', idempotencyKey: 'synthetic-reconciliation-1',
    evidenceReference: 'synthetic-vault/receipt-1.pdf', evidenceSha256: 'a'.repeat(64),
    evidenceReason: 'Synthetic remittance proof supplied for test.',
    submittedByUserId: submitterId, requestId: 'financial-reconciliation-test', now,
  };
  assert.throws(() => createFinancialReconciliation(database, {
    ...initialSubmission, evidenceReference: '', evidenceSha256: '', evidenceReason: '',
  }), (error) => error.code === 'MISSING_FINANCIAL_EVIDENCE');
  assert.throws(() => createFinancialReconciliation(database, {
    ...initialSubmission, submittedByUserId: memberId,
  }), (error) => error.code === 'ADMIN_REQUIRED');

  const first = createFinancialReconciliation(database, initialSubmission);
  assert.equal(first.created, true);
  assert.equal(first.state, 'pending_review');
  const duplicate = createFinancialReconciliation(database, { ...initialSubmission, requestId: 'financial-retry' });
  assert.equal(duplicate.id, first.id);
  assert.equal(duplicate.created, false);
  assert.equal(getVerifiedFundingSummary(database, cycle.id).availableCents, 0);
  assert.throws(() => fundCycleRewards(database, {
    contestId: cycle.id, actorUserId: submitterId, reason: 'Attempt before evidence review.',
    requestId: 'fund-before-approval', now,
  }), (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS');
  assert.throws(() => database.prepare("UPDATE contest_payouts SET state = 'processing' WHERE contest_id = ?").run(cycle.id), /payment processing is not implemented/);
  assert.throws(() => reviewFinancialReconciliation(database, {
    reconciliationId: first.id, evidenceId: first.evidenceId, decision: 'approved', reason: 'Self approval is forbidden.',
    reviewerUserId: submitterId, requestId: 'self-review', now,
  }), (error) => error.code === 'INDEPENDENT_REVIEW_REQUIRED');

  const rejected = reviewFinancialReconciliation(database, {
    reconciliationId: first.id, evidenceId: first.evidenceId, decision: 'rejected', reason: 'Initial proof is unreadable.',
    reviewerUserId: reviewerId, requestId: 'reject-first-proof', now,
  });
  assert.equal(rejected.decision, 'rejected');
  assert.equal(getVerifiedFundingSummary(database, cycle.id).availableCents, 0);
  const replacementProof = {
    reconciliationId: first.id, evidenceReference: 'synthetic-vault/receipt-1-revised.pdf',
    evidenceSha256: 'b'.repeat(64), idempotencyKey: 'synthetic-evidence-revision-1',
    submittedByUserId: submitterId, reason: 'Replacement copy is readable and archived.',
    requestId: 'add-replacement-proof', now,
  };
  const evidenceRevision = addFinancialEvidenceRevision(database, replacementProof);
  assert.equal(evidenceRevision.revision, 2);
  assert.equal(addFinancialEvidenceRevision(database, { ...replacementProof, requestId: 'revision-retry' }).created, false);
  assert.equal(createFinancialReconciliation(database, {
    ...initialSubmission, requestId: 'initial-create-retry-after-revision',
  }).created, false, 'a retry of the original reconciliation remains idempotent after evidence revision');
  const approved = reviewFinancialReconciliation(database, {
    reconciliationId: first.id, evidenceId: evidenceRevision.id, decision: 'approved', reason: 'Bank credit verified against statement.',
    reviewerUserId: reviewerId, requestId: 'approve-revised-proof', now,
  });
  assert.equal(approved.availableCents, 346_499);
  assert.equal(getVerifiedFundingSummary(database, cycle.id).reconciliationCount, 1);
  assert.throws(() => createFinancialReconciliation(database, {
    ...initialSubmission, idempotencyKey: 'new-key-same-receipt', requestId: 'duplicate-bank-credit',
  }), (error) => error.code === 'RECONCILIATION_DUPLICATE_REFERENCE');

  const lastCent = createFinancialReconciliation(database, {
    ...initialSubmission, amountCents: 1, externalReference: 'synthetic-bank-receipt-2',
    idempotencyKey: 'synthetic-reconciliation-2', evidenceReference: 'synthetic-vault/receipt-2.pdf',
    evidenceSha256: 'c'.repeat(64), evidenceReason: 'Synthetic one cent remainder for coverage.',
    requestId: 'financial-second-reconciliation',
  });
  const lastCentProof = addFinancialEvidenceRevision(database, {
    reconciliationId: lastCent.id, evidenceReference: 'synthetic-vault/receipt-2-revised.pdf',
    evidenceSha256: 'f'.repeat(64), idempotencyKey: 'synthetic-receipt-2-revision',
    submittedByUserId: submitterId, reason: 'Replacement receipt copy is archived.',
    requestId: 'revise-last-cent-proof', now,
  });
  assert.throws(() => reviewFinancialReconciliation(database, {
    reconciliationId: lastCent.id, evidenceId: lastCent.evidenceId, decision: 'approved',
    reason: 'Stale screen must not approve this version.', reviewerUserId: reviewerId,
    requestId: 'stale-proof-review', now,
  }), (error) => error.code === 'EVIDENCE_REVISION_CHANGED');
  reviewFinancialReconciliation(database, {
    reconciliationId: lastCent.id, evidenceId: lastCentProof.id, decision: 'approved', reason: 'Second synthetic credit verified.',
    reviewerUserId: reviewerId, requestId: 'approve-last-cent', now,
  });
  const summary = getVerifiedFundingSummary(database, cycle.id);
  assert.equal(summary.collectedCents, 346_500);
  assert.equal(summary.availableCents, 346_500);
  const funded = fundCycleRewards(database, {
    contestId: cycle.id, actorUserId: reviewerId, reason: 'Reserve full fixed prize schedule.',
    requestId: 'fund-cycle-one', now,
  });
  assert.equal(funded.created, true);
  assert.equal(funded.fundedCents, 346_500);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ? AND state = 'validated'").get(cycle.id).count, 100);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM contest_payouts WHERE contest_id = ? AND state IN ('processing', 'paid')").get(cycle.id).count, 0);
  assert.equal(fundCycleRewards(database, {
    contestId: cycle.id, actorUserId: reviewerId, reason: 'Repeat safely after network retry.',
    requestId: 'fund-cycle-one-retry', now,
  }).created, false);
  assert.throws(() => database.prepare("UPDATE contest_payouts SET state = 'paid' WHERE contest_id = ?").run(cycle.id), /payment processing is not implemented/);

  const overview = getAdminFinancialOverview(database);
  assert.equal(overview.paymentEnabled, false);
  assert.equal(overview.reconciliations.length, 2);
  assert.equal(overview.evidenceHistory.length, 4);
  assert.equal(overview.reviews.length, 3);
  assert.equal(overview.cycles[0].collectedCents, 346_500);
  assert.equal(overview.cycles[0].fundedCents, 346_500);
  assert.equal(overview.cycles[0].availableCents, 0);
  assert.equal(overview.cycles[0].waitingCents, 0);
  assert.equal(overview.cycles[0].paidCents, 0);
  assert.ok(database.prepare("SELECT 1 FROM audit_log WHERE action = 'finance.rewards_funded' AND target_id = ?").get(cycle.id));
});

test('funding and receipt identifiers are scoped to independent contest cycles', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'cycle-scope-admin';
  const reviewerId = 'cycle-scope-reviewer';
  insertBareAdmin(database, adminId);
  insertBareAdmin(database, reviewerId);
  const providerId = 'cycle-scope-provider';
  insertApprovedTestProvider(database, providerId, adminId);
  const cycleOne = insertFinalizedCycleWithPayouts(database, { adminId, cycleNumber: 1, prefix: 'cycle-scope' });
  const cycleTwo = insertFinalizedCycleWithPayouts(database, { adminId, cycleNumber: 2, prefix: 'cycle-scope' });
  const now = Date.now();
  const receiptOne = createFinancialReconciliation(database, {
    contestId: cycleOne.id, providerId, amountCents: 346_500,
    externalReference: 'shared-synthetic-remittance', idempotencyKey: 'scope-receipt-one',
    evidenceReference: 'synthetic-vault/scope-one.pdf', evidenceSha256: 'd'.repeat(64),
    evidenceReason: 'Synthetic cycle one receipt verified.', submittedByUserId: adminId,
    requestId: 'cycle-one-receipt', now,
  });
  reviewFinancialReconciliation(database, {
    reconciliationId: receiptOne.id, evidenceId: receiptOne.evidenceId, decision: 'approved', reason: 'Cycle one credit independently checked.',
    reviewerUserId: reviewerId, requestId: 'cycle-one-review', now,
  });
  fundCycleRewards(database, {
    contestId: cycleOne.id, actorUserId: reviewerId, reason: 'Fund only cycle one awards.',
    requestId: 'cycle-one-fund', now,
  });
  assert.equal(getVerifiedFundingSummary(database, cycleOne.id).availableCents, 0);
  assert.equal(getVerifiedFundingSummary(database, cycleTwo.id).availableCents, 0);
  assert.throws(() => fundCycleRewards(database, {
    contestId: cycleTwo.id, actorUserId: reviewerId, reason: 'Attempt to borrow cycle one funds.',
    requestId: 'cycle-two-unfunded', now,
  }), (error) => error.code === 'INSUFFICIENT_VERIFIED_FUNDS');
  assert.throws(() => createFinancialReconciliation(database, {
    contestId: cycleTwo.id, providerId, amountCents: 346_500,
    externalReference: 'shared-synthetic-remittance', idempotencyKey: 'scope-receipt-two-duplicate',
    evidenceReference: 'synthetic-vault/scope-two.pdf', evidenceSha256: 'e'.repeat(64),
    evidenceReason: 'Synthetic reuse of an existing bank credit.', submittedByUserId: adminId,
    requestId: 'cycle-two-duplicate-receipt', now,
  }), (error) => error.code === 'RECONCILIATION_DUPLICATE_REFERENCE');
  const receiptTwo = createFinancialReconciliation(database, {
    contestId: cycleTwo.id, providerId, amountCents: 1,
    externalReference: 'cycle-two-distinct-remittance', idempotencyKey: 'scope-receipt-two',
    evidenceReference: 'synthetic-vault/scope-two-distinct.pdf', evidenceSha256: 'f'.repeat(64),
    evidenceReason: 'Synthetic cycle two receipt verified.', submittedByUserId: adminId,
    requestId: 'cycle-two-receipt', now,
  });
  reviewFinancialReconciliation(database, {
    reconciliationId: receiptTwo.id, evidenceId: receiptTwo.evidenceId, decision: 'approved', reason: 'Cycle two credit independently checked.',
    reviewerUserId: reviewerId, requestId: 'cycle-two-review', now,
  });
  assert.equal(getVerifiedFundingSummary(database, cycleOne.id).availableCents, 0);
  assert.equal(getVerifiedFundingSummary(database, cycleTwo.id).availableCents, 1);
});

test('member passwords are salted and hashed; sessions store only token hashes and revoke on logout', async (t) => {
  const database = track(newDatabase(), t);
  const user = await registerMember(database, {
    email: ' User@Example.test ',
    password: 'correct horse battery staple 7',
    pseudonym: 'Testeur',
    requestId: 'register-test',
  });
  assert.equal(user.email, 'user@example.test');
  assert.equal(user.role, 'member');
  const stored = database.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  assert.notEqual(stored.password_hash.toString(), 'correct horse battery staple 7');
  assert.equal(stored.password_hash.length, 32);
  assert.equal(stored.password_salt.length, 16);
  assert.equal(stored.email_verified_at, null);
  const verification = issueAccountSecurityToken(database, {
    userId: user.id, purpose: 'email_verification', now: Date.now(), ttlMs: 60_000,
  });
  assert.ok(verification?.token);
  assert.deepEqual(verifyEmailAddress(database, verification.token, {
    requestId: 'verify-member-test', now: Date.now(),
  }), { userId: user.id, alreadyVerified: false });
  await assert.rejects(registerMember(database, {
    email: user.email, password: 'another secure password 123', requestId: 'duplicate-test',
  }), (error) => error instanceof AuthError && error.code === 'registration_conflict');
  await assert.rejects(registerMember(database, {
    email: 'bad-email', password: 'short', requestId: 'invalid-test',
  }), (error) => error instanceof AuthError && error.code === 'invalid_email');

  const login = await loginMember(database, { email: user.email, password: 'correct horse battery staple 7', requestId: 'login-test' });
  assert.equal(login.user.role, 'member');
  const sessionRow = database.prepare('SELECT token_hash FROM auth_sessions WHERE user_id = ?').get(user.id);
  assert.notEqual(sessionRow.token_hash, login.token);
  assert.equal(sessionRow.token_hash.length, 64);
  const session = getSession(database, login.token);
  assert.equal(session.user.id, user.id);
  logoutSession(database, session, 'logout-test');
  assert.equal(getSession(database, login.token), null);
  assert.equal(database.prepare('SELECT revoked_at FROM auth_sessions WHERE user_id = ?').get(user.id).revoked_at !== null, true);
});

test('a provider-rejected video ad is journaled but never enters contest totals', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-rejected-ad';
  const memberId = 'member-rejected-ad';
  const providerId = 'provider-rejected-ad';
  insertBareAdmin(database, adminId);
  insertBareUser(database, memberId);
  insertApprovedTestProvider(database, providerId, adminId);
  const contest = startFundedContest(database, adminId, 'start-rejected-ad-test');
  const now = Date.parse(contest.startedAt) + 10_000;
  const lifecycle = (state, externalEventId, offset, extra = {}) => ({
    providerId, userId: memberId, externalAttemptId: 'rejected-attempt', externalEventId, state,
    providerOccurredAt: new Date(now + offset).toISOString(),
    signatureVerifiedAt: new Date(now + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`synthetic rejected ad ${externalEventId}`), ...extra,
  });
  assert.equal(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', 'rejected-start', 0), { now: now + 5_000 }).accepted, true);
  const rejected = recordProviderVideoLifecycleEvent(database,
    lifecycle('rejected', 'rejected-outcome', 1_000, { reason: 'Synthetic provider rejection.' }),
    { now: now + 5_000 });
  assert.equal(rejected.accepted, true);
  assert.equal(rejected.state, 'rejected');
  assert.equal(database.prepare('SELECT validated_video_ads FROM leaderboard_contests WHERE id = ?').get(contest.id).validated_video_ads, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_ad_events WHERE contest_id = ?').get(contest.id).count, 0);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM video_ad_lifecycle_events WHERE state = 'rejected'").get().count, 1);
  assert.equal(database.prepare('SELECT state FROM video_ad_attempts WHERE external_attempt_id = ?').get('rejected-attempt').state, 'rejected');
});

test('video lifecycle is provider-neutral, counts only validated events, deduplicates callbacks and journals corrections/cancellations', async (t) => {
  const database = track(newDatabase(), t);
  const admin = await createAdminUser(database, { email: 'admin-video@example.test', password: 'test administrator password 42' });
  const member = await registerMember(database, { email: 'member-video@example.test', password: 'test member password long 42', requestId: 'register-video-member' });
  const providerId = 'fixture-provider';
  insertApprovedTestProvider(database, providerId, admin.id);
  const now = Date.now();
  const eventBase = now - 20_000;
  const lifecycle = (state, attemptId, eventId, offset, extra = {}) => ({
    providerId,
    userId: member.id,
    externalAttemptId: attemptId,
    externalEventId: eventId,
    state,
    providerOccurredAt: new Date(eventBase + offset).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`test-only digest for ${eventId}`),
    ...extra,
  });

  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', 'attempt-before-cycle', 'callback-before-cycle', 0), { now }),
  { accepted: false, reason: 'cycle_not_active' });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_attempts').get().n, 0);
  const contest = startFundedContest(database, admin.id, 'start-video-test');

  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    { ...lifecycle('started', 'attempt-a', 'callback-a-start', 0), kind: 'display_ad' }, { now }),
  { accepted: false, reason: 'not_video_ad' });
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('validated', 'attempt-a', 'callback-a-invalid', 2_000, {
      externalConversionId: 'conversion-a-invalid',
    }), { now }),
  { accepted: false, reason: 'not_server_verified' });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_attempts').get().n, 0);

  const firstStart = lifecycle('started', 'attempt-a', 'callback-a-start', 0);
  assert.equal(recordProviderVideoLifecycleEvent(database, firstStart, { now }).counted, false);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', 'attempt-a', 'callback-a-start-replay', 500), { now }),
  { accepted: false, reason: 'duplicate_attempt' });
  const firstCompletion = lifecycle('completed', 'attempt-a', 'callback-a-complete', 1_000);
  assert.equal(recordProviderVideoLifecycleEvent(database, firstCompletion, { now }).counted, false);
  assert.equal(database.prepare('SELECT validated_video_ads FROM leaderboard_contests WHERE id = ?').get(contest.id).validated_video_ads, 0);
  const firstValidation = lifecycle('validated', 'attempt-a', 'callback-a-validate', 2_000, {
    externalConversionId: 'conversion-a',
    providerConfirmedAt: new Date(eventBase + 2_000).toISOString(),
  });
  const accepted = recordProviderVideoLifecycleEvent(database, firstValidation, { now, requestId: 'video-validation-test' });
  assert.equal(accepted.accepted, true);
  assert.equal(accepted.state, 'validated');
  assert.equal(accepted.validatedAds, 1);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database, firstValidation, { now: now + 1, requestId: 'video-validation-replay' }), { accepted: false, reason: 'duplicate_event' });
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('validated', 'attempt-a', 'callback-a-validate-new-event-id', 2_500, {
      externalConversionId: 'conversion-a-new-event-id',
      providerConfirmedAt: new Date(eventBase + 2_500).toISOString(),
    }), { now }),
  { accepted: false, reason: 'invalid_transition' });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_ad_events').get().n, 1);

  const firstCountedEvent = database.prepare('SELECT id FROM contest_ad_events WHERE external_event_id = ?').get('callback-a-validate');
  const correction = applyVerifiedEventCorrection(database, {
    contestId: contest.id,
    eventId: firstCountedEvent.id,
    userId: member.id,
    reason: 'Manual correction after event review',
    actorUserId: admin.id,
    requestId: 'video-correction-test',
  });
  assert.equal(correction.validatedAds, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_counter_adjustments').get().n, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_participants').get().n, 0);
  const firstCancellation = lifecycle('cancelled', 'attempt-a', 'callback-a-cancel', 3_000, { reason: 'Provider cancellation after correction' });
  const alreadyCorrected = recordProviderVideoLifecycleEvent(database, firstCancellation, { now, requestId: 'video-cancel-after-correction' });
  assert.equal(alreadyCorrected.accepted, true);
  assert.equal(alreadyCorrected.requiresHumanReview, true);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_ad_event_reversals').get().n, 0);

  const secondStart = lifecycle('started', 'attempt-b', 'callback-b-start', 4_000);
  const secondComplete = lifecycle('completed', 'attempt-b', 'callback-b-complete', 5_000);
  const secondValidation = lifecycle('validated', 'attempt-b', 'callback-b-validate', 6_000, {
    externalConversionId: 'conversion-b',
    providerConfirmedAt: new Date(eventBase + 6_000).toISOString(),
  });
  recordProviderVideoLifecycleEvent(database, secondStart, { now });
  recordProviderVideoLifecycleEvent(database, secondComplete, { now });
  assert.equal(recordProviderVideoLifecycleEvent(database, secondValidation, { now }).validatedAds, 1);
  const secondCancellation = lifecycle('cancelled', 'attempt-b', 'callback-b-cancel', 7_000, { reason: 'Provider cancellation confirmed' });
  const cancelled = recordProviderVideoLifecycleEvent(database, secondCancellation, { now, requestId: 'video-cancel-test' });
  assert.equal(cancelled.accepted, true);
  assert.equal(cancelled.counterReversed, true);
  assert.equal(cancelled.validatedAds, 0);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_ad_event_reversals').get().n, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_lifecycle_events WHERE state = \'started\'').get().n, 2);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_lifecycle_events WHERE state = \'completed\'').get().n, 2);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_lifecycle_events WHERE state = \'validated\'').get().n, 2);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_lifecycle_events WHERE state = \'cancelled\'').get().n, 2);
  const adminEvents = getAdminRecentEvents(database, 200);
  const correctedLifecycle = adminEvents.find((item) => item.externalEventIdPreview === 'callback-a-validate');
  assert.equal(correctedLifecycle.state, 'validated');
  assert.equal(correctedLifecycle.correctionEventId, firstCountedEvent.id);
  assert.equal(correctedLifecycle.corrected, 1);
  const reviewLifecycle = adminEvents.find((item) => item.externalEventIdPreview === 'callback-a-cancel');
  assert.equal(reviewLifecycle.requiresHumanReview, 1);
  assert.match(reviewLifecycle.humanReviewReason, /compteur doit être rapproché manuellement/);
  assert.equal(adminEvents.find((item) => item.externalEventIdPreview === 'callback-a-validate').requiresHumanReview, 0);
  assert.equal(getAdminLeaderboardOverview(database).videoAdStates.cancelled, 2);
  assert.equal(getAdminLeaderboardOverview(database).acceptedVideoEvents, 0);

  const history = getMemberVideoHistory(database, member.id);
  assert.equal(history.attempts.length, 2);
  assert.equal(history.attempts.every((attempt) => attempt.state === 'cancelled'), true);
  assert.equal(history.revenueEntries.length, 0);
});

test('a stable provider conversion ID cannot be counted under a second attempt ID', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-conversion-dedup';
  const memberId = 'member-conversion-dedup';
  const providerId = 'provider-conversion-dedup';
  insertBareUser(database, adminId, 'admin-conversion-dedup@example.test', 'Admin');
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  insertBareUser(database, memberId, 'member-conversion-dedup@example.test', 'Member');
  insertApprovedTestProvider(database, providerId, adminId);
  const contest = startFundedContest(database, adminId, 'start-conversion-dedup');
  const eventBase = Date.parse(contest.startedAt) + 1_000;
  const now = eventBase + 20_000;
  const lifecycle = (state, attemptId, eventId, offset, extra = {}) => ({
    providerId, userId: memberId, externalAttemptId: attemptId, externalEventId: eventId, state,
    providerOccurredAt: new Date(eventBase + offset).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`conversion dedupe ${eventId}`), ...extra,
  });
  const recordAttempt = (attemptId, prefix, offset, conversionId) => {
    assert.equal(recordProviderVideoLifecycleEvent(database,
      lifecycle('started', attemptId, `${prefix}-start`, offset), { now }).accepted, true);
    assert.equal(recordProviderVideoLifecycleEvent(database,
      lifecycle('completed', attemptId, `${prefix}-complete`, offset + 1_000), { now }).accepted, true);
    return recordProviderVideoLifecycleEvent(database,
      lifecycle('validated', attemptId, `${prefix}-validate`, offset + 2_000, {
        externalConversionId: conversionId,
        providerConfirmedAt: new Date(eventBase + offset + 2_000).toISOString(),
      }), { now });
  };

  assert.equal(recordAttempt('attempt-one', 'dedupe-one', 0, 'stable-conversion-42').validatedAds, 1);
  assert.deepEqual(recordAttempt('attempt-two', 'dedupe-two', 5_000, 'stable-conversion-42'), {
    accepted: false, reason: 'duplicate_conversion',
  });
  assert.equal(database.prepare('SELECT validated_video_ads FROM leaderboard_contests WHERE id = ?').get(contest.id).validated_video_ads, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_ad_events WHERE contest_id = ? AND state = \'accepted\'').get(contest.id).n, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM provider_conversion_claims WHERE provider_id = ?').get(providerId).n, 1);
});

test('unapproved or disabled providers cannot start, validate or cancel a video attempt', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-provider-authorization';
  const memberId = 'member-provider-authorization';
  const providerId = 'authorized-provider';
  insertBareUser(database, adminId, 'admin-provider-auth@example.test', 'Admin');
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  insertBareUser(database, memberId, 'member-provider-auth@example.test', 'Member');
  insertApprovedTestProvider(database, providerId, adminId);
  const contest = startFundedContest(database, adminId, 'start-provider-auth-test');
  const eventBase = Date.parse(contest.startedAt) + 1_000;
  const now = eventBase + 5_000;
  const lifecycle = (state, externalProviderId, attemptId, eventId, offset, extra = {}) => ({
    providerId: externalProviderId,
    userId: memberId,
    externalAttemptId: attemptId,
    externalEventId: eventId,
    state,
    providerOccurredAt: new Date(eventBase + offset).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`provider authorization ${eventId}`),
    ...extra,
  });

  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', 'unknown-provider', 'unknown-attempt', 'unknown-start', 0), { now }),
  { accepted: false, reason: 'provider_not_approved' });
  const candidateTimestamp = new Date().toISOString();
  database.prepare(`
    INSERT INTO advertising_providers (id, display_name, state, created_at)
    VALUES ('candidate-provider', 'Candidate fixture', 'candidate', ?)
  `).run(candidateTimestamp);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', 'candidate-provider', 'candidate-attempt', 'candidate-start', 0), { now }),
  { accepted: false, reason: 'provider_not_approved' });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM video_ad_attempts').get().n, 0);

  const authorization = database.prepare('SELECT rewarded_traffic_authorized_at, cash_rewards_authorized_at FROM advertising_providers WHERE id = ?').get(providerId);
  database.prepare('UPDATE advertising_providers SET cash_rewards_authorized_at = NULL WHERE id = ?').run(providerId);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', providerId, 'missing-cash-auth', 'missing-cash-auth-start', 0), { now }),
  { accepted: false, reason: 'provider_not_approved' });
  database.prepare('UPDATE advertising_providers SET cash_rewards_authorized_at = ? WHERE id = ?').run(authorization.cash_rewards_authorized_at, providerId);
  database.prepare('UPDATE advertising_providers SET rewarded_traffic_authorized_at = NULL WHERE id = ?').run(providerId);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', providerId, 'missing-traffic-auth', 'missing-traffic-auth-start', 0), { now }),
  { accepted: false, reason: 'provider_not_approved' });
  database.prepare('UPDATE advertising_providers SET rewarded_traffic_authorized_at = ? WHERE id = ?').run(authorization.rewarded_traffic_authorized_at, providerId);

  assert.equal(recordProviderVideoLifecycleEvent(database,
    lifecycle('started', providerId, 'authorized-attempt', 'authorized-start', 0), { now }).accepted, true);
  assert.equal(recordProviderVideoLifecycleEvent(database,
    lifecycle('completed', providerId, 'authorized-attempt', 'authorized-complete', 1_000), { now }).accepted, true);
  const validation = recordProviderVideoLifecycleEvent(database,
    lifecycle('validated', providerId, 'authorized-attempt', 'authorized-validate', 2_000, {
      externalConversionId: 'authorized-conversion',
      providerConfirmedAt: new Date(eventBase + 2_000).toISOString(),
    }), { now });
  assert.equal(validation.accepted, true);
  assert.equal(validation.validatedAds, 1);

  database.prepare("UPDATE advertising_providers SET state = 'disabled' WHERE id = ?").run(providerId);
  assert.deepEqual(recordProviderVideoLifecycleEvent(database,
    lifecycle('cancelled', providerId, 'authorized-attempt', 'disabled-cancel', 3_000, { reason: 'Late cancellation after provider disablement.' }), { now }),
  { accepted: false, reason: 'provider_not_approved' });
  assert.equal(database.prepare('SELECT validated_video_ads FROM leaderboard_contests WHERE id = ?').get(contest.id).validated_video_ads, 1);
  assert.equal(database.prepare('SELECT state FROM video_ad_attempts WHERE external_attempt_id = ?').get('authorized-attempt').state, 'validated');
});

test('provider-scoped identifiers let separate adapters use the same external IDs without collisions', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-multi-provider';
  const memberId = 'member-multi-provider';
  insertBareUser(database, adminId, 'admin-multi-provider@example.test', 'Admin');
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  insertBareUser(database, memberId, 'member-multi-provider@example.test', 'Member');
  const providerIds = ['fixture-provider-one', 'fixture-provider-two'];
  providerIds.forEach((providerId) => insertApprovedTestProvider(database, providerId, adminId));
  const contest = startFundedContest(database, adminId, 'start-multi-provider-test');
  const eventBase = Date.parse(contest.startedAt) + 1_000;
  const now = eventBase + 5_000;
  const lifecycle = (state, providerId, offset, extra = {}) => ({
    providerId,
    userId: memberId,
    externalAttemptId: 'same-provider-scoped-attempt',
    externalEventId: `same-provider-scoped-${state}`,
    state,
    providerOccurredAt: new Date(eventBase + offset).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`multi-provider fixture ${providerId} ${state}`),
    ...extra,
  });

  for (const providerId of providerIds) {
    assert.equal(recordProviderVideoLifecycleEvent(database, lifecycle('started', providerId, 0), { now }).accepted, true);
    assert.equal(recordProviderVideoLifecycleEvent(database, lifecycle('completed', providerId, 1_000), { now }).accepted, true);
    const validated = recordProviderVideoLifecycleEvent(database, lifecycle('validated', providerId, 2_000, {
      externalConversionId: 'same-provider-scoped-conversion',
      providerConfirmedAt: new Date(eventBase + 2_000).toISOString(),
    }), { now });
    assert.equal(validated.accepted, true);
  }
  assert.equal(database.prepare('SELECT validated_video_ads FROM leaderboard_contests WHERE id = ?').get(contest.id).validated_video_ads, 2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM contest_ad_events WHERE external_event_id = 'same-provider-scoped-validated'").get().n, 2);
  assert.equal(getAdminLeaderboardOverview(database).acceptedVideoEvents, 2);
});

test('reaching the video target automatically persists a complete provisional snapshot and starts the 24-hour review window', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-snapshot';
  const memberId = 'member-near-target';
  insertBareUser(database, adminId, 'admin-snapshot@example.test', 'Admin Snapshot');
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  insertBareUser(database, memberId, 'member-near-target@example.test', 'Near Target');
  const providerId = 'snapshot-test-provider';
  insertApprovedTestProvider(database, providerId, adminId);
  const contest = startFundedContest(database, adminId, 'start-snapshot-test');
  const participantTime = contest.startedAt;
  database.prepare('UPDATE leaderboard_contests SET validated_video_ads = ? WHERE id = ?')
    .run(1_499_999, contest.id);
  const insertParticipant = database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, ?, ?)
  `);
  insertParticipant.run(contest.id, memberId, 1_499_900, participantTime);
  for (let index = 0; index < 99; index += 1) {
    const id = `snapshot-member-${String(index + 1).padStart(3, '0')}`;
    insertBareUser(database, id, `${id}@example.test`, `Snapshot ${index + 1}`);
    insertParticipant.run(contest.id, id, 1, participantTime);
  }

  const eventBase = Date.parse(contest.startedAt) + 1_000;
  const now = eventBase + 5_000;
  const lifecycle = (state, offset, extra = {}) => ({
    providerId,
    userId: memberId,
    externalAttemptId: 'attempt-reaching-target',
    externalEventId: `snapshot-${state}`,
    state,
    providerOccurredAt: new Date(eventBase + offset).toISOString(),
    signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
    payloadSha256: getPayloadDigest(`snapshot fixture ${state}`),
    ...extra,
  });
  assert.equal(recordProviderVideoLifecycleEvent(database, lifecycle('started', 0), { now }).accepted, true);
  assert.equal(recordProviderVideoLifecycleEvent(database, lifecycle('completed', 1_000), { now }).accepted, true);
  const validation = recordProviderVideoLifecycleEvent(database, lifecycle('validated', 2_000, {
    externalConversionId: 'snapshot-conversion',
    providerConfirmedAt: new Date(eventBase + 2_000).toISOString(),
  }), { now, requestId: 'snapshot-threshold-validation' });
  assert.equal(validation.accepted, true);
  assert.equal(validation.validatedAds, 1_500_000);
  assert.equal(validation.provisional, true);

  const cycle = database.prepare('SELECT phase, validated_video_ads, target_reached_at, review_ends_at FROM leaderboard_contests WHERE id = ?').get(contest.id);
  assert.equal(cycle.phase, 'provisional');
  assert.equal(cycle.validated_video_ads, 1_500_000);
  assert.equal(Date.parse(cycle.review_ends_at) - Date.parse(cycle.target_reached_at), 24 * 60 * 60 * 1000);
  const snapshot = database.prepare("SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'provisional'").get(contest.id);
  assert.ok(snapshot, 'the threshold event creates the provisional snapshot without a manual insert');
  const snapshotRows = database.prepare(`
    SELECT position, user_id, validated_video_ads AS validatedAds, prize_cents AS prizeCents
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(snapshot.id);
  assert.equal(snapshotRows.length, 100);
  assert.deepEqual(snapshotRows.map((row) => row.position), Array.from({ length: 100 }, (_, index) => index + 1));
  assert.equal(snapshotRows[0].user_id, memberId);
  assert.equal(snapshotRows[0].validatedAds, 1_499_901);
  assert.equal(snapshotRows.reduce((total, row) => total + row.prizeCents, 0), 346_500);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM contest_ad_events WHERE contest_id = ? AND kind = 'video_ad' AND state = 'accepted'").get(contest.id).n, 1);
  assert.throws(() => database.prepare('UPDATE leaderboard_snapshots SET rules_version = ? WHERE id = ?').run('tampered', snapshot.id), /append-only/);
  assert.throws(() => database.prepare('DELETE FROM leaderboard_snapshot_rows WHERE snapshot_id = ?').run(snapshot.id), /append-only/);
  assert.equal(getAdminLeaderboardOverview(database, now).canApproveFinalization, false);
});

test('a corrected provisional cycle reopens, reaches a new snapshot, and finalizes only that reviewed revision', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-full-correction-cycle';
  const leaderId = 'correction-cycle-member-000';
  const providerId = 'correction-cycle-provider';
  insertBareAdmin(database, adminId);
  const contest = startFundedContest(database, adminId, 'correction-cycle-start');
  insertApprovedTestProvider(database, providerId, adminId);

  const baseTime = Date.now();
  const participantTime = new Date(baseTime - 1_000).toISOString();
  const participantIds = [];
  const insertParticipant = database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, ?, ?)
  `);
  insertBareUser(database, leaderId, `${leaderId}@example.test`, 'Cycle leader');
  participantIds.push(leaderId);
  insertParticipant.run(contest.id, leaderId, 1_499_900, participantTime);
  for (let index = 1; index < 100; index += 1) {
    const id = `correction-cycle-member-${String(index).padStart(3, '0')}`;
    insertBareUser(database, id, `${id}@example.test`, `Member ${index}`);
    participantIds.push(id);
    insertParticipant.run(contest.id, id, 1, participantTime);
  }
  database.prepare('UPDATE leaderboard_contests SET validated_video_ads = 1499999 WHERE id = ?').run(contest.id);

  const positions = Array.from({ length: 100 }, (_, index) => index + 1);
  const assertPositionsAndRewards = (rows, rewardField) => {
    assert.equal(rows.length, 100);
    assert.deepEqual(rows.map((row) => row.position), positions);
    assert.deepEqual(rows.map((row) => row[rewardField]), positions.map(getPrizeForRank));
    assert.equal(rows.reduce((total, row) => total + row[rewardField], 0), 346_500);
  };
  const currentRankings = () => getAdminLeaderboardOverview(database).rows;
  const readSnapshotRows = (snapshotId) => database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(snapshotId);

  const belowThresholdRows = currentRankings();
  assertPositionsAndRewards(belowThresholdRows, 'rewardCents');
  assert.equal(belowThresholdRows[0].userId, leaderId);
  assert.equal(belowThresholdRows[99].userId, participantIds[99]);

  const submitValidatedEvent = ({ userId, attemptId, conversionId, eventBase, now, label }) => {
    const event = (state, offset, extra = {}) => ({
      providerId,
      userId,
      externalAttemptId: attemptId,
      externalEventId: `${attemptId}-${state}`,
      state,
      providerOccurredAt: new Date(eventBase + offset).toISOString(),
      signatureVerifiedAt: new Date(eventBase + offset + 100).toISOString(),
      payloadSha256: getPayloadDigest(`${label} ${state}`),
      ...extra,
    });
    assert.equal(recordProviderVideoLifecycleEvent(database, event('started', 0), { now }).accepted, true);
    assert.equal(recordProviderVideoLifecycleEvent(database, event('completed', 1_000), { now }).accepted, true);
    const validation = recordProviderVideoLifecycleEvent(database, event('validated', 2_000, {
      externalConversionId: conversionId,
      providerConfirmedAt: new Date(eventBase + 2_000).toISOString(),
    }), { now, requestId: `${attemptId}-validated` });
    assert.equal(validation.accepted, true);
    assert.equal(validation.validatedAds, 1_500_000);
    assert.equal(validation.provisional, true);
    return database.prepare('SELECT id FROM contest_ad_events WHERE external_conversion_id = ?').get(conversionId).id;
  };

  const firstEventId = submitValidatedEvent({
    userId: leaderId,
    attemptId: 'correction-cycle-first-threshold',
    conversionId: 'correction-cycle-first-conversion',
    eventBase: baseTime + 1_000,
    now: baseTime + 6_000,
    label: 'first threshold event',
  });
  const firstCycle = database.prepare(`
    SELECT phase, validated_video_ads, target_reached_at, review_ends_at
    FROM leaderboard_contests WHERE id = ?
  `).get(contest.id);
  assert.equal(firstCycle.phase, 'provisional');
  assert.equal(firstCycle.validated_video_ads, 1_500_000);
  const firstSnapshot = database.prepare(`
    SELECT id, revision FROM leaderboard_snapshots
    WHERE contest_id = ? AND kind = 'provisional' ORDER BY revision
  `).get(contest.id);
  assert.equal(firstSnapshot.revision, 1);
  const firstSnapshotRows = readSnapshotRows(firstSnapshot.id);
  assertPositionsAndRewards(firstSnapshotRows, 'prize_cents');
  assert.equal(firstSnapshotRows[0].user_id, leaderId);
  assert.equal(firstSnapshotRows[0].validated_video_ads, 1_499_901);
  assert.equal(firstSnapshotRows[99].user_id, participantIds[99]);

  const correction = applyVerifiedEventCorrection(database, {
    contestId: contest.id,
    eventId: firstEventId,
    userId: leaderId,
    reason: 'Reverse the first threshold event for this regression test.',
    actorUserId: adminId,
    requestId: 'correction-cycle-reopen',
  });
  assert.equal(correction.validatedAds, 1_499_999);
  assert.equal(correction.reopened, true);
  const reopened = database.prepare(`
    SELECT phase, validated_video_ads, target_reached_at, review_ends_at
    FROM leaderboard_contests WHERE id = ?
  `).get(contest.id);
  assert.deepEqual(reopened, {
    phase: 'active', validated_video_ads: 1_499_999, target_reached_at: null, review_ends_at: null,
  });
  const reopenedRankings = currentRankings();
  assertPositionsAndRewards(reopenedRankings, 'rewardCents');
  assert.equal(reopenedRankings[0].userId, leaderId);
  assert.deepEqual(readSnapshotRows(firstSnapshot.id), firstSnapshotRows,
    'the first immutable snapshot stays intact but is no longer eligible for approval');
  assert.deepEqual(finalizeExpiredContests(database, baseTime + 24 * 60 * 60 * 1000), []);
  assert.throws(() => approveContestFinalization(database, {
    contestId: contest.id, reviewerUserId: adminId,
    reason: 'Stale snapshot should not be approvable after reopening.',
    requestId: 'correction-cycle-stale-approval', now: baseTime + 24 * 60 * 60 * 1000,
  }), (error) => error.code === 'FINALIZATION_NOT_REVIEWABLE');
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'")
    .get(contest.id).count, 0);

  submitValidatedEvent({
    userId: participantIds[99],
    attemptId: 'correction-cycle-second-threshold',
    conversionId: 'correction-cycle-second-conversion',
    eventBase: baseTime + 30_000,
    now: baseTime + 35_000,
    label: 'second threshold event',
  });
  const snapshots = database.prepare(`
    SELECT id, revision, supersedes_snapshot_id AS supersedesSnapshotId
    FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'provisional' ORDER BY revision
  `).all(contest.id);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[0].id, firstSnapshot.id);
  assert.equal(snapshots[1].revision, 2);
  assert.equal(snapshots[1].supersedesSnapshotId, firstSnapshot.id);
  const secondSnapshotRows = readSnapshotRows(snapshots[1].id);
  assertPositionsAndRewards(secondSnapshotRows, 'prize_cents');
  assert.equal(secondSnapshotRows[0].user_id, leaderId);
  assert.equal(secondSnapshotRows[0].validated_video_ads, 1_499_900);
  assert.equal(secondSnapshotRows[1].user_id, participantIds[99]);
  assert.equal(secondSnapshotRows[1].validated_video_ads, 2);
  assert.equal(secondSnapshotRows[1].prize_cents, 52_500);
  assert.equal(secondSnapshotRows[99].prize_cents, 700);
  const secondRankings = currentRankings();
  assertPositionsAndRewards(secondRankings, 'rewardCents');
  assert.equal(secondRankings[0].userId, leaderId);
  assert.equal(secondRankings[1].userId, participantIds[99]);

  database.prepare('UPDATE users SET pseudonym = ? WHERE id = ?')
    .run('Review-time pseudonym change', participantIds[99]);
  const finalizationTime = Date.parse(database.prepare('SELECT review_ends_at FROM leaderboard_contests WHERE id = ?')
    .get(contest.id).review_ends_at);
  assert.deepEqual(finalizeExpiredContests(database, finalizationTime), [
    { cycleNumber: 1, status: 'awaiting_human_approval', decision: null },
  ]);
  const approval = approveContestFinalization(database, {
    contestId: contest.id,
    reviewerUserId: adminId,
    reason: 'Approve the second immutable snapshot after review.',
    requestId: 'correction-cycle-final-approval',
    now: finalizationTime,
  });
  assert.equal(approval.review.provisionalSnapshotId, snapshots[1].id);
  assert.equal(approval.results[0].status, 'finalized');
  assert.equal(approval.results[0].renewalStatus, 'blocked_insufficient_funds');

  const finalSnapshotId = database.prepare("SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'")
    .get(contest.id).id;
  const finalSnapshotRows = readSnapshotRows(finalSnapshotId);
  assert.deepEqual(finalSnapshotRows, secondSnapshotRows,
    'the final snapshot copies the exact latest provisional rows approved by the reviewer');
  assertPositionsAndRewards(finalSnapshotRows, 'prize_cents');
  assert.equal(finalSnapshotRows[1].pseudonym_snapshot, secondSnapshotRows[1].pseudonym_snapshot);
  const payouts = database.prepare(`
    SELECT user_id, position, amount_cents, state FROM contest_payouts
    WHERE contest_id = ? ORDER BY position
  `).all(contest.id);
  assert.equal(payouts.length, 100);
  assert.deepEqual(payouts.map((row) => [row.user_id, row.position, row.amount_cents]),
    finalSnapshotRows.map((row) => [row.user_id, row.position, row.prize_cents]));
  assert.ok(payouts.every((row) => row.state === 'waiting_funds'));
  assert.equal(payouts.reduce((total, row) => total + row.amount_cents, 0), 346_500);
});

test('approved provisional rows remain the final result when a member changes pseudonym during review', (t) => {
  const database = track(newDatabase(), t);
  const adminId = 'admin-fixture';
  insertBareUser(database, adminId, 'admin-fixture@example.test', 'Admin');
  database.prepare("UPDATE users SET role = 'admin' WHERE id = ?").run(adminId);
  const contest = startFundedContest(database, adminId, 'start-ranking');
  seedVerifiedPoolFunding(database, { suffix: 'start-ranking-renewal' });
  const tieTime = new Date().toISOString();
  insertBareUser(database, 'member-a', 'a@example.test', 'Alpha');
  insertBareUser(database, 'member-b', 'b@example.test', 'Beta');
  database.prepare(`INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at) VALUES (?, ?, 7, ?)`)
    .run(contest.id, 'member-b', tieTime);
  database.prepare(`INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at) VALUES (?, ?, 7, ?)`)
    .run(contest.id, 'member-a', tieTime);
  const memberRanking = getCurrentLeaderboard(database, 'member-a');
  assert.deepEqual(memberRanking.rows.slice(0, 2).map((row) => row.pseudonym), ['Alpha', 'Beta']);
  assert.equal(Object.hasOwn(memberRanking.rows[0], 'userId'), false);
  assert.equal(memberRanking.currentUser.userId, 'member-a');

  database.prepare('DELETE FROM contest_participants WHERE contest_id = ?').run(contest.id);
  const baseTime = Date.now();
  const insertParticipant = database.prepare(`
    INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at)
    VALUES (?, ?, 15000, ?)
  `);
  for (let index = 0; index < 100; index += 1) {
    const id = `winner-${String(index + 1).padStart(3, '0')}`;
    insertBareUser(database, id, `${id}@example.test`, `Gagnant ${index + 1}`);
    insertParticipant.run(contest.id, id, new Date(baseTime - index).toISOString());
  }
  const estimatedRevenueProviderId = 'estimated-revenue-provider';
  insertApprovedTestProvider(database, estimatedRevenueProviderId, adminId);
  const estimatedRevenueAttemptId = 'estimated-revenue-attempt';
  const estimatedRecordedAt = new Date(baseTime).toISOString();
  const revenueEventId = 'estimated-revenue-counted-event';
  database.transaction(() => {
    database.prepare(`
      INSERT INTO provider_conversion_claims (provider_id, external_conversion_id, source_event_id, claimed_at)
      VALUES (?, ?, ?, ?)
    `).run(estimatedRevenueProviderId, 'estimated-revenue-conversion', revenueEventId, estimatedRecordedAt);
    database.prepare(`
      INSERT INTO contest_ad_events (
        id, contest_id, provider_id, external_event_id, external_conversion_id, user_id,
        kind, state, completed_at, provider_confirmed_at, signature_verified_at,
        payload_sha256, accepted_at, received_at
      ) VALUES (?, ?, ?, 'estimated-revenue-event', 'estimated-revenue-conversion', 'winner-001',
        'video_ad', 'accepted', ?, ?, ?, ?, ?, ?)
    `).run(revenueEventId, contest.id, estimatedRevenueProviderId,
      new Date(baseTime - 2_000).toISOString(), new Date(baseTime - 1_000).toISOString(),
      estimatedRecordedAt, 'b'.repeat(64), estimatedRecordedAt, estimatedRecordedAt);
    database.prepare(`
      INSERT INTO video_ad_attempts (
        id, contest_id, provider_id, user_id, external_attempt_id, state,
        started_at, completed_at, validated_at, counted_event_id, created_at, updated_at
      ) VALUES (?, ?, ?, 'winner-001', 'provider-estimated-attempt', 'validated', ?, ?, ?, ?, ?, ?)
    `).run(estimatedRevenueAttemptId, contest.id, estimatedRevenueProviderId,
      new Date(baseTime - 3_000).toISOString(), new Date(baseTime - 2_000).toISOString(),
      new Date(baseTime - 1_000).toISOString(), revenueEventId, estimatedRecordedAt, estimatedRecordedAt);
  }).immediate();
  recordProviderRevenueEntry(database, {
    attemptId: estimatedRevenueAttemptId, providerId: estimatedRevenueProviderId, stage: 'estimated',
    amountMinorUnits: 346_500, currencyCode: 'EUR', externalReference: 'estimate-source-1',
    idempotencyKey: 'estimate-key-1', requestId: 'test-estimated-revenue', now: baseTime,
  });
  recordProviderRevenueEntry(database, {
    attemptId: estimatedRevenueAttemptId, providerId: estimatedRevenueProviderId, stage: 'confirmed',
    amountMinorUnits: 200_000, currencyCode: 'EUR', externalReference: 'confirmed-source-1',
    idempotencyKey: 'confirmed-key-1', requestId: 'test-confirmed-revenue', now: baseTime,
  });

  database.prepare(`
    UPDATE leaderboard_contests SET validated_video_ads = 1500000, phase = 'provisional',
      target_reached_at = ?, review_ends_at = ? WHERE id = ?
  `).run(new Date(baseTime - 24 * 60 * 60 * 1000).toISOString(), new Date(baseTime - 1).toISOString(), contest.id);

  const provisionalSnapshotId = 'fixture-provisional-snapshot';
  database.prepare(`
    INSERT INTO leaderboard_snapshots
      (id, contest_id, kind, revision, generated_at, generated_by_user_id, rules_version)
    VALUES (?, ?, 'provisional', 1, ?, ?, 'leaderboard-v1')
  `).run(provisionalSnapshotId, contest.id, new Date(baseTime - 24 * 60 * 60 * 1000).toISOString(), adminId);
  const rankedFixtureRows = database.prepare(`
    SELECT participants.user_id AS userId, participants.validated_video_ads AS validatedAds,
      participants.last_counted_at AS tieBreakAt, users.pseudonym
    FROM contest_participants AS participants JOIN users ON users.id = participants.user_id
    WHERE participants.contest_id = ? AND participants.validated_video_ads > 0
    ORDER BY participants.validated_video_ads DESC, participants.last_counted_at ASC, participants.user_id ASC
    LIMIT 100
  `).all(contest.id);
  const insertProvisionalRow = database.prepare(`
    INSERT INTO leaderboard_snapshot_rows
      (snapshot_id, user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  rankedFixtureRows.forEach((row, index) => {
    const position = index + 1;
    const prize = position === 1 ? 105_000 : position === 2 ? 52_500 : position === 3 ? 28_000
      : position <= 10 ? 7_000 : position <= 20 ? 3_500 : position <= 50 ? 1_400 : 700;
    insertProvisionalRow.run(provisionalSnapshotId, row.userId, position, row.pseudonym, row.validatedAds, prize, row.tieBreakAt);
  });
  const approvedSnapshotRows = database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(provisionalSnapshotId);
  database.prepare('UPDATE users SET pseudonym = ? WHERE id = ?')
    .run('Pseudo modifié pendant la revue', 'winner-001');
  assert.equal(database.prepare('SELECT pseudonym FROM users WHERE id = ?').get('winner-001').pseudonym,
    'Pseudo modifié pendant la revue');
  assert.equal(approvedSnapshotRows.find((row) => row.user_id === 'winner-001').pseudonym_snapshot, 'Gagnant 1',
    'the reviewed snapshot already contains the pseudonym submitted for approval');

  const disputeId = 'fixture-open-dispute';
  database.prepare(`
    INSERT INTO contest_disputes (id, public_reference, contest_id, user_id, category, message, state, created_at)
    VALUES (?, ?, ?, ?, 'ranking', 'Fixture needing human review', 'open', ?)
  `).run(disputeId, 'TC-1-OPEN', contest.id, 'winner-001', new Date(baseTime - 23 * 60 * 60 * 1000).toISOString());
  assert.deepEqual(finalizeExpiredContests(database, baseTime), [{ cycleNumber: 1, status: 'held_open_disputes', unresolvedDisputes: 1 }]);
  assert.equal(database.prepare("SELECT phase FROM leaderboard_contests WHERE cycle_number = 1").get().phase, 'provisional');
  resolveDispute(database, {
    disputeId, state: 'resolved', resolution: 'Manual review completed successfully.',
    actorUserId: adminId, requestId: 'fixture-dispute-resolution',
  });
  const waiting = finalizeExpiredContests(database, baseTime);
  assert.deepEqual(waiting, [{ cycleNumber: 1, status: 'awaiting_human_approval', decision: null }]);
  assert.equal(getAdminLeaderboardOverview(database, baseTime).canApproveFinalization, true);
  const independentReviewerId = 'independent-final-reviewer';
  insertBareAdmin(database, independentReviewerId, 'independent-final-reviewer@example.test', 'Independent reviewer');
  assert.equal(getAdminLeaderboardOverview(database, baseTime, adminId).canCurrentReviewerApproveFinalization, false);
  assert.equal(getAdminLeaderboardOverview(database, baseTime, independentReviewerId).canCurrentReviewerApproveFinalization, true);
  assert.equal(database.prepare("SELECT phase FROM leaderboard_contests WHERE cycle_number = 1").get().phase, 'provisional');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_payouts').get().n, 0);
  assert.throws(() => approveContestFinalization(database, {
    contestId: contest.id, reviewerUserId: 'winner-001', reason: 'Manual approval from a member account.',
    requestId: 'member-finalization-approval', now: baseTime,
  }), (error) => error.code === 'ADMIN_REQUIRED');
  assert.throws(() => approveContestFinalization(database, {
    contestId: contest.id, reviewerUserId: adminId, reason: 'Same dispute handler must not approve.',
    requestId: 'same-admin-finalization-approval', now: baseTime,
  }), (error) => error.code === 'FINALIZATION_REVIEWER_HANDLED_DISPUTE');
  const approval = approveContestFinalization(database, {
    contestId: contest.id, reviewerUserId: independentReviewerId, reason: 'Snapshot reviewed after the contestation period.',
    requestId: 'admin-finalization-approval', now: baseTime,
  });
  assert.equal(approval.review.decision, 'approved');
  assert.equal(database.prepare('SELECT reviewer_user_id AS reviewerUserId FROM contest_finalization_reviews WHERE id = ?')
    .get(approval.review.id).reviewerUserId, independentReviewerId);
  assert.equal(approval.review.provisionalSnapshotId, provisionalSnapshotId);
  assert.deepEqual(approval.results, [{ cycleNumber: 1, status: 'finalized', nextCycle: 2 }]);
  assert.equal(database.prepare("SELECT phase FROM leaderboard_contests WHERE cycle_number = 1").get().phase, 'finalized');
  const finalSnapshotId = database.prepare("SELECT id FROM leaderboard_snapshots WHERE contest_id = ? AND kind = 'final'").get(contest.id).id;
  const finalSnapshotRows = database.prepare(`
    SELECT user_id, position, pseudonym_snapshot, validated_video_ads, prize_cents, tie_break_at
    FROM leaderboard_snapshot_rows WHERE snapshot_id = ? ORDER BY position
  `).all(finalSnapshotId);
  assert.deepEqual(finalSnapshotRows, approvedSnapshotRows,
    'final results must copy every field from the exact provisional snapshot approved by the reviewer');
  assert.equal(finalSnapshotRows.find((row) => row.user_id === 'winner-001').pseudonym_snapshot, 'Gagnant 1',
    'a current profile change cannot rewrite the reviewed pseudonym');
  assert.throws(() => createDispute(database, {
    userId: 'winner-001', contestId: contest.id, category: 'classement',
    message: 'Tentative après finalisation.', requestId: 'dispute-after-finalization', now: () => baseTime,
  }), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM leaderboard_snapshot_rows WHERE snapshot_id IN (SELECT id FROM leaderboard_snapshots WHERE kind = 'final')").get().n, 100);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM contest_payouts').get().n, 100);
  assert.equal(database.prepare('SELECT SUM(amount_cents) AS cents FROM contest_payouts').get().cents, 346_500);
  assert.equal(database.prepare("SELECT state FROM contest_payouts ORDER BY position LIMIT 1").get().state, 'waiting_funds');
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM contest_payouts WHERE state = 'paid'").get().n, 0);
  assert.deepEqual(database.prepare('SELECT funds_verified_cents, funds_available_cents FROM contest_funding WHERE contest_id = ?').get(contest.id), {
    funds_verified_cents: 0, funds_available_cents: 0,
  });
  assert.deepEqual(getAdminLeaderboardOverview(database, baseTime).revenue, {
    estimatedCents: 346_500, confirmedCents: 200_000, collectedCents: 693_000, otherCurrencyEntryCount: 0,
  });
  assert.throws(() => database.prepare(`
    INSERT INTO video_ad_revenue_entries (
      id, attempt_id, provider_id, stage, entry_type, amount_minor_units,
      currency_code, source_entry_id, reason, recorded_by_user_id, recorded_at, effective_at,
      idempotency_key, external_reference
    ) VALUES ('legacy-collected-test', ?, ?, 'collected', 'original', 150000, 'EUR', NULL, NULL, NULL, ?, ?, 'legacy-collected', 'legacy-reference')
  `).run(estimatedRevenueAttemptId, estimatedRevenueProviderId, estimatedRecordedAt, estimatedRecordedAt), /collected revenue must be backed by a financial reconciliation/);
  assert.equal(database.prepare("SELECT state FROM contest_payouts ORDER BY position LIMIT 1").get().state, 'waiting_funds');
  assert.equal(database.prepare("SELECT phase FROM leaderboard_contests WHERE cycle_number = 2").get().phase, 'active');
  const memberArchive = getCurrentLeaderboard(database, 'winner-001').history;
  assert.equal(memberArchive.length, 1);
  assert.equal(memberArchive[0].rows.length, 100);
  assert.equal(Object.hasOwn(memberArchive[0].rows[0], 'userId'), false);
});

test('login MFA failures share a bounded account limit across challenges and sources', async (t) => {
  const database = track(newDatabase(), t);
  let clock = Date.UTC(2030, 2, 4, 10, 0, 0);
  const mfaKey = randomBytes(32);
  const totpSecret = randomBytes(20);
  const admin = await createAdminUser(database, {
    email: 'mfa-failure-admin@example.test',
    password: 'a very secure administrator passphrase 4837',
    pseudonym: 'MFA failure regression',
  });
  const encrypted = encryptMfaSecret(totpSecret, mfaKey);
  const timestamp = new Date(clock).toISOString();
  database.prepare(`
    INSERT INTO admin_mfa_credentials (
      user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at,
      last_totp_counter, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, -1, ?, ?)
  `).run(admin.id, encrypted.ciphertext, encrypted.iv, encrypted.tag, timestamp, timestamp, timestamp);

  const server = createApiServer({
    database,
    now: () => clock,
    env: {
      NODE_ENV: 'test',
      TAKECASH_TRUST_PROXY: 'true',
      TAKECASH_RATE_LIMIT_SECRET: 'persistent-admin-mfa-test-secret-2026',
      TAKECASH_MFA_ENCRYPTION_KEY: mfaKey.toString('base64'),
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const base = `${origin}/api`;
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });

  const verify = (challenge, code, source) => fetch(`${base}/auth/mfa/verify`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      Cookie: `takecash_admin_challenge=${challenge}`,
      'X-Forwarded-For': source,
    },
    body: JSON.stringify({ code }),
  });
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const challenge = createAdminMfaChallenge(database, admin.id, 'admin_mfa_login', clock);
    const response = await verify(challenge.token, 'not-a-six-digit-code', `198.51.100.${attempt}`);
    assert.equal(response.status, 401, `invalid MFA code ${attempt} is checked on its own challenge`);
    assert.equal((await response.json()).error, 'admin_mfa_code_invalid');
  }
  const failureCount = database.prepare("SELECT attempts FROM auth_rate_limits WHERE scope = 'admin-mfa-login'").get();
  assert.equal(failureCount.attempts, 5, 'the account failure count persists across replaced challenges and source IPs');

  const blockedChallenge = createAdminMfaChallenge(database, admin.id, 'admin_mfa_login', clock);
  const blocked = await verify(blockedChallenge.token, totpCode(totpSecret, clock), '203.0.113.77');
  assert.equal(blocked.status, 429, 'even a correct code is temporarily blocked once the account failure limit is reached');
  assert.equal((await blocked.json()).error, 'rate_limited');
  assert.equal(blocked.headers.get('retry-after'), '900');
  assert.equal(database.prepare("SELECT attempts FROM auth_rate_limits WHERE scope = 'admin-mfa-login'").get().attempts, 5,
    'blocked requests do not extend the fixed lockout window');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_sessions WHERE user_id = ?').get(admin.id).count, 0);

  clock += 15 * 60 * 1000;
  const afterWindowChallenge = createAdminMfaChallenge(database, admin.id, 'admin_mfa_login', clock);
  const afterWindow = await verify(afterWindowChallenge.token, totpCode(totpSecret, clock), '203.0.113.77');
  assert.equal(afterWindow.status, 200, 'the account is usable again when the bounded window expires');
  assert.match(afterWindow.headers.get('set-cookie'), /takecash_session=/);
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM auth_sessions WHERE user_id = ?').get(admin.id).count, 1);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM auth_rate_limits WHERE scope = 'admin-mfa-login'").get().count, 0,
    'successful MFA clears the account failure streak');
});

test('MFA status requires a live administrator session and returns no secret material', async (t) => {
  const database = track(newDatabase(), t);
  const now = Date.UTC(2030, 2, 4, 10, 0, 0);
  const timestamp = new Date(now).toISOString();
  const server = createApiServer({
    database,
    now: () => now,
    env: { NODE_ENV: 'test', TAKECASH_RATE_LIMIT_SECRET: 'mfa-status-test-secret' },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });

  const memberId = 'mfa-status-member';
  const adminWithoutMfaId = 'mfa-status-admin-no-mfa';
  const adminWithMfaId = 'mfa-status-admin-active';
  insertBareUser(database, memberId);
  insertBareAdmin(database, adminWithoutMfaId);
  insertBareAdmin(database, adminWithMfaId);

  const addSession = ({ id, userId, createdAt, expiresAt, lastSeenAt, revokedAt = null, lastMfaVerifiedAt = null }) => {
    const token = randomBytes(32).toString('base64url');
    database.prepare(`
      INSERT INTO auth_sessions (
        id, user_id, token_hash, created_at, expires_at, last_seen_at, revoked_at, last_mfa_verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, hashSessionToken(token), createdAt, expiresAt, lastSeenAt, revokedAt, lastMfaVerifiedAt);
    return token;
  };
  const activeCreatedAt = new Date(now - 60_000).toISOString();
  const activeExpiresAt = new Date(now + 60 * 60 * 1000).toISOString();
  const activeLastSeenAt = new Date(now - 30_000).toISOString();
  const memberToken = addSession({
    id: 'mfa-status-member-session', userId: memberId, createdAt: activeCreatedAt,
    expiresAt: activeExpiresAt, lastSeenAt: activeLastSeenAt,
  });
  const noMfaAdminToken = addSession({
    id: 'mfa-status-admin-no-mfa-session', userId: adminWithoutMfaId, createdAt: activeCreatedAt,
    expiresAt: activeExpiresAt, lastSeenAt: activeLastSeenAt, lastMfaVerifiedAt: timestamp,
  });
  const revokedToken = addSession({
    id: 'mfa-status-revoked-session', userId: memberId, createdAt: activeCreatedAt,
    expiresAt: activeExpiresAt, lastSeenAt: activeLastSeenAt, revokedAt: timestamp,
  });
  const expiredToken = addSession({
    id: 'mfa-status-expired-session', userId: memberId,
    createdAt: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
    expiresAt: new Date(now - 1).toISOString(),
    lastSeenAt: new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString(),
  });

  database.prepare(`
    INSERT INTO admin_mfa_credentials (
      user_id, secret_ciphertext, secret_iv, secret_tag, enabled_at,
      last_totp_counter, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, -1, ?, ?)
  `).run(adminWithMfaId, Buffer.from('test-ciphertext'), Buffer.alloc(12), Buffer.alloc(16), timestamp, timestamp, timestamp);
  const insertRecovery = database.prepare(`
    INSERT INTO admin_mfa_recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)
  `);
  for (let index = 1; index <= 10; index += 1) {
    insertRecovery.run(adminWithMfaId, String(index).padStart(64, '0'), timestamp);
  }
  const adminWithMfaToken = addSession({
    id: 'mfa-status-admin-active-session', userId: adminWithMfaId,
    createdAt: activeCreatedAt, expiresAt: activeExpiresAt, lastSeenAt: activeLastSeenAt,
    lastMfaVerifiedAt: new Date(now - 60_000).toISOString(),
  });

  const anonymousResponse = await fetch(`${base}/auth/mfa/status`);
  assert.equal(anonymousResponse.status, 401);
  assert.deepEqual(await anonymousResponse.json(), { error: 'authentication_required' });

  const memberResponse = await fetch(`${base}/auth/mfa/status`, { headers: { Cookie: `takecash_session=${memberToken}` } });
  assert.equal(memberResponse.status, 403);
  const memberPayload = await memberResponse.json();
  assert.equal(memberPayload.error, 'admin_required');
  assert.equal(Object.hasOwn(memberPayload, 'enabled'), false);
  assert.equal(Object.hasOwn(memberPayload, 'availableRecoveryCodes'), false);

  const noMfaAdminResponse = await fetch(`${base}/auth/mfa/status`, {
    headers: { Cookie: `takecash_session=${noMfaAdminToken}` },
  });
  assert.equal(noMfaAdminResponse.status, 401, 'an admin session without enrolled MFA is revoked by the existing session gate');
  assert.deepEqual(await noMfaAdminResponse.json(), { error: 'authentication_required' });
  assert.ok(database.prepare('SELECT revoked_at FROM auth_sessions WHERE id = ?').get('mfa-status-admin-no-mfa-session').revoked_at);

  const activeAdminResponse = await fetch(`${base}/auth/mfa/status`, {
    headers: { Cookie: `takecash_session=${adminWithMfaToken}` },
  });
  assert.equal(activeAdminResponse.status, 200);
  assert.deepEqual(await activeAdminResponse.json(), {
    enabled: true,
    availableRecoveryCodes: 10,
    stepUpRequired: false,
  });

  const expiredResponse = await fetch(`${base}/auth/mfa/status`, {
    headers: { Cookie: `takecash_session=${expiredToken}` },
  });
  assert.equal(expiredResponse.status, 401);
  assert.deepEqual(await expiredResponse.json(), { error: 'authentication_required' });
  assert.ok(database.prepare('SELECT revoked_at FROM auth_sessions WHERE id = ?').get('mfa-status-expired-session').revoked_at);

  const revokedResponse = await fetch(`${base}/auth/mfa/status`, {
    headers: { Cookie: `takecash_session=${revokedToken}` },
  });
  assert.equal(revokedResponse.status, 401);
  assert.deepEqual(await revokedResponse.json(), { error: 'authentication_required' });
});

test('same-origin API auth enforces verification, sessions, administrator MFA and role boundaries', async (t) => {
  const database = track(newDatabase(), t);
  let clock = Date.now();
  const mfaKey = randomBytes(32);
  const emailDeliveries = [];
  const server = createApiServer({
    database,
    now: () => clock,
    securityEmailAdapter: {
      send: async (message) => { emailDeliveries.push(message); return { status: 'accepted', messageId: `test-${emailDeliveries.length}` }; },
    },
    env: {
      NODE_ENV: 'test',
      TAKECASH_ENABLE_MEMBER_REGISTRATION: 'true',
      TAKECASH_ALLOWED_ORIGINS: 'https://preview.test',
      TAKECASH_RATE_LIMIT_SECRET: 'test-rate-secret',
      TAKECASH_MFA_ENCRYPTION_KEY: mfaKey.toString('base64'),
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/api`;
  const origin = `http://127.0.0.1:${address.port}`;
  t.after(async () => {
    await server.securityEmailService.flush();
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  });

  const rejected = await fetch(`${base}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.test' },
    body: JSON.stringify({ email: 'x@example.test', password: 'test password long enough 42' }),
  });
  assert.equal(rejected.status, 403);
  const noOrigin = await fetch(`${base}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'x@example.test', password: 'test password long enough 42' }),
  });
  assert.equal(noOrigin.status, 403);
  const publicLeaderboard = await fetch(`${base}/leaderboard/public`);
  assert.equal(publicLeaderboard.status, 200);
  assert.deepEqual(await publicLeaderboard.json(), { current: null, rows: [], history: [] });
  assert.equal((await fetch(`${base}/leaderboard/current`)).status, 401);
  const noCallbackRoute = await fetch(`${base}/provider/callback`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
  });
  assert.equal(noCallbackRoute.status, 404);

  const missingRegistrationChallenge = await fetch(`${base}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: 'member-api@example.test', password: 'secure test password 4821', pseudonym: 'Membre API' }),
  });
  assert.equal(missingRegistrationChallenge.status, 400);
  const challengeResponse = await fetch(`${base}/auth/registration/challenge`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: '{}',
  });
  assert.equal(challengeResponse.status, 200);
  const challenge = await challengeResponse.json();
  clock += challenge.minimumDwellMs + 100;
  const registration = await fetch(`${base}/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({
      email: 'member-api@example.test', password: 'secure test password 4821',
      pseudonym: 'Membre API', challenge: challenge.challenge, companyWebsite: '',
    }),
  });
  assert.equal(registration.status, 201);
  assert.match((await registration.json()).message, /confirmation/i);
  await server.securityEmailService.flush();
  assert.equal(emailDeliveries.length, 1);
  const verificationUrl = emailDeliveries[0].text.match(/https?:\/\/[^\s]+/)?.[0];
  const parsedVerificationUrl = new URL(verificationUrl);
  assert.equal(parsedVerificationUrl.search, '');
  const verificationToken = new URLSearchParams(parsedVerificationUrl.hash.slice(1)).get('token');
  assert.equal(emailDeliveries[0].templateKey, 'email_verification');
  const member = database.prepare('SELECT id, email, pseudonym, role FROM users WHERE email = ?').get('member-api@example.test');
  assert.equal(member.role, 'member');
  assert.equal(database.prepare('SELECT email_verified_at FROM users WHERE id = ?').get(member.id).email_verified_at, null);
  const blockedUnverifiedLogin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email, password: 'secure test password 4821' }),
  });
  assert.equal(blockedUnverifiedLogin.status, 403);
  assert.equal((await blockedUnverifiedLogin.json()).error, 'email_verification_required');
  const emailVerification = await fetch(`${base}/auth/verify-email`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ token: verificationToken }),
  });
  assert.equal(emailVerification.status, 200);
  assert.equal(database.prepare('SELECT email_verified_at FROM users WHERE id = ?').get(member.id).email_verified_at !== null, true);
  assert.equal((await fetch(`${base}/admin/overview`)).status, 403);
  assert.equal((await fetch(`${base}/admin/users`)).status, 403);
  assert.equal((await fetch(`${base}/admin/security/events`)).status, 403);

  const memberLogin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email, password: 'secure test password 4821' }),
  });
  assert.equal(memberLogin.status, 200);
  const memberCookie = memberLogin.headers.get('set-cookie');
  assert.match(memberCookie, /HttpOnly/);
  assert.match(memberCookie, /SameSite=Strict/);
  const memberSessionCookie = memberCookie.split(';')[0];
  const memberProfile = await fetch(`${base}/auth/profile`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: memberSessionCookie },
    body: JSON.stringify({ pseudonym: 'Membre modifié' }),
  });
  assert.equal(memberProfile.status, 200);
  assert.equal((await memberProfile.json()).user.pseudonym, 'Membre modifié');
  const memberSessions = await fetch(`${base}/auth/sessions`, { headers: { Cookie: memberSessionCookie } });
  assert.equal(memberSessions.status, 200);
  const memberSessionsPayload = await memberSessions.json();
  assert.equal(memberSessionsPayload.sessions.length, 1);
  assert.equal(memberSessionsPayload.sessions[0].current, true);
  assert.equal(Object.hasOwn(memberSessionsPayload.sessions[0], 'token'), false);
  const secondMemberLogin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: member.email, password: 'secure test password 4821' }),
  });
  assert.equal(secondMemberLogin.status, 200);
  const secondMemberCookie = secondMemberLogin.headers.get('set-cookie').split(';')[0];
  const revokedOthers = await fetch(`${base}/auth/sessions/revoke-others`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: memberSessionCookie },
    body: '{}',
  });
  assert.equal(revokedOthers.status, 200);
  assert.equal((await revokedOthers.json()).revokedCount, 1);
  const revokedSessionCheck = await fetch(`${base}/auth/me`, { headers: { Cookie: secondMemberCookie } });
  assert.equal(revokedSessionCheck.status, 200);
  assert.equal((await revokedSessionCheck.json()).user, null);
  assert.equal((await fetch(`${base}/admin/overview`, { headers: { Cookie: memberSessionCookie } })).status, 403);
  assert.equal((await fetch(`${base}/admin/users`, { headers: { Cookie: memberSessionCookie } })).status, 403);
  assert.equal((await fetch(`${base}/admin/financial/overview`, { headers: { Cookie: memberSessionCookie } })).status, 403);
  const unauthorizedFinancialWrite = await fetch(`${base}/admin/financial/reconciliations`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: memberSessionCookie },
    body: JSON.stringify({ contestId: 'not-a-cycle' }),
  });
  assert.equal(unauthorizedFinancialWrite.status, 403);
  assert.equal((await fetch(`${base}/admin/contests/approve-finalization`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: memberSessionCookie },
    body: JSON.stringify({ contestId: 'not-a-contest', reason: 'Attempt from member account.' }),
  })).status, 403);
  assert.equal((await fetch(`${base}/leaderboard/current`, { headers: { Cookie: memberSessionCookie } })).status, 200);
  const memberVideoHistory = await fetch(`${base}/video/history`, { headers: { Cookie: memberSessionCookie } });
  assert.equal(memberVideoHistory.status, 200);
  assert.deepEqual(await memberVideoHistory.json(), { attempts: [], revenueEntries: [] });
  assert.equal((await fetch(`${base}/admin/bootstrap`, { method: 'POST', headers: { Origin: origin } })).status, 404);

  const admin = await createAdminUser(database, { email: 'real-admin@example.test', password: 'secure admin password 9831' });
  const adminLogin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify({ email: admin.email, password: 'secure admin password 9831' }),
  });
  assert.equal(adminLogin.status, 202);
  assert.equal((await adminLogin.json()).mfaEnrollmentRequired, true);
  const challengeCookie = adminLogin.headers.get('set-cookie').split(';')[0];
  const enrollmentResponse = await fetch(`${base}/auth/mfa/enroll`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: challengeCookie }, body: '{}',
  });
  assert.equal(enrollmentResponse.status, 200);
  const enrollmentPayload = await enrollmentResponse.json();
  assert.equal(enrollmentPayload.authenticator.digits, 6);
  assert.equal(enrollmentPayload.authenticator.algorithm, 'SHA1');
  const adminTotpSecret = decodeBase32(enrollmentPayload.authenticator.secret.replaceAll(' ', ''));
  const confirmEnrollment = await fetch(`${base}/auth/mfa/confirm`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: challengeCookie },
    body: JSON.stringify({ code: totpCode(adminTotpSecret, clock) }),
  });
  assert.equal(confirmEnrollment.status, 200);
  const enrollmentConfirmed = await confirmEnrollment.json();
  assert.equal(enrollmentConfirmed.recoveryCodes.length, 10);
  const confirmCookies = typeof confirmEnrollment.headers.getSetCookie === 'function'
    ? confirmEnrollment.headers.getSetCookie()
    : [confirmEnrollment.headers.get('set-cookie') ?? ''];
  const adminCookie = confirmCookies.find((cookie) => cookie.startsWith('takecash_session='))?.split(';')[0];
  assert.ok(adminCookie);
  assert.equal((await fetch(`${base}/admin/overview`, { headers: { Cookie: adminCookie } })).status, 200);
  const adminUsersResponse = await fetch(`${base}/admin/users?limit=10`, { headers: { Cookie: adminCookie } });
  assert.equal(adminUsersResponse.status, 200);
  const adminUsersPayload = await adminUsersResponse.json();
  assert.equal(adminUsersPayload.total, 2);
  assert.equal(adminUsersPayload.users.length, 2);
  assert.equal(adminUsersPayload.users.some((row) => Object.hasOwn(row, 'email')), false);
  const financeOverviewResponse = await fetch(`${base}/admin/financial/overview`, { headers: { Cookie: adminCookie } });
  assert.equal(financeOverviewResponse.status, 200);
  assert.equal((await financeOverviewResponse.json()).paymentEnabled, false);
  clock += 6 * 60 * 1000 + 1000;
  const mfaStatusResponse = await fetch(`${base}/auth/mfa/status`, { headers: { Cookie: adminCookie } });
  assert.equal(mfaStatusResponse.status, 200);
  assert.equal((await mfaStatusResponse.json()).stepUpRequired, true);
  const blockedSensitiveWrite = await fetch(`${base}/admin/contests/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: adminCookie }, body: '{}',
  });
  assert.equal(blockedSensitiveWrite.status, 403);
  assert.equal((await blockedSensitiveWrite.json()).error, 'admin_mfa_step_up_required');
  const stepUpResponse = await fetch(`${base}/auth/mfa/step-up`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: adminCookie },
    body: JSON.stringify({ code: totpCode(adminTotpSecret, clock) }),
  });
  assert.equal(stepUpResponse.status, 200);
  seedVerifiedPoolFunding(database, { suffix: 'http-manual-start', submittedByUserId: admin.id });
  const started = await fetch(`${base}/admin/contests/start`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: adminCookie }, body: '{}',
  });
  assert.equal(started.status, 201);
  const activeContestId = (await started.json()).contest.id;
  const prematureApproval = await fetch(`${base}/admin/contests/approve-finalization`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: adminCookie },
    body: JSON.stringify({ contestId: activeContestId, reason: 'Snapshot reviewed before expiry.' }),
  });
  assert.equal(prematureApproval.status, 409);
  assert.equal((await prematureApproval.json()).error, 'finalization_not_reviewable');
  const publicCurrent = await fetch(`${base}/leaderboard/public`);
  assert.equal(publicCurrent.status, 200);
  assert.equal((await publicCurrent.json()).current.phase, 'active');
  assert.equal((await fetch(`${base}/admin/overview`, { headers: { Cookie: adminCookie } })).status, 200);
  assert.equal((await fetch(`${base}/admin/events`, { headers: { Cookie: adminCookie } })).status, 200);
  assert.equal((await fetch(`${base}/admin/audit`, { headers: { Cookie: adminCookie } })).status, 200);
  const securityEventsResponse = await fetch(`${base}/admin/security/events`, { headers: { Cookie: adminCookie } });
  assert.equal(securityEventsResponse.status, 200);
  const securityEventsPayload = await securityEventsResponse.json();
  assert.equal(securityEventsPayload.events.some((event) => event.eventType === 'auth.admin_mfa_enrolled'), true);
  assert.equal(securityEventsPayload.events.some((event) => event.eventType === 'auth.admin_step_up_verified'), true);

  const crossSite = await fetch(`${base}/auth/logout`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://attacker.test', Cookie: adminCookie }, body: '{}',
  });
  assert.equal(crossSite.status, 403);
  const previewLogin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://preview.test' },
    body: JSON.stringify({ email: admin.email, password: 'secure admin password 9831' }),
  });
  assert.equal(previewLogin.status, 202);
  assert.match(previewLogin.headers.get('set-cookie'), /; Secure/);
});

test('production blocks public registration even behind an explicitly trusted HTTPS proxy', async (t) => {
  const database = track(newDatabase(), t);
  const server = createApiServer({ database, env: {
    NODE_ENV: 'production',
    TAKECASH_ALLOWED_ORIGINS: 'https://production.example.test',
    TAKECASH_TRUST_PROXY: 'true',
    TAKECASH_RATE_LIMIT_SECRET: 'test-rate-secret',
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  t.after(async () => { if (server.listening) await new Promise((resolve) => server.close(resolve)); });
  const response = await fetch(`${base}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://production.example.test',
      'X-Forwarded-Host': 'production.example.test',
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ email: 'new-member@example.test', password: 'secure member password 8341' }),
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error, 'registration_disabled');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('contest disputes stop at the exact review deadline and reject missing or invalid timestamps', (t) => {
  const database = track(newDatabase(), t);
  const deadline = Date.UTC(2030, 0, 2, 12, 0, 0);
  const fixture = createProvisionalDisputeFixture(database, {
    reviewEndsAt: new Date(deadline).toISOString(),
    prefix: 'dispute-deadline',
  });
  const submit = (now, requestId) => createDispute(database, {
    userId: fixture.userId,
    contestId: fixture.contestId,
    category: 'classement',
    message: 'Vérification du classement demandée.',
    requestId,
    now: () => now,
  });

  const openedAtWindowStart = submit(deadline - 24 * 60 * 60 * 1000, 'dispute-window-start');
  assert.equal(openedAtWindowStart.state, 'open', 'the contestation window remains open from its start');
  assert.throws(() => submit(deadline, 'dispute-at-deadline'), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');
  assert.throws(() => submit(deadline + 1, 'dispute-after-deadline'), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');

  database.prepare('UPDATE leaderboard_contests SET review_ends_at = ? WHERE id = ?')
    .run('not-a-valid-timestamp', fixture.contestId);
  assert.throws(() => submit(deadline - 1, 'dispute-invalid-deadline'), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');

  database.pragma('ignore_check_constraints = ON');
  try {
    database.prepare('UPDATE leaderboard_contests SET review_ends_at = NULL WHERE id = ?').run(fixture.contestId);
  } finally {
    database.pragma('ignore_check_constraints = OFF');
  }
  assert.throws(() => submit(deadline - 1, 'dispute-missing-deadline'), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');

  database.prepare("UPDATE leaderboard_contests SET phase = 'finalized', review_ends_at = ?, finalized_at = ? WHERE id = ?")
    .run(new Date(deadline).toISOString(), new Date(deadline).toISOString(), fixture.contestId);
  assert.throws(() => submit(deadline - 1, 'dispute-finalized-cycle'), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_disputes WHERE contest_id = ?').get(fixture.contestId).count, 1);
});

test('simultaneous contest requests serialize with review-window finalization', async (t) => {
  const database = track(newDatabase(), t);
  const deadline = Date.UTC(2030, 1, 3, 9, 30, 0);
  const fixture = createProvisionalDisputeFixture(database, {
    reviewEndsAt: new Date(deadline).toISOString(),
    prefix: 'dispute-concurrency',
  });
  const open = (requestId) => Promise.resolve().then(() => createDispute(database, {
    userId: fixture.userId,
    contestId: fixture.contestId,
    category: 'classement',
    message: 'Demande simultanée de vérification.',
    requestId,
    now: () => deadline - 1,
  }));

  const [disputes, finalization] = await Promise.all([
    Promise.all([open('simultaneous-dispute-1'), open('simultaneous-dispute-2')]),
    Promise.resolve().then(() => finalizeExpiredContests(database, deadline)),
  ]);
  assert.deepEqual(disputes.map((dispute) => dispute.state), ['open', 'open']);
  assert.deepEqual(finalization, [{ cycleNumber: 1, status: 'held_open_disputes', unresolvedDisputes: 2 }]);
  assert.equal(database.prepare('SELECT phase FROM leaderboard_contests WHERE id = ?').get(fixture.contestId).phase, 'provisional');
  assert.throws(() => createDispute(database, {
    userId: fixture.userId,
    contestId: fixture.contestId,
    category: 'classement',
    message: 'Demande reçue après la clôture.',
    requestId: 'simultaneous-dispute-after-deadline',
    now: () => deadline,
  }), (error) => error.code === 'DISPUTE_WINDOW_CLOSED');
});

test('one API instance refuses the sixth contest dispute within one hour', async (t) => {
  const database = track(newDatabase(), t);
  const clock = { value: Date.UTC(2030, 0, 2, 12, 0, 0) };
  const fixture = createDisputeQuotaFixture(database, { prefix: 'single-instance-quota', now: clock.value });
  const api = await startDisputeQuotaApi(database, clock);
  t.after(() => closeDisputeQuotaApi(api));

  const responses = [];
  for (let sequence = 1; sequence <= 6; sequence += 1) {
    responses.push(await submitSyntheticDispute(api, fixture, sequence));
  }
  assert.deepEqual(responses.map((response) => response.status), [201, 201, 201, 201, 201, 429]);
  assert.deepEqual(await responses[5].json(), { error: 'rate_limited' });
  assert.equal(responses[5].headers.get('retry-after'), '3600');
  assert.equal(database.prepare('SELECT COUNT(*) AS count FROM contest_disputes WHERE user_id = ?')
    .get(fixture.userId).count, 5);
  assert.equal(database.prepare("SELECT attempts FROM auth_rate_limits WHERE scope = 'contest-dispute'").get().attempts, 6);
});

test('contest dispute quota is shared, survives restart, expires after one hour, and stores no personal identifiers', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-dispute-quota-shared-'));
  const databasePath = path.join(root, 'quota.sqlite');
  const databases = [openDatabase(databasePath), openDatabase(databasePath)];
  const apis = [];
  t.after(async () => {
    for (const api of apis) await closeDisputeQuotaApi(api);
    for (const database of new Set(databases)) closeDatabase(database);
    rmSync(root, { recursive: true, force: true });
  });
  const clock = { value: Date.UTC(2030, 0, 2, 12, 0, 0) };
  const fixture = createDisputeQuotaFixture(databases[0], { prefix: 'shared-instance-quota', now: clock.value });
  const first = await startDisputeQuotaApi(databases[0], clock);
  const second = await startDisputeQuotaApi(databases[1], clock);
  apis.push(first, second);

  const initialStatuses = [];
  for (let sequence = 1; sequence <= 5; sequence += 1) {
    const api = sequence <= 3 ? first : second;
    initialStatuses.push((await submitSyntheticDispute(api, fixture, sequence)).status);
  }
  const sixth = await submitSyntheticDispute(second, fixture, 6);
  assert.deepEqual(initialStatuses, [201, 201, 201, 201, 201]);
  assert.equal(sixth.status, 429, 'the sixth request is refused across the two API instances');
  assert.equal((await sixth.json()).error, 'rate_limited');

  const persisted = databases[1].prepare(`
    SELECT scope, key_hash AS keyHash, window_started_at AS windowStartedAt,
      attempts, updated_at AS updatedAt
    FROM auth_rate_limits WHERE scope = 'contest-dispute'
  `).get();
  assert.equal(persisted.attempts, 6);
  assert.match(persisted.keyHash, /^[a-f0-9]{64}$/);
  assert.notEqual(persisted.keyHash, fixture.userId);
  assert.equal(JSON.stringify(persisted).includes(fixture.email), false);
  assert.equal(JSON.stringify(persisted).includes(fixture.sessionToken), false);

  await closeDisputeQuotaApi(second);
  closeDatabase(databases[1]);
  databases[1] = openDatabase(databasePath);
  const restarted = await startDisputeQuotaApi(databases[1], clock);
  apis.push(restarted);
  const afterRestart = await submitSyntheticDispute(restarted, fixture, 7);
  assert.equal(afterRestart.status, 429, 'restarting an API instance does not reset the SQLite quota');
  assert.equal(databases[1].prepare("SELECT attempts FROM auth_rate_limits WHERE scope = 'contest-dispute'").get().attempts, 7);

  clock.value += 60 * 60 * 1000;
  const afterWindow = await submitSyntheticDispute(restarted, fixture, 8);
  assert.equal(afterWindow.status, 201, 'the fixed one-hour window expires at its exact boundary');
  const reset = databases[1].prepare(`
    SELECT attempts, window_started_at AS windowStartedAt
    FROM auth_rate_limits WHERE scope = 'contest-dispute'
  `).get();
  assert.equal(reset.attempts, 1);
  assert.equal(reset.windowStartedAt, new Date(clock.value).toISOString());
});

test('concurrent contest requests across API instances cannot exceed the shared five-request quota', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-dispute-quota-race-'));
  const databasePath = path.join(root, 'quota.sqlite');
  const databases = [openDatabase(databasePath), openDatabase(databasePath)];
  const apis = [];
  t.after(async () => {
    for (const api of apis) await closeDisputeQuotaApi(api);
    for (const database of databases) closeDatabase(database);
    rmSync(root, { recursive: true, force: true });
  });
  const clock = { value: Date.UTC(2030, 0, 2, 12, 0, 0) };
  const fixture = createDisputeQuotaFixture(databases[0], { prefix: 'concurrent-instance-quota', now: clock.value });
  const first = await startDisputeQuotaApi(databases[0], clock);
  const second = await startDisputeQuotaApi(databases[1], clock);
  apis.push(first, second);

  const responses = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    submitSyntheticDispute(index % 2 === 0 ? first : second, fixture, index + 1)));
  const statuses = responses.map((response) => response.status);
  await Promise.all(responses.map((response) => response.arrayBuffer()));
  assert.equal(statuses.filter((status) => status === 201).length, 5);
  assert.equal(statuses.filter((status) => status === 429).length, 7);
  assert.equal(statuses.every((status) => status === 201 || status === 429), true);
  assert.equal(databases[0].prepare('SELECT COUNT(*) AS count FROM contest_disputes WHERE user_id = ?')
    .get(fixture.userId).count, 5);
  assert.equal(databases[0].prepare("SELECT attempts FROM auth_rate_limits WHERE scope = 'contest-dispute'").get().attempts, 12);
});

test('disputes require active participant membership and resolution is audited', async (t) => {
  const database = track(newDatabase(), t);
  const admin = await createAdminUser(database, { email: 'admin-dispute@example.test', password: 'secure admin dispute password' });
  const member = await registerMember(database, { email: 'member-dispute@example.test', password: 'secure member dispute password', requestId: 'member-register' });
  const contest = startFundedContest(database, admin.id, 'dispute-cycle');
  const timestamp = new Date().toISOString();
  database.prepare(`UPDATE leaderboard_contests SET validated_video_ads = 1500000, phase = 'provisional', target_reached_at = ?, review_ends_at = ? WHERE id = ?`)
    .run(timestamp, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), contest.id);
  assert.throws(() => createDispute(database, {
    userId: member.id, contestId: contest.id, category: 'rank', message: 'Aucune place ici', requestId: 'dispute-denied',
  }), (error) => error.code === 'NO_CONTEST_ACTIVITY');
  database.prepare('INSERT INTO contest_participants (contest_id, user_id, validated_video_ads, last_counted_at) VALUES (?, ?, 1, ?)')
    .run(contest.id, member.id, timestamp);
  const dispute = createDispute(database, {
    userId: member.id, contestId: contest.id, category: 'classement', message: 'Mon activité semble incorrecte.', requestId: 'dispute-open',
  });
  assert.equal(dispute.state, 'open');
  const outcome = resolveDispute(database, {
    disputeId: dispute.id, state: 'resolved', resolution: 'Vérification terminée et résultat confirmé.',
    actorUserId: admin.id, requestId: 'dispute-resolve',
  });
  assert.equal(outcome.state, 'resolved');
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'contest.dispute_resolved'").get().n, 1);
});

test('encrypted SQLite backup restores to a new private file and rejects a wrong key without partial output', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-backup-'));
  const databasePath = path.join(root, 'source.sqlite');
  const backupDirectory = path.join(root, 'encrypted-backups');
  const restoredPath = path.join(root, 'restored.sqlite');
  const rejectedPath = path.join(root, 'must-not-exist.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const database = track(openDatabase(databasePath), t);
  insertBareUser(database, 'backup-user', 'backup@example.test', 'Backup survivor');
  const key = randomBytes(32);
  const encodedKey = key.toString('base64');
  assert.deepEqual(decodeBackupEncryptionKey(encodedKey), key);
  assert.throws(() => decodeBackupEncryptionKey('not-a-32-byte-key'), /canonical base64/);

  const created = await createEncryptedBackup(database, {
    backupDirectory,
    encryptionKey: key,
    retentionCount: 3,
    now: Date.UTC(2026, 11, 8, 12, 30, 0),
  });
  assert.equal(created.schemaVersion, 8);
  assert.equal(statSync(created.path).mode & 0o777, 0o600);
  assert.equal(statSync(backupDirectory).mode & 0o777, 0o700);
  const ciphertext = readFileSync(created.path);
  assert.equal(ciphertext.subarray(0, 8).toString('ascii'), 'TCBACK01');
  assert.equal(ciphertext.includes(Buffer.from('backup@example.test')), false);

  const restored = await restoreEncryptedBackup({ backupPath: created.path, targetPath: restoredPath, encryptionKey: encodedKey });
  assert.equal(restored.schemaVersion, 8);
  assert.equal(statSync(restoredPath).mode & 0o777, 0o600);
  const restoredDatabase = track(openDatabase(restoredPath), t);
  assert.deepEqual(restoredDatabase.prepare('SELECT id, email, pseudonym FROM users').get(), {
    id: 'backup-user', email: 'backup@example.test', pseudonym: 'Backup survivor',
  });
  await assert.rejects(
    restoreEncryptedBackup({ backupPath: created.path, targetPath: restoredPath, encryptionKey: key }),
    /already exists/,
  );
  await assert.rejects(
    restoreEncryptedBackup({ backupPath: created.path, targetPath: rejectedPath, encryptionKey: randomBytes(32) }),
    /authentication failed/,
  );
  assert.equal(existsSync(rejectedPath), false);
});

test('encrypted backup retention keeps the newest configured number of verified snapshot files', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-retention-'));
  const backupDirectory = path.join(root, 'backups');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const database = track(openDatabase(path.join(root, 'source.sqlite')), t);
  const key = randomBytes(32);
  const timestamps = [Date.UTC(2026, 11, 6), Date.UTC(2026, 11, 7), Date.UTC(2026, 11, 8)];
  for (const now of timestamps) {
    await createEncryptedBackup(database, { backupDirectory, encryptionKey: key, retentionCount: 2, now });
  }
  const files = readdirSync(backupDirectory).filter((file) => /^takecash-.*\.sqlite\.aesgcm$/.test(file));
  assert.equal(files.length, 2);
  assert.equal(files.some((file) => file.startsWith('takecash-2026-12-08')), true);
  assert.equal(files.some((file) => file.startsWith('takecash-2026-12-06')), false);
});

test('production configuration rejects insecure or incomplete deployment settings', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-production-config-'));
  const staticDirectory = path.join(root, 'dist');
  mkdirSync(staticDirectory);
  writeFileSync(path.join(staticDirectory, 'index.html'), '<!doctype html><title>TakeCash</title>');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const validEnvironment = {
    NODE_ENV: 'production',
    TAKECASH_DATABASE_PATH: path.join(root, 'data', 'takecash.sqlite'),
    TAKECASH_BACKUP_DIR: path.join(root, 'data', 'backups'),
    TAKECASH_BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    TAKECASH_MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    TAKECASH_BACKUP_INTERVAL_MS: '86400000',
    TAKECASH_BACKUP_RETENTION_COUNT: '14',
    TAKECASH_PUBLIC_ORIGIN: 'https://takecash.example.test',
    TAKECASH_ALLOWED_ORIGINS: 'https://takecash.example.test',
    TAKECASH_RATE_LIMIT_SECRET: randomBytes(32).toString('hex'),
    TAKECASH_COOKIE_SECURE: 'true',
    TAKECASH_TRUST_PROXY: 'true',
    TAKECASH_STATIC_DIR: staticDirectory,
    PORT: '48123',
  };
  const config = validateProductionConfig(validEnvironment, root);
  assert.equal(config.host, '0.0.0.0');
  assert.equal(config.port, 48123);
  assert.equal(config.databasePath, validEnvironment.TAKECASH_DATABASE_PATH);
  assert.equal(config.backupRetentionCount, 14);
  assert.equal(config.staticDirectory, staticDirectory);
  assert.equal(validateProductionConfig({ ...validEnvironment, TAKECASH_STATIC_DIR: undefined }, root).staticDirectory, staticDirectory);
  assert.equal(Buffer.isBuffer(config.backupKey), true);

  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_STATIC_DIR: root }, root), /exactly to the public dist/);
  const outsideBuild = mkdtempSync(path.join(os.tmpdir(), 'takecash-production-static-outside-'));
  try {
    mkdirSync(path.join(outsideBuild, 'dist'));
    writeFileSync(path.join(outsideBuild, 'dist', 'index.html'), '<!doctype html>');
    assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_STATIC_DIR: path.join(outsideBuild, 'dist') }, root), /exactly to the public dist/);
  } finally {
    rmSync(outsideBuild, { recursive: true, force: true });
  }
  const symlinkRoot = mkdtempSync(path.join(os.tmpdir(), 'takecash-production-static-symlink-'));
  try {
    const linkedBuild = path.join(symlinkRoot, 'dist');
    symlinkSync(staticDirectory, linkedBuild, 'dir');
    assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_STATIC_DIR: linkedBuild }, symlinkRoot), /must not be a symlink/);
  } finally {
    rmSync(symlinkRoot, { recursive: true, force: true });
  }

  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_COOKIE_SECURE: 'false' }, root), /COOKIE_SECURE=true/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_TRUST_PROXY: 'false' }, root), /TRUST_PROXY=true/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_PUBLIC_ORIGIN: 'http://takecash.example.test' }, root), /HTTPS origin/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_ALLOWED_ORIGINS: '' }, root), /must include/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_DATABASE_PATH: 'relative.sqlite' }, root), /absolute path/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_RATE_LIMIT_SECRET: 'too-short' }, root), /32 random bytes/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_FINALIZE_INTERVAL_MS: 'not-a-number' }, root), /TAKECASH_FINALIZE_INTERVAL_MS/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_AUTO_START_FIRST_CYCLE: 'true' }, root), /human launch review/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, TAKECASH_API_HOST: '127.0.0.1' }, root), /0.0.0.0/);
  assert.throws(() => validateProductionConfig({ ...validEnvironment, PORT: '0' }, root), /integer from 1 to 65535/);
});

test('production API serves the built SPA safely while protecting admin routes and keeping registration closed', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-static-'));
  const staticDirectory = path.join(root, 'dist');
  mkdirSync(path.join(staticDirectory, 'assets'), { recursive: true });
  writeFileSync(path.join(staticDirectory, 'index.html'), '<!doctype html><html><title>TakeCash production fixture</title></html>');
  writeFileSync(path.join(staticDirectory, 'assets', 'app.js'), 'console.log("fixture");');
  writeFileSync(path.join(staticDirectory, '.env'), 'SYNTHETIC_PRIVATE_ENV=not-for-http');
  writeFileSync(path.join(staticDirectory, '.env.example'), 'SYNTHETIC_EXAMPLE_KEY=not-for-http');
  writeFileSync(path.join(staticDirectory, 'private.pem'), 'SYNTHETIC PRIVATE KEY');
  writeFileSync(path.join(staticDirectory, 'signing.key'), 'SYNTHETIC PRIVATE KEY');
  writeFileSync(path.join(staticDirectory, 'server.conf'), 'SYNTHETIC_PRIVATE_CONFIG=true');
  writeFileSync(path.join(root, 'outside.txt'), 'never serve this file');
  symlinkSync(path.join(root, 'outside.txt'), path.join(staticDirectory, 'leak.txt'));
  symlinkSync(path.join(staticDirectory, '.env'), path.join(staticDirectory, 'env-alias.txt'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const database = track(newDatabase(), t);
  const server = createApiServer({ database, staticDirectory, env: {
    NODE_ENV: 'production',
    TAKECASH_TRUST_PROXY: 'true',
    TAKECASH_PUBLIC_ORIGIN: 'https://takecash.example.test',
    TAKECASH_ALLOWED_ORIGINS: 'https://takecash.example.test',
    TAKECASH_RATE_LIMIT_SECRET: randomBytes(32).toString('hex'),
  } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { if (server.listening) await new Promise((resolve) => server.close(resolve)); });

  const page = await fetch(`${base}/app/classement`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(page.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.match(await page.text(), /TakeCash production fixture/);
  const privacyRoute = await fetch(`${base}/confidentialite`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(privacyRoute.status, 200, 'the public confidentiality deep link receives the SPA shell');
  assert.match(privacyRoute.headers.get('content-type'), /text\/html/);
  assert.match(await privacyRoute.text(), /TakeCash production fixture/);

  const asset = await fetch(`${base}/assets/app.js`);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.match(asset.headers.get('cache-control'), /immutable/);
  assert.equal(await asset.text(), 'console.log("fixture");');
  assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
  assert.equal((await fetch(`${base}/leak.txt`)).status, 403);
  for (const sensitivePath of ['/.env', '/.env.example', '/private.pem', '/signing.key', '/server.conf', '/env-alias.txt']) {
    const response = await fetch(`${base}${sensitivePath}`);
    assert.equal(response.status, 404, `${sensitivePath} is unavailable from the static root`);
    assert.doesNotMatch(await response.text(), /SYNTHETIC|PRIVATE KEY/);
  }
  assert.equal((await rawLoopbackGet(server.address().port, '/%2e%2e/outside.txt')).status, 403);
  assert.equal((await rawLoopbackGet(server.address().port, '/nested/%2e%2e/.env')).status, 403);

  const health = await fetch(`${base}/api/health`, { headers: { 'X-Forwarded-Proto': 'https' } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal((await fetch(`${base}/api/admin/overview`)).status, 403);
  const registration = await fetch(`${base}/api/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://takecash.example.test',
      'X-Forwarded-Host': 'takecash.example.test',
      'X-Forwarded-Proto': 'https',
    },
    body: JSON.stringify({ email: 'blocked@example.test', password: 'secure but disabled password 2345' }),
  });
  assert.equal(registration.status, 403);
  assert.equal((await registration.json()).error, 'registration_disabled');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
});

test('persistent SQLite contents survive a complete process exit and a fresh process start', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-restart-'));
  const databasePath = path.join(root, 'persistent.sqlite');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const childEnvironment = { ...process.env, TAKECASH_DATABASE_PATH: databasePath };
  const runScript = (script) => execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: process.cwd(), env: childEnvironment, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });

  runScript(`
    import { openDatabase, closeDatabase } from './server/db.mjs';
    const database = openDatabase(process.env.TAKECASH_DATABASE_PATH);
    const timestamp = new Date().toISOString();
    database.prepare(\`INSERT INTO users (id, email, pseudonym, password_salt, password_hash, password_n, password_r, password_p, role, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 32768, 8, 1, 'member', 'active', ?, ?)\`)
      .run('restart-user', 'restart@example.test', 'Restart survivor', Buffer.alloc(16, 7), Buffer.alloc(32, 9), timestamp, timestamp);
    closeDatabase(database);
  `);
  const output = runScript(`
    import { openDatabase, closeDatabase } from './server/db.mjs';
    const database = openDatabase(process.env.TAKECASH_DATABASE_PATH);
    const result = {
      user: database.prepare('SELECT id, email, pseudonym FROM users WHERE id = ?').get('restart-user'),
      schemaVersion: database.prepare('SELECT MAX(version) AS version FROM schema_migrations').get().version,
    };
    closeDatabase(database);
    process.stdout.write(JSON.stringify(result));
  `);
  assert.deepEqual(JSON.parse(output), {
    user: { id: 'restart-user', email: 'restart@example.test', pseudonym: 'Restart survivor' },
    schemaVersion: 8,
  });
  assert.equal(statSync(databasePath).mode & 0o777, 0o600);
});

test('production process bootstraps the first admin securely, serves protected routes, backs up, and retains sessions after restart', async (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'takecash-production-runtime-'));
  const staticDirectory = path.join(root, 'dist');
  const databasePath = path.join(root, 'mounted', 'takecash.sqlite');
  const backupDirectory = path.join(root, 'mounted', 'backups');
  mkdirSync(staticDirectory, { recursive: true });
  writeFileSync(path.join(staticDirectory, 'index.html'), '<!doctype html><html><title>Production runtime test</title></html>');

  const environment = {
    NODE_ENV: 'production',
    TAKECASH_DATABASE_PATH: databasePath,
    TAKECASH_BACKUP_DIR: backupDirectory,
    TAKECASH_BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    TAKECASH_MFA_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    TAKECASH_BACKUP_INTERVAL_MS: '60000',
    TAKECASH_BACKUP_RETENTION_COUNT: '2',
    TAKECASH_PUBLIC_ORIGIN: 'https://takecash.example.test',
    TAKECASH_ALLOWED_ORIGINS: 'https://takecash.example.test',
    TAKECASH_RATE_LIMIT_SECRET: randomBytes(32).toString('hex'),
    TAKECASH_COOKIE_SECURE: 'true',
    TAKECASH_TRUST_PROXY: 'true',
    TAKECASH_STATIC_DIR: staticDirectory,
    TAKECASH_AUTO_START_FIRST_CYCLE: 'false',
    TAKECASH_ENABLE_MEMBER_REGISTRATION: 'false',
    TAKECASH_ADMIN_EMAIL: '',
    TAKECASH_ADMIN_PASSWORD: '',
    TAKECASH_ADMIN_PSEUDONYM: '',
  };
  let running = null;
  t.after(async () => {
    if (running && running.child.exitCode === null) {
      await new Promise((resolve) => {
        running.child.once('exit', resolve);
        running.child.kill('SIGTERM');
        const forceKill = setTimeout(() => running?.child.kill('SIGKILL'), 5_000);
        forceKill.unref();
      });
    }
    rmSync(root, { recursive: true, force: true });
  });

  const appRoot = process.cwd();
  const rejectedProductionCli = spawnSync(process.execPath, [path.join(appRoot, 'server/api.mjs')], {
    cwd: root,
    env: { ...environment, TAKECASH_API_HOST: '127.0.0.1' },
    encoding: 'utf8',
    timeout: 10_000,
  });
  const cliOutput = `${rejectedProductionCli.stdout ?? ''}\n${rejectedProductionCli.stderr ?? ''}`;
  assert.notEqual(rejectedProductionCli.status, 0, 'the normal production CLI must reject a loopback host override');
  assert.match(cliOutput, /Production TAKECASH_API_HOST must be 0\.0\.0\.0/);
  assert.doesNotMatch(cliOutput, /TAKECASH API listening/, 'rejected production startup must not create any listener');

  const start = () => {
    const child = spawn(process.execPath, [path.join(appRoot, 'server/test/support/production-api-runtime.mjs')], {
      cwd: root, env: environment, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const state = { child, output: '', waiters: new Set() };
    const collect = (chunk) => {
      state.output += chunk.toString();
      for (const waiter of state.waiters) {
        if (state.output.includes(waiter.expected)) waiter.finish(null);
      }
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    state.waitFor = (expected, timeoutMs = 10_000) => {
      if (state.output.includes(expected)) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const waiter = {
          expected,
          finish(error) {
            clearTimeout(timer);
            state.waiters.delete(waiter);
            child.removeListener('exit', onExit);
            if (error) reject(error); else resolve();
          },
        };
        const onExit = (code, signal) => waiter.finish(new Error(`Production API exited early (${code ?? signal}): ${state.output}`));
        const timer = setTimeout(() => waiter.finish(new Error(`Timed out waiting for ${expected}: ${state.output}`)), timeoutMs);
        state.waiters.add(waiter);
        child.once('exit', onExit);
      });
    };
    state.waitForReady = async (timeoutMs = 10_000) => {
      await state.waitFor('TAKECASH_TEST_READY ', timeoutMs);
      const line = state.output.split(/\r?\n/).find((entry) => entry.startsWith('TAKECASH_TEST_READY '));
      assert.ok(line, 'test child must publish its actual bound address');
      return JSON.parse(line.slice('TAKECASH_TEST_READY '.length));
    };
    return state;
  };
  const stop = async (state) => {
    if (state.child.exitCode !== null) return;
    await new Promise((resolve) => {
      const forceKill = setTimeout(() => state.child.kill('SIGKILL'), 5_000);
      state.child.once('exit', () => { clearTimeout(forceKill); resolve(); });
      state.child.kill('SIGTERM');
    });
  };

  const originHeaders = {
    Origin: 'https://takecash.example.test',
    'X-Forwarded-Host': 'takecash.example.test',
    'X-Forwarded-Proto': 'https',
  };
  running = start();
  const boundAddress = await running.waitForReady();
  assert.equal(boundAddress.address, '127.0.0.1', 'the isolated production process must never bind a public interface');
  assert.equal(boundAddress.family, 'IPv4');
  assert.ok(boundAddress.port > 0, 'the OS-assigned ephemeral port must be reported to the test');
  assert.ok(running.output.includes(`TAKECASH API listening on 127.0.0.1:${boundAddress.port}`));
  const base = `http://127.0.0.1:${boundAddress.port}`;
  const healthBefore = await fetch(`${base}/api/health`);
  assert.equal(healthBefore.status, 200);
  assert.equal((await healthBefore.json()).status, 'ok');
  assert.equal((await fetch(`${base}/admin/securise`)).status, 200);
  assert.equal((await fetch(`${base}/api/admin/overview`)).status, 403);
  const blocked = await fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { ...originHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'blocked@example.test', password: 'not allowed in production 8877' }),
  });
  assert.equal((await blocked.json()).error, 'registration_disabled');

  const adminPassword = 'One-time production bootstrap password 8526';
  const bootstrapOutput = execFileSync(process.execPath, [path.join(process.cwd(), 'server/create-admin.mjs')], {
    cwd: root,
    env: { ...environment, TAKECASH_ADMIN_EMAIL: 'first-admin@example.test', TAKECASH_ADMIN_PASSWORD: adminPassword },
    encoding: 'utf8',
  });
  assert.match(bootstrapOutput, /Administrator account created/);
  assert.equal(bootstrapOutput.includes(adminPassword), false);
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { ...originHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'first-admin@example.test', password: adminPassword }),
  });
  assert.equal(login.status, 202);
  assert.equal((await login.json()).mfaEnrollmentRequired, true);
  const challengeCookie = login.headers.get('set-cookie').split(';')[0];
  assert.match(challengeCookie, /^__Host-takecash_admin_challenge=/);
  assert.match(login.headers.get('set-cookie'), /HttpOnly/);
  assert.match(login.headers.get('set-cookie'), /SameSite=Strict/);
  assert.match(login.headers.get('set-cookie'), /; Secure/);
  const enrollmentResponse = await fetch(`${base}/api/auth/mfa/enroll`, {
    method: 'POST', headers: { ...originHeaders, Cookie: challengeCookie, 'Content-Type': 'application/json' }, body: '{}',
  });
  assert.equal(enrollmentResponse.status, 200);
  const enrollmentPayload = await enrollmentResponse.json();
  const adminTotpSecret = decodeBase32(enrollmentPayload.authenticator.secret.replaceAll(' ', ''));
  const confirmEnrollment = await fetch(`${base}/api/auth/mfa/confirm`, {
    method: 'POST', headers: { ...originHeaders, Cookie: challengeCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: totpCode(adminTotpSecret) }),
  });
  assert.equal(confirmEnrollment.status, 200);
  const confirmCookies = typeof confirmEnrollment.headers.getSetCookie === 'function'
    ? confirmEnrollment.headers.getSetCookie()
    : [confirmEnrollment.headers.get('set-cookie') ?? ''];
  const sessionCookie = confirmCookies.find((cookie) => cookie.startsWith('__Host-takecash_session='))?.split(';')[0];
  assert.ok(sessionCookie);
  assert.equal(confirmCookies.some((cookie) => cookie.includes('HttpOnly') && cookie.includes('SameSite=Strict') && cookie.includes('; Secure')), true);
  assert.equal((await fetch(`${base}/api/admin/overview`, { headers: { Cookie: sessionCookie } })).status, 200);
  await running.waitFor('Encrypted SQLite backup completed');
  await stop(running);

  running = start();
  const restartedAddress = await running.waitForReady();
  assert.equal(restartedAddress.address, '127.0.0.1', 'restart must remain bound to loopback only');
  assert.equal(restartedAddress.family, 'IPv4');
  assert.ok(restartedAddress.port > 0);
  const baseAfterRestart = `http://127.0.0.1:${restartedAddress.port}`;
  const healthAfter = await fetch(`${baseAfterRestart}/api/health`);
  assert.equal(healthAfter.status, 200);
  const sessionAfterRestart = await fetch(`${baseAfterRestart}/api/auth/me`, { headers: { Cookie: sessionCookie } });
  assert.equal(sessionAfterRestart.status, 200);
  assert.equal((await sessionAfterRestart.json()).user.email, 'first-admin@example.test');
  assert.equal((await fetch(`${baseAfterRestart}/api/admin/overview`, { headers: { Cookie: sessionCookie } })).status, 200);
  await running.waitFor('Encrypted SQLite backup completed');
  assert.equal(readdirSync(backupDirectory).filter((file) => file.endsWith('.sqlite.aesgcm')).length >= 2, true);
  await stop(running);
});
