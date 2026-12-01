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

async function loginMockGitHub(
  baseUrl: string,
  admissionSvc: ReturnType<
    Awaited<ReturnType<typeof createRoucaApp>>["getAdmissionService"]
  >,
  code: string,
  githubId: number,
  email: string,
  expectedStatus = 303,
) {
  admissionSvc.registerMockIdentity(
    code,
    {
      id: githubId,
      created_at: new Date(Date.now() - 60 * 86_400_000).toISOString(),
    },
    [{ email, primary: true, verified: true }],
  );
  const start = await httpsRequest(`${baseUrl}/api/auth/github/start`);
  const state = new URL(String(start.headers.location)).searchParams.get(
    "state",
  )!;
  const flowCookie = cookiePair(
    getSetCookies(start.headers),
    "__Host-rouca_oauth_flow",
  );
  const cb = await httpsRequest(
    `${baseUrl}/api/auth/github/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    { headers: { cookie: flowCookie } },
  );
  assert.equal(cb.status, expectedStatus);
  if (expectedStatus === 503) {
    assert.match(cb.body, /journal_pending/);
    assert.equal(getSetCookies(cb.headers).length, 0);
    return "";
  }
  return cookiePair(getSetCookies(cb.headers), "__Host-rouca_session");
}

test("T1-6: generic 202 response, origin 403, per-address 1/min & 3/hr limits, IP 10/hr -> 429, GET non-consuming, 15m TTL, parallel confirm race, ambiguous send stop, journal 503 pending + reconcile", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_t16_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t16-"));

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
      journalDir: path.join(scratch, "journal"),
      trustedProxy: "loopback",
      initializeJournalForTest: true,
      https: true,
      port: 0,
      host: "127.0.0.1",
      githubMode: "mock",
      startWorker: false,
    });

    const t0 = new Date("2026-12-01T10:00:00.000Z").getTime();
    let currentMs = t0;
    app.setClockForTest(() => new Date(currentMs));

    try {
      const adm = app.getAdmissionService();
      const mailSink = app.getMailSink();
      const worker = app.getOutboxWorker();
      const prisma = app.getPrisma();

      // Create two sessions for A (registered inbox a-reg@example.test) and one for B (b-reg@example.test)
      const cookieA1 = await loginMockGitHub(
        app.baseUrl,
        adm,
        "rec_a1",
        9101,
        "a-reg@example.test",
      );
      const cookieA2 = await loginMockGitHub(
        app.baseUrl,
        adm,
        "rec_a2",
        9101,
        "a-reg@example.test",
      );
      const cookieB = await loginMockGitHub(
        app.baseUrl,
        adm,
        "rec_b1",
        9102,
        "b-reg@example.test",
      );

      // Wrong Origin -> 403
      const badOriginReq = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: "https://evil.example.test",
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.10",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        },
      );
      assert.equal(badOriginReq.status, 403);

      // Non-existent email vs existing email -> identical 202 and body
      const nonExistent = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.11",
          },
          body: JSON.stringify({ email: "nobody@example.test" }),
        },
      );
      const existent = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.12",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        },
      );
      assert.equal(nonExistent.status, 202);
      assert.equal(existent.status, 202);
      assert.deepEqual(JSON.parse(nonExistent.body), JSON.parse(existent.body));

      // Outbox job payload & logs must NOT contain email, proof, or URL
      const outboxJobs = await prisma.outboxJob.findMany({
        where: { jobType: "recovery.send.v1" },
      });
      assert.equal(outboxJobs.length, 1);
      const jobStr = JSON.stringify(outboxJobs[0]);
      assert.doesNotMatch(jobStr, /a-reg@example\.test|proof=|http/i);

      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 1);
      assert.equal(mailSink.getCount("nobody@example.test"), 0);

      // Concurrent duplicate requests hitting 1 email/min limit -> same 202, 0 extra mails
      const [c1, c2] = await Promise.all([
        httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.13",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        }),
        httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.14",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        }),
      ]);
      assert.equal(c1.status, 202);
      assert.equal(c2.status, 202);
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 1);

      // Advance +61s for 2nd and +122s for 3rd email in the hour -> 3rd succeeds; +183s -> 4th hits 3/hr -> 0 mail!
      currentMs = t0 + 61_000;
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.15",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 2);

      currentMs = t0 + 122_000;
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.16",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 3);

      // Note: requesting a new challenge invalidated previous challenges!
      const msgsA = mailSink.getMessages("a-reg@example.test");
      const oldProof1 = new URL(msgsA[0].url).searchParams.get("proof")!;
      const latestProof3 = new URL(msgsA[2].url).searchParams.get("proof")!;

      // 4th email in same hour -> 202 but 0 new mail
      currentMs = t0 + 183_000;
      const fourthInHr = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.17",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        },
      );
      assert.equal(fourthInHr.status, 202);
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 3);

      // IP rate limit: 10 requests/hr from same IP -> 11th returns 429 for ANY address
      for (let i = 1; i <= 10; i++) {
        const r = await httpsRequest(
          `${app.baseUrl}/api/auth/recovery/request`,
          {
            method: "POST",
            headers: {
              origin: app.baseUrl,
              "content-type": "application/json",
              "x-forwarded-for": "203.0.113.99",
            },
            body: JSON.stringify({ email: `other${i}@example.test` }),
          },
        );
        assert.equal(r.status, 202);
      }
      const eleventhIp = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.99",
          },
          body: JSON.stringify({ email: "b-reg@example.test" }),
        },
      );
      assert.equal(eleventhIp.status, 429);
      assert.equal(mailSink.getCount("b-reg@example.test"), 0);

      // GET /recovery?proof=... (scanner preview) does NOT consume proof
      const getLink = await httpsRequest(
        `${app.baseUrl}/recovery?proof=${encodeURIComponent(latestProof3)}`,
      );
      assert.equal(getLink.status, 200);

      // Old invalidated proof fails
      const badOldConfirm = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
          },
          body: JSON.stringify({ proof: oldProof1 }),
        },
      );
      assert.equal(badOldConfirm.status, 400);

      // 15m TTL boundary check: at exact 15m from challenge 3 creation -> expired!
      currentMs = t0 + 122_000 + 15 * 60_000;
      const expiredConfirm = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
          },
          body: JSON.stringify({ proof: latestProof3 }),
        },
      );
      assert.equal(expiredConfirm.status, 400);

      // Advance +1h01m -> fresh quota window, request challenge 4 & verify 1ms before 15m succeeds!
      currentMs = t0 + 3_700_000;
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.20",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-reg@example.test"), 4);
      const proof4 = new URL(
        mailSink.getMessages("a-reg@example.test")[3].url,
      ).searchParams.get("proof")!;

      // Just before 15m (14m59.999s) -> two parallel confirms race -> only ONE 200!
      currentMs = t0 + 3_700_000 + 15 * 60_000 - 1;
      const [conf1, conf2] = await Promise.all([
        httpsRequest(`${app.baseUrl}/api/auth/recovery/confirm`, {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proof4 }),
        }),
        httpsRequest(`${app.baseUrl}/api/auth/recovery/confirm`, {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proof4 }),
        }),
      ]);
      const confStatuses = [conf1.status, conf2.status].sort();
      assert.deepEqual(confStatuses, [200, 400]);

      const winnerRes = conf1.status === 200 ? conf1 : conf2;
      const newCookieA = cookiePair(
        getSetCookies(winnerRes.headers),
        "__Host-rouca_session",
      );

      // Old A1 & A2 sessions are invalid (401); new A session valid (200); B unaffected (200)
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
            headers: { cookie: newCookieA },
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieB },
          })
        ).status,
        200,
      );

      // Ambiguous mail send stops automatic retries
      currentMs = t0 + 7_400_000;
      mailSink.setAmbiguousFaultForTest(true);
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.21",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      await worker.runOnce("rec-worker");
      // Must have stopped after 1 ambiguous attempt (count did not grow to 6, job quarantined)
      const ambCount = mailSink.getSendAttempts("a-reg@example.test");
      assert.equal(ambCount, 5); // 4 prior + 1 ambiguous attempt (never retried!)
      assert.equal(
        await app
          .getPrisma()
          .recoveryChallenge.count({ where: { status: "send_ambiguous" } }),
        1,
      );
      mailSink.setAmbiguousFaultForTest(false);

      // New request invalidates ambiguous challenge and succeeds
      currentMs = t0 + 7_500_000;
      const cookieA3 = await loginMockGitHub(
        app.baseUrl,
        adm,
        "rec_a3",
        9101,
        "a-reg@example.test",
      );
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.22",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      const allA = mailSink.getMessages("a-reg@example.test");
      const proof5 = new URL(allA[allA.length - 1].url).searchParams.get(
        "proof",
      )!;

      // Journal error AFTER consume -> 503 journal_pending, 0 new sessions, old sessions dead, proof cannot reuse!
      app.setJournalFaultForTest(true);
      const pendConfirm = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proof5 }),
        },
      );
      assert.equal(pendConfirm.status, 503);
      assert.match(pendConfirm.body, /journal_pending/);
      assert.equal(getSetCookies(pendConfirm.headers).length, 0);
      await loginMockGitHub(
        app.baseUrl,
        adm,
        "login_during_barrier",
        9101,
        "a-reg@example.test",
        503,
      );

      // Old sessions A3 and newCookieA both rejected!
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieA3 },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: newCookieA },
          })
        ).status,
        401,
      );

      // During pending, request returns generic 202, 0 new mail, old proof rejected
      currentMs = t0 + 7_600_000;
      const duringPendingReq = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.23",
          },
          body: JSON.stringify({ email: "a-reg@example.test" }),
        },
      );
      assert.equal(duringPendingReq.status, 202);
      const countBeforeReconcile = mailSink.getCount("a-reg@example.test");

      app.setJournalFaultForTest(false);
      await worker.runOnce("rec-worker");
      assert.equal(
        mailSink.getCount("a-reg@example.test"),
        countBeforeReconcile,
      );

      // Old proof5 still unusable after reconcile!
      const reuseProof5 = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proof5 }),
        },
      );
      assert.equal(reuseProof5.status, 400);

      // Request NEW link after reconcile -> succeeds!
      currentMs = t0 + 7_700_000;
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.24",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      const allAAfter = mailSink.getMessages("a-reg@example.test");
      const proof6 = new URL(
        allAAfter[allAAfter.length - 1].url,
      ).searchParams.get("proof")!;
      const finalConfirm = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proof6 }),
        },
      );
      assert.equal(finalConfirm.status, 200);
      const recoveredCookieA = cookiePair(
        getSetCookies(finalConfirm.headers),
        "__Host-rouca_session",
      );
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: recoveredCookieA },
          })
        ).status,
        200,
      );
      // Tenant B remained active throughout
      assert.equal(
        (
          await httpsRequest(`${app.baseUrl}/api/session`, {
            headers: { cookie: cookieB },
          })
        ).status,
        200,
      );

      // New GitHub email on re-login or arbitrary email input cannot replace registered inbox
      await loginMockGitHub(
        app.baseUrl,
        adm,
        "rec_a_new_email",
        9101,
        "a-new-github@example.test",
      );
      currentMs = t0 + 7_800_000;
      const tryNewGhEmail = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/request`,
        {
          method: "POST",
          headers: {
            origin: app.baseUrl,
            "content-type": "application/json",
            "x-forwarded-for": "203.0.113.25",
          },
          body: JSON.stringify({ email: "a-new-github@example.test" }),
        },
      );
      assert.equal(tryNewGhEmail.status, 202);
      await worker.runOnce("rec-worker");
      assert.equal(mailSink.getCount("a-new-github@example.test"), 0);

      // Closing/closed tenant proof -> 400 and 0 sessions issued
      currentMs = t0 + 7_900_000;
      await httpsRequest(`${app.baseUrl}/api/auth/recovery/request`, {
        method: "POST",
        headers: {
          origin: app.baseUrl,
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.26",
        },
        body: JSON.stringify({ email: "a-reg@example.test" }),
      });
      await worker.runOnce("rec-worker");
      const allAFinal = mailSink.getMessages("a-reg@example.test");
      const proofClosing = new URL(
        allAFinal[allAFinal.length - 1].url,
      ).searchParams.get("proof")!;
      await prisma.tenant.updateMany({
        where: { recoveryEmail: "a-reg@example.test" },
        data: { status: "closing" },
      });
      const closingConfirm = await httpsRequest(
        `${app.baseUrl}/api/auth/recovery/confirm`,
        {
          method: "POST",
          headers: { origin: app.baseUrl, "content-type": "application/json" },
          body: JSON.stringify({ proof: proofClosing }),
        },
      );
      assert.equal(closingConfirm.status, 400);
      assert.equal(getSetCookies(closingConfirm.headers).length, 0);
    } finally {
      await app.close();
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
