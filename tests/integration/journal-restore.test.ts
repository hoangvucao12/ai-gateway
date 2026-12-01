import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { Pool } from "pg";
import { createRoucaApp } from "../../src/app.factory";
import {
  JournalStore,
  OperationConflictError,
} from "../../src/journal/journal.store";
import { RestrictionService } from "../../src/journal/restriction.service";
import { OutboxRepository } from "../../src/jobs/outbox.repository";
import { PrismaService } from "../../src/prisma/prisma.service";
import { loadAppConfig } from "../../src/config/app-config";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function terminateConnections(adminPool: Pool, dbName: string) {
  await adminPool
    .query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName],
    )
    .catch(() => {});
}

test("T1-3: 3 R17 crash barriers, dual-writer head CAS race, orphan object isolation, conflict on payload mismatch, and missing head/object keeps readiness 503 with 0 external IO", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const snapDb = `rouca_t13_snap_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const createdDbs: string[] = [snapDb];
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t13-"));

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const keyA = randomUUID();
  const keyB = randomUUID();

  try {
    // Prepare immutable snapshot DB snap_S0
    await adminPool.query(`CREATE DATABASE "${snapDb}"`);
    const snapUrl = withDatabaseName(BASE_DB_URL, snapDb);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: snapUrl }, stdio: "pipe" },
    );

    const snapPool = new Pool({ connectionString: snapUrl });
    await snapPool.query(
      `INSERT INTO tenants (id, owner_id, status, session_epoch, policy_version, usage_epoch, created_at, updated_at)
       VALUES ($1, $2, 'active', 1, 1, 1, NOW(), NOW()), ($3, $4, 'active', 1, 1, 1, NOW(), NOW())`,
      [tenantA, randomUUID(), tenantB, randomUUID()],
    );
    await snapPool.query(
      `INSERT INTO policy_scopes (id, tenant_id, object_type, object_id, status, policy_version, min_policy_version, updated_at)
       VALUES
         ($1, $2, 'key', $3, 'active', 1, 0, NOW()),
         ($4, $5, 'key', $6, 'active', 1, 0, NOW())`,
      [randomUUID(), tenantA, keyA, randomUUID(), tenantB, keyB],
    );
    await snapPool.end();

    const cloneFromSnap = async (label: string): Promise<string> => {
      const dbName = `rouca_t13_${label}_${suffix}`;
      createdDbs.push(dbName);
      await terminateConnections(adminPool, snapDb);
      await adminPool.query(`CREATE DATABASE "${dbName}" TEMPLATE "${snapDb}"`);
      return withDatabaseName(BASE_DB_URL, dbName);
    };

    const runBarrierScenario = async (
      barrier: "after_intent" | "after_object" | "after_head",
    ) => {
      const journalDir = path.join(scratch, `j_${barrier}`);
      const liveDbUrl = await cloneFromSnap(`live_${barrier}`);
      const cfg = loadAppConfig({ databaseUrl: liveDbUrl, journalDir });
      const prisma = new PrismaService(cfg);
      const outbox = new OutboxRepository(prisma);
      const journal = new JournalStore(journalDir);
      journal.initialize();
      const svc = new RestrictionService(prisma, outbox, journal);

      const opId = `op_reduce_A_${barrier}`;
      await assert.rejects(
        svc.applyPolicyFloor({
          operationId: opId,
          tenantId: tenantA,
          objectType: "key",
          objectId: keyA,
          crashBarrier: barrier,
        }),
        new RegExp(`CRASH_BARRIER:${barrier}`),
      );
      await prisma.onModuleDestroy();

      // Restore host from snapshot S0 while off-host journal survives
      const restoredUrl = await cloneFromSnap(`restored_${barrier}`);
      const app = await createRoucaApp({
        databaseUrl: restoredUrl,
        journalDir,
        https: false,
        port: 0,
        host: "127.0.0.1",
        startWorker: false,
      });

      try {
        const readyRes = await fetch(`${app.baseUrl}/health/ready`);
        assert.equal(readyRes.status, 200);

        const rPrisma = app.getPrisma();
        const scopeABefore = await rPrisma.policyScope.findUniqueOrThrow({
          where: {
            tenantId_objectType_objectId: {
              tenantId: tenantA,
              objectType: "key",
              objectId: keyA,
            },
          },
        });
        const scopeBBefore = await rPrisma.policyScope.findUniqueOrThrow({
          where: {
            tenantId_objectType_objectId: {
              tenantId: tenantB,
              objectType: "key",
              objectId: keyB,
            },
          },
        });

        assert.equal(scopeBBefore.status, "active");
        assert.equal(scopeBBefore.minPolicyVersion, 0);

        if (barrier === "after_head") {
          assert.equal(scopeABefore.status, "review_required");
          assert.equal(scopeABefore.minPolicyVersion, 2);
        } else {
          assert.equal(scopeABefore.status, "active");
          assert.equal(scopeABefore.minPolicyVersion, 0);
        }

        // Retry same operationId
        const restrictionSvc = app.getRestrictionService();
        const retried = await restrictionSvc.applyPolicyFloor({
          operationId: opId,
          tenantId: tenantA,
          objectType: "key",
          objectId: keyA,
        });
        assert.equal(retried.minVersion, 2);

        const scopeAAfter = await rPrisma.policyScope.findUniqueOrThrow({
          where: {
            tenantId_objectType_objectId: {
              tenantId: tenantA,
              objectType: "key",
              objectId: keyA,
            },
          },
        });
        assert.equal(scopeAAfter.minPolicyVersion, 2);

        // Same operationId with DIFFERENT payload must throw OperationConflictError
        await assert.rejects(
          restrictionSvc.applyPolicyFloor({
            operationId: opId,
            tenantId: tenantA,
            objectType: "key",
            objectId: keyB,
          }),
          OperationConflictError,
        );
      } finally {
        await app.close();
      }
    };

    await runBarrierScenario("after_intent");
    await runBarrierScenario("after_object");
    await runBarrierScenario("after_head");

    // 4. Two writers race on the same head version + B publishes when A left orphan object
    {
      const journalDir = path.join(scratch, "j_race");
      const raceDbUrl = await cloneFromSnap("race");
      const cfg = loadAppConfig({ databaseUrl: raceDbUrl, journalDir });
      const prisma = new PrismaService(cfg);
      const outbox = new OutboxRepository(prisma);
      const journal = new JournalStore(journalDir);
      journal.initialize();
      const svc = new RestrictionService(prisma, outbox, journal);

      // A leaves orphan object at seq 1
      await assert.rejects(
        svc.applyPolicyFloor({
          operationId: "op_A_orphan",
          tenantId: tenantA,
          objectType: "key",
          objectId: keyA,
          crashBarrier: "after_object",
        }),
        /CRASH_BARRIER:after_object/,
      );

      // B publishes cleanly at seq 1 (content-addressed object allows B even with A's orphan!)
      const resB = await svc.applyPolicyFloor({
        operationId: "op_B_pub",
        tenantId: tenantB,
        objectType: "key",
        objectId: keyB,
      });
      assert.equal(resB.headSeq, 1);

      // Concurrent dual-writer CAS race directly on JournalStore
      const headBefore = journal.readHead()!;
      const obj1 = journal.putObject(headBefore.seq + 1, headBefore.hash, {
        operationId: "op_race_1",
        payloadHash: "h1",
        tenantId: tenantA,
        kind: "policy_floor",
        objectType: "key",
        objectId: keyA,
        minVersion: 2,
      });
      const obj2 = journal.putObject(headBefore.seq + 1, headBefore.hash, {
        operationId: "op_race_2",
        payloadHash: "h2",
        tenantId: tenantB,
        kind: "policy_floor",
        objectType: "key",
        objectId: keyB,
        minVersion: 3,
      });
      // Tại sao cần test này: hai tiến trình phải tranh cùng một lần công bố head.
      const child = [
        "const { JournalStore } = require('./src/journal/journal.store.ts');",
        "const [dir, version, seq, hash] = process.argv.slice(1);",
        "try { new JournalStore(dir).publishHead(+version, +seq, hash); process.stdout.write('published'); }",
        "catch (error) { if (error.name !== 'Error' || !error.message.startsWith('Head CAS conflict')) throw error; process.stdout.write('conflict'); }",
      ].join(" ");
      const result = await Promise.all(
        [obj1, obj2].map((obj) =>
          promisify(execFile)(process.execPath, [
            "--import",
            "tsx",
            "-e",
            child,
            journalDir,
            String(headBefore.version),
            String(headBefore.seq + 1),
            obj.hash,
          ]),
        ),
      );
      assert.deepEqual(result.map(({ stdout }) => stdout).sort(), [
        "conflict",
        "published",
      ]);
      const losingIndex = result.findIndex(
        ({ stdout }) => stdout === "conflict",
      );
      const reread = journal.readHead()!;
      const obj2Retry = journal.putObject(reread.seq + 1, reread.hash, {
        operationId: losingIndex === 0 ? "op_race_1" : "op_race_2",
        payloadHash: losingIndex === 0 ? "h1" : "h2",
        tenantId: losingIndex === 0 ? tenantA : tenantB,
        kind: "policy_floor",
        objectType: "key",
        objectId: losingIndex === 0 ? keyA : keyB,
        minVersion: losingIndex === 0 ? 2 : 3,
      });
      const published2 = journal.publishHead(
        reread.version,
        reread.seq + 1,
        obj2Retry.hash,
      );
      assert.equal(published2.seq, 3);
      assert.equal(journal.verifyChain().ok, true);

      await prisma.onModuleDestroy();
    }

    // 5. Missing head or missing object in chain -> readiness 503 and 0 external I/O
    {
      const journalDir = path.join(scratch, "j_corrupt");
      const corruptDbUrl = await cloneFromSnap("corrupt");
      const cfg = loadAppConfig({ databaseUrl: corruptDbUrl, journalDir });
      const prisma = new PrismaService(cfg);
      const outbox = new OutboxRepository(prisma);
      const journal = new JournalStore(journalDir);
      journal.initialize();
      const svc = new RestrictionService(prisma, outbox, journal);

      const res = await svc.applyPolicyFloor({
        operationId: "op_corrupt_1",
        tenantId: tenantA,
        objectType: "key",
        objectId: keyA,
      });
      assert.equal(res.headSeq, 1);
      await prisma.onModuleDestroy();

      // Remove object file -> chain broken
      const head = journal.readHead()!;
      const objPath = path.join(journalDir, "objects", `${head.hash}.json`);
      const backupObj = fs.readFileSync(objPath, "utf8");
      fs.unlinkSync(objPath);

      const appCorrupt = await createRoucaApp({
        databaseUrl: corruptDbUrl,
        journalDir,
        https: false,
        port: 0,
        host: "127.0.0.1",
        startWorker: true,
      });
      try {
        const readyFail = await fetch(`${appCorrupt.baseUrl}/health/ready`);
        assert.equal(readyFail.status, 503);
        assert.equal(
          readyFail.headers.get("x-readiness-reason"),
          "missing_object_seq_1",
        );
        const apiBlocked = await fetch(`${appCorrupt.baseUrl}/api/session`);
        assert.equal(apiBlocked.status, 503);
      } finally {
        await appCorrupt.close();
      }

      // Remove head.json -> missing_head
      fs.writeFileSync(objPath, backupObj);
      fs.unlinkSync(path.join(journalDir, "head.json"));
      const appNoHead = await createRoucaApp({
        databaseUrl: corruptDbUrl,
        journalDir,
        https: false,
        port: 0,
        host: "127.0.0.1",
        startWorker: false,
      });
      try {
        const readyNoHead = await fetch(`${appNoHead.baseUrl}/health/ready`);
        assert.equal(readyNoHead.status, 503);
        assert.equal(
          readyNoHead.headers.get("x-readiness-reason"),
          "missing_head",
        );
      } finally {
        await appNoHead.close();
      }

      const empty = path.join(scratch, "empty_journal");
      new JournalStore(empty).initialize();
      for (const [dir, reason] of [
        [path.join(scratch, "absent_journal"), "missing_head"],
        [empty, "journal_checkpoint_mismatch"],
      ]) {
        const restored = await createRoucaApp({
          databaseUrl: corruptDbUrl,
          journalDir: dir,
          port: 0,
          https: false,
          startWorker: false,
        });
        try {
          const ready = await fetch(restored.baseUrl + "/health/ready");
          assert.equal(ready.status, 503);
          assert.equal(ready.headers.get("x-readiness-reason"), reason);
          assert.equal(
            (await fetch(restored.baseUrl + "/health/live")).status,
            200,
          );
        } finally {
          await restored.close();
        }
      }
    }

    // Snapshot before confirmation still contains a pending proof after the durable marker was published.
    const proofDb = await cloneFromSnap("proof_restore");
    const proofDir = path.join(scratch, "proof_restore");
    const proof = randomUUID();
    const proofHash = createHash("sha256").update(proof).digest("hex");
    const proofPrisma = new PrismaService(
      loadAppConfig({ databaseUrl: proofDb, journalDir: proofDir }),
    );
    await proofPrisma.recoveryChallenge.create({
      data: {
        tenantId: tenantA,
        proofDigest: proofHash,
        emailHash: "fixture",
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    await proofPrisma.onModuleDestroy();
    const proofJournal = new JournalStore(proofDir);
    proofJournal.initialize();
    proofJournal.publishMarkerWithRetry({
      operationId: "recovery_confirmed_after_snapshot",
      payloadHash: "fixture",
      tenantId: tenantA,
      kind: "session_revoke",
      objectType: "tenant",
      objectId: tenantA,
      minVersion: 2,
    });
    const reapplied = await createRoucaApp({
      databaseUrl: proofDb,
      journalDir: proofDir,
      https: false,
      port: 0,
      startWorker: false,
    });
    try {
      const refused = await fetch(
        reapplied.baseUrl + "/api/auth/recovery/confirm",
        {
          method: "POST",
          headers: {
            origin: reapplied.baseUrl,
            "content-type": "application/json",
          },
          body: JSON.stringify({ proof }),
        },
      );
      assert.equal(refused.status, 400);
      assert.equal(refused.headers.get("set-cookie"), null);
      assert.equal(
        await reapplied
          .getPrisma()
          .ownerSession.count({ where: { tenantId: tenantA } }),
        0,
      );
    } finally {
      await reapplied.close();
    }
  } finally {
    for (const dbName of createdDbs) {
      await terminateConnections(adminPool, dbName);
      await adminPool
        .query(`DROP DATABASE IF EXISTS "${dbName}"`)
        .catch(() => {});
    }
    await adminPool.end();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
