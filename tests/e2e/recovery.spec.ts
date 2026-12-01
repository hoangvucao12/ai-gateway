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

test("T1-6 E2E: full web recovery flow from inbox link GET preview to POST confirm restoring owner A without touching B", async ({
  browser,
}) => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const dbName = `rouca_e2e_rec_${suffix}`;
  const adminPool = new Pool({ connectionString: BASE_DB_URL });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rouca-e2e-rec-"));

  let userMode: "A" | "B" = "A";
  const ghServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/login/oauth/authorize") {
      const target = new URL(url.searchParams.get("redirect_uri")!);
      target.searchParams.set("code", userMode === "A" ? "code_a" : "code_b");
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
    const isA = (req.headers.authorization ?? "").includes("tok_code_a");
    if (url.pathname === "/user") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: isA ? 9501 : 9502,
          created_at: new Date(Date.now() - 60 * 86_400_000).toISOString(),
        }),
      );
      return;
    }
    if (url.pathname === "/user/emails") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify([
          {
            email: isA ? "owner-a@example.test" : "owner-b@example.test",
            primary: true,
            verified: true,
          },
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

    const ctxAOld = await browser.newContext({ ignoreHTTPSErrors: true });
    const ctxB = await browser.newContext({ ignoreHTTPSErrors: true });
    const ctxRecovery = await browser.newContext({ ignoreHTTPSErrors: true });

    const pageA = await ctxAOld.newPage();
    const pageB = await ctxB.newPage();
    const pageRec = await ctxRecovery.newPage();

    userMode = "A";
    await pageA.goto(app.baseUrl);
    await pageA.getByRole("link", { name: /GitHub/i }).click();
    await expect(pageA.getByTestId("tenant-id")).toBeVisible();
    const tenantA = await pageA.getByTestId("tenant-id").textContent();

    userMode = "B";
    await pageB.goto(app.baseUrl);
    await pageB.getByRole("link", { name: /GitHub/i }).click();
    await expect(pageB.getByTestId("tenant-id")).toBeVisible();
    const tenantB = await pageB.getByTestId("tenant-id").textContent();

    // Request recovery on unauthenticated browser (responsive 375px check too!)
    await pageRec.setViewportSize({ width: 375, height: 812 });
    await pageRec.goto(app.baseUrl);
    await pageRec.getByLabel(/Email khôi phục/i).fill("owner-a@example.test");
    await pageRec
      .getByRole("button", { name: /Gửi liên kết khôi phục/i })
      .click();
    await expect(pageRec.getByRole("status")).toBeVisible();

    await app.getOutboxWorker().runOnce("e2e-rec-worker");
    const msgs = app.getMailSink().getMessages("owner-a@example.test");
    expect(msgs.length).toBe(1);

    // Open link in browser -> shows confirmation page without consuming proof
    await pageRec.goto(msgs[0].url);
    await expect(
      pageRec.getByRole("button", { name: /Xác nhận khôi phục/i }),
    ).toBeVisible();

    // Confirm recovery -> authenticated on tenant A
    await pageRec.getByRole("button", { name: /Xác nhận khôi phục/i }).click();
    await expect(pageRec.getByTestId("tenant-id")).toHaveText(tenantA!);

    // Old A session is invalidated; B remains logged in
    await pageA.reload();
    await expect(pageA.getByRole("link", { name: /GitHub/i })).toBeVisible();

    await pageB.reload();
    await expect(pageB.getByTestId("tenant-id")).toHaveText(tenantB!);

    await ctxAOld.close();
    await ctxB.close();
    await ctxRecovery.close();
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
