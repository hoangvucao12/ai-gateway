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

test("T1-5 E2E: two contexts for A and one for B; revoke-all on A1 logs out A1 and A2 while B stays signed in", async ({
  browser,
}) => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_e2e_sess_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-e2e-sess-"));

  // Map auth state -> user code sequentially via query param or shared counter
  let nextUserTag = "A";
  const usersByCode: Record<string, { id: number; email: string }> = {
    code_A_1: { id: 8101, email: "a@example.test" },
    code_A_2: { id: 8101, email: "a@example.test" },
    code_B_1: { id: 8102, email: "b@example.test" },
  };
  let seq = 0;

  const ghServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/login/oauth/authorize") {
      seq += 1;
      const code =
        nextUserTag === "A"
          ? seq === 1
            ? "code_A_1"
            : "code_A_2"
          : "code_B_1";
      const target = new URL(url.searchParams.get("redirect_uri")!);
      target.searchParams.set("code", code);
      target.searchParams.set("state", url.searchParams.get("state")!);
      res.writeHead(302, { Location: target.toString() });
      res.end();
      return;
    }
    if (req.method === "POST" && url.pathname === "/login/oauth/access_token") {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const code = new URLSearchParams(Buffer.concat(chunks).toString()).get(
          "code",
        )!;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({ access_token: `tok_${code}`, token_type: "bearer" }),
        );
      });
      return;
    }
    const code = (req.headers.authorization ?? "").replace(/^Bearer tok_/, "");
    const u = usersByCode[code];
    if (!u) {
      res.writeHead(401);
      res.end();
      return;
    }
    if (url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: u.id,
          created_at: new Date(Date.now() - 60 * 86_400_000).toISOString(),
        }),
      );
      return;
    }
    if (url.pathname === "/user/emails") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([{ email: u.email, primary: true, verified: true }]),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise<void>((resolve) =>
    ghServer.listen(0, "127.0.0.1", resolve),
  );
  const ghUrl = `http://127.0.0.1:${(ghServer.address() as { port: number }).port}`;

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

    const ctxA1 = await browser.newContext({ ignoreHTTPSErrors: true });
    const ctxA2 = await browser.newContext({ ignoreHTTPSErrors: true });
    const ctxB = await browser.newContext({ ignoreHTTPSErrors: true });

    const pageA1 = await ctxA1.newPage();
    const pageA2 = await ctxA2.newPage();
    const pageB = await ctxB.newPage();

    nextUserTag = "A";
    await pageA1.goto(app.baseUrl);
    await pageA1.getByRole("link", { name: /GitHub/i }).click();
    await expect(pageA1.getByTestId("tenant-id")).toBeVisible();

    await pageA2.goto(app.baseUrl);
    await pageA2.getByRole("link", { name: /GitHub/i }).click();
    await expect(pageA2.getByTestId("tenant-id")).toBeVisible();

    nextUserTag = "B";
    await pageB.goto(app.baseUrl);
    await pageB.getByRole("link", { name: /GitHub/i }).click();
    await expect(pageB.getByTestId("tenant-id")).toBeVisible();

    const tenantA = await pageA1.getByTestId("tenant-id").textContent();
    const tenantB = await pageB.getByTestId("tenant-id").textContent();
    expect(tenantA).not.toBe(tenantB);

    // Confirm global revoke on A1
    await pageA1.getByRole("button", { name: /Đăng xuất tất cả/i }).click();
    await pageA1.getByRole("button", { name: /Xác nhận thu hồi/i }).click();

    await expect(pageA1.getByRole("link", { name: /GitHub/i })).toBeVisible();

    // Reload A2 -> rejected 401 -> UI demands login
    await pageA2.reload();
    await expect(pageA2.getByRole("link", { name: /GitHub/i })).toBeVisible();

    // Reload B -> still authenticated
    await pageB.reload();
    await expect(pageB.getByTestId("tenant-id")).toHaveText(tenantB!);

    app.setJournalFaultForTest(true);
    await pageB.getByRole("button", { name: /Đăng xuất tất cả/i }).click();
    await pageB.getByRole("button", { name: /Xác nhận thu hồi/i }).click();
    await expect(pageB.getByRole("alert")).toContainText("đối soát");
    await expect(pageB.getByTestId("tenant-id")).toHaveCount(0);
    await expect(pageB.getByRole("link", { name: /GitHub/i })).toBeVisible();

    await ctxA1.close();
    await ctxA2.close();
    await ctxB.close();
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
