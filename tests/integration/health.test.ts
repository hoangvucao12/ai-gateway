import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto, { randomUUID, X509Certificate } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Pool } from "pg";
import { createRoucaApp } from "../../src/app.factory";
import { createSelfSignedLoopbackCert } from "../../src/common/tls";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

async function withTestDatabase(fn: (dbUrl: string) => Promise<void>) {
  const dbName = `rouca_t11_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  try {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const dbUrl = withDatabaseName(BASE_DB_URL, dbName);
    await fn(dbUrl);
  } finally {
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

async function fetchInsecure(url: string, init?: RequestInit) {
  // Node fetch with custom dispatcher isn't needed if app supports HTTP or we test HTTPS via https.request.
  // For integration tests we use https.request or HTTP mode; HTTPS lab is verified via node:https + Playwright.
  return fetch(url, init);
}

async function httpsGetInsecure(
  urlStr: string,
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.get(urlStr, { rejectUnauthorized: false }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    req.on("error", reject);
  });
}

// Tại sao cần test này: byte đầu ngẫu nhiên bằng 0 từng làm OpenSSL từ chối chứng chỉ lab.
test("T1-1: loopback certificate DER accepts a serial starting with zero", (t) => {
  t.mock.method(crypto, "randomBytes", () =>
    Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]),
  );
  const certificate = new X509Certificate(createSelfSignedLoopbackCert().cert);
  assert.equal(certificate.checkIP("127.0.0.1"), "127.0.0.1");
});

test("T1-1: liveness 200 throughout, readiness 503 on schema mismatch or DB outage, 200 after deploy/recovery, and blocks /api/* when unready", async () => {
  await withTestDatabase(async (dbUrl) => {
    const journalDir = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t11-j-"));
    try {
      // 1. Fresh DB without migrations -> schema_mismatch => live 200, ready 503, /api/session 503
      const app1 = await createRoucaApp({
        databaseUrl: dbUrl,
        journalDir,
        initializeJournalForTest: true,
        https: false,
        port: 0,
        host: "127.0.0.1",
        startWorker: true,
      });
      const base1 = app1.baseUrl;
      try {
        const live1 = await fetchInsecure(`${base1}/health/live`);
        assert.equal(live1.status, 200);
        assert.equal(live1.headers.get("cache-control"), "no-store");
        assert.match(
          live1.headers.get("x-request-id") ?? "",
          /^[0-9a-f-]{36}$/i,
        );
        assert.deepEqual(await live1.json(), { status: "live" });

        const ready1 = await fetchInsecure(`${base1}/health/ready`);
        assert.equal(ready1.status, 503);
        assert.equal(ready1.headers.get("cache-control"), "no-store");
        assert.equal(
          ready1.headers.get("x-readiness-reason"),
          "schema_mismatch",
        );
        assert.deepEqual(await ready1.json(), { status: "not_ready" });

        const apiBlocked = await fetchInsecure(`${base1}/api/session`);
        assert.equal(apiBlocked.status, 503);
        const blockedBody = (await apiBlocked.json()) as {
          code: string;
          message: string;
          requestId: string;
        };
        assert.equal(blockedBody.code, "temporarily_unavailable");
        assert.doesNotMatch(
          blockedBody.message,
          /55432|rouca_local_only|postgres/i,
        );

        // Tại sao cần test này: readiness phục hồi phải khởi động worker của cùng tiến trình.
        execFileSync(
          process.execPath,
          ["node_modules/prisma/build/index.js", "migrate", "deploy"],
          {
            env: { ...process.env, DATABASE_URL: dbUrl },
            stdio: "pipe",
          },
        );
        assert.equal((await fetch(`${base1}/health/ready`)).status, 200);
        const email = "worker-after-restore@example.test";
        await app1.getPrisma().tenant.create({
          data: { ownerId: randomUUID(), recoveryEmail: email },
        });
        const requestRecovery = (address: string, forwarded?: string) =>
          fetch(`${base1}/api/auth/recovery/request`, {
            method: "POST",
            headers: {
              origin: base1,
              "content-type": "application/json",
              ...(forwarded ? { "x-forwarded-for": forwarded } : {}),
            },
            body: JSON.stringify({ email: address }),
          });
        assert.equal((await requestRecovery(email)).status, 202);
        const mailSink = app1.getMailSink();
        for (let i = 0; i < 30 && mailSink.getCount(email) === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.equal(mailSink.getCount(email), 1);

        for (let i = 0; i < 9; i++) {
          assert.equal(
            (await requestRecovery("unknown@example.test")).status,
            202,
          );
        }
        assert.equal(
          (await requestRecovery("unknown@example.test", "203.0.113.46"))
            .status,
          429,
        );
      } finally {
        await app1.close();
      }

      // 3. Start instance with valid DB + schema -> ready 200 and same-origin web root 200
      const app2 = await createRoucaApp({
        databaseUrl: dbUrl,
        journalDir,
        https: false,
        port: 0,
        host: "127.0.0.1",
        startWorker: false,
      });
      const base2 = app2.baseUrl;
      try {
        const ready2 = await fetchInsecure(`${base2}/health/ready`);
        assert.equal(ready2.status, 200);
        assert.deepEqual(await ready2.json(), { status: "ready" });

        const webRoot = await fetchInsecure(`${base2}/`);
        assert.equal(webRoot.status, 200);
        const html = await webRoot.text();
        assert.match(html, /Rouca/i);

        // 4. Simulate DB outage -> live stays 200, ready flips to 503 (db_unavailable) without leaking URL/secret
        app2.setDbFaultForTest(true);
        const liveOutage = await fetchInsecure(`${base2}/health/live`);
        assert.equal(liveOutage.status, 200);

        const readyOutage = await fetchInsecure(`${base2}/health/ready`);
        assert.equal(readyOutage.status, 503);
        assert.equal(
          readyOutage.headers.get("x-readiness-reason"),
          "db_unavailable",
        );
        const outageText = await readyOutage.text();
        assert.deepEqual(JSON.parse(outageText), { status: "not_ready" });
        assert.doesNotMatch(outageText, /55432|rouca_local_only|postgres/i);

        const apiOutage = await fetchInsecure(`${base2}/api/session`);
        assert.equal(apiOutage.status, 503);

        // 5. DB recovers -> ready returns to 200
        app2.setDbFaultForTest(false);
        const readyRecovered = await fetchInsecure(`${base2}/health/ready`);
        assert.equal(readyRecovered.status, 200);
        assert.deepEqual(await readyRecovered.json(), { status: "ready" });
      } finally {
        await app2.close();
      }

      // 6. Verify HTTPS loopback same-origin startup
      const appHttps = await createRoucaApp({
        databaseUrl: dbUrl,
        journalDir,
        https: true,
        port: 0,
        host: "127.0.0.1",
        startWorker: false,
      });
      try {
        assert.match(appHttps.baseUrl, /^https:\/\/127\.0\.0\.1:\d+$/);
        const liveHttps = await httpsGetInsecure(
          `${appHttps.baseUrl}/health/live`,
        );
        assert.equal(liveHttps.status, 200);
        assert.deepEqual(JSON.parse(liveHttps.body), { status: "live" });

        const readyHttps = await httpsGetInsecure(
          `${appHttps.baseUrl}/health/ready`,
        );
        assert.equal(readyHttps.status, 200);
        assert.deepEqual(JSON.parse(readyHttps.body), { status: "ready" });

        const rootHttps = await httpsGetInsecure(`${appHttps.baseUrl}/`);
        assert.equal(rootHttps.status, 200);
        assert.match(rootHttps.body, /Rouca/i);
      } finally {
        await appHttps.close();
      }
    } finally {
      fs.rmSync(journalDir, { recursive: true, force: true });
    }
  });
});
