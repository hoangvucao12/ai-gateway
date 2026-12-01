import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Pool } from "pg";
import { createRoucaApp } from "../../src/app.factory";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

function httpsRequest(
  urlStr: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      urlStr,
      {
        method: options.method ?? "GET",
        headers: options.headers,
        rejectUnauthorized: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function getSetCookies(
  headers: Record<string, string | string[] | undefined>,
): string[] {
  const sc = headers["set-cookie"];
  if (!sc) return [];
  return Array.isArray(sc) ? sc : [sc];
}

function cookiePair(setCookies: string[], name: string): string {
  const found = setCookies.find((c) => c.startsWith(`${name}=`));
  assert.ok(found, `Missing cookie ${name}`);
  return found.split(";")[0];
}

async function loginMockGitHubHttps(
  baseUrl: string,
  admissionSvc: ReturnType<
    Awaited<ReturnType<typeof createRoucaApp>>["getAdmissionService"]
  >,
  code: string,
  githubId: number,
  email: string,
): Promise<{ cookie: string; setCookieRaw: string }> {
  admissionSvc.registerMockIdentity(
    code,
    {
      id: githubId,
      created_at: new Date(Date.now() - 60 * 86_400_000).toISOString(),
    },
    [{ email, primary: true, verified: true }],
  );
  const start = await httpsRequest(`${baseUrl}/api/auth/github/start`);
  assert.equal(start.status, 302);
  const loc = String(start.headers.location);
  const state = new URL(loc).searchParams.get("state")!;
  const flowCookie = cookiePair(
    getSetCookies(start.headers),
    "__Host-rouca_oauth_flow",
  );

  const cb = await httpsRequest(
    `${baseUrl}/api/auth/github/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: flowCookie } },
  );
  assert.equal(cb.status, 303);
  const setCookies = getSetCookies(cb.headers);
  const raw = setCookies.find((c) => c.startsWith("__Host-rouca_session="))!;
  return { cookie: raw.split(";")[0], setCookieRaw: raw };
}

test("T1-5: cookie attributes, 24h hard expiry, Origin+CSRF checks, tenant isolation, bearer rejection, journal 503 pending, and restart/replay persistence", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_t15_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t15-"));
  const journalDir = path.join(scratch, "journal");

  try {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const dbUrl = withDatabaseName(BASE_DB_URL, dbName);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" },
    );

    const app = await createRoucaApp({
      databaseUrl: dbUrl,
      journalDir,
      initializeJournalForTest: true,
      https: true,
      port: 0,
      host: "127.0.0.1",
      githubMode: "mock",
      startWorker: false,
    });

    const t0 = new Date("2026-12-01T00:00:00.000Z").getTime();
    let currentMs = t0;
    app.getSessionService().setClockForTest(() => new Date(currentMs));

    let tenantAId = "";
    let tenantBId = "";
    let cookieA1 = "";
    let cookieA2 = "";
    let cookieB = "";

    try {
      const adm = app.getAdmissionService();
      const sA1 = await loginMockGitHubHttps(
        app.baseUrl,
        adm,
        "code_a1",
        7001,
        "a@example.test",
      );
      const sA2 = await loginMockGitHubHttps(
        app.baseUrl,
        adm,
        "code_a2",
        7001,
        "a@example.test",
      );
      const sB = await loginMockGitHubHttps(
        app.baseUrl,
        adm,
        "code_b1",
        7002,
        "b@example.test",
      );

      cookieA1 = sA1.cookie;
      cookieA2 = sA2.cookie;
      cookieB = sB.cookie;

      // Check __Host-rouca_session cookie attributes (no value logged)
      assert.match(sA1.setCookieRaw, /^__Host-rouca_session=/);
      assert.match(sA1.setCookieRaw, /;\s*Secure\b/i);
      assert.match(sA1.setCookieRaw, /;\s*HttpOnly\b/i);
      assert.match(sA1.setCookieRaw, /;\s*SameSite=Lax\b/i);
      assert.match(sA1.setCookieRaw, /;\s*Path=\//i);
      assert.doesNotMatch(sA1.setCookieRaw, /;\s*Domain=/i);

      // DB stores only digest, never raw cookie token
      const rawTokenA1 = decodeURIComponent(cookieA1.split("=")[1]);
      const dbSessions = await app.getPrisma().ownerSession.findMany();
      for (const row of dbSessions) {
        assert.notEqual(row.tokenDigest, rawTokenA1);
        assert.match(row.tokenDigest, /^[0-9a-f]{64}$/);
      }

      // Bearer alone cannot access admin endpoints
      const bearerOnly = await httpsRequest(`${app.baseUrl}/api/session`, {
        headers: { authorization: `Bearer ${rawTokenA1}` },
      });
      assert.equal(bearerOnly.status, 401);

      // GET /api/session returns ownerId, tenantId, csrfToken + no-store; spoofed tenantId ignored
      const getA1 = await httpsRequest(
        `${app.baseUrl}/api/session?tenantId=${randomUUID()}`,
        { headers: { cookie: cookieA1, "x-tenant-id": randomUUID() } },
      );
      assert.equal(getA1.status, 200);
      assert.equal(getA1.headers["cache-control"], "no-store");
      const bodyA1 = JSON.parse(getA1.body) as {
        ownerId: string;
        tenantId: string;
        csrfToken: string;
      };
      tenantAId = bodyA1.tenantId;

      const getB = await httpsRequest(`${app.baseUrl}/api/session`, {
        headers: { cookie: cookieB },
      });
      assert.equal(getB.status, 200);
      tenantBId = (JSON.parse(getB.body) as { tenantId: string }).tenantId;
      assert.notEqual(tenantAId, tenantBId);

      // Wrong Origin or missing/wrong CSRF -> 403 and epoch unchanged
      const badOrigin = await httpsRequest(
        `${app.baseUrl}/api/session/revoke-all`,
        {
          method: "POST",
          headers: {
            cookie: cookieA1,
            origin: "https://evil.example.test",
            "x-csrf-token": bodyA1.csrfToken,
            "content-type": "application/json",
          },
          body: JSON.stringify({ tenantId: tenantBId }),
        },
      );
      assert.equal(badOrigin.status, 403);

      const badCsrf = await httpsRequest(
        `${app.baseUrl}/api/session/revoke-all`,
        {
          method: "POST",
          headers: {
            cookie: cookieA1,
            origin: app.baseUrl,
            "x-csrf-token": "wrong-csrf",
            "content-type": "application/json",
          },
        },
      );
      assert.equal(badCsrf.status, 403);

      // Secret marker scan in error response (marker in header/body must NOT echo back)
      const markerKey = "ROUCA_SECRET_MARKER_FIELD";
      const markerVal = "ROUCA_SECRET_MARKER_VALUE_987654";
      const markerErr = await httpsRequest(
        `${app.baseUrl}/api/session/revoke-all`,
        {
          method: "POST",
          headers: {
            cookie: cookieA1,
            origin: app.baseUrl,
            "x-csrf-token": markerVal,
            "content-type": "application/json",
          },
          body: JSON.stringify({ [markerKey]: markerVal }),
        },
      );
      assert.equal(markerErr.status, 403);
      assert.doesNotMatch(markerErr.body, /ROUCA_SECRET_MARKER/);

      const tAAfter403 = await app
        .getPrisma()
        .tenant.findUniqueOrThrow({ where: { id: tenantAId } });
      assert.equal(tAAfter403.sessionEpoch, 1);

      // Controlled clock: valid 1ms before 24h despite recent activity, 401 at exact 24h
      currentMs = t0 + 24 * 60 * 60 * 1000 - 1;
      const before24h = await httpsRequest(`${app.baseUrl}/api/session`, {
        headers: { cookie: cookieA1 },
      });
      assert.equal(before24h.status, 200);

      currentMs = t0 + 24 * 60 * 60 * 1000;
      const at24h = await httpsRequest(`${app.baseUrl}/api/session`, {
        headers: { cookie: cookieA1 },
      });
      assert.equal(at24h.status, 401);

      // Move back inside 24h for revoke tests
      currentMs = t0 + 1000;

      // Revoke with journal fault -> 503 journal_pending, yet both A sessions immediately 401!
      app.setJournalFaultForTest(true);
      const pendingRevoke = await httpsRequest(
        `${app.baseUrl}/api/session/revoke-all`,
        {
          method: "POST",
          headers: {
            cookie: cookieA1,
            origin: app.baseUrl,
            "x-csrf-token": bodyA1.csrfToken,
            "content-type": "application/json",
          },
          body: JSON.stringify({ tenantId: tenantBId }), // spoofed tenantId B cannot touch B!
        },
      );
      assert.equal(pendingRevoke.status, 503);
      assert.match(pendingRevoke.body, /journal_pending/);
      app.setJournalFaultForTest(false);

      // Both A1 and A2 rejected immediately; B unaffected!
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieA1 },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieA2 },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieB },
          })
        ).status,
        200,
      );

      // Reconcile pending revoke outbox job -> journal marker published, B still epoch 1
      await app.getOutboxWorker().runOnce("t15-worker");

      // Re-login A for clean 204 revoke test with two active sessions
      const sA3 = await loginMockGitHubHttps(
        app.baseUrl,
        adm,
        "code_a3",
        7001,
        "a@example.test",
      );
      const sA4 = await loginMockGitHubHttps(
        app.baseUrl,
        adm,
        "code_a4",
        7001,
        "a@example.test",
      );
      const getA3 = await httpsRequest(`${app.baseUrl}/api/session`, {
        headers: { cookie: sA3.cookie },
      });
      const csrfA3 = (JSON.parse(getA3.body) as { csrfToken: string })
        .csrfToken;

      const revoke204 = await httpsRequest(
        `${app.baseUrl}/api/session/revoke-all`,
        {
          method: "POST",
          headers: {
            cookie: sA3.cookie,
            origin: app.baseUrl,
            "x-csrf-token": csrfA3,
          },
        },
      );
      assert.equal(revoke204.status, 204);
      const clearSetCookies = getSetCookies(revoke204.headers);
      assert.ok(
        clearSetCookies.some(
          (c) => c.startsWith("__Host-rouca_session=;") && /Max-Age=0/i.test(c),
        ),
      );

      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: sA3.cookie },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: sA4.cookie },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieB },
          })
        ).status,
        200,
      );

      cookieA1 = sA3.cookie;
      cookieA2 = sA4.cookie;
    } finally {
      await app.close();
    }

    // Restart + replay check: old A cookies stay 401, B stays 200
    const appRestarted = await createRoucaApp({
      databaseUrl: dbUrl,
      journalDir,
      https: true,
      port: 0,
      host: "127.0.0.1",
      githubMode: "mock",
      startWorker: false,
    });
    try {
      const ready = await httpsRequest(`${appRestarted.baseUrl}/health/ready`);
      assert.equal(ready.status, 200);
      assert.equal(
        (
          await httpsRequest(`${appRestarted.baseUrl}/api/session`, {
            headers: { cookie: cookieA1 },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${appRestarted.baseUrl}/api/session`, {
            headers: { cookie: cookieA2 },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${appRestarted.baseUrl}/api/session`, {
            headers: { cookie: cookieB },
          })
        ).status,
        200,
      );
    } finally {
      await appRestarted.close();
    }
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
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});
