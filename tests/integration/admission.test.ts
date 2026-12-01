import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Pool } from "pg";
import { createRoucaApp } from "../../src/app.factory";
import {
  JournalStore,
  OperationConflictError,
} from "../../src/journal/journal.store";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

interface MockGitHubUser {
  id: number;
  createdAt: string;
  emails: Array<{ email: string; primary: boolean; verified: boolean }>;
}

function startMockGitHubServer() {
  const usersByCode = new Map<string, MockGitHubUser>();
  const usersByToken = new Map<string, MockGitHubUser>();
  let tokenExchangeCount = 0;
  let emailUnavailable = false;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
      tokenExchangeCount += 1;
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const params = new URLSearchParams(raw);
        const code = params.get("code") ?? "";
        const user = usersByCode.get(code);
        if (!user) {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "bad_verification_code" }));
          return;
        }
        const token = `gho_mock_${code}_${randomUUID().slice(0, 8)}`;
        usersByToken.set(token, user);
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ access_token: token, token_type: "bearer" }));
      });
      return;
    }

    const auth = req.headers.authorization ?? "";
    const token = auth.replace(/^Bearer\s+/i, "");
    const user = usersByToken.get(token);
    if (!user) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "Bad credentials" }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: user.id,
          login: `user_${user.id}`,
          email: null, // private primary email!
          created_at: user.createdAt,
        }),
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/user/emails") {
      if (emailUnavailable) {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(user.emails));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return {
    setEmailUnavailable(value: boolean) {
      emailUnavailable = value;
    },
    async listen(): Promise<string> {
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve),
      );
      const addr = server.address() as { port: number };
      return `http://127.0.0.1:${addr.port}`;
    },
    setCode(code: string, user: MockGitHubUser) {
      usersByCode.set(code, user);
    },
    getTokenExchangeCount() {
      return tokenExchangeCount;
    },
    close() {
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function extractCookies(res: Response): string {
  const setCookies = res.headers.getSetCookie();
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

async function performGitHubCallback(
  baseUrl: string,
  code: string,
): Promise<{
  status: number;
  location: string | null;
  cookieHeader: string;
  bodyText: string;
}> {
  const startRes = await fetch(`${baseUrl}/api/auth/github/start`, {
    redirect: "manual",
  });
  assert.equal(startRes.status, 302);
  const loc = startRes.headers.get("location")!;
  const state = new URL(loc).searchParams.get("state")!;
  const flowCookie = extractCookies(startRes);

  const cbRes = await fetch(
    `${baseUrl}/api/auth/github/callback?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    {
      redirect: "manual",
      headers: { cookie: flowCookie },
    },
  );
  const bodyText = await cbRes.text();
  return {
    status: cbRes.status,
    location: cbRes.headers.get("location"),
    cookieHeader: extractCookies(cbRes),
    bodyText,
  };
}

test("T1-4: admission rules, 30-day boundary, email checks, 29/30 race, replay, re-login after email change, closed tombstone, and after_head restore", async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_t14_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-t14-"));
  const gh = startMockGitHubServer();

  try {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const dbUrl = withDatabaseName(BASE_DB_URL, dbName);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" },
    );
    const ghUrl = await gh.listen();
    const journalDir = path.join(scratch, "journal");

    const app = await createRoucaApp({
      databaseUrl: dbUrl,
      journalDir,
      initializeJournalForTest: true,
      https: false,
      port: 0,
      host: "127.0.0.1",
      githubMode: "http",
      githubAuthUrl: `${ghUrl}/login/oauth/authorize`,
      githubTokenUrl: `${ghUrl}/login/oauth/access_token`,
      githubApiUrl: ghUrl,
      pilotCap: 30,
      startWorker: false,
    });

    try {
      const now = Date.now();
      app.getSessionService().setClockForTest(() => new Date(now));
      const daysAgo = (d: number) =>
        new Date(now - d * 86_400_000).toISOString();

      // Negative cases -> 0 tenant/slot/session
      gh.setCode("code_exact_30d", {
        id: 1001,
        createdAt: daysAgo(30),
        emails: [
          { email: "exact30@example.test", primary: true, verified: true },
        ],
      });
      const r30 = await performGitHubCallback(app.baseUrl, "code_exact_30d");
      assert.equal(r30.status, 403);

      gh.setCode("code_unverified", {
        id: 1002,
        createdAt: daysAgo(45),
        emails: [{ email: "unv@example.test", primary: true, verified: false }],
      });
      const rUnv = await performGitHubCallback(app.baseUrl, "code_unverified");
      assert.equal(rUnv.status, 403);

      gh.setCode("code_secondary_only", {
        id: 1003,
        createdAt: daysAgo(45),
        emails: [
          { email: "p@example.test", primary: true, verified: false },
          { email: "s@example.test", primary: false, verified: true },
        ],
      });
      const rSec = await performGitHubCallback(
        app.baseUrl,
        "code_secondary_only",
      );
      assert.equal(rSec.status, 403);

      // Bad state / cookie / OAuth error
      const startOk = await fetch(`${app.baseUrl}/api/auth/github/start`, {
        redirect: "manual",
      });
      const stateOk = new URL(
        startOk.headers.get("location")!,
      ).searchParams.get("state")!;
      const flowCookieOk = extractCookies(startOk);
      const badCookieRes = await fetch(
        `${app.baseUrl}/api/auth/github/callback?code=code_exact_30d&state=${stateOk}`,
        {
          redirect: "manual",
          headers: { cookie: "__Host-rouca_oauth_flow=wrong" },
        },
      );
      assert.equal(badCookieRes.status, 400);
      const badStateRes = await fetch(
        `${app.baseUrl}/api/auth/github/callback?code=code_exact_30d&state=wrong_state`,
        { redirect: "manual", headers: { cookie: flowCookieOk } },
      );
      assert.equal(badStateRes.status, 400);

      // OAuth error query
      const startErr = await fetch(`${app.baseUrl}/api/auth/github/start`, {
        redirect: "manual",
      });
      const stateErr = new URL(
        startErr.headers.get("location")!,
      ).searchParams.get("state")!;
      const errRes = await fetch(
        `${app.baseUrl}/api/auth/github/callback?error=access_denied&state=${stateErr}`,
        { redirect: "manual", headers: { cookie: extractCookies(startErr) } },
      );
      assert.equal(errRes.status, 403);

      // Replay of consumed state -> 400 and 0 new token exchanges
      const exchangesBeforeReplay = gh.getTokenExchangeCount();
      const replayErr = await fetch(
        `${app.baseUrl}/api/auth/github/callback?code=code_exact_30d&state=${stateErr}`,
        { redirect: "manual", headers: { cookie: extractCookies(startErr) } },
      );
      assert.equal(replayErr.status, 400);
      assert.equal(gh.getTokenExchangeCount(), exchangesBeforeReplay);

      const prisma = app.getPrisma();
      assert.equal(await prisma.tenant.count(), 0);
      assert.equal(await prisma.pilotSlot.count(), 0);
      assert.equal(await prisma.ownerSession.count(), 0);

      // Eligible owner A registers with private primary+verified email
      gh.setCode("code_owner_a_1", {
        id: 2001,
        createdAt: daysAgo(31),
        emails: [
          {
            email: "owner-a-initial@example.test",
            primary: true,
            verified: true,
          },
        ],
      });
      const startA = await fetch(`${app.baseUrl}/api/auth/github/start`, {
        redirect: "manual",
      });
      const stateA = new URL(startA.headers.get("location")!).searchParams.get(
        "state",
      )!;
      const flowCookieA = extractCookies(startA);
      const cbA = await fetch(
        `${app.baseUrl}/api/auth/github/callback?code=code_owner_a_1&state=${stateA}`,
        { redirect: "manual", headers: { cookie: flowCookieA } },
      );
      assert.equal(cbA.status, 303);
      assert.equal(cbA.headers.get("location"), "/");
      const sessionCookieA = extractCookies(cbA);
      assert.match(sessionCookieA, /rouca_session=/);

      // Replay exact same callback -> 400 and 0 new sessions
      const replayCbA = await fetch(
        `${app.baseUrl}/api/auth/github/callback?code=code_owner_a_1&state=${stateA}`,
        { redirect: "manual", headers: { cookie: flowCookieA } },
      );
      assert.equal(replayCbA.status, 400);
      assert.equal(await prisma.ownerSession.count(), 1);

      const sessRes = await fetch(`${app.baseUrl}/api/session`, {
        headers: { cookie: sessionCookieA },
      });
      assert.equal(sessRes.status, 200);
      const sessJson = (await sessRes.json()) as {
        ownerId: string;
        tenantId: string;
        csrfToken: string;
      };
      assert.ok(sessJson.tenantId);

      // Owner A changes GitHub email (or lacks verified email later) and re-logs in -> keeps original tenant, slot, and recoveryEmail
      gh.setCode("code_owner_a_2", {
        id: 2001,
        createdAt: daysAgo(31),
        emails: [
          {
            email: "owner-a-changed@example.test",
            primary: true,
            verified: false,
          },
        ],
      });
      gh.setEmailUnavailable(true);
      const reloginA = await performGitHubCallback(
        app.baseUrl,
        "code_owner_a_2",
      );
      gh.setEmailUnavailable(false);
      assert.equal(reloginA.status, 303);
      const hostChanged = await fetch(app.baseUrl + "/api/auth/github/start", {
        redirect: "manual",
        headers: { host: "changed-host.example.test" },
      });
      assert.equal(
        new URL(hostChanged.headers.get("location")!).searchParams.get(
          "redirect_uri",
        ),
        app.baseUrl + "/api/auth/github/callback",
      );
      const tenantA = await prisma.tenant.findUniqueOrThrow({
        where: { id: sessJson.tenantId },
      });
      assert.equal(tenantA.recoveryEmail, "owner-a-initial@example.test");
      assert.equal(await prisma.tenant.count(), 1);
      assert.equal(await prisma.pilotSlot.count(), 1);

      // Concurrent 2 flows for same identity (2002) -> 1 tenant, 1 slot
      gh.setCode("code_same_1", {
        id: 2002,
        createdAt: daysAgo(60),
        emails: [{ email: "same@example.test", primary: true, verified: true }],
      });
      gh.setCode("code_same_2", {
        id: 2002,
        createdAt: daysAgo(60),
        emails: [{ email: "same@example.test", primary: true, verified: true }],
      });
      const [sameRes1, sameRes2] = await Promise.all([
        performGitHubCallback(app.baseUrl, "code_same_1"),
        performGitHubCallback(app.baseUrl, "code_same_2"),
      ]);
      assert.equal(sameRes1.status, 303);
      assert.equal(sameRes2.status, 303);
      assert.equal(await prisma.tenant.count(), 2);
      assert.equal(await prisma.pilotSlot.count(), 2);

      // Fill slots up to 29/30
      for (let i = 3; i <= 29; i++) {
        const code = `code_fill_${i}`;
        gh.setCode(code, {
          id: 3000 + i,
          createdAt: daysAgo(40),
          emails: [
            { email: `fill${i}@example.test`, primary: true, verified: true },
          ],
        });
        const r = await performGitHubCallback(app.baseUrl, code);
        assert.equal(r.status, 303);
      }
      assert.equal(
        await prisma.pilotSlot.count({ where: { status: "active" } }),
        29,
      );

      // At 29/30, two different identities race for the 30th slot -> exactly 1 gets 303, 1 gets 429
      gh.setCode("code_race_30_a", {
        id: 4001,
        createdAt: daysAgo(40),
        emails: [{ email: "r30a@example.test", primary: true, verified: true }],
      });
      gh.setCode("code_race_30_b", {
        id: 4002,
        createdAt: daysAgo(40),
        emails: [{ email: "r30b@example.test", primary: true, verified: true }],
      });
      const [raceA, raceB] = await Promise.all([
        performGitHubCallback(app.baseUrl, "code_race_30_a"),
        performGitHubCallback(app.baseUrl, "code_race_30_b"),
      ]);
      const statuses = [raceA.status, raceB.status].sort();
      assert.deepEqual(statuses, [303, 429]);
      assert.equal(
        await prisma.pilotSlot.count({ where: { status: "active" } }),
        30,
      );

      // Existing owner A can still re-login even at 30/30!
      const reloginAtCap = await performGitHubCallback(
        app.baseUrl,
        "code_owner_a_2",
      );
      assert.equal(reloginAtCap.status, 303);

      // Closed/scrubbed tenant fixture at 30/30 -> both closed ID and new ID rejected
      await prisma.tenant.update({
        where: { id: tenantA.id },
        data: {
          status: "closed",
          githubId: null,
          recoveryEmail: null,
          emailVerifiedAt: null,
          githubCreatedAt: null,
        },
      });
      gh.setCode("code_closed_a", {
        id: 2001,
        createdAt: daysAgo(31),
        emails: [
          {
            email: "owner-a-initial@example.test",
            primary: true,
            verified: true,
          },
        ],
      });
      const closedAttempt = await performGitHubCallback(
        app.baseUrl,
        "code_closed_a",
      );
      assert.equal(closedAttempt.status, 403);

      gh.setCode("code_new_at_cap", {
        id: 4999,
        createdAt: daysAgo(40),
        emails: [
          { email: "newcap@example.test", primary: true, verified: true },
        ],
      });
      const newAtCap = await performGitHubCallback(
        app.baseUrl,
        "code_new_at_cap",
      );
      assert.equal(newAtCap.status, 429);
    } finally {
      await app.close();
    }

    // Separate test: response lost after head publish -> restore retains slot!
    const snapDb = `rouca_t14_snap_${suffix}`;
    const liveDb = `rouca_t14_live_${suffix}`;
    const restDb = `rouca_t14_rest_${suffix}`;
    await adminPool.query(`CREATE DATABASE "${snapDb}"`);
    const snapUrl = withDatabaseName(BASE_DB_URL, snapDb);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: snapUrl }, stdio: "pipe" },
    );
    await adminPool.query(`CREATE DATABASE "${liveDb}" TEMPLATE "${snapDb}"`);
    await adminPool.query(`CREATE DATABASE "${restDb}" TEMPLATE "${snapDb}"`);

    const jCrashDir = path.join(scratch, "journal_crash");
    const appCrash = await createRoucaApp({
      databaseUrl: withDatabaseName(BASE_DB_URL, liveDb),
      journalDir: jCrashDir,
      initializeJournalForTest: true,
      https: false,
      port: 0,
      host: "127.0.0.1",
      githubMode: "http",
      githubAuthUrl: `${ghUrl}/login/oauth/authorize`,
      githubTokenUrl: `${ghUrl}/login/oauth/access_token`,
      githubApiUrl: ghUrl,
      pilotCap: 1,
      startWorker: false,
    });
    try {
      // Tại sao cần test này: suất đã trả phải từ chối một callback công bố muộn.
      let current = Date.now();
      appCrash.setClockForTest(() => new Date(current));
      gh.setCode("code_cancelled_slot", {
        id: 5000,
        createdAt: new Date(current - 40 * 86_400_000).toISOString(),
        emails: [
          { email: "cancelled@example.test", primary: true, verified: true },
        ],
      });
      appCrash.getAdmissionService().setBarrierForTest("after_intent");
      assert.equal(
        (await performGitHubCallback(appCrash.baseUrl, "code_cancelled_slot"))
          .status,
        503,
      );
      const cancelledSlot = await appCrash
        .getPrisma()
        .pilotSlot.findFirstOrThrow({ where: { status: "pending" } });
      const intent = await appCrash
        .getPrisma()
        .restrictionIntent.findUniqueOrThrow({
          where: { operationId: cancelledSlot.operationId },
        });
      current += 31_000;
      await appCrash.getOutboxWorker().runOnce();
      assert.equal(
        (
          await appCrash
            .getPrisma()
            .pilotSlot.findUniqueOrThrow({ where: { id: cancelledSlot.id } })
        ).status,
        "released",
      );
      const journal = new JournalStore(jCrashDir);
      assert.throws(
        () =>
          journal.publishMarkerWithRetry({
            operationId: intent.operationId,
            payloadHash: intent.payloadHash,
            tenantId: null,
            kind: "pilot_slot",
            objectType: "slot",
            objectId: cancelledSlot.id,
            minVersion: cancelledSlot.slotNumber,
            slotNumber: cancelledSlot.slotNumber,
            subjectHmac: cancelledSlot.githubIdHmac,
          }),
        OperationConflictError,
      );
      assert.equal(await appCrash.getPrisma().ownerSession.count(), 0);

      gh.setCode("code_crash_slot", {
        id: 5001,
        createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
        emails: [
          { email: "crash@example.test", primary: true, verified: true },
        ],
      });
      appCrash.getAdmissionService().setBarrierForTest("after_head");
      const crashRes = await performGitHubCallback(
        appCrash.baseUrl,
        "code_crash_slot",
      );
      assert.equal(crashRes.status, 503);
    } finally {
      await appCrash.close();
    }

    // Restore from pre-registration snapshot + surviving journal with cap=1 -> slot 1 preserved, new identity gets 429!
    const appRestored = await createRoucaApp({
      databaseUrl: withDatabaseName(BASE_DB_URL, restDb),
      journalDir: jCrashDir,
      https: false,
      port: 0,
      host: "127.0.0.1",
      githubMode: "http",
      githubAuthUrl: `${ghUrl}/login/oauth/authorize`,
      githubTokenUrl: `${ghUrl}/login/oauth/access_token`,
      githubApiUrl: ghUrl,
      pilotCap: 1,
      startWorker: false,
    });
    try {
      const rPrisma = appRestored.getPrisma();
      const slots = await rPrisma.pilotSlot.findMany();
      assert.equal(slots.length, 1);
      assert.equal(slots[0].status, "orphaned_slot");

      // Different identity blocked by cap=1 (slot preserved!)
      gh.setCode("code_other_after_restore", {
        id: 5002,
        createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
        emails: [
          { email: "other@example.test", primary: true, verified: true },
        ],
      });
      const blockedOther = await performGitHubCallback(
        appRestored.baseUrl,
        "code_other_after_restore",
      );
      assert.equal(blockedOther.status, 429);

      // Same identity 5001 cannot create a duplicate tenant when orphaned_slot exists (routed to support!)
      gh.setCode("code_5001_retry", {
        id: 5001,
        createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString(),
        emails: [
          { email: "crash@example.test", primary: true, verified: true },
        ],
      });
      const supportAttempt = await performGitHubCallback(
        appRestored.baseUrl,
        "code_5001_retry",
      );
      assert.equal(supportAttempt.status, 409);
      assert.equal(await rPrisma.tenant.count(), 0);
    } finally {
      await appRestored.close();
      for (const d of [snapDb, liveDb, restDb]) {
        await adminPool
          .query(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [d],
          )
          .catch(() => {});
        await adminPool.query(`DROP DATABASE IF EXISTS "${d}"`).catch(() => {});
      }
    }
  } finally {
    await gh.close();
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
