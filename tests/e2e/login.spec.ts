import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import { createRoucaApp } from "../../dist/app.factory";

const BASE_DB_URL =
  process.env.ROUCA_TEST_DATABASE_URL ??
  "postgresql://rouca:rouca_local_only@127.0.0.1:55432/rouca_dev?schema=public";

function withDatabaseName(urlStr: string, dbName: string): string {
  const url = new URL(urlStr);
  url.pathname = `/${dbName}`;
  return url.toString();
}

test("T1-4 E2E: owner signs in via GitHub on HTTPS web and lands on authenticated session view", async ({
  browser,
}) => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_e2e_login_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-e2e-login-"));

  // Mock GitHub OAuth HTTP server that redirects back to Rouca callback with code+state
  const ghServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/login/oauth/authorize") {
      const redirectUri = url.searchParams.get("redirect_uri")!;
      const state = url.searchParams.get("state")!;
      const target = new URL(redirectUri);
      target.searchParams.set("code", "e2e_code_1");
      target.searchParams.set("state", state);
      res.writeHead(302, { Location: target.toString() });
      res.end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          access_token: "gho_e2e_token_1",
          token_type: "bearer",
        }),
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: 9001,
          login: "owner_e2e",
          email: null,
          created_at: new Date(Date.now() - 45 * 86_400_000).toISOString(),
        }),
      );
      return;
    }
    if (req.method === "GET" && url.pathname === "/user/emails") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([
          { email: "owner-e2e@example.test", primary: true, verified: true },
        ]),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) =>
    ghServer.listen(0, "127.0.0.1", resolve),
  );
  const ghPort = (ghServer.address() as { port: number }).port;
  const ghUrl = `http://127.0.0.1:${ghPort}`;

  let app: Awaited<ReturnType<typeof createRoucaApp>> | null = null;
  try {
    await adminPool.query(`CREATE DATABASE "${dbName}"`);
    const dbUrl = withDatabaseName(BASE_DB_URL, dbName);
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: dbUrl }, stdio: "pipe" },
    );

    app = await createRoucaApp({
      databaseUrl: dbUrl,
      journalDir: path.join(scratch, "journal"),
      initializeJournalForTest: true,
      https: true,
      port: 0,
      host: "127.0.0.1",
      githubMode: "http",
      githubAuthUrl: `${ghUrl}/login/oauth/authorize`,
      githubTokenUrl: `${ghUrl}/login/oauth/access_token`,
      githubApiUrl: ghUrl,
      startWorker: false,
    });

    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 375, height: 812 },
    });
    const page = await context.newPage();
    await page.goto(app.baseUrl);
    const login = page.getByRole("link", { name: /GitHub/i });
    await expect(login).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(login).toBeFocused();
    const scrollWidth = () =>
      page.evaluate(() => document.documentElement.scrollWidth);
    expect(await scrollWidth()).toBe(375);
    await page.keyboard.press("Enter");

    await page.waitForURL(`${app.baseUrl}/`);
    await expect(page.getByTestId("tenant-id")).toBeVisible();
    expect(await scrollWidth()).toBe(375);
    const tenantText = await page.getByTestId("tenant-id").textContent();
    expect(tenantText).toMatch(/[0-9a-f-]{36}/i);

    const cookies = await context.cookies(app.baseUrl);
    const sessionCookie = cookies.find(
      (c) => c.name === "__Host-rouca_session",
    );
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie?.httpOnly).toBe(true);
    expect(sessionCookie?.secure).toBe(true);
    expect(sessionCookie?.sameSite).toBe("Lax");

    await context.close();
  } finally {
    if (app) await app.close();
    await new Promise<void>((resolve) => ghServer.close(() => resolve()));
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
