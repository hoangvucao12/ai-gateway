import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Pool } from "pg";
import { loadAppConfig } from "../../src/config/app-config";
import { OutboxRepository } from "../../src/jobs/outbox.repository";
import { OutboxWorker } from "../../src/jobs/worker";
import { PrismaService } from "../../src/prisma/prisma.service";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function withMigratedDb(
  fn: (prisma: PrismaService, dbUrl: string) => Promise<void>,
) {
  const dbName = `rouca_t12_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  let prisma: PrismaService | null = null;
  try {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const dbUrl = withDatabaseName(BASE_DB_URL, dbName);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" },
    );
    const config = loadAppConfig({ databaseUrl: dbUrl });
    prisma = new PrismaService(config);
    await fn(prisma, dbUrl);
  } finally {
    if (prisma) await prisma.onModuleDestroy();
    await adminPool
      .query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [dbName],
      )
      .catch(() => {});
    await adminPool
      .query(`DROP DATABASE IF EXISTS "${dbName}"`)
      .catch(() => {});
    await adminPool.end();
  }
}

test("T1-2: transactional rollback leaves 0 jobs, dedup creates 1 logical job, lease reclaim + stale CAS updates 0 rows, cross-tenant and unknown version quarantined with 0 side effects", async () => {
  await withMigratedDb(async (prisma) => {
    const repo = new OutboxRepository(prisma);
    const tenantA = randomUUID();
    const tenantB = randomUUID();

    // Seed synthetic tenants A and B (version 1)
    await prisma.$executeRaw`
      INSERT INTO tenants (id, owner_id, status, session_epoch, policy_version, usage_epoch, created_at, updated_at)
      VALUES
        (${tenantA}, ${randomUUID()}, 'active', 1, 1, 1, NOW(), NOW()),
        (${tenantB}, ${randomUUID()}, 'active', 1, 1, 1, NOW(), NOW())
    `;

    // 1. Forced rollback -> 0 job
    await assert.rejects(async () => {
      await prisma.$transaction(async (tx) => {
        await repo.enqueueTx(tx, {
          scopeType: "tenant",
          tenantId: tenantA,
          jobType: "test.echo.v1",
          payloadVersion: 1,
          targetType: "tenant",
          targetId: tenantA,
          expectedVersion: 1,
          dedupKey: "rollback-key-1",
          payload: { tenantId: tenantA, targetId: tenantA, version: 1 },
          deadlineAt: new Date(Date.now() + 60_000),
        });
        throw new Error("FORCED_ROLLBACK");
      });
    }, /FORCED_ROLLBACK/);

    const afterRollback = await repo.countAll();
    assert.equal(afterRollback, 0);

    // 2. Duplicate enqueue with same dedupKey -> 1 logical job
    const j1 = await prisma.$transaction((tx) =>
      repo.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: tenantA,
        jobType: "test.echo.v1",
        payloadVersion: 1,
        targetType: "tenant",
        targetId: tenantA,
        expectedVersion: 1,
        dedupKey: "dedup-echo-1",
        payload: { tenantId: tenantA, targetId: tenantA, version: 1 },
        deadlineAt: new Date(Date.now() + 60_000),
      }),
    );
    const j2 = await prisma.$transaction((tx) =>
      repo.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: tenantA,
        jobType: "test.echo.v1",
        payloadVersion: 1,
        targetType: "tenant",
        targetId: tenantA,
        expectedVersion: 1,
        dedupKey: "dedup-echo-1",
        payload: { tenantId: tenantA, targetId: tenantA, version: 1 },
        deadlineAt: new Date(Date.now() + 60_000),
      }),
    );
    assert.equal(j1.created, true);
    assert.equal(j2.created, false);
    assert.equal(j2.job.id, j1.job.id);
    assert.equal(await repo.countAll(), 1);

    // 3. Two workers race one job; winner "crashes" (lease expires), reclaimer wins; stale lease CAS commits 0 rows
    const claimed1 = await repo.claimDue({
      workerId: "worker-1",
      leaseMs: 50,
      limit: 5,
    });
    assert.equal(claimed1.length, 1);
    assert.equal(claimed1[0].leaseGeneration, 1);

    // Second worker racing immediately gets 0 via SKIP LOCKED / status='leased'
    const raced = await repo.claimDue({
      workerId: "worker-2",
      leaseMs: 5_000,
      limit: 5,
    });
    assert.equal(raced.length, 0);

    // Wait for lease to expire in DB clock, then worker-2 reclaims
    await new Promise((r) => setTimeout(r, 80));
    const reclaimed = await repo.claimDue({
      workerId: "worker-2",
      leaseMs: 5_000,
      limit: 5,
    });
    assert.equal(reclaimed.length, 1);
    assert.equal(reclaimed[0].leaseGeneration, 2);
    assert.equal(reclaimed[0].reclaimedFromExpired, true);

    // Stale worker-1 tries CAS completion with generation 1 -> 0 rows updated!
    const staleCommit = await prisma.$transaction((tx) =>
      repo.completeWithCasTx(tx, {
        jobId: claimed1[0].id,
        leaseOwner: "worker-1",
        leaseGeneration: claimed1[0].leaseGeneration,
        tenantId: tenantA,
        expectedVersion: 1,
      }),
    );
    assert.equal(staleCommit, false);

    // Current worker-2 commits with generation 2 -> true (1 commit)
    const validCommit = await prisma.$transaction((tx) =>
      repo.completeWithCasTx(tx, {
        jobId: reclaimed[0].id,
        leaseOwner: "worker-2",
        leaseGeneration: reclaimed[0].leaseGeneration,
        tenantId: tenantA,
        expectedVersion: 1,
      }),
    );
    assert.equal(validCommit, true);

    // 4. Job A pointing to B and unknown payload version -> 0 side effects + quarantined
    let sideEffectsB = 0;
    const worker = new OutboxWorker(repo, prisma);
    worker.registerHandler("test.echo.v1", 1, async (job) => {
      // Cross-tenant target check inside handler / boundary
      const payload = job.payload as { targetId?: string };
      if (job.scopeType === "tenant" && payload.targetId !== job.tenantId) {
        throw new Error("CROSS_TENANT_FORBIDDEN");
      }
      sideEffectsB += 1;
      await prisma.$transaction((tx) =>
        repo.completeWithCasTx(tx, {
          jobId: job.id,
          leaseOwner: job.leaseOwner!,
          leaseGeneration: job.leaseGeneration,
          tenantId: job.tenantId,
          expectedVersion: job.expectedVersion,
        }),
      );
    });

    await prisma.$transaction((tx) =>
      repo.enqueueTx(tx, {
        scopeType: "tenant",
        tenantId: tenantA,
        jobType: "test.echo.v1",
        payloadVersion: 1,
        targetType: "tenant",
        targetId: tenantB,
        expectedVersion: 1,
        dedupKey: "cross-tenant-a-to-b",
        payload: { tenantId: tenantA, targetId: tenantB, version: 1 },
        deadlineAt: new Date(Date.now() + 60_000),
      }),
    );

    await prisma.$transaction((tx) =>
      repo.enqueueTx(tx, {
        scopeType: "system",
        tenantId: null,
        jobType: "test.echo.v1",
        payloadVersion: 99,
        targetType: "system",
        targetId: "sys",
        expectedVersion: 1,
        dedupKey: "unknown-version-99",
        payload: { targetId: "sys", version: 99 },
        deadlineAt: new Date(Date.now() + 60_000),
      }),
    );

    const beforeMetrics = await repo.getMetrics();
    assert.equal(beforeMetrics.depth, 2);

    await worker.runOnce("worker-check");
    await worker.runOnce("worker-check");

    assert.equal(sideEffectsB, 0);

    const afterMetrics = await repo.getMetrics();
    assert.equal(afterMetrics.quarantinedTotal, 2);
    assert.equal(afterMetrics.expiredLeasesTotal >= 1, true);
    assert.equal(afterMetrics.depth, 0);
  });
});
